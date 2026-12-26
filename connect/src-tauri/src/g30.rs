//! Listens to a Grainfather G30 to learn what its controller says over Bluetooth. For developers and
//! moderators. It only subscribes to messages: nothing here can change the temperature, heating or pump.

use serde::Serialize;
use std::fs::{File, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Instant;

const MAX_NOTE_LENGTH: usize = 200;
/// The page only shows the latest entries. The file has them all.
const KEPT_ENTRIES: usize = 200;

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FoundDevice {
    /// Hexadecimal, since it is only passed back to connect.
    pub address: String,
    pub random_address: bool,
    pub name: String,
    pub rssi: i32,
    /// Has a name like the one the G30 controller uses.
    pub likely: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum EntryKind {
    /// Sent by the G30.
    Message,
    /// Written down by the person testing.
    Note,
    /// About the connection.
    Info,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub seconds: f64,
    pub kind: EntryKind,
    pub text: String,
}

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TestStatus {
    pub connected: bool,
    pub file: Option<String>,
    pub entries: Vec<Entry>,
}

pub fn is_likely_g30(name: &str) -> bool {
    name.trim().to_ascii_lowercase().starts_with("grain")
}

/// The bytes as hexadecimal, and as text when all of them can be read.
pub fn describe_bytes(bytes: &[u8]) -> String {
    let hex = bytes
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect::<Vec<_>>()
        .join(" ");
    let end = bytes
        .iter()
        .rposition(|byte| !matches!(byte, 0 | b'\r' | b'\n'))
        .map_or(0, |last| last + 1);
    let readable = &bytes[..end];
    if !readable.is_empty()
        && readable
            .iter()
            .all(|byte| byte.is_ascii_graphic() || *byte == b' ')
    {
        format!("{hex}  \"{}\"", String::from_utf8_lossy(readable))
    } else {
        hex
    }
}

pub fn clean_note(note: &str) -> Option<String> {
    let note = note
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(MAX_NOTE_LENGTH)
        .collect::<String>();
    (!note.is_empty()).then_some(note)
}

type EntryHandler = Box<dyn Fn(&Entry) + Send + Sync>;

struct Log {
    file: File,
    entries: Vec<Entry>,
    connected: bool,
}

/// Writes every entry to the file at once, so nothing is lost if Connect or the computer stops.
pub struct Recorder {
    path: PathBuf,
    started: Instant,
    log: Mutex<Log>,
    on_entry: EntryHandler,
}

impl Recorder {
    pub fn create(folder: &Path, stamp: &str, on_entry: EntryHandler) -> std::io::Result<Self> {
        let path = folder.join(format!("Grainfather G30 test {stamp}.txt"));
        let file = OpenOptions::new()
            .create_new(true)
            .append(true)
            .open(&path)?;
        Ok(Self {
            path,
            started: Instant::now(),
            log: Mutex::new(Log {
                file,
                entries: Vec::new(),
                connected: false,
            }),
            on_entry,
        })
    }

    pub fn add(&self, kind: EntryKind, text: String) -> Result<(), String> {
        let entry = {
            let mut log = self.log.lock().unwrap();
            let entry = Entry {
                seconds: self.started.elapsed().as_millis() as f64 / 1000.0,
                kind,
                text,
            };
            let label = match kind {
                EntryKind::Message => "G30 ",
                EntryKind::Note => "NOTE",
                EntryKind::Info => "INFO",
            };
            let written = writeln!(log.file, "{:>9.3}  {label}  {}", entry.seconds, entry.text);
            if log.entries.len() == KEPT_ENTRIES {
                log.entries.remove(0);
            }
            log.entries.push(entry.clone());
            written.map_err(|_| "g30FileFailed".to_string())?;
            entry
        };
        (self.on_entry)(&entry);
        Ok(())
    }

    fn set_connected(&self, connected: bool) {
        self.log.lock().unwrap().connected = connected;
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    pub fn status(&self) -> TestStatus {
        let log = self.log.lock().unwrap();
        TestStatus {
            connected: log.connected,
            file: Some(self.path.display().to_string()),
            entries: log.entries.clone(),
        }
    }
}

/// The test that is running, and the last recording after it was stopped.
#[derive(Default)]
pub struct G30Test {
    listener: Option<Listener>,
    recorder: Option<Arc<Recorder>>,
}

impl G30Test {
    pub fn started(listener: Listener, recorder: Arc<Recorder>) -> Self {
        Self {
            listener: Some(listener),
            recorder: Some(recorder),
        }
    }

    pub fn recorder(&self) -> Option<Arc<Recorder>> {
        self.recorder.clone()
    }

    pub fn stop(&mut self) {
        let Some(listener) = self.listener.take() else {
            return;
        };
        drop(listener);
        if let Some(recorder) = &self.recorder {
            if recorder.status().connected {
                recorder.set_connected(false);
                let _ = recorder.add(EntryKind::Info, "Stopped".into());
            }
        }
    }
}

#[cfg(windows)]
mod platform {
    use super::*;
    use std::collections::HashMap;
    use std::time::Duration;
    use windows::Devices::Bluetooth::Advertisement::{
        BluetoothLEAdvertisementReceivedEventArgs, BluetoothLEAdvertisementWatcher,
        BluetoothLEScanningMode,
    };
    use windows::Devices::Bluetooth::GenericAttributeProfile::{
        GattCharacteristic, GattCharacteristicProperties,
        GattClientCharacteristicConfigurationDescriptorValue, GattCommunicationStatus,
        GattDeviceService, GattValueChangedEventArgs,
    };
    use windows::Devices::Bluetooth::{
        BluetoothAddressType, BluetoothCacheMode, BluetoothConnectionStatus, BluetoothLEDevice,
    };
    use windows::Foundation::TypedEventHandler;
    use windows::Storage::Streams::{DataReader, IBuffer};
    use windows::core::Ref;

    const SCAN_TIME: Duration = Duration::from_secs(6);

    fn read_buffer(buffer: &IBuffer) -> windows::core::Result<Vec<u8>> {
        let mut bytes = vec![0u8; buffer.Length()? as usize];
        DataReader::FromBuffer(buffer)?.ReadBytes(&mut bytes)?;
        Ok(bytes)
    }

    pub fn scan() -> Result<Vec<FoundDevice>, String> {
        let failed = |_| "g30BluetoothOff".to_string();
        let found: Arc<Mutex<HashMap<u64, FoundDevice>>> = Arc::default();
        let watcher = BluetoothLEAdvertisementWatcher::new().map_err(failed)?;
        // Asks for the name, which many devices only send when asked.
        watcher
            .SetScanningMode(BluetoothLEScanningMode::Active)
            .map_err(failed)?;
        let seen = found.clone();
        watcher
            .Received(&TypedEventHandler::new(
                move |_, args: Ref<BluetoothLEAdvertisementReceivedEventArgs>| {
                    let args = args.ok()?;
                    let name = args.Advertisement()?.LocalName()?.to_string();
                    if name.trim().is_empty() {
                        return Ok(());
                    }
                    let address = args.BluetoothAddress()?;
                    let device = FoundDevice {
                        address: format!("{address:x}"),
                        random_address: args.BluetoothAddressType()?
                            == BluetoothAddressType::Random,
                        likely: is_likely_g30(&name),
                        name: name.trim().to_string(),
                        rssi: i32::from(args.RawSignalStrengthInDBm()?),
                    };
                    seen.lock().unwrap().insert(address, device);
                    Ok(())
                },
            ))
            .map_err(failed)?;
        watcher.Start().map_err(failed)?;
        std::thread::sleep(SCAN_TIME);
        let _ = watcher.Stop();
        let mut devices: Vec<_> = found.lock().unwrap().values().cloned().collect();
        devices.sort_by_key(|device| (!device.likely, -device.rssi));
        Ok(devices)
    }

    /// Keeps the connection open. Windows ends it when everything is closed.
    pub struct Listener {
        device: BluetoothLEDevice,
        services: Vec<GattDeviceService>,
        subscribed: Vec<(GattCharacteristic, i64)>,
        status_token: i64,
    }

    impl Drop for Listener {
        fn drop(&mut self) {
            let _ = self.device.RemoveConnectionStatusChanged(self.status_token);
            for (characteristic, token) in &self.subscribed {
                let _ = characteristic.RemoveValueChanged(*token);
            }
            for service in &self.services {
                let _ = service.Close();
            }
            let _ = self.device.Close();
        }
    }

    fn property_names(properties: GattCharacteristicProperties) -> String {
        [
            (GattCharacteristicProperties::Read, "read"),
            (GattCharacteristicProperties::Write, "write"),
            (
                GattCharacteristicProperties::WriteWithoutResponse,
                "write without response",
            ),
            (GattCharacteristicProperties::Notify, "notify"),
            (GattCharacteristicProperties::Indicate, "indicate"),
        ]
        .iter()
        .filter(|(property, _)| properties.contains(*property))
        .map(|(_, name)| *name)
        .collect::<Vec<_>>()
        .join(", ")
    }

    /// Asks the G30 to send its messages here. This is the only thing that is written to it.
    fn subscribe(
        characteristic: &GattCharacteristic,
        properties: GattCharacteristicProperties,
        recorder: &Arc<Recorder>,
    ) -> windows::core::Result<Option<i64>> {
        let value = if properties.contains(GattCharacteristicProperties::Notify) {
            GattClientCharacteristicConfigurationDescriptorValue::Notify
        } else if properties.contains(GattCharacteristicProperties::Indicate) {
            GattClientCharacteristicConfigurationDescriptorValue::Indicate
        } else {
            return Ok(None);
        };
        let id = format!("{:?}", characteristic.Uuid()?).to_lowercase();
        let short = id.split('-').next().unwrap_or_default().to_string();
        let log = recorder.clone();
        let token = characteristic.ValueChanged(&TypedEventHandler::new(
            move |_, args: Ref<GattValueChangedEventArgs>| {
                let bytes = read_buffer(&args.ok()?.CharacteristicValue()?)?;
                let _ = log.add(
                    EntryKind::Message,
                    format!("{short}  {}", describe_bytes(&bytes)),
                );
                Ok(())
            },
        ))?;
        let status = characteristic
            .WriteClientCharacteristicConfigurationDescriptorAsync(value)
            .and_then(|operation| operation.join());
        if !matches!(status, Ok(GattCommunicationStatus::Success)) {
            characteristic.RemoveValueChanged(token)?;
            let _ = recorder.add(EntryKind::Info, format!("Could not listen to {id}"));
            return Ok(None);
        }
        Ok(Some(token))
    }

    pub fn listen(
        address: &str,
        random_address: bool,
        recorder: Arc<Recorder>,
    ) -> Result<Listener, String> {
        let address = u64::from_str_radix(address, 16).map_err(|_| "g30ConnectFailed")?;
        connect(address, random_address, &recorder).map_err(|error| {
            let _ = recorder.add(EntryKind::Info, format!("Could not connect: {error}"));
            "g30ConnectFailed".to_string()
        })
    }

    fn connect(
        address: u64,
        random_address: bool,
        recorder: &Arc<Recorder>,
    ) -> Result<Listener, String> {
        let text = |error: windows::core::Error| error.to_string();
        let address_type = if random_address {
            BluetoothAddressType::Random
        } else {
            BluetoothAddressType::Public
        };
        let device = BluetoothLEDevice::FromBluetoothAddressWithBluetoothAddressTypeAsync(
            address,
            address_type,
        )
        .and_then(|operation| operation.join())
        .map_err(text)?;
        let log = recorder.clone();
        let status_token = device
            .ConnectionStatusChanged(&TypedEventHandler::new(
                move |device: Ref<BluetoothLEDevice>, _| {
                    let connected =
                        device.ok()?.ConnectionStatus()? == BluetoothConnectionStatus::Connected;
                    // The first connection is reported when everything is ready.
                    if !connected && log.status().connected {
                        log.set_connected(false);
                        let _ = log.add(EntryKind::Info, "The connection was lost".into());
                    }
                    Ok(())
                },
            ))
            .map_err(text)?;
        let mut listener = Listener {
            device,
            services: Vec::new(),
            subscribed: Vec::new(),
            status_token,
        };
        let result = listener
            .device
            .GetGattServicesWithCacheModeAsync(BluetoothCacheMode::Uncached)
            .and_then(|operation| operation.join())
            .map_err(text)?;
        if result.Status().map_err(text)? != GattCommunicationStatus::Success {
            return Err("the device did not answer".into());
        }
        for service in result.Services().map_err(text)? {
            listener.services.push(service);
        }
        for service in &listener.services {
            let id = service.Uuid().map_err(text)?;
            let _ = recorder.add(EntryKind::Info, format!("Service {id:?}").to_lowercase());
            let Ok(result) = service
                .GetCharacteristicsWithCacheModeAsync(BluetoothCacheMode::Uncached)
                .and_then(|operation| operation.join())
            else {
                continue;
            };
            let Ok(characteristics) = result.Characteristics() else {
                continue;
            };
            for characteristic in characteristics {
                let id = characteristic.Uuid().map_err(text)?;
                let properties = characteristic.CharacteristicProperties().map_err(text)?;
                let _ = recorder.add(
                    EntryKind::Info,
                    format!("  {id:?} ({})", property_names(properties)).to_lowercase(),
                );
                if let Ok(Some(token)) = subscribe(&characteristic, properties, recorder) {
                    listener.subscribed.push((characteristic, token));
                }
            }
        }
        if listener.subscribed.is_empty() {
            return Err("the device has nothing to listen to".into());
        }
        recorder.set_connected(true);
        let _ = recorder.add(
            EntryKind::Info,
            format!("Connected, listening to {}", listener.subscribed.len()),
        );
        Ok(listener)
    }
}

#[cfg(not(windows))]
mod platform {
    use super::*;

    pub struct Listener;

    pub fn scan() -> Result<Vec<FoundDevice>, String> {
        Err("g30BluetoothOff".to_string())
    }

    pub fn listen(_: &str, _: bool, _: Arc<Recorder>) -> Result<Listener, String> {
        Err("g30ConnectFailed".to_string())
    }
}

pub use platform::{Listener, listen, scan};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recognises_the_controller_by_name() {
        assert!(is_likely_g30("GRAIN"));
        assert!(is_likely_g30(" Grainfather "));
        assert!(!is_likely_g30("TILT"));
    }

    #[test]
    fn shows_bytes_with_their_text() {
        assert_eq!(describe_bytes(b"X67\0\0"), "58 36 37 00 00  \"X67\"");
        assert_eq!(describe_bytes(&[1, 200]), "01 c8");
        assert_eq!(describe_bytes(&[]), "");
    }

    #[test]
    fn cleans_notes() {
        assert_eq!(clean_note("  Pump \n on ").as_deref(), Some("Pump on"));
        assert_eq!(clean_note(" \n"), None);
        assert_eq!(clean_note(&"å".repeat(500)).unwrap().chars().count(), 200);
    }

    #[test]
    fn records_to_a_file_and_never_overwrites_one() {
        let folder = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        std::fs::create_dir(&folder).unwrap();
        let sent = Arc::new(Mutex::new(0));
        let count = sent.clone();
        let recorder = Recorder::create(
            &folder,
            "2026-12-26",
            Box::new(move |_| *count.lock().unwrap() += 1),
        )
        .unwrap();
        recorder.add(EntryKind::Note, "Pump on".into()).unwrap();
        recorder.add(EntryKind::Message, "58".into()).unwrap();
        let text = std::fs::read_to_string(recorder.path()).unwrap();
        assert!(text.contains("NOTE  Pump on\n") && text.contains("G30   58\n"));
        assert_eq!(*sent.lock().unwrap(), 2);
        assert_eq!(recorder.status().entries.len(), 2);
        for _ in 0..KEPT_ENTRIES {
            recorder.add(EntryKind::Message, "59".into()).unwrap();
        }
        assert_eq!(recorder.status().entries.len(), KEPT_ENTRIES);
        assert!(Recorder::create(&folder, "2026-12-26", Box::new(|_| {})).is_err());
        drop(recorder);
        std::fs::remove_dir_all(&folder).unwrap();
    }
}
