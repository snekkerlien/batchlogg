use crate::cameras::{Camera, Stream};
use std::collections::HashMap;
use std::net::{IpAddr, Ipv4Addr, SocketAddr, TcpListener, TcpStream};
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use uuid::Uuid;

const MAX_BRIDGES: usize = 4;

struct Bridge {
    child: Child,
    port: u16,
    username: String,
    password: String,
    #[cfg(windows)]
    job: Option<std::os::windows::io::OwnedHandle>,
}

impl Drop for Bridge {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

#[derive(Default)]
pub struct CameraBridges {
    bridges: Mutex<HashMap<String, Bridge>>,
    // Kept until the camera is stopped, so it can be opened again after the connection is lost.
    cameras: Mutex<HashMap<String, Camera>>,
}

#[cfg(windows)]
fn attach_job(child: &Child) -> Result<std::os::windows::io::OwnedHandle, &'static str> {
    use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
        JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JobObjectExtendedLimitInformation,
        SetInformationJobObject,
    };

    // The job handle is not inherited, so Windows closes it if Connect crashes.
    let raw = unsafe { CreateJobObjectW(None, windows::core::PCWSTR::null()) }
        .map_err(|_| "cameraBridgeFailed")?;
    let job = unsafe { OwnedHandle::from_raw_handle(raw.0) };
    let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
    limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
    unsafe {
        SetInformationJobObject(
            HANDLE(job.as_raw_handle()),
            JobObjectExtendedLimitInformation,
            &limits as *const _ as *const _,
            std::mem::size_of_val(&limits) as u32,
        )
        .map_err(|_| "cameraBridgeFailed")?;
        AssignProcessToJobObject(HANDLE(job.as_raw_handle()), HANDLE(child.as_raw_handle()))
            .map_err(|_| "cameraBridgeFailed")?;
    }
    Ok(job)
}

impl CameraBridges {
    pub fn camera(&self, id: &str) -> Option<Camera> {
        self.cameras.lock().ok()?.get(id).cloned()
    }

