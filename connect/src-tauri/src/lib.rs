pub mod api;
pub mod bluetooth;
pub mod camera_bridge;
pub mod credentials;
pub mod devices;
pub mod kegscale;
pub mod onvif;
pub mod queue;
pub mod rapt;
pub mod scales;
pub mod settings;
pub mod tilt;
pub mod update;
pub mod wifi;

use api::{Account, ApiClient, ApiError, Batch, TaproomContainer};
use devices::{DeviceRecord, DeviceRegistry, DeviceReport};
use queue::{QueuedReading, UploadQueue};
use scales::{ScaleRecord, ScaleRegistry};
use serde::Serialize;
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
const RAPT_POLL_INTERVAL: Duration = Duration::from_secs(60);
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

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct RaptDashboard {
    controllers: Vec<rapt::TemperatureController>,
    assignments: Option<Vec<rapt::RaptAssignment>>,
    sync_error: Option<ApiError>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct RaptRefreshEvent {
    dashboard: Option<RaptDashboard>,
    error: Option<rapt::RaptError>,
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
    rapt: rapt::RaptApiClient,
    rapt_refresh: tokio::sync::Mutex<()>,
    files: AppFiles,
    token: Mutex<Option<String>>,
    queue: Mutex<UploadQueue>,
    devices: Mutex<DeviceRegistry>,
    scales: Mutex<ScaleRegistry>,
    wifi: Mutex<WifiReceiverStatus>,
    bluetooth: Mutex<bluetooth::ScannerStatus>,
    scanner: Mutex<Option<bluetooth::Scanner>>,
    camera_bridges: camera_bridge::CameraBridges,
    settings: Mutex<Settings>,
    sync: Mutex<SyncStatus>,
    flushing: AtomicBool,
    failed_flushes: AtomicU32,
}

impl AppState {
    fn token(&self) -> Option<String> {
        self.token.lock().unwrap().clone()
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
        self.rapt.clear_token();
        if let Err(error) = credentials::clear_rapt_credentials() {
            eprintln!("{error}");
        }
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

fn map_rapt_api_error(app: &AppHandle, state: &AppState, error: &ApiError) -> rapt::RaptError {
    match error {
        ApiError::SignedOut | ApiError::RequiresPro | ApiError::Restricted => {
            handle_signed_out(app, state);
            rapt::RaptError::SignedOut
        }
        ApiError::Offline => rapt::RaptError::Offline,
        ApiError::CredentialStore => rapt::RaptError::CredentialStore,
        ApiError::RaptControllerAssigned => rapt::RaptError::ControllerAssigned,
        ApiError::RaptBatchInactive => rapt::RaptError::BatchInactive,
        _ => rapt::RaptError::Server,
    }
}

async fn rapt_dashboard(
    app: &AppHandle,
    state: &AppState,
    token: &str,
    controllers: Vec<rapt::TemperatureController>,
) -> Result<RaptDashboard, rapt::RaptError> {
    if state.token().as_deref() != Some(token) {
        return Err(rapt::RaptError::SignedOut);
    }
    let result = state.api.rapt_assignments(token).await;
    if state.token().as_deref() != Some(token) {
        return Err(rapt::RaptError::SignedOut);
    }
    let assignments = match result {
        Ok(assignments) => assignments,
        Err(error) => {
            let rapt_error = map_rapt_api_error(app, state, &error);
            if rapt_error == rapt::RaptError::SignedOut {
                return Err(rapt_error);
            }
            return Ok(RaptDashboard {
                controllers,
                assignments: None,
                sync_error: Some(error),
            });
        }
    };

    let assigned_ids: HashSet<String> = assignments
        .iter()
        .map(|assignment| assignment.controller_id.to_lowercase())
        .collect();
    let assigned_controllers: Vec<rapt::TemperatureController> = controllers
        .iter()
        .filter(|controller| assigned_ids.contains(&controller.id.to_lowercase()))
        .cloned()
        .collect();
    let sync_error = if assigned_controllers.is_empty() {
        None
    } else {
        let result = state
            .api
            .upload_rapt_telemetry(token, &assigned_controllers)
            .await;
        if state.token().as_deref() != Some(token) {
            return Err(rapt::RaptError::SignedOut);
        }
        match result {
            Ok(_) => None,
            Err(error) => {
                let rapt_error = map_rapt_api_error(app, state, &error);
                if rapt_error == rapt::RaptError::SignedOut {
                    return Err(rapt_error);
                }
                Some(error)
            }
        }
    };

    if state.token().as_deref() != Some(token) {
        return Err(rapt::RaptError::SignedOut);
    }
    Ok(RaptDashboard {
        controllers,
        assignments: Some(assignments),
        sync_error,
    })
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
                let rejection = result
                    .rejected
                    .iter()
                    .find(|rejected| {
                        rejected
                            .container_id
                            .eq_ignore_ascii_case(&upload.container_id)
                    })
                    .map(|rejected| rejected.reason.as_str());
                let accepted = result
                    .accepted
                    .iter()
                    .any(|id| id.eq_ignore_ascii_case(&upload.container_id));
                if accepted || rejection.is_some() {
                    if let Err(error) = scales.finish(upload, rejection) {
                        eprintln!("{error}");
                    }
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

/// Stores a report from a Wi-Fi or Bluetooth hydrometer and queues it for upload when the device
/// is assigned to a batch. Readings are only queued while an account is signed in.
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
fn assign_device(
    state: State<'_, AppState>,
    external_id: String,
    batch_id: Option<String>,
) -> Result<(), String> {
    state.devices.lock().unwrap().assign(&external_id, batch_id)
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
fn assign_scale(
    app: AppHandle,
    state: State<'_, AppState>,
    external_id: String,
    container_id: Option<String>,
) -> Result<(), String> {
    state
        .scales
        .lock()
        .unwrap()
        .assign(&external_id, container_id)?;
    if state.token().is_some() {
        spawn_flush(&app);
    }
    Ok(())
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
) -> Result<Vec<TaproomContainer>, ApiError> {
    let token = state.token().ok_or(ApiError::SignedOut)?;
    let result = state.api.taproom(&token).await;
    if result.as_ref().err() == Some(&ApiError::SignedOut) {
        handle_signed_out(&app, &state);
    }
    result
}

#[tauri::command]
async fn discover_onvif_cameras(state: State<'_, AppState>) -> Result<Vec<String>, String> {
    if state.token().is_none() {
        return Err("signedOut".into());
    }
    tauri::async_runtime::spawn_blocking(onvif::discover)
        .await
        .map_err(|_| "discoveryFailed".to_string())?
        .map_err(|_| "discoveryFailed".to_string())
}

#[tauri::command]
async fn start_camera_bridge(
    app: AppHandle,
    address: String,
    username: String,
    password: String,
) -> Result<camera_bridge::BridgeAccess, String> {
    let binary = app
        .path()
        .resource_dir()
        .map_err(|_| "cameraBridgeFailed")?
        .join("binaries")
        .join("mediamtx.exe");
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let token = state.token.lock().map_err(|_| "cameraBridgeFailed")?;
        if token.is_none() {
            return Err("signedOut");
        }
        state
            .camera_bridges
            .start(&binary, &address, &username, &password)
    })
    .await
    .map_err(|_| "cameraBridgeFailed".to_string())?
    .map_err(str::to_owned)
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
async fn connect_rapt(
    app: AppHandle,
    state: State<'_, AppState>,
    username: String,
    api_secret: String,
) -> Result<RaptDashboard, rapt::RaptError> {
    let _guard = state.rapt_refresh.lock().await;
    let token = state.token().ok_or(rapt::RaptError::SignedOut)?;
    let credentials = credentials::RaptCredentials {
        username: username.trim().to_string(),
        api_secret: api_secret.trim().to_string(),
    };
    if credentials.username.is_empty() || credentials.api_secret.is_empty() {
        return Err(rapt::RaptError::InvalidCredentials);
    }

    state.rapt.clear_token();
    let controllers = state.rapt.temperature_controllers(&credentials).await?;
    if state.token().as_deref() != Some(token.as_str()) {
        state.rapt.clear_token();
        return Err(rapt::RaptError::SignedOut);
    }
    if credentials::save_rapt_credentials(&credentials.username, &credentials.api_secret).is_err() {
        state.rapt.clear_token();
        return Err(rapt::RaptError::CredentialStore);
    }
    rapt_dashboard(&app, &state, &token, controllers).await
}

#[tauri::command]
async fn connect_rapt_controllers(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<RaptDashboard, rapt::RaptError> {
    let _guard = state.rapt_refresh.lock().await;
    refresh_rapt(&app, &state).await
}

async fn refresh_rapt(app: &AppHandle, state: &AppState) -> Result<RaptDashboard, rapt::RaptError> {
    let token = state.token().ok_or(rapt::RaptError::SignedOut)?;
    let credentials = credentials::load_rapt_credentials()
        .map_err(|_| rapt::RaptError::CredentialStore)?
        .ok_or(rapt::RaptError::NotConnected)?;
    let controllers = state.rapt.temperature_controllers(&credentials).await?;
    rapt_dashboard(app, state, &token, controllers).await
}

#[tauri::command]
async fn assign_rapt_controller(
    app: AppHandle,
    state: State<'_, AppState>,
    controller: rapt::TemperatureController,
    batch_id: Option<String>,
) -> Result<(), rapt::RaptError> {
    let _guard = state.rapt_refresh.lock().await;
    if uuid::Uuid::parse_str(&controller.id).is_err() {
        return Err(rapt::RaptError::ControllerNotFound);
    }
    let token = state.token().ok_or(rapt::RaptError::SignedOut)?;
    if let Err(error) = state
        .api
        .assign_rapt_controller(&token, &controller, batch_id.as_deref())
        .await
    {
        return Err(map_rapt_api_error(&app, &state, &error));
    }
    Ok(())
}

#[tauri::command]
fn rapt_connection_status(state: State<'_, AppState>) -> Result<bool, rapt::RaptError> {
    if state.token().is_none() {
        return Err(rapt::RaptError::SignedOut);
    }
    credentials::load_rapt_credentials()
        .map(|credentials| credentials.is_some())
        .map_err(|_| rapt::RaptError::CredentialStore)
}

#[tauri::command]
async fn disconnect_rapt(state: State<'_, AppState>) -> Result<(), rapt::RaptError> {
    let _guard = state.rapt_refresh.lock().await;
    if state.token().is_none() {
        return Err(rapt::RaptError::SignedOut);
    }
    credentials::clear_rapt_credentials().map_err(|_| rapt::RaptError::CredentialStore)?;
    state.rapt.clear_token();
    Ok(())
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
async fn brewcam_start(
    state: State<'_, AppState>,
    batch_id: String,
    camera_name: String,
    camera_key: String,
) -> Result<String, ApiError> {
    let camera_key = uuid::Uuid::parse_str(&camera_key).map_err(|_| ApiError::Server)?;
    let token = state.token().ok_or(ApiError::SignedOut)?;
    state
        .api
        .start_brewcam(&token, &batch_id, &camera_name, &camera_key.to_string())
        .await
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
    answer: serde_json::Value,
) -> Result<(), ApiError> {
    let token = state.token().ok_or(ApiError::SignedOut)?;
    state.api.answer_brewcam(&token, &session_id, &answer).await
}

#[tauri::command]
async fn brewcam_heartbeat(state: State<'_, AppState>, session_id: String) -> Result<(), ApiError> {
    let token = state.token().ok_or(ApiError::SignedOut)?;
    state.api.heartbeat_brewcam(&token, &session_id).await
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

fn rapt_poll_delay(failures: u32) -> Duration {
    RAPT_POLL_INTERVAL * (1 << failures.min(4))
}

#[cfg(test)]
mod rapt_poll_tests {
    use super::*;

    #[test]
    fn polling_is_once_per_minute_and_backs_off_after_failures() {
        assert_eq!(rapt_poll_delay(0), Duration::from_secs(60));
        assert_eq!(rapt_poll_delay(1), Duration::from_secs(120));
        assert_eq!(rapt_poll_delay(10), Duration::from_secs(960));
    }
}

fn start_rapt_polling(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let mut failures = 0;
        loop {
            tokio::time::sleep(rapt_poll_delay(failures)).await;
            let state = app.state::<AppState>();
            if state.token().is_none() {
                failures = 0;
                continue;
            }
            let Ok(_guard) = state.rapt_refresh.try_lock() else {
                continue;
            };
            let result = refresh_rapt(&app, &state).await;
            match result {
                Ok(dashboard) => {
                    failures = if dashboard.sync_error.is_some() {
                        failures.saturating_add(1)
                    } else {
                        0
                    };
                    let _ = app.emit(
                        "connect://rapt-refresh",
                        RaptRefreshEvent {
                            dashboard: Some(dashboard),
                            error: None,
                        },
                    );
                }
                Err(rapt::RaptError::NotConnected | rapt::RaptError::SignedOut) => {
                    failures = 0;
                }
                Err(error) => {
                    failures = failures.saturating_add(1);
                    let _ = app.emit(
                        "connect://rapt-refresh",
                        RaptRefreshEvent {
                            dashboard: None,
                            error: Some(error),
                        },
                    );
                }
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
            let scales = ScaleRegistry::load(files.scales_path()).map_err(std::io::Error::other)?;
            let token = credentials::load_token().unwrap_or_else(|error| {
                eprintln!("{error}");
                None
            });
            let settings = files.load_settings();
            app.manage(AppState {
                api: ApiClient::new(),
                rapt: rapt::RaptApiClient::default(),
                rapt_refresh: tokio::sync::Mutex::new(()),
                files,
                token: Mutex::new(token),
                queue: Mutex::new(queue),
                devices: Mutex::new(devices),
                scales: Mutex::new(scales),
                wifi: Mutex::new(WifiReceiverStatus::default()),
                bluetooth: Mutex::new(bluetooth::ScannerStatus::default()),
                scanner: Mutex::new(None),
                camera_bridges: camera_bridge::CameraBridges::default(),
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
            start_rapt_polling(app.handle().clone());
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
            sync_status,
            flush_queue,
            desktop_settings,
            set_desktop_settings,
            set_tray_language,
            connect_devices,
            assign_device,
            rename_device,
            forget_device,
            connect_scales,
            assign_scale,
            rename_scale,
            forget_scale,
            connect_taproom,
            discover_onvif_cameras,
            start_camera_bridge,
            stop_camera_bridge,
            camera_bridge_offer,
            connect_rapt,
            connect_rapt_controllers,
            assign_rapt_controller,
            rapt_connection_status,
            disconnect_rapt,
            wifi_receiver,
            bluetooth_scanner,
            restart_bluetooth,
            brewcam_start,
            brewcam_offer,
            brewcam_answer,
            brewcam_heartbeat,
            brewcam_ice_servers,
            brewcam_stop,
            update::update_status,
            update::install_update,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Batchlogg Connect");
}
