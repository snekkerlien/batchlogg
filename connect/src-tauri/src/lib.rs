pub mod api;
pub mod bluetooth;
pub mod camera_bridge;
pub mod camera_stream;
pub mod cameras;
pub mod controllers;
pub mod credentials;
pub mod devices;
pub mod g30;
mod jump_list;
pub mod kegscale;
pub mod kegtron;
pub mod mqtt;
pub mod onvif;
pub mod queue;
pub mod scales;
pub mod settings;
pub mod tilt;
pub mod tray;
pub mod tuya;
pub mod update;
pub mod wifi;

use api::{Account, ApiClient, ApiError, Batch};
use camera_stream::Login;
use cameras::{Camera, SavedCameraInfo, SavedCameras, Source};
use controllers::{ControllerInfo, Controllers, NewController, Sensor};
use devices::{DeviceRecord, DeviceRegistry, DeviceReport};
use queue::{QueuedReading, UploadQueue};
use scales::{ScaleRecord, ScaleRegistry};
use serde::{Deserialize, Serialize};
use settings::{AppFiles, Settings};
use std::collections::HashSet;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::webview::{PermissionKind, PermissionResponse};
use tauri::{AppHandle, Emitter, Manager, RunEvent, State, WindowEvent};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};

const UPLOAD_BATCH_SIZE: usize = 100;
const SYNC_INTERVAL: Duration = Duration::from_secs(30);
const TRAY_INTERVAL: Duration = Duration::from_secs(3);
const CONNECTION_INTERVAL: Duration = Duration::from_secs(30);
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

struct AppState {
    api: ApiClient,
    files: AppFiles,
    token: Mutex<Option<String>>,
    queue: Mutex<UploadQueue>,
    devices: Mutex<DeviceRegistry>,
    scales: Mutex<ScaleRegistry>,
    controllers: Mutex<Controllers>,
    wifi: Mutex<WifiReceiverStatus>,
    bluetooth: Mutex<bluetooth::ScannerStatus>,
    scanner: Mutex<Option<bluetooth::Scanner>>,
    g30: Mutex<g30::G30Test>,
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
        *self.g30.lock().unwrap() = g30::G30Test::default();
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

/// Asks Batchlogg every time, so a role that was removed counts at once. Offline, the last answer counts.
async fn check_equipment_tests(state: &AppState) -> Result<(), String> {
    let token = state.token().ok_or("signedOut")?;
    let account = match state.api.account(&token).await {
        Ok(account) => Some(account),
        Err(ApiError::Offline) => state.files.load_account(),
        Err(_) => None,
    };
    match account {
        Some(account) if account.equipment_tests => Ok(()),
        _ => Err("g30NotAllowed".into()),
    }
}

#[tauri::command]
async fn g30_scan(state: State<'_, AppState>) -> Result<Vec<g30::FoundDevice>, String> {
    check_equipment_tests(&state).await?;
    tauri::async_runtime::spawn_blocking(g30::scan)
        .await
        .map_err(|_| "g30BluetoothOff".to_string())?
}

/// Connects to the G30 and writes what it sends to a new file in Downloads.
#[tauri::command]
async fn g30_listen(
    app: AppHandle,
    state: State<'_, AppState>,
    address: String,
    random_address: bool,
    name: String,
    stamp: String,
) -> Result<g30::TestStatus, String> {
    check_equipment_tests(&state).await?;
    if stamp.is_empty()
        || stamp.len() > 30
        || !stamp
            .chars()
            .all(|letter| letter.is_ascii_digit() || letter == '-' || letter == ' ')
    {
        return Err("g30FileFailed".into());
    }
    let folder = app
        .path()
        .download_dir()
        .map_err(|_| "g30FileFailed".to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        // Held until it is connected, so two connections can't be started at once.
        let mut test = state.g30.lock().unwrap();
        test.stop();
        let events = app.clone();
        let recorder = Arc::new(
            g30::Recorder::create(
                &folder,
                &stamp,
                Box::new(move |entry| {
                    let _ = events.emit("connect://g30", entry);
                }),
            )
            .map_err(|_| "g30FileFailed".to_string())?,
        );
        recorder.add(
            g30::EntryKind::Info,
            format!(
                "Batchlogg Connect {} with {}",
                env!("CARGO_PKG_VERSION"),
                g30::clean_note(&name).unwrap_or_default()
            ),
        )?;
        let listener = g30::listen(&address, random_address, recorder.clone())?;
        *test = g30::G30Test::started(listener, recorder.clone());
        Ok(recorder.status())
    })
    .await
    .map_err(|_| "g30ConnectFailed".to_string())?
}