    /// Opens a camera under a new id, or again under the id it already has.
    pub fn start(
        &self,
        binary: &Path,
        id: &str,
        camera: Camera,
        stream: Stream,
    ) -> Result<(), &'static str> {
        let mut bridges = self.bridges.lock().map_err(|_| "cameraBridgeFailed")?;
        bridges.remove(id);
        if bridges.len() >= MAX_BRIDGES {
            return Err("cameraBridgeLimit");
        }
        let listener =
            TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).map_err(|_| "cameraBridgeFailed")?;
        let port = listener
            .local_addr()
            .map_err(|_| "cameraBridgeFailed")?
            .port();
        drop(listener);
        let user = Uuid::new_v4().simple().to_string();
        let secret = Uuid::new_v4().simple().to_string();
        let mut command = Command::new(binary);
        command.current_dir(binary.parent().ok_or("cameraBridgeFailed")?);
        command.arg(
            binary
                .parent()
                .and_then(Path::parent)
                .ok_or("cameraBridgeFailed")?
                .join("media-bridge.yml"),
        );
        for (key, _) in std::env::vars_os() {
            if key
                .to_string_lossy()
                .to_ascii_uppercase()
                .starts_with("MTX_")
            {
                command.env_remove(key);
            }
        }
        command
            .env("MTX_RTSP", "no")
            .env("MTX_RTMP", "no")
            .env("MTX_HLS", "no")
            .env("MTX_SRT", "no")
            .env("MTX_MOQ", "no")
            .env("MTX_WEBRTC", "yes")
            .env("MTX_WEBRTCADDRESS", format!("127.0.0.1:{port}"))
            .env("MTX_WEBRTCLOCALUDPADDRESS", "127.0.0.1:0")
            .env("MTX_WEBRTCIPSFROMINTERFACES", "no")
            .env("MTX_WEBRTCADDITIONALHOSTS", "127.0.0.1")
            .env("MTX_WEBRTCALLOWORIGINS", "http://tauri.localhost")
            .env("MTX_PATHS_CAMERA_SOURCE", stream.address)
            // Video over UDP often loses pieces on Wi-Fi, and Windows Firewall can block it.
            .env("MTX_PATHS_CAMERA_RTSPTRANSPORT", "tcp")
            .env("MTX_PATHS_CAMERA_SOURCEONDEMAND", "yes")
            .env("MTX_AUTHINTERNALUSERS_0_USER", &user)
            .env("MTX_AUTHINTERNALUSERS_0_PASS", &secret)
            .env("MTX_AUTHINTERNALUSERS_0_IPS", "127.0.0.1")
            .env("MTX_AUTHINTERNALUSERS_0_PERMISSIONS_0_ACTION", "read")
            .env("MTX_AUTHINTERNALUSERS_0_PERMISSIONS_0_PATH", "camera")
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x0800_0000);
        }
        let mut bridge = Bridge {
            child: command.spawn().map_err(|_| "cameraBridgeFailed")?,
            port,
            username: user,
            password: secret,
            #[cfg(windows)]
            job: None,
        };
        #[cfg(windows)]
        {
            bridge.job = Some(attach_job(&bridge.child)?);
        }
        let deadline = Instant::now() + Duration::from_secs(3);
        let address = SocketAddr::new(IpAddr::V4(Ipv4Addr::LOCALHOST), port);
        loop {
            if bridge
                .child
                .try_wait()
                .map_err(|_| "cameraBridgeFailed")?
                .is_some()
            {
                return Err("cameraBridgeFailed");
            }
            if TcpStream::connect_timeout(&address, Duration::from_millis(100)).is_ok() {
                break;
            }
            if Instant::now() >= deadline {
                return Err("cameraBridgeFailed");
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        bridges.insert(id.to_owned(), bridge);
        self.cameras
            .lock()
            .map_err(|_| "cameraBridgeFailed")?
            .insert(id.to_owned(), camera);
        Ok(())
    }

    pub async fn offer(&self, id: &str, offer: &str) -> Result<String, &'static str> {
        if offer.is_empty() || offer.len() > 256 * 1024 {
            return Err("cameraBridgeFailed");
        }
        let (port, username, password) = {
            let bridges = self.bridges.lock().map_err(|_| "cameraBridgeFailed")?;
            let bridge = bridges.get(id).ok_or("cameraBridgeFailed")?;
            (
                bridge.port,
                bridge.username.clone(),
                bridge.password.clone(),
            )
        };
        let client = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(20))
            .build()
            .map_err(|_| "cameraBridgeFailed")?;
        let mut response = client
            .post(format!("http://127.0.0.1:{port}/camera/whep"))
            .basic_auth(username, Some(password))
            .header(reqwest::header::CONTENT_TYPE, "application/sdp")
            .body(offer.to_owned())
            .send()
            .await
            .map_err(|_| "cameraBridgeFailed")?;
        if !response.status().is_success()
            || response
                .content_length()
                .is_some_and(|size| size > 256 * 1024)
        {
            return Err("cameraBridgeFailed");
        }
        let mut answer = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(|_| "cameraBridgeFailed")? {
            if answer.len() + chunk.len() > 256 * 1024 {
                return Err("cameraBridgeFailed");
            }
            answer.extend_from_slice(&chunk);
        }
        String::from_utf8(answer).map_err(|_| "cameraBridgeFailed")
    }

    pub fn stop(&self, id: &str) -> Result<(), &'static str> {
        self.cameras
            .lock()
            .map_err(|_| "cameraBridgeFailed")?
            .remove(id);
        self.bridges
            .lock()
            .map_err(|_| "cameraBridgeFailed")?
            .remove(id);
        Ok(())
    }

    pub fn stop_all(&self) -> Result<(), &'static str> {
        self.cameras
            .lock()
            .map_err(|_| "cameraBridgeFailed")?
            .clear();
        self.bridges
            .lock()
            .map_err(|_| "cameraBridgeFailed")?
            .clear();
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::camera_stream::Login;
    use crate::cameras::Source;
    use std::io::{Read, Write};

    fn start(bridges: &CameraBridges, id: &str) {
        let binary = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("binaries")
            .join("mediamtx.exe");
        let address = "rtsp://192.168.1.5:8554/live".to_owned();
        let camera = Camera {
            source: Source::Address {
                address: address.clone(),
            },
            login: Login::default(),
        };
        let stream = Stream {
            address,
            codec: None,
        };
        bridges.start(&binary, id, camera, stream).unwrap();
    }

    #[test]
    #[ignore = "requires the prepared MediaMTX binary"]
    fn bridge_rejects_anonymous_requests_and_stops_cleanly() {
        let bridges = CameraBridges::default();
        start(&bridges, "camera");
        let port = bridges.bridges.lock().unwrap().get("camera").unwrap().port;
        let mut connection = TcpStream::connect((Ipv4Addr::LOCALHOST, port)).unwrap();
        connection
            .write_all(b"GET /camera/ HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n")
            .unwrap();
        let mut response = String::new();
        connection.read_to_string(&mut response).unwrap();
        assert!(response.starts_with("HTTP/1.1 401"), "{response}");
        start(&bridges, "camera");
        assert_eq!(bridges.bridges.lock().unwrap().len(), 1);
        assert!(TcpStream::connect((Ipv4Addr::LOCALHOST, port)).is_err());
        assert!(bridges.camera("camera").is_some());
        bridges.stop("camera").unwrap();
        assert!(bridges.camera("camera").is_none());
        assert!(TcpStream::connect((Ipv4Addr::LOCALHOST, port)).is_err());
    }

    #[cfg(windows)]
    #[test]
    #[ignore = "requires the prepared MediaMTX binary"]
    fn closing_the_windows_job_terminates_the_bridge() {
        let bridges = CameraBridges::default();
        start(&bridges, "camera");
        let mut guard = bridges.bridges.lock().unwrap();
        let bridge = guard.get_mut("camera").unwrap();
        drop(bridge.job.take());
        let deadline = Instant::now() + Duration::from_secs(3);
        while bridge.child.try_wait().unwrap().is_none() {
            assert!(Instant::now() < deadline, "job did not terminate bridge");
            std::thread::sleep(Duration::from_millis(50));
        }
    }
}
