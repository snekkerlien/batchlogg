pub mod api;
pub mod bluetooth;
pub mod camera_bridge;
pub mod camera_stream;
pub mod cameras;
pub mod credentials;
pub mod devices;
pub mod kegscale;
pub mod onvif;
pub mod queue;
pub mod scales;
pub mod settings;
pub mod tilt;
pub mod update;
pub mod wifi;

use api::{Account, ApiClient, ApiError, Batch};
use camera_stream::Login;
use cameras::{Camera, SavedCameraInfo, SavedCameras, Source};
use devices::{DeviceRecord, DeviceRegistry, DeviceReport};
use queue::{QueuedReading, UploadQueue};
use scales::{ScaleRecord, ScaleRegistry};
use serde::{Deserialize, Serialize};
use settings::{AppFiles, Settings};
use std::collections::HashSet;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::webview::{PermissionKind, PermissionResponse};
use tauri::{AppHandle, Emitter, Manager, State, WindowEvent, Wry};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};

const UPLOAD_BATCH_SIZE: usize = 100;
const SYNC_INTERVAL: Duration = Duration::from_secs(30);
const MAX_BACKOFF_TICKS: u32 = 10;
const MINIMIZED_ARG: &str = "--minimized";

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct SyncStatus {
    queued: usize,
    online: bool,
    last_upload_at: Option<u64>,
    last_error: Option<ApiError>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SessionInfo {
    account: Account,
    offline: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DesktopSettings {
    close_to_tray: bool,
    start_with_windows: bool,
}

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct WifiReceiverStatus {
    listening: bool,
    address: Option<String>,
    error: Option<String>,
}

struct TrayLabels {
    show: MenuItem<Wry>,
    quit: MenuItem<Wry>,
}

struct AppState {
    api: ApiClient,
    files: AppFiles,
    token: Mutex<Option<String>>,
    queue: Mutex<UploadQueue>,
    devices: Mutex<DeviceRegistry>,
    scales: Mutex<ScaleRegistry>,
    wifi: Mutex<WifiReceiverStatus>,
    bluetooth: Mutex<bluetooth::ScannerStatus>,
    scanner: Mutex<Option<bluetooth::Scanner>>,
    camera_bridges: camera_bridge::CameraBridges,
    saved_cameras: Mutex<SavedCameras>,
    settings: Mutex<Settings>,
    sync: Mutex<SyncStatus>,
    flushing: AtomicBool,
    failed_flushes: AtomicU32,
}

impl AppState {
    fn token(&self) -> Option<String> {
        self.token.lock().unwrap().clone()
    }

    /// The account that is signed in, or None when nobody is.
    fn account_email(&self) -> Result<Option<String>, String> {
        if self.token().is_none() {
            return Err("signedOut".into());
        }
        Ok(self.files.load_account().and_then(|account| account.email))
    }

    fn status(&self) -> SyncStatus {
        let mut status = self.sync.lock().unwrap().clone();
        status.queued = self.queue.lock().unwrap().len();
        status
    }

    /// Forgets the sign-in on this computer. Queued readings belong to the signed-out account, so
    /// they are discarded rather than uploaded later under someone else's sign-in.
    fn sign_out_locally(&self) {
        *self.token.lock().unwrap() = None;
        if self.camera_bridges.stop_all().is_err() {
            eprintln!("Could not stop the camera bridge on sign-out.");
        }
        let _ = credentials::clear_token();
        self.files.clear_account();
        let _ = self.queue.lock().unwrap().clear();
        let _ = self.devices.lock().unwrap().clear_assignments();
        let _ = self.scales.lock().unwrap().clear_assignments();
        *self.sync.lock().unwrap() = SyncStatus {
            online: true,
            ..SyncStatus::default()
        };
        self.failed_flushes.store(0, Ordering::SeqCst);
    }
}

fn now_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(0)
}

fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn handle_signed_out(app: &AppHandle, state: &AppState) {
    state.sign_out_locally();
    let _ = app.emit("connect://signed-out", ());
}

async fn flush(app: &AppHandle) -> SyncStatus {
    let state = app.state::<AppState>();
    if state.flushing.swap(true, Ordering::SeqCst) {
        return state.status();
    }

    let mut failed = false;
    loop {
        let Some(token) = state.token() else { break };
        let batch = state.queue.lock().unwrap().next_batch(UPLOAD_BATCH_SIZE);
        if batch.is_empty() {
            break;
        }
        match state.api.upload(&token, &batch).await {
            Ok(result) => {
                // Only accepted readings count: an older Batchlogg rejects them and never saw the batch.
                let received: HashSet<String> = batch
                    .iter()
                    .filter(|reading| {
                        reading.initial_batch_id.is_some()
                            && result
                                .accepted
                                .iter()
                                .any(|id| id.eq_ignore_ascii_case(&reading.id))
                    })
                    .map(|reading| reading.device.external_id.clone())
                    .collect();
                let done: HashSet<String> = result
                    .accepted
                    .into_iter()
                    .chain(
                        result
                            .rejected
                            .into_iter()
                            .filter_map(|rejected| rejected.id),
                    )
                    .map(|id| id.to_lowercase())
                    .collect();
                let removed = !done.is_empty();
                if let Err(error) = state.devices.lock().unwrap().batches_received(&received) {
                    eprintln!("{error}");
                }
                if let Err(error) = state.queue.lock().unwrap().remove(&done) {
                    eprintln!("{error}");
                }
                state.failed_flushes.store(0, Ordering::SeqCst);
                let mut sync = state.sync.lock().unwrap();
                sync.online = true;
                sync.last_error = None;
                sync.last_upload_at = Some(now_millis());
                drop(sync);
                if !removed {
                    break;
                }
            }
            Err(ApiError::SignedOut) => {
                handle_signed_out(app, &state);
                break;
            }
            Err(error) => {
                failed = true;
                state.failed_flushes.fetch_add(1, Ordering::SeqCst);
                let mut sync = state.sync.lock().unwrap();
                sync.online = false;
                sync.last_error = Some(error);
                break;
            }
        }
    }

    if !failed {
        if let Some(token) = state.token() {
            upload_scales(app, &state, &token).await;
        }
    }

    state.flushing.store(false, Ordering::SeqCst);
    let status = state.status();
    let _ = app.emit("connect://sync", status.clone());
    status
}

/// Sends the latest weight of every keg scale that is due. Weights are not queued: only the newest
/// one matters, so a failed upload is simply retried with whatever the scale reports next.
async fn upload_scales(app: &AppHandle, state: &AppState, token: &str) {
    let due = state.scales.lock().unwrap().due();
    if due.is_empty() {
        return;
    }
    match state.api.upload_scales(token, &due).await {
        Ok(result) => {
            let mut scales = state.scales.lock().unwrap();
            for upload in &due {
                let accepted = result.accepted.contains(&upload.external_id);
                if let Err(error) = scales.finish(upload, accepted) {
                    eprintln!("{error}");
                }
            }
            let list = scales.list();
            drop(scales);
            state.failed_flushes.store(0, Ordering::SeqCst);
            let mut sync = state.sync.lock().unwrap();
            sync.online = true;
            sync.last_error = None;
            sync.last_upload_at = Some(now_millis());
            drop(sync);
            let _ = app.emit("connect://scales", list);
        }
        Err(ApiError::SignedOut) => handle_signed_out(app, state),
        Err(error) => {
            state.failed_flushes.fetch_add(1, Ordering::SeqCst);
            let mut sync = state.sync.lock().unwrap();
            sync.online = false;
            sync.last_error = Some(error);
        }
    }
}

fn spawn_flush(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        flush(&app).await;
    });
}

