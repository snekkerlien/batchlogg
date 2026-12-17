use serde::Serialize;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_updater::{Update, UpdaterExt};

const FIRST_CHECK_DELAY: Duration = Duration::from_secs(60);
const CHECK_INTERVAL: Duration = Duration::from_secs(6 * 60 * 60);

#[derive(Default)]
pub struct UpdateState {
    pending: Mutex<Option<Update>>,
    installing: AtomicBool,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    version: String,
}

async fn check(app: &AppHandle) -> Result<(), tauri_plugin_updater::Error> {
    let Some(update) = app.updater()?.check().await? else {
        return Ok(());
    };
    let info = UpdateInfo {
        version: update.version.clone(),
    };
    *app.state::<UpdateState>().pending.lock().unwrap() = Some(update);
    let _ = app.emit("connect://update", info);
    Ok(())
}

/// Checks the signed Connect update feed shortly after start and then every six hours.
pub fn start_update_checks(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(FIRST_CHECK_DELAY).await;
        loop {
            if !app.state::<UpdateState>().installing.load(Ordering::SeqCst)
                && let Err(error) = check(&app).await
            {
                eprintln!("Could not check for a Batchlogg Connect update: {error}");
            }
            tokio::time::sleep(CHECK_INTERVAL).await;
        }
    });
}

#[tauri::command]
pub fn update_status(state: State<'_, UpdateState>) -> Option<UpdateInfo> {
    state
        .pending
        .lock()
        .unwrap()
        .as_ref()
        .map(|update| UpdateInfo {
            version: update.version.clone(),
        })
}

/// Downloads, verifies and runs the signed installer, which closes Connect and starts the new version.
#[tauri::command]
pub async fn install_update(app: AppHandle, state: State<'_, UpdateState>) -> Result<(), String> {
    let Some(update) = state.pending.lock().unwrap().clone() else {
        return Err("No update is available".to_string());
    };
    if state.installing.swap(true, Ordering::SeqCst) {
        return Err("The update is already being installed".to_string());
    }
    let result = update.download_and_install(|_, _| {}, || {}).await;
    if let Err(error) = result {
        state.installing.store(false, Ordering::SeqCst);
        eprintln!("Could not install the Batchlogg Connect update: {error}");
        return Err(error.to_string());
    }
    app.restart();
}
