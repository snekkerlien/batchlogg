use keyring::Entry;

#[cfg(debug_assertions)]
const SERVICE: &str = "com.batchlogg.connect-dev";
#[cfg(not(debug_assertions))]
const SERVICE: &str = "com.batchlogg.connect";
const ACCOUNT: &str = "connect-session";
const RAPT_ACCOUNT: &str = "rapt-cloud";

#[derive(Clone, serde::Serialize, serde::Deserialize)]
pub struct RaptCredentials {
    pub username: String,
    pub api_secret: String,
}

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

pub fn load_rapt_credentials() -> Result<Option<RaptCredentials>, String> {
    let entry = Entry::new(SERVICE, RAPT_ACCOUNT)
        .map_err(|error| format!("Windows Credential Manager is unavailable: {error}"))?;
    match entry.get_password() {
        Ok(value) => serde_json::from_str(&value)
            .map(Some)
            .map_err(|_| "The saved RAPT connection could not be read.".to_string()),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(error) => Err(format!("Could not read the saved RAPT connection: {error}")),
    }
}

pub fn save_rapt_credentials(username: &str, api_secret: &str) -> Result<(), String> {
    let entry = Entry::new(SERVICE, RAPT_ACCOUNT)
        .map_err(|error| format!("Windows Credential Manager is unavailable: {error}"))?;
    let value = serde_json::to_string(&RaptCredentials {
        username: username.to_string(),
        api_secret: api_secret.to_string(),
    })
    .map_err(|_| "Could not prepare the RAPT connection for secure storage.".to_string())?;
    entry
        .set_password(&value)
        .map_err(|error| format!("Could not save the RAPT connection: {error}"))
}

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