/// Adds a hydrometer reading to the offline queue and starts an upload.
pub fn enqueue_reading(app: &AppHandle, reading: QueuedReading) -> Result<(), String> {
    let state = app.state::<AppState>();
    state.queue.lock().unwrap().push(reading)?;
    spawn_flush(app);
    Ok(())
}

/// Keeps a keg scale's latest weight and sends it when it is due.
fn handle_scale(app: &AppHandle, report: kegscale::ScaleReport) {
    let state = app.state::<AppState>();
    let mut scales = state.scales.lock().unwrap();
    if let Err(error) = scales.record(report, now_millis()) {
        eprintln!("{error}");
        return;
    }
    let due = !scales.due().is_empty();
    let list = scales.list();
    drop(scales);
    let _ = app.emit("connect://scales", list);
    if due && state.token().is_some() {
        spawn_flush(app);
    }
}

/// Stores a report from a Wi-Fi or Bluetooth hydrometer and queues it for upload. Readings are only
/// queued while an account is signed in.
fn handle_report(app: &AppHandle, report: DeviceReport) -> Result<(), &'static str> {
    let state = app.state::<AppState>();
    let signed_in = state.token().is_some();
    let queued = state
        .devices
        .lock()
        .unwrap()
        .record(report, now_millis(), || uuid::Uuid::new_v4().to_string())
        .map_err(|error| {
            if let devices::RecordError::Storage(message) = &error {
                eprintln!("{message}");
            }
            error.code()
        })?;
    if let Some(reading) = queued.filter(|_| signed_in) {
        enqueue_reading(app, reading).map_err(|error| {
            eprintln!("{error}");
            "storage"
        })?;
    }
    let _ = app.emit("connect://devices", state.devices.lock().unwrap().list());
    Ok(())
}

