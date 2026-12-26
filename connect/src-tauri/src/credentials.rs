use keyring::Entry;

#[cfg(debug_assertions)]
const SERVICE: &str = "com.batchlogg.connect-dev";
#[cfg(not(debug_assertions))]
const SERVICE: &str = "com.batchlogg.connect";
const ACCOUNT: &str = "connect-session";
const RAPT_ACCOUNT: &str = "rapt-cloud";

fn entry() -> Result<Entry, String> {
    Entry::new(SERVICE, ACCOUNT)
        .map_err(|error| format!("Windows Credential Manager is unavailable: {error}"))
}

/// The Connect token is stored in Windows Credential Manager, never in the app data folder.
pub fn load_token() -> Result<Option<String>, String> {
    match entry()?.get_password() {
        Ok(token) => Ok(Some(token)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(error) => Err(format!("Could not read the saved sign-in: {error}")),
    }
}

pub fn save_token(token: &str) -> Result<(), String> {
    entry()?
        .set_password(token)
        .map_err(|error| format!("Could not save the sign-in: {error}"))
}

pub fn clear_token() -> Result<(), String> {
    match entry()?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(error) => Err(format!("Could not remove the saved sign-in: {error}")),
    }
}

/// Connect 0.1.3 and 0.1.4 saved a RAPT username and API secret. RAPT now sends readings straight to
/// Batchlogg, so any saved secret is removed.
pub fn clear_rapt_credentials() -> Result<(), String> {
    let entry = Entry::new(SERVICE, RAPT_ACCOUNT)
        .map_err(|error| format!("Windows Credential Manager is unavailable: {error}"))?;
    match entry.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(error) => Err(format!(
            "Could not remove the saved RAPT connection: {error}"
        )),
    }
}

fn controller_entry(id: &str) -> Result<Entry, String> {
    Entry::new(SERVICE, &format!("controller-{id}"))
        .map_err(|error| format!("Windows Credential Manager is unavailable: {error}"))
}

/// The local key of a temperature controller.
pub fn load_controller_key(id: &str) -> Result<String, String> {
    controller_entry(id)?
        .get_password()
        .map_err(|error| format!("Could not read the saved controller key: {error}"))
}

pub fn save_controller_key(id: &str, key: &str) -> Result<(), String> {
    controller_entry(id)?
        .set_password(key)
        .map_err(|error| format!("Could not save the controller key: {error}"))
}

pub fn clear_controller_key(id: &str) -> Result<(), String> {
    match controller_entry(id)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(error) => Err(format!(
            "Could not remove the saved controller key: {error}"
        )),
    }
}

fn camera_entry(id: &str) -> Result<Entry, String> {
    Entry::new(SERVICE, &format!("camera-{id}"))
        .map_err(|error| format!("Windows Credential Manager is unavailable: {error}"))
}

/// The username and password of a Wi-Fi camera that the user asked Connect to remember.
pub fn load_camera_login(id: &str) -> Result<(String, String), String> {
    let text = camera_entry(id)?
        .get_password()
        .map_err(|error| format!("Could not read the saved camera login: {error}"))?;
    serde_json::from_str(&text).map_err(|_| "The saved camera login is damaged".to_owned())
}

pub fn save_camera_login(id: &str, username: &str, password: &str) -> Result<(), String> {
    let text = serde_json::to_string(&(username, password)).map_err(|error| error.to_string())?;
    camera_entry(id)?
        .set_password(&text)
        .map_err(|error| format!("Could not save the camera login: {error}"))
}

pub fn clear_camera_login(id: &str) -> Result<(), String> {
    match camera_entry(id)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(error) => Err(format!("Could not remove the saved camera login: {error}")),
    }
}
