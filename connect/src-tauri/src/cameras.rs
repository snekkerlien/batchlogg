use crate::camera_stream::{self, Login};
use crate::queue::write_atomically;
use crate::{credentials, onvif};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

const FORMAT: &str = "batchlogg-connect-cameras";
const MAX_SAVED: usize = 50;

/// How to reach a Wi-Fi camera. Found cameras are asked for their video address each time, so they still
/// work when the network gives them a new address. Others are opened at the address that was typed in.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum Source {
    Found { id: String, service: String },
    Address { address: String },
}

impl Source {
    /// Stays the same when the camera gets another address, so Batchlogg can remember its batch.
    pub fn identity(&self) -> String {
        match self {
            Self::Found { id, .. } => format!("onvif:{id}"),
            Self::Address { address } => address.trim().to_owned(),
        }
    }
}

#[derive(Clone)]
pub struct Camera {
    pub source: Source,
    pub login: Login,
}

pub struct Stream {
    /// Includes the login, so it is only for the local bridge.
    pub address: String,
    pub codec: Option<String>,
}

/// Finds the camera's video and checks the login.
pub async fn open(camera: &mut Camera) -> Result<Stream, &'static str> {
    let url = match &mut camera.source {
        Source::Address { address } => camera_stream::parse_address(address)?,
        Source::Found { id, service } => {
            // Another camera can have taken over the last known address.
            let wanted = id.clone();
            let found =
                tauri::async_runtime::spawn_blocking(move || onvif::discover(Some(&wanted)))
                    .await
                    .ok()
                    .and_then(Result::ok)
                    .and_then(|cameras| cameras.into_iter().find(|camera| camera.id == *id));
            if let Some(found) = found {
                *service = found.service;
            }
            onvif::stream_address(service, &camera.login).await?
        }
    };
    let login = camera.login.clone();
    let address = camera_stream::with_login(url.clone(), &login)?;
    let codec = tauri::async_runtime::spawn_blocking(move || camera_stream::probe(&url, &login))
        .await
        .map_err(|_| "cameraBridgeFailed")??;
    Ok(Stream { address, codec })
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SavedCamera {
    id: String,
    // The Batchlogg account that saved it. Others who sign in on this PC do not see it.
    owner: Option<String>,
    name: String,
    source: Source,
    auto_share: bool,
}

/// What the dashboard shows. The login never leaves this process.
#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedCameraInfo {
    pub id: String,
    pub name: String,
    pub auto_share: bool,
}

impl From<&SavedCamera> for SavedCameraInfo {
    fn from(camera: &SavedCamera) -> Self {
        Self {
            id: camera.id.clone(),
            name: camera.name.clone(),
            auto_share: camera.auto_share,
        }
    }
}

#[derive(Serialize, Deserialize)]
struct Stored {
    format: String,
    version: u32,
    cameras: Vec<SavedCamera>,
}

/// The cameras to remember. Their logins are in Windows Credential Manager, never in this file.
pub struct SavedCameras {
    path: PathBuf,
    cameras: Vec<SavedCamera>,
}

impl SavedCameras {
    pub fn load(path: &Path) -> Self {
        let cameras = fs::read_to_string(path)
            .ok()
            .and_then(|text| serde_json::from_str::<Stored>(&text).ok())
            .filter(|stored| stored.format == FORMAT && stored.version == 1)
            .map(|stored| stored.cameras)
            .unwrap_or_default();
        Self {
            path: path.to_owned(),
            cameras,
        }
    }

