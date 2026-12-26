use crate::api::Account;
use crate::queue::write_atomically;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

const SETTINGS_FORMAT: &str = "batchlogg-connect-settings";
const ACCOUNT_FORMAT: &str = "batchlogg-connect-account";

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub close_to_tray: bool,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Stored<T> {
    format: String,
    version: u32,
    value: T,
}

fn read<T: for<'de> Deserialize<'de>>(path: &Path, format: &str) -> Option<T> {
    let text = fs::read_to_string(path).ok()?;
    let stored: Stored<T> = serde_json::from_str(&text).ok()?;
    (stored.format == format && stored.version == 1).then_some(stored.value)
}

fn write<T: Serialize>(path: &Path, format: &str, value: T) -> Result<(), String> {
    let stored = Stored {
        format: format.to_string(),
        version: 1,
        value,
    };
    write_atomically(
        path,
        &serde_json::to_string(&stored).map_err(|error| error.to_string())?,
    )
}

pub struct AppFiles {
    pub dir: PathBuf,
}

impl AppFiles {
    pub fn queue_path(&self) -> PathBuf {
        self.dir.join("upload-queue.json")
    }

    pub fn devices_path(&self) -> PathBuf {
        self.dir.join("devices.json")
    }

    pub fn scales_path(&self) -> PathBuf {
        self.dir.join("scales.json")
    }

    pub fn controllers_path(&self) -> PathBuf {
        self.dir.join("controllers.json")
    }

    pub fn cameras_path(&self) -> PathBuf {
        self.dir.join("cameras.json")
    }

    pub fn load_settings(&self) -> Settings {
        read(&self.dir.join("settings.json"), SETTINGS_FORMAT).unwrap_or_default()
    }

    pub fn save_settings(&self, settings: &Settings) -> Result<(), String> {
        write(&self.dir.join("settings.json"), SETTINGS_FORMAT, settings)
    }

    /// The last known account details let Connect open signed in while offline.
    pub fn load_account(&self) -> Option<Account> {
        read(&self.dir.join("account.json"), ACCOUNT_FORMAT)
    }

    pub fn save_account(&self, account: &Account) -> Result<(), String> {
        write(&self.dir.join("account.json"), ACCOUNT_FORMAT, account)
    }

    pub fn clear_account(&self) {
        let _ = fs::remove_file(self.dir.join("account.json"));
    }
}