fn start_wifi_receiver(app: &AppHandle) {
    let handler_app = app.clone();
    let result = wifi::start(
        &format!("0.0.0.0:{}", wifi::WIFI_PORT),
        Arc::new(move |report| handle_report(&handler_app, report)),
    );
    let status = match result {
        Ok(_) => WifiReceiverStatus {
            listening: true,
            address: wifi::receiver_address(),
            error: None,
        },
        Err(error) => WifiReceiverStatus {
            listening: false,
            address: wifi::receiver_address(),
            error: Some(error),
        },
    };
    *app.state::<AppState>().wifi.lock().unwrap() = status;
}

fn set_bluetooth_status(app: &AppHandle, status: bluetooth::ScannerStatus) {
    *app.state::<AppState>().bluetooth.lock().unwrap() = status.clone();
    let _ = app.emit("connect://bluetooth", status);
}

fn start_bluetooth_scanner(app: &AppHandle) {
    let report_app = app.clone();
    let status_app = app.clone();
    let result = bluetooth::start(
        Arc::new(move |broadcast| match broadcast {
            bluetooth::Broadcast::Hydrometer(report) => {
                let _ = handle_report(&report_app, report);
            }
            bluetooth::Broadcast::Scale(report) => handle_scale(&report_app, report),
        }),
        Arc::new(move |status| set_bluetooth_status(&status_app, status)),
    );
    match result {
        Ok(scanner) => {
            *app.state::<AppState>().scanner.lock().unwrap() = Some(scanner);
            set_bluetooth_status(
                app,
                bluetooth::ScannerStatus {
                    listening: true,
                    error: None,
                },
            );
        }
        Err(error) => set_bluetooth_status(
            app,
            bluetooth::ScannerStatus {
                listening: false,
                error: Some(error),
            },
        ),
    }
}

#[tauri::command]
fn bluetooth_scanner(state: State<'_, AppState>) -> bluetooth::ScannerStatus {
    state.bluetooth.lock().unwrap().clone()
}

#[tauri::command]
fn restart_bluetooth(app: AppHandle) -> bluetooth::ScannerStatus {
    let previous = app.state::<AppState>().scanner.lock().unwrap().take();
    drop(previous);
    start_bluetooth_scanner(&app);
    app.state::<AppState>().bluetooth.lock().unwrap().clone()
}