    fn save(&mut self, cameras: Vec<SavedCamera>) -> Result<(), &'static str> {
        let stored = Stored {
            format: FORMAT.into(),
            version: 1,
            cameras,
        };
        let text = serde_json::to_string(&stored).map_err(|_| "cameraNotSaved")?;
        write_atomically(&self.path, &text).map_err(|_| "cameraNotSaved")?;
        self.cameras = stored.cameras;
        Ok(())
    }

    pub fn list(&self, owner: Option<&str>) -> Vec<SavedCameraInfo> {
        self.cameras
            .iter()
            .filter(|camera| camera.owner.as_deref() == owner)
            .map(SavedCameraInfo::from)
            .collect()
    }

    fn find(&self, id: &str, owner: Option<&str>) -> Result<&SavedCamera, &'static str> {
        self.cameras
            .iter()
            .find(|camera| camera.id == id && camera.owner.as_deref() == owner)
            .ok_or("cameraNotSaved")
    }

    pub fn camera(&self, id: &str, owner: Option<&str>) -> Result<Camera, &'static str> {
        let saved = self.find(id, owner)?;
        let (username, password) =
            credentials::load_camera_login(id).map_err(|_| "cameraNotSaved")?;
        Ok(Camera {
            source: saved.source.clone(),
            login: Login { username, password },
        })
    }

    /// Saving the same camera again replaces its login.
    fn put(
        &mut self,
        source: &Source,
        name: &str,
        owner: Option<&str>,
    ) -> Result<SavedCameraInfo, &'static str> {
        let name: String = name
            .trim()
            .chars()
            .filter(|c| !c.is_control())
            .take(60)
            .collect();
        let mut cameras = self.cameras.clone();
        let identity = source.identity();
        let index = cameras.iter().position(|camera| {
            camera.owner.as_deref() == owner && camera.source.identity() == identity
        });
        let index = match index {
            Some(index) => {
                cameras[index].source = source.clone();
                index
            }
            None if cameras.len() >= MAX_SAVED => return Err("cameraNotSaved"),
            None => {
                cameras.push(SavedCamera {
                    id: uuid::Uuid::new_v4().to_string(),
                    owner: owner.map(str::to_owned),
                    name,
                    source: source.clone(),
                    auto_share: false,
                });
                cameras.len() - 1
            }
        };
        let info = SavedCameraInfo::from(&cameras[index]);
        self.save(cameras)?;
        Ok(info)
    }

    pub fn remember(
        &mut self,
        camera: &Camera,
        name: &str,
        owner: Option<&str>,
    ) -> Result<SavedCameraInfo, &'static str> {
        let info = self.put(&camera.source, name, owner)?;
        let Login { username, password } = &camera.login;
        if let Err(error) = credentials::save_camera_login(&info.id, username, password) {
            eprintln!("{error}");
            let _ = self.forget(&info.id, owner);
            return Err("cameraNotSaved");
        }
        Ok(info)
    }

    /// The last known address makes the camera quicker to open next time.
    pub fn update_source(&mut self, id: &str, source: &Source) {
        let mut cameras = self.cameras.clone();
        let Some(camera) = cameras.iter_mut().find(|camera| camera.id == id) else {
            return;
        };
        if camera.source != *source {
            camera.source = source.clone();
            let _ = self.save(cameras);
        }
    }

    pub fn set_auto_share(
        &mut self,
        id: &str,
        owner: Option<&str>,
        auto_share: bool,
    ) -> Result<(), &'static str> {
        self.find(id, owner)?;
        let mut cameras = self.cameras.clone();
        for camera in cameras.iter_mut().filter(|camera| camera.id == id) {
            camera.auto_share = auto_share;
        }
        self.save(cameras)
    }

    pub fn forget(&mut self, id: &str, owner: Option<&str>) -> Result<(), &'static str> {
        self.find(id, owner)?;
        credentials::clear_camera_login(id).map_err(|_| "cameraNotSaved")?;
        let mut cameras = self.cameras.clone();
        cameras.retain(|camera| camera.id != id);
        self.save(cameras)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn found(service: &str) -> Source {
        Source::Found {
            id: "urn:uuid:1".into(),
            service: service.into(),
        }
    }

    #[test]
    fn a_camera_keeps_its_identity_when_its_address_changes() {
        assert_eq!(
            found("http://192.168.1.5/onvif").identity(),
            found("http://192.168.1.9/onvif").identity()
        );
        // Cameras added with an address before keep the same batch.
        let address = Source::Address {
            address: " rtsp://192.168.1.5/live ".into(),
        };
        assert_eq!(address.identity(), "rtsp://192.168.1.5/live");
    }

    #[test]
    fn saved_cameras_belong_to_an_account_and_are_not_repeated() {
        let dir = std::env::temp_dir().join(format!("connect-cameras-{}", uuid::Uuid::new_v4()));
        let path = dir.join("cameras.json");
        let mut saved = SavedCameras::load(&path);
        let first = saved
            .put(&found("http://192.168.1.5/onvif"), " Fridge\n", Some("a"))
            .unwrap();
        assert_eq!(first.name, "Fridge");
        saved.set_auto_share(&first.id, Some("a"), true).unwrap();
        let again = saved
            .put(&found("http://192.168.1.9/onvif"), "Cellar", Some("a"))
            .unwrap();
        assert_eq!(
            (again.id.as_str(), again.auto_share),
            (first.id.as_str(), true)
        );
        let other = saved
            .put(&found("http://192.168.1.9/onvif"), "Mine", Some("b"))
            .unwrap();
        assert_ne!(other.id, first.id);
        assert!(saved.set_auto_share(&first.id, Some("b"), false).is_err());
        saved.update_source(&first.id, &found("http://192.168.1.20/onvif"));

        let loaded = SavedCameras::load(&path);
        assert_eq!(loaded.list(Some("a")), vec![again]);
        assert_eq!(loaded.list(None), Vec::new());
        assert_eq!(
            loaded.find(&first.id, Some("a")).unwrap().source,
            found("http://192.168.1.20/onvif")
        );
        fs::remove_dir_all(dir).unwrap();
    }
}