#[tauri::command]
async fn g30_status(app: AppHandle) -> g30::TestStatus {
    // Waits while it connects, so it must not hold up the window.
    tauri::async_runtime::spawn_blocking(move || {
        let recorder = app.state::<AppState>().g30.lock().unwrap().recorder();
        recorder.map(|recorder| recorder.status())
    })
    .await
    .ok()
    .flatten()
    .unwrap_or_default()
}

/// Writes down what the person testing just did.
#[tauri::command]
fn g30_note(state: State<'_, AppState>, note: String) -> Result<(), String> {
    let recorder = state.g30.lock().unwrap().recorder();
    match (recorder, g30::clean_note(&note)) {
        (Some(recorder), Some(note)) => recorder.add(g30::EntryKind::Note, note),
        _ => Err("g30FileFailed".into()),
    }
}

#[tauri::command]
async fn g30_stop(app: AppHandle) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<AppState>().g30.lock().unwrap().stop();
    })
    .await
    .map_err(|_| "g30ConnectFailed".to_string())
}

#[tauri::command]
fn g30_show_file(state: State<'_, AppState>) -> Result<(), String> {
    let recorder = state.g30.lock().unwrap().recorder();
    let recorder = recorder.ok_or("g30FileFailed")?;
    tauri_plugin_opener::reveal_item_in_dir(recorder.path()).map_err(|_| "g30FileFailed".into())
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
fn temperature_controllers(state: State<'_, AppState>) -> Vec<ControllerInfo> {
    state.controllers.lock().unwrap().list()
}

/// Listens to a Brewblox server for a while and lists the temperatures it sends.
#[tauri::command]
async fn find_brewblox_sensors(
    state: State<'_, AppState>,
    address: String,
) -> Result<Vec<Sensor>, String> {
    if state.token().is_none() {
        return Err("signedOut".into());
    }
    tauri::async_runtime::spawn_blocking(move || controllers::find_sensors(&address))
        .await
        .map_err(|_| "controllerUnreachable".to_string())?
        .map_err(str::to_owned)
}

/// Checks that the controller answers before it is saved.
#[tauri::command]
async fn add_controller(
    app: AppHandle,
    state: State<'_, AppState>,
    controller: NewController,
) -> Result<Vec<ControllerInfo>, String> {
    if state.token().is_none() {
        return Err("signedOut".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let checked = controllers::check(controller)?;
        let state = app.state::<AppState>();
        let mut controllers = state.controllers.lock().unwrap();
        controllers.add(checked)?;
        Ok::<_, &'static str>(controllers.list())
    })
    .await
    .map_err(|_| "controllerUnreachable".to_string())?
    .map_err(str::to_owned)
}

/// Stops listening to a controller and removes it from the devices on this computer.
#[tauri::command]
fn forget_controller(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<Vec<ControllerInfo>, String> {
    let mut controllers = state.controllers.lock().unwrap();
    controllers.forget(&id)?;
    let list = controllers.list();
    drop(controllers);
    let mut devices = state.devices.lock().unwrap();
    devices.forget(&id)?;
    let _ = app.emit("connect://devices", devices.list());
    Ok(list)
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
) -> Result<serde_json::Value, ApiError> {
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
    signaled: bool,
) -> Result<serde_json::Value, ApiError> {
    let token = state.token().ok_or(ApiError::SignedOut)?;
    state.api.brewcam_offer(&token, &session_id, signaled).await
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
fn set_tray_language(tray: State<'_, tray::Tray>, labels: tray::Labels) {
    tray.set_labels(labels);
}

/// The names of the cameras that are being shared.
#[tauri::command]
fn set_tray_cameras(tray: State<'_, tray::Tray>, names: Vec<String>) {
    tray.set_cameras(names);
}

/// Keeps the connection and the devices in the tray menu and the taskbar menu up to date.
fn start_tray_updates(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let mut checked: Option<Instant> = None;
        let mut reachable = true;
        let mut taskbar = jump_list::JumpList::default();
        loop {
            tokio::time::sleep(TRAY_INTERVAL).await;
            let state = app.state::<AppState>();
            let signed_in = state.token().is_some();
            if signed_in && checked.is_none_or(|time| time.elapsed() >= CONNECTION_INTERVAL) {
                reachable = tauri::async_runtime::spawn_blocking(api::is_reachable)
                    .await
                    .unwrap_or(false);
                checked = Some(Instant::now());
            }
            let status = state.status();
            let connection = if !signed_in {
                tray::Connection::SignedOut
            } else if reachable && status.online {
                tray::Connection::Connected
            } else {
                tray::Connection::Offline(status.queued)
            };
            let devices = state.devices.lock().unwrap().list();
            let scales = state.scales.lock().unwrap().list();
            let tray = app.state::<tray::Tray>();
            let names = tray::active_names(&devices, &scales, &tray.cameras(), now_millis());
            if let Err(error) = tray.update(&app, connection, &names) {
                eprintln!("Could not update the tray menu: {error}");
            }
            let content = tray.jump_list(&app, connection, &names);
            if let Err(error) = taskbar.update(&app.config().identifier, content) {
                eprintln!("Could not update the taskbar menu: {error}");
            }
        }
    });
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
    let context = tauri::generate_context!();
    jump_list::set_app_id(&context.config().identifier);
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if args.iter().any(|arg| arg == jump_list::QUIT_ARG) {
                app.exit(0);
            } else {
                show_main_window(app);
            }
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
            // Chosen in an old taskbar menu when Connect is not running.
            if std::env::args().any(|arg| arg == jump_list::QUIT_ARG) {
                std::process::exit(0);
            }
            let files = AppFiles {
                dir: app.path().app_data_dir()?,
            };
            let queue = UploadQueue::load(files.queue_path()).map_err(std::io::Error::other)?;
            let devices =
                DeviceRegistry::load(files.devices_path()).map_err(std::io::Error::other)?;
            let mut scales =
                ScaleRegistry::load(files.scales_path()).map_err(std::io::Error::other)?;
            scales.upload_all_next();
            let report_app = app.handle().clone();
            let change_app = app.handle().clone();
            let controllers = Controllers::load(
                files.controllers_path(),
                Arc::new(move |report| handle_report(&report_app, report)),
                Arc::new(move |change| {
                    let _ = change_app.emit("connect://controllers", change);
                }),
            )
            .map_err(std::io::Error::other)?;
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
                controllers: Mutex::new(controllers),
                wifi: Mutex::new(WifiReceiverStatus::default()),
                bluetooth: Mutex::new(bluetooth::ScannerStatus::default()),
                scanner: Mutex::new(None),
                g30: Mutex::new(g30::G30Test::default()),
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
            let tray = tray::Tray::create(app.handle(), show_main_window, |app| app.exit(0))?;
            app.manage(tray);
            app.manage(update::UpdateState::default());
            if std::env::args().any(|arg| arg == MINIMIZED_ARG) {
                if let Some(window) = app.get_webview_window("main") {
                    window.hide()?;
                }
            }
            start_background_sync(app.handle().clone());
            start_tray_updates(app.handle().clone());
            if let Err(error) = credentials::clear_rapt_credentials() {
                eprintln!("{error}");
            }
            start_wifi_receiver(app.handle());
            start_bluetooth_scanner(app.handle());
            app.state::<AppState>().controllers.lock().unwrap().start();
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
            set_tray_cameras,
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
            temperature_controllers,
            find_brewblox_sensors,
            add_controller,
            forget_controller,
            bluetooth_scanner,
            restart_bluetooth,
            g30_scan,
            g30_listen,
            g30_status,
            g30_note,
            g30_stop,
            g30_show_file,
            brewcam_start,
            brewcam_cameras,
            brewcam_offer,
            brewcam_answer,
            brewcam_release_viewer,
            brewcam_picture,
            brewcam_ice_servers,
            brewcam_stop,
            update::update_status,
            update::install_update,
        ])
        .build(context)
        .expect("error while running Batchlogg Connect")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                jump_list::clear(&app.config().identifier);
            }
        });
}