#[tauri::command]
fn connect_devices(state: State<'_, AppState>) -> Vec<DeviceRecord> {
    state.devices.lock().unwrap().list()
}

#[tauri::command]
fn rename_device(
    state: State<'_, AppState>,
    external_id: String,
    name: String,
) -> Result<(), String> {
    state.devices.lock().unwrap().rename(&external_id, &name)
}

#[tauri::command]
fn forget_device(state: State<'_, AppState>, external_id: String) -> Result<(), String> {
    state.devices.lock().unwrap().forget(&external_id)
}

#[tauri::command]
fn connect_scales(state: State<'_, AppState>) -> Vec<ScaleRecord> {
    state.scales.lock().unwrap().list()
}

#[tauri::command]
fn rename_scale(
    state: State<'_, AppState>,
    external_id: String,
    name: String,
) -> Result<(), String> {
    state.scales.lock().unwrap().rename(&external_id, &name)
}

#[tauri::command]
fn forget_scale(state: State<'_, AppState>, external_id: String) -> Result<(), String> {
    state.scales.lock().unwrap().forget(&external_id)
}

#[tauri::command]
async fn connect_taproom(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, ApiError> {
    let token = state.token().ok_or(ApiError::SignedOut)?;
    let result = state.api.taproom(&token).await;
    if result.as_ref().err() == Some(&ApiError::SignedOut) {
        handle_signed_out(&app, &state);
    }
    result
}

#[tauri::command]
async fn find_cameras(state: State<'_, AppState>) -> Result<Vec<onvif::FoundCamera>, String> {
    if state.token().is_none() {
        return Err("signedOut".into());
    }
    tauri::async_runtime::spawn_blocking(|| onvif::discover(None))
        .await
        .map_err(|_| "discoveryFailed".to_string())?
        .map_err(|_| "discoveryFailed".to_string())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
enum CameraChoice {
    Saved {
        id: String,
    },
    New {
        source: Source,
        username: String,
        password: String,
    },
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct OpenedCamera {
    id: String,
    /// Only used to make a key for the camera that does not reveal its address.
    identity: String,
    /// Such as H264. None when it is not known, and empty when the camera does not say.
    codec: Option<String>,
}

async fn start_camera(
    app: AppHandle,
    id: String,
    mut camera: Camera,
) -> Result<OpenedCamera, &'static str> {
    let binary = app
        .path()
        .resource_dir()
        .map_err(|_| "cameraBridgeFailed")?
        .join("binaries")
        .join("mediamtx.exe");
    let stream = cameras::open(&mut camera).await?;
    let opened = OpenedCamera {
        id: id.clone(),
        identity: camera.source.identity(),
        codec: stream.codec.clone(),
    };
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let token = state.token.lock().map_err(|_| "cameraBridgeFailed")?;
        if token.is_none() {
            return Err("signedOut");
        }
        state.camera_bridges.start(&binary, &id, camera, stream)
    })
    .await
    .map_err(|_| "cameraBridgeFailed")??;
    Ok(opened)
}

/// Finds the camera's video, checks the login and starts the local bridge to it.
#[tauri::command]
async fn open_camera(
    app: AppHandle,
    state: State<'_, AppState>,
    camera: CameraChoice,
) -> Result<OpenedCamera, String> {
    let owner = state.account_email()?;
    let (camera, saved_id) = match camera {
        CameraChoice::Saved { id } => (
            state
                .saved_cameras
                .lock()
                .unwrap()
                .camera(&id, owner.as_deref())?,
            Some(id),
        ),
        CameraChoice::New {
            source,
            username,
            password,
        } => (
            Camera {
                source,
                login: Login { username, password },
            },
            None,
        ),
    };
    let opened = start_camera(app, uuid::Uuid::new_v4().to_string(), camera).await?;
    if let (Some(saved_id), Some(camera)) = (saved_id, state.camera_bridges.camera(&opened.id)) {
        state
            .saved_cameras
            .lock()
            .unwrap()
            .update_source(&saved_id, &camera.source);
    }
    Ok(opened)
}

