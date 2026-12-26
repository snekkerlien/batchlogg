use crate::devices::DeviceReport;
use crate::kegscale::ScaleReport;
use serde::Serialize;
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

/// Tilts and phone simulators broadcast several times a second, so each device is only passed on
/// this often. The device registry decides separately how often readings are uploaded.
const REPORT_INTERVAL: Duration = Duration::from_secs(2);

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScannerStatus {
    pub listening: bool,
    pub error: Option<String>,
}

/// A decoded advertisement from a hydrometer, or from a keg scale or keg flow meter.
#[derive(Clone, Debug, PartialEq)]
pub enum Broadcast {
    Hydrometer(DeviceReport),
    Scale(ScaleReport),
}

impl Broadcast {
    pub fn external_id(&self) -> &str {
        match self {
            Broadcast::Hydrometer(report) => &report.external_id,
            Broadcast::Scale(report) => &report.external_id,
        }
    }
}

pub type ReportHandler = Arc<dyn Fn(Broadcast) + Send + Sync>;
pub type StatusHandler = Arc<dyn Fn(ScannerStatus) + Send + Sync>;

/// Passes on at most one report per device every `REPORT_INTERVAL`.
#[derive(Default)]
pub struct Throttle {
    last: HashMap<String, Instant>,
}

impl Throttle {
    pub fn allow(&mut self, external_id: &str, now: Instant) -> bool {
        if self
            .last
            .get(external_id)
            .is_some_and(|last| now.duration_since(*last) < REPORT_INTERVAL)
        {
            return false;
        }
        self.last.insert(external_id.to_string(), now);
        true
    }
}

#[cfg(windows)]
mod platform {
    use super::*;
    use windows::Devices::Bluetooth::Advertisement::{
        BluetoothLEAdvertisementReceivedEventArgs, BluetoothLEAdvertisementWatcher,
        BluetoothLEAdvertisementWatcherStatus, BluetoothLEAdvertisementWatcherStoppedEventArgs,
        BluetoothLEScanningMode,
    };
    use windows::Devices::Bluetooth::BluetoothError;
    use windows::Foundation::TypedEventHandler;
    use windows::Storage::Streams::DataReader;

    pub struct Scanner {
        watcher: BluetoothLEAdvertisementWatcher,
    }

    impl Drop for Scanner {
        fn drop(&mut self) {
            let _ = self.watcher.Stop();
        }
    }

    fn stopped_message(error: BluetoothError) -> String {
        match error {
            BluetoothError::RadioNotAvailable => "radio_off",
            BluetoothError::DisabledByPolicy
            | BluetoothError::DisabledByUser
            | BluetoothError::ConsentRequired => "not_allowed",
            _ => "unavailable",
        }
        .to_string()
    }

    /// Advertisement data type for service data with a 16-bit UUID.
    const SERVICE_DATA_16: u8 = 0x16;

    fn read_buffer(buffer: &windows::Storage::Streams::IBuffer) -> windows::core::Result<Vec<u8>> {
        let mut bytes = vec![0u8; buffer.Length()? as usize];
        DataReader::FromBuffer(buffer)?.ReadBytes(&mut bytes)?;
        Ok(bytes)
    }

    fn reports(
        args: &BluetoothLEAdvertisementReceivedEventArgs,
    ) -> windows::core::Result<Vec<Broadcast>> {
        let rssi = args.RawSignalStrengthInDBm().ok().map(i32::from);
        let advertisement = args.Advertisement()?;
        let mut found = Vec::new();
        for section in advertisement.ManufacturerData()? {
            let bytes = read_buffer(&section.Data()?)?;
            let company_id = section.CompanyId()?;
            if let Some(report) = crate::tilt::decode(company_id, &bytes, rssi) {
                found.push(Broadcast::Hydrometer(report));
            }
            let address = args.BluetoothAddress()?;
            if let Some(report) = crate::kegtron::decode(company_id, &bytes, address, rssi) {
                found.push(Broadcast::Scale(report));
            }
        }
        for section in advertisement.DataSections()? {
            if section.DataType()? != SERVICE_DATA_16 {
                continue;
            }
            let bytes = read_buffer(&section.Data()?)?;
            if bytes.len() < 2 {
                continue;
            }
            let uuid = u16::from_le_bytes([bytes[0], bytes[1]]);
            if let Some(report) =
                crate::kegscale::decode(uuid, &bytes[2..], args.BluetoothAddress()?, rssi)
            {
                found.push(Broadcast::Scale(report));
            }
        }
        Ok(found)
    }

    pub fn start(on_report: ReportHandler, on_status: StatusHandler) -> Result<Scanner, String> {
        let unavailable = |_| "unavailable".to_string();
        let watcher = BluetoothLEAdvertisementWatcher::new().map_err(unavailable)?;
        // Kegtron only sends its volumes when it is asked. Tilt and KegScale send theirs anyway.
        watcher
            .SetScanningMode(BluetoothLEScanningMode::Active)
            .map_err(unavailable)?;

        let throttle = Mutex::new(Throttle::default());
        watcher
            .Received(&TypedEventHandler::new(
                move |_, args: windows::core::Ref<BluetoothLEAdvertisementReceivedEventArgs>| {
                    let Ok(args) = args.ok() else { return Ok(()) };
                    for report in reports(args).unwrap_or_default() {
                        if throttle
                            .lock()
                            .unwrap()
                            .allow(report.external_id(), Instant::now())
                        {
                            on_report(report);
                        }
                    }
                    Ok(())
                },
            ))
            .map_err(unavailable)?;
        watcher
            .Stopped(
                &TypedEventHandler::new(
                    move |_,
                          args: windows::core::Ref<
                        BluetoothLEAdvertisementWatcherStoppedEventArgs,
                    >| {
                        let error = args
                            .ok()
                            .ok()
                            .and_then(|args| args.Error().ok())
                            .unwrap_or(BluetoothError::OtherError);
                        // Success means Connect stopped the scanner itself, for example to restart it.
                        if error != BluetoothError::Success {
                            on_status(ScannerStatus {
                                listening: false,
                                error: Some(stopped_message(error)),
                            });
                        }
                        Ok(())
                    },
                ),
            )
            .map_err(unavailable)?;
        watcher.Start().map_err(unavailable)?;
        if watcher.Status().ok() == Some(BluetoothLEAdvertisementWatcherStatus::Aborted) {
            return Err("radio_off".to_string());
        }
        Ok(Scanner { watcher })
    }
}

#[cfg(not(windows))]
mod platform {
    use super::*;

    pub struct Scanner;

    pub fn start(_on_report: ReportHandler, _on_status: StatusHandler) -> Result<Scanner, String> {
        Err("unavailable".to_string())
    }
}

pub use platform::{Scanner, start};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn passes_on_one_report_per_device_every_interval() {
        let mut throttle = Throttle::default();
        let start = Instant::now();
        assert!(throttle.allow("tilt-red", start));
        assert!(!throttle.allow("tilt-red", start + Duration::from_millis(500)));
        assert!(throttle.allow("tilt-blue", start + Duration::from_millis(500)));
        assert!(throttle.allow("tilt-red", start + REPORT_INTERVAL));
    }
}