/// Opens a camera again under the same id after its connection was lost, also if its address has changed.
#[tauri::command]
async fn reopen_camera(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<OpenedCamera, String> {
    if state.token().is_none() {
        return Err("signedOut".into());
    }
    let camera = state
        .camera_bridges
        .camera(&id)
        .ok_or("cameraBridgeFailed")?;
    Ok(start_camera(app, id, camera).await?)
}

#[tauri::command]
fn saved_cameras(state: State<'_, AppState>) -> Result<Vec<SavedCameraInfo>, String> {
    let owner = state.account_email()?;
    Ok(state.saved_cameras.lock().unwrap().list(owner.as_deref()))
}

/// Saves a camera that is open, with its login in Windows Credential Manager.
#[tauri::command]
fn remember_camera(
    state: State<'_, AppState>,
    id: String,
    name: String,
) -> Result<SavedCameraInfo, String> {
    let owner = state.account_email()?;
    let camera = state.camera_bridges.camera(&id).ok_or("cameraNotSaved")?;
    let mut saved = state.saved_cameras.lock().unwrap();
    Ok(saved.remember(&camera, &name, owner.as_deref())?)
}

#[tauri::command]
fn set_camera_auto_share(
    state: State<'_, AppState>,
    id: String,
    auto_share: bool,
) -> Result<(), String> {
    let owner = state.account_email()?;
    let mut saved = state.saved_cameras.lock().unwrap();
    Ok(saved.set_auto_share(&id, owner.as_deref(), auto_share)?)
}

#[tauri::command]
fn forget_camera(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let owner = state.account_email()?;
    let mut saved = state.saved_cameras.lock().unwrap();
    Ok(saved.forget(&id, owner.as_deref())?)
}

#[tauri::command]
fn stop_camera_bridge(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.camera_bridges.stop(&id).map_err(str::to_owned)
}

#[tauri::command]
async fn camera_bridge_offer(
    state: State<'_, AppState>,
    id: String,
    offer: String,
) -> Result<String, String> {
    if state.token().is_none() {
        return Err("signedOut".into());
    }
    state
        .camera_bridges
        .offer(&id, &offer)
        .await
        .map_err(str::to_owned)
}

#[tauri::command]
fn wifi_receiver(state: State<'_, AppState>) -> WifiReceiverStatus {
    let mut status = state.wifi.lock().unwrap().clone();
    // The computer may have moved to another network since the receiver started.
    status.address = wifi::receiver_address().or(status.address);
    status
}

#[tauri::command]
async fn connect_session(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Option<SessionInfo>, ApiError> {
    let Some(token) = state.token() else {
        return Ok(None);
    };
    match state.api.account(&token).await {
        Ok(account) => {
            let _ = state.files.save_account(&account);
            Ok(Some(SessionInfo {
                account,
                offline: false,
            }))
        }
        Err(ApiError::SignedOut) => {
            handle_signed_out(&app, &state);
            Ok(None)
        }
        Err(error @ (ApiError::RequiresPro | ApiError::Restricted)) => {
            state.sign_out_locally();
            Err(error)
        }
        Err(error) => match state.files.load_account() {
            Some(account) => Ok(Some(SessionInfo {
                account,
                offline: true,
            })),
            None => Err(error),
        },
    }
}

#[tauri::command]
async fn connect_login(
    app: AppHandle,
    state: State<'_, AppState>,
    email: String,
    password: String,
) -> Result<SessionInfo, ApiError> {
    let sign_in = state.api.sign_in(email.trim(), &password).await?;
    if let Some(previous) = state.token() {
        let _ = state.api.sign_out(&previous).await;
    }
    state.sign_out_locally();
    if credentials::save_token(&sign_in.token).is_err() {
        let _ = state.api.sign_out(&sign_in.token).await;
        return Err(ApiError::CredentialStore);
    }
    *state.token.lock().unwrap() = Some(sign_in.token);
    state.devices.lock().unwrap().upload_all_next();
    state.scales.lock().unwrap().upload_all_next();
    let _ = state.files.save_account(&sign_in.account);
    tauri::async_runtime::spawn(async move {
        flush(&app).await;
    });
    Ok(SessionInfo {
        account: sign_in.account,
        offline: false,
    })
}

#[tauri::command]
async fn connect_logout(state: State<'_, AppState>) -> Result<(), ApiError> {
    if let Some(token) = state.token() {
        // Signing out still works offline; the server session then expires after 90 idle days.
        let _ = state.api.sign_out(&token).await;
    }
    state.sign_out_locally();
    Ok(())
}

#[tauri::command]
async fn connect_batches(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Vec<Batch>, ApiError> {
    let token = state.token().ok_or(ApiError::SignedOut)?;
    let result = state.api.batches(&token).await;
    if result.as_ref().err() == Some(&ApiError::SignedOut) {
        handle_signed_out(&app, &state);
    }
    result
}

#[tauri::command]
async fn rapt_settings(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, ApiError> {
    let token = state.token().ok_or(ApiError::SignedOut)?;
    let result = state.api.rapt_settings(&token).await;
    if result.as_ref().err() == Some(&ApiError::SignedOut) {
        handle_signed_out(&app, &state);
    }
    result
}

#[tauri::command]
async fn create_rapt_address(
    app: AppHandle,
    state: State<'_, AppState>,
    replace: bool,
) -> Result<serde_json::Value, ApiError> {
    let token = state.token().ok_or(ApiError::SignedOut)?;
    let result = state.api.create_rapt_address(&token, replace).await;
    if result.as_ref().err() == Some(&ApiError::SignedOut) {
        handle_signed_out(&app, &state);
    }
    result
}

#[tauri::command]
async fn delete_rapt_address(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, ApiError> {
    let token = state.token().ok_or(ApiError::SignedOut)?;
    let result = state.api.delete_rapt_address(&token).await;
    if result.as_ref().err() == Some(&ApiError::SignedOut) {
        handle_signed_out(&app, &state);
    }
    result
}

/// Which batch each device is connected to. It is chosen in Batchlogg.
#[tauri::command]
async fn device_links(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, ApiError> {
    let token = state.token().ok_or(ApiError::SignedOut)?;
    let result = state.api.device_links(&token).await;
    if result.as_ref().err() == Some(&ApiError::SignedOut) {
        handle_signed_out(&app, &state);
    }
    result
}

#[tauri::command]
async fn brewcam_start(
    state: State<'_, AppState>,
    camera_name: String,
    camera_key: String,
) -> Result<String, ApiError> {
    let camera_key = uuid::Uuid::parse_str(&camera_key).map_err(|_| ApiError::Server)?;
    let token = state.token().ok_or(ApiError::SignedOut)?;
    state
        .api
        .start_brewcam(&token, &camera_name, &camera_key.to_string())
        .await
}

#[tauri::command]
async fn brewcam_cameras(state: State<'_, AppState>) -> Result<serde_json::Value, ApiError> {
    let token = state.token().ok_or(ApiError::SignedOut)?;
    state.api.brewcam_cameras(&token).await
}

#[tauri::command]
async fn brewcam_offer(
    state: State<'_, AppState>,
    session_id: String,
) -> Result<serde_json::Value, ApiError> {
    let token = state.token().ok_or(ApiError::SignedOut)?;
    state.api.brewcam_offer(&token, &session_id).await
}

#[tauri::command]
async fn brewcam_answer(
    state: State<'_, AppState>,
    session_id: String,
    viewer_id: String,
    answer: serde_json::Value,
) -> Result<(), ApiError> {
    let token = state.token().ok_or(ApiError::SignedOut)?;
    state
        .api
        .answer_brewcam(&token, &session_id, &viewer_id, &answer)
        .await
}

#[tauri::command]
async fn brewcam_release_viewer(
    state: State<'_, AppState>,
    session_id: String,
    viewer_id: String,
) -> Result<(), ApiError> {
    let token = state.token().ok_or(ApiError::SignedOut)?;
    state
        .api
        .release_brewcam_viewer(&token, &session_id, &viewer_id)
        .await
}

#[tauri::command]
async fn brewcam_heartbeat(state: State<'_, AppState>, session_id: String) -> Result<(), ApiError> {
    let token = state.token().ok_or(ApiError::SignedOut)?;
    state.api.heartbeat_brewcam(&token, &session_id).await
}

#[tauri::command]
async fn brewcam_picture(
    state: State<'_, AppState>,
    session_id: String,
    picture: String,
) -> Result<u64, ApiError> {
    let token = state.token().ok_or(ApiError::SignedOut)?;
    state
        .api
        .send_brewcam_picture(&token, &session_id, &picture)
        .await
}

#[tauri::command]
async fn brewcam_ice_servers(state: State<'_, AppState>) -> Result<serde_json::Value, ApiError> {
    let token = state.token().ok_or(ApiError::SignedOut)?;
    state.api.brewcam_ice_servers(&token).await
}

#[tauri::command]
async fn brewcam_stop(state: State<'_, AppState>, session_id: String) -> Result<(), ApiError> {
    let token = state.token().ok_or(ApiError::SignedOut)?;
    state.api.stop_brewcam(&token, &session_id).await
}

#[tauri::command]
fn sync_status(state: State<'_, AppState>) -> SyncStatus {
    state.status()
}

#[tauri::command]
async fn flush_queue(app: AppHandle) -> Result<SyncStatus, ()> {
    Ok(flush(&app).await)
}

#[tauri::command]
fn desktop_settings(app: AppHandle, state: State<'_, AppState>) -> DesktopSettings {
    DesktopSettings {
        close_to_tray: state.settings.lock().unwrap().close_to_tray,
        start_with_windows: app.autolaunch().is_enabled().unwrap_or(false),
    }
}

#[tauri::command]
fn set_desktop_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    close_to_tray: bool,
    start_with_windows: bool,
) -> Result<(), String> {
    let settings = Settings { close_to_tray };
    state.files.save_settings(&settings)?;
    *state.settings.lock().unwrap() = settings;
    let autolaunch = app.autolaunch();
    // The installed app uses the same startup entry, so a development build must leave it alone.
    if cfg!(debug_assertions) {
        return if start_with_windows == autolaunch.is_enabled().unwrap_or(false) {
            Ok(())
        } else {
            Err("Start with Windows can only be changed in the installed app".to_string())
        };
    }
    let result = if start_with_windows {
        autolaunch.enable()
    } else {
        autolaunch.disable()
    };
    result.map_err(|error| format!("Could not change start with Windows: {error}"))
}

#[tauri::command]
fn set_tray_language(
    labels: State<'_, TrayLabels>,
    show: String,
    quit: String,
) -> Result<(), String> {
    let clean = |text: String| text.chars().take(60).collect::<String>();
    labels
        .show
        .set_text(clean(show))
        .map_err(|error| error.to_string())?;
    labels
        .quit
        .set_text(clean(quit))
        .map_err(|error| error.to_string())
}

fn create_tray(app: &AppHandle) -> tauri::Result<TrayLabels> {
    let show = MenuItem::with_id(app, "show", "Open Batchlogg Connect", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit Batchlogg Connect", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &quit])?;
    let mut tray = TrayIconBuilder::with_id("main")
        .tooltip("Batchlogg Connect")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => show_main_window(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main_window(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(TrayLabels { show, quit })
}

fn start_background_sync(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let mut skipped = 0;
        loop {
            tokio::time::sleep(SYNC_INTERVAL).await;
            let state = app.state::<AppState>();
            // Back off while Batchlogg is unreachable: wait one extra interval per failure, up to five minutes.
            let failures = state
                .failed_flushes
                .load(Ordering::SeqCst)
                .min(MAX_BACKOFF_TICKS);
            if skipped < failures {
                skipped += 1;
                continue;
            }

            skipped = 0;
            let has_work = state.token().is_some()
                && (!state.queue.lock().unwrap().is_empty()
                    || !state.scales.lock().unwrap().due().is_empty());
            if has_work {
                flush(&app).await;
            }
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main_window(app)
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec![MINIMIZED_ARG]),
        ))
        .on_permission_request(|webview, permission| match permission {
            PermissionKind::Camera if webview.label() == "main" => PermissionResponse::Allow,
            PermissionKind::Camera | PermissionKind::Microphone => PermissionResponse::Deny,
            _ => PermissionResponse::Default,
        })
        .setup(|app| {
            let files = AppFiles {
                dir: app.path().app_data_dir()?,
            };
            let queue = UploadQueue::load(files.queue_path()).map_err(std::io::Error::other)?;
            let devices =
                DeviceRegistry::load(files.devices_path()).map_err(std::io::Error::other)?;
            let mut scales =
                ScaleRegistry::load(files.scales_path()).map_err(std::io::Error::other)?;
            scales.upload_all_next();
            let token = credentials::load_token().unwrap_or_else(|error| {
                eprintln!("{error}");
                None
            });
            let settings = files.load_settings();
            let saved_cameras = SavedCameras::load(&files.cameras_path());
            app.manage(AppState {
                api: ApiClient::new(),
                files,
                token: Mutex::new(token),
                queue: Mutex::new(queue),
                devices: Mutex::new(devices),
                scales: Mutex::new(scales),
                wifi: Mutex::new(WifiReceiverStatus::default()),
                bluetooth: Mutex::new(bluetooth::ScannerStatus::default()),
                scanner: Mutex::new(None),
                camera_bridges: camera_bridge::CameraBridges::default(),
                saved_cameras: Mutex::new(saved_cameras),
                settings: Mutex::new(settings),
                sync: Mutex::new(SyncStatus {
                    online: true,
                    ..SyncStatus::default()
                }),
                flushing: AtomicBool::new(false),
                failed_flushes: AtomicU32::new(0),
            });
            let labels = create_tray(app.handle())?;
            app.manage(labels);
            app.manage(update::UpdateState::default());
            if std::env::args().any(|arg| arg == MINIMIZED_ARG) {
                if let Some(window) = app.get_webview_window("main") {
                    window.hide()?;
                }
            }
            start_background_sync(app.handle().clone());
            if let Err(error) = credentials::clear_rapt_credentials() {
                eprintln!("{error}");
            }
            start_wifi_receiver(app.handle());
            start_bluetooth_scanner(app.handle());
            update::start_update_checks(app.handle().clone());
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let close_to_tray = window
                    .state::<AppState>()
                    .settings
                    .lock()
                    .unwrap()
                    .close_to_tray;
                if close_to_tray {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            connect_session,
            connect_login,
            connect_logout,
            connect_batches,
            rapt_settings,
            create_rapt_address,
            delete_rapt_address,
            device_links,
            sync_status,
            flush_queue,
            desktop_settings,
            set_desktop_settings,
            set_tray_language,
            connect_devices,
            rename_device,
            forget_device,
            connect_scales,
            rename_scale,
            forget_scale,
            connect_taproom,
            find_cameras,
            saved_cameras,
            open_camera,
            reopen_camera,
            remember_camera,
            set_camera_auto_share,
            forget_camera,
            stop_camera_bridge,
            camera_bridge_offer,
            wifi_receiver,
            bluetooth_scanner,
            restart_bluetooth,
            brewcam_start,
            brewcam_cameras,
            brewcam_offer,
            brewcam_answer,
            brewcam_release_viewer,
            brewcam_heartbeat,
            brewcam_picture,
            brewcam_ice_servers,
            brewcam_stop,
            update::update_status,
            update::install_update,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Batchlogg Connect");
}
