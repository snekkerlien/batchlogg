use crate::queue::{QueuedDevice, QueuedReading, write_atomically};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::path::PathBuf;

pub const DEVICES_FORMAT: &str = "batchlogg-connect-devices";
pub const DEVICES_VERSION: u32 = 1;
/// Anything on the local network can post to the Wi-Fi receiver, so cap how many devices it can create.
pub const MAX_DEVICES: usize = 50;
pub const HISTORY_LEN: usize = 48;
/// Bluetooth devices broadcast every few seconds, while Brewfather streams should be logged no
/// more often than every 15 minutes.
const BLUETOOTH_SAMPLE_INTERVAL_MS: u64 = 15 * 60 * 1000;
const WIFI_SAMPLE_INTERVAL_MS: u64 = 60 * 1000;
/// BrewPiLess is set to log every 15 minutes, but its clock is not exact.
const BREWPILESS_SAMPLE_INTERVAL_MS: u64 = 14 * 60 * 1000;
const MIN_SG: f64 = 0.98;
const MAX_SG: f64 = 1.2;

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum GravityUnit {
    Sg,
    Plato,
}

/// Gravity as reported by a device. iSpindel does not say which unit its formula produces.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Gravity {
    Sg(f64),
    Plato(f64),
    Unknown(f64),
}

#[derive(Clone, Debug, PartialEq)]
pub struct DeviceReport {
    pub external_id: String,
    pub kind: &'static str,
    pub transport: &'static str,
    pub name: String,
    /// None for temperature controllers.
    pub gravity: Option<Gravity>,
    pub temperature_c: Option<f64>,
    pub target_temperature_c: Option<f64>,
    pub battery_v: Option<f64>,
    pub rssi: Option<i32>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceSample {
    pub sg: Option<f64>,
    pub temperature_c: Option<f64>,
    #[serde(default)]
    pub target_temperature_c: Option<f64>,
    pub battery_v: Option<f64>,
    pub rssi: Option<i32>,
    pub at_ms: u64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceRecord {
    pub external_id: String,
    pub kind: String,
    pub transport: String,
    pub name: String,
    /// The batch chosen in Connect 0.1.4 or older. Kept until Batchlogg has received it; batches are
    /// now chosen in Batchlogg.
    pub batch_id: Option<String>,
    pub gravity_unit: Option<GravityUnit>,
    pub latest: DeviceSample,
    pub history: Vec<DeviceSample>,
    /// Set when Connect starts or someone signs in, so Batchlogg hears about the device without
    /// waiting for the sample interval.
    #[serde(default, skip_serializing)]
    pub upload_next: bool,
}

#[derive(Serialize, Deserialize)]
struct DevicesFile {
    format: String,
    version: u32,
    devices: Vec<DeviceRecord>,
}

#[derive(Debug, PartialEq)]
pub enum RecordError {
    InvalidGravity,
    InvalidTemperature,
    TooManyDevices,
    Storage(String),
}

impl RecordError {
    pub fn code(&self) -> &'static str {
        match self {
            RecordError::InvalidGravity => "invalid_gravity",
            RecordError::InvalidTemperature => "invalid_temperature",
            RecordError::TooManyDevices => "too_many_devices",
            RecordError::Storage(_) => "storage",
        }
    }
}

pub fn plato_to_sg(plato: f64) -> f64 {
    1.0 + plato / (258.6 - (plato / 258.2) * 227.1)
}

/// Converts a reported gravity to SG. A device whose unit has been seen once keeps that unit, so an
/// iSpindel reporting Plato is not mistaken for SG when it reaches 1 °P near the end of fermentation.
pub fn resolve_gravity(
    gravity: Gravity,
    remembered: Option<GravityUnit>,
) -> Option<(f64, Option<GravityUnit>)> {
    let (sg, unit) = match gravity {
        Gravity::Sg(value) => (value, Some(GravityUnit::Sg)),
        Gravity::Plato(value) => (plato_to_sg(value), Some(GravityUnit::Plato)),
        Gravity::Unknown(value) => match remembered {
            Some(GravityUnit::Plato) => (plato_to_sg(value), remembered),
            Some(GravityUnit::Sg) => (value, remembered),
            None if (MIN_SG..=MAX_SG).contains(&value) => (value, None),
            None if (-2.0..=45.0).contains(&value) => {
                (plato_to_sg(value), Some(GravityUnit::Plato))
            }
            None => return None,
        },
    };
    (sg.is_finite() && (MIN_SG..=MAX_SG).contains(&sg)).then_some((sg, unit))
}

/// Formats milliseconds since the Unix epoch as an ISO 8601 UTC timestamp.
pub fn iso_timestamp(ms: u64) -> String {
    let days = (ms / 86_400_000) as i64;
    let rest = ms % 86_400_000;
    // Civil-from-days, from Howard Hinnant's date algorithms.
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!(
        "{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}.{:03}Z",
        rest / 3_600_000,
        rest / 60_000 % 60,
        rest / 1000 % 60,
        rest % 1000
    )
}

pub struct DeviceRegistry {
    path: PathBuf,
    devices: BTreeMap<String, DeviceRecord>,
}

impl DeviceRegistry {
    /// Loads saved devices. An unreadable file is moved aside instead of being overwritten.
    pub fn load(path: PathBuf) -> Result<Self, String> {
        let devices = match fs::read_to_string(&path) {
            Ok(text) => {
                match parse_devices(&text) {
                    Some(devices) => devices,
                    None => {
                        let aside = path.with_extension("corrupt.json");
                        fs::rename(&path, &aside).map_err(|error| {
                        format!("The device list is unreadable and could not be moved aside: {error}")
                    })?;
                        BTreeMap::new()
                    }
                }
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => BTreeMap::new(),
            Err(error) => return Err(format!("Could not read the device list: {error}")),
        };
        let mut registry = Self { path, devices };
        registry.upload_all_next();
        Ok(registry)
    }

    pub fn list(&self) -> Vec<DeviceRecord> {
        self.devices.values().cloned().collect()
    }

    /// Stores a report and returns a reading to upload when the sample interval has passed. Batchlogg
    /// decides which batch it belongs to.
    pub fn record(
        &mut self,
        report: DeviceReport,
        now_ms: u64,
        new_id: impl FnOnce() -> String,
    ) -> Result<Option<QueuedReading>, RecordError> {
        let valid_temperature = |value: &f64| value.is_finite() && (-20.0..=110.0).contains(value);
        if report
            .temperature_c
            .is_some_and(|value| !valid_temperature(&value))
        {
            return Err(RecordError::InvalidTemperature);
        }
        let existing = self.devices.get(&report.external_id);
        if existing.is_none() && self.devices.len() >= MAX_DEVICES {
            return Err(RecordError::TooManyDevices);
        }
        let (sg, unit) = match report.gravity {
            Some(gravity) => {
                let remembered = existing.and_then(|device| device.gravity_unit);
                let (sg, unit) =
                    resolve_gravity(gravity, remembered).ok_or(RecordError::InvalidGravity)?;
                (Some((sg * 10_000.0).round() / 10_000.0), unit)
            }
            None if report.temperature_c.is_some() => (None, None),
            None => return Err(RecordError::InvalidGravity),
        };
        let round = |value: f64| (value * 100.0).round() / 100.0;
        let sample = DeviceSample {
            sg,
            temperature_c: report.temperature_c.map(round),
            target_temperature_c: report
                .target_temperature_c
                .filter(valid_temperature)
                .map(round),
            battery_v: report
                .battery_v
                .filter(|value| value.is_finite() && (0.0..=10.0).contains(value)),
            rssi: report.rssi,
            at_ms: now_ms,
        };

        let interval = match report.kind {
            "brewpiless" => BREWPILESS_SAMPLE_INTERVAL_MS,
            "brewfather" | "brewblox" | "inkbird" => BLUETOOTH_SAMPLE_INTERVAL_MS,
            _ if report.transport == "bluetooth" => BLUETOOTH_SAMPLE_INTERVAL_MS,
            _ => WIFI_SAMPLE_INTERVAL_MS,
        };
        let device = self
            .devices
            .entry(report.external_id.clone())
            .or_insert_with(|| DeviceRecord {
                external_id: report.external_id.clone(),
                kind: report.kind.to_string(),
                transport: report.transport.to_string(),
                name: report.name.clone(),
                batch_id: None,
                gravity_unit: None,
                latest: sample.clone(),
                history: Vec::new(),
                upload_next: false,
            });
        let unit_changed = unit.is_some() && device.gravity_unit != unit;
        if unit.is_some() {
            device.gravity_unit = unit;
        }
        device.latest = sample.clone();
        let due = device.upload_next
            || device
                .history
                .last()
                .is_none_or(|last| now_ms.saturating_sub(last.at_ms) >= interval);
        if !due {
            if unit_changed {
                self.save().map_err(RecordError::Storage)?;
            }
            return Ok(None);
        }
        device.upload_next = false;
        device.history.push(sample.clone());
        if device.history.len() > HISTORY_LEN {
            let excess = device.history.len() - HISTORY_LEN;
            device.history.drain(..excess);
        }
        let reading = QueuedReading {
            id: new_id(),
            batch_id: None,
            initial_batch_id: device.batch_id.clone(),
            sg: sample.sg,
            temperature_c: sample.temperature_c,
            target_temperature_c: sample.target_temperature_c,
            battery_v: sample.battery_v,
            rssi: sample.rssi,
            recorded_at: iso_timestamp(now_ms),
            device: QueuedDevice {
                external_id: device.external_id.clone(),
                kind: device.kind.clone(),
                transport: device.transport.clone(),
                name: device.name.clone(),
            },
        };
        self.save().map_err(RecordError::Storage)?;
        Ok(Some(reading))
    }

    fn update(
        &mut self,
        external_id: &str,
        change: impl FnOnce(&mut DeviceRecord),
    ) -> Result<(), String> {
        let device = self
            .devices
            .get_mut(external_id)
            .ok_or_else(|| "Unknown device".to_string())?;
        change(device);
        self.save()
    }

    pub fn rename(&mut self, external_id: &str, name: &str) -> Result<(), String> {
        let name = name.split_whitespace().collect::<Vec<_>>().join(" ");
        if name.is_empty() || name.chars().count() > 80 {
            return Err("Device names must be 1 to 80 characters".to_string());
        }
        self.update(external_id, |device| device.name = name)
    }

    pub fn forget(&mut self, external_id: &str) -> Result<(), String> {
        if self.devices.remove(external_id).is_none() {
            return Ok(());
        }
        self.save()
    }

    /// Makes the next report from every device upload right away.
    pub fn upload_all_next(&mut self) {
        for device in self.devices.values_mut() {
            device.upload_next = true;
        }
    }

    /// Forgets the batches chosen in an older version once Batchlogg has received them.
    pub fn batches_received(&mut self, external_ids: &HashSet<String>) -> Result<(), String> {
        let mut changed = false;
        for device in self.devices.values_mut() {
            if device.batch_id.is_some() && external_ids.contains(&device.external_id) {
                device.batch_id = None;
                changed = true;
            }
        }
        if changed { self.save() } else { Ok(()) }
    }

    /// Batches belong to the signed-in account, so they are dropped when it signs out.
    pub fn clear_assignments(&mut self) -> Result<(), String> {
        if self
            .devices
            .values()
            .all(|device| device.batch_id.is_none())
        {
            return Ok(());
        }
        for device in self.devices.values_mut() {
            device.batch_id = None;
        }
        self.save()
    }

    fn save(&self) -> Result<(), String> {
        let file = DevicesFile {
            format: DEVICES_FORMAT.to_string(),
            version: DEVICES_VERSION,
            devices: self.list(),
        };
        let text = serde_json::to_string(&file).map_err(|error| error.to_string())?;
        write_atomically(&self.path, &text)
    }
}

fn parse_devices(text: &str) -> Option<BTreeMap<String, DeviceRecord>> {
    let file: DevicesFile = serde_json::from_str(text).ok()?;
    if file.format != DEVICES_FORMAT || file.version != DEVICES_VERSION {
        return None;
    }
    Some(
        file.devices
            .into_iter()
            .map(|device| (device.external_id.clone(), device))
            .collect(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    const BATCH: &str = "11111111-1111-4111-8111-111111111111";

    fn temp_path() -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "batchlogg-connect-devices-{}",
            uuid::Uuid::new_v4().simple()
        ));
        fs::create_dir_all(&dir).unwrap();
        dir.join("devices.json")
    }

    fn report(gravity: Gravity, transport: &'static str) -> DeviceReport {
        DeviceReport {
            external_id: "ispindel-123".to_string(),
            kind: "ispindel",
            transport,
            name: "iSpindel 123".to_string(),
            gravity: Some(gravity),
            temperature_c: Some(19.5),
            target_temperature_c: None,
            battery_v: Some(4.1),
            rssi: Some(-70),
        }
    }

    #[test]
    fn learns_plato_so_low_readings_are_not_mistaken_for_sg() {
        assert_eq!(
            resolve_gravity(Gravity::Unknown(1.046), None),
            Some((1.046, None))
        );
        let (sg, unit) = resolve_gravity(Gravity::Unknown(11.0), None).unwrap();
        assert!((sg - 1.0443).abs() < 0.0005);
        assert_eq!(unit, Some(GravityUnit::Plato));
        let (sg, _) = resolve_gravity(Gravity::Unknown(1.1), Some(GravityUnit::Plato)).unwrap();
        assert!((sg - 1.0043).abs() < 0.0005);
        assert_eq!(resolve_gravity(Gravity::Unknown(80.0), None), None);
        assert_eq!(resolve_gravity(Gravity::Sg(1.3), None), None);
    }

    #[test]
    fn formats_iso_timestamps() {
        assert_eq!(iso_timestamp(0), "1970-01-01T00:00:00.000Z");
        assert_eq!(iso_timestamp(1_797_498_000_123), "2026-12-17T09:00:00.123Z");
        assert_eq!(iso_timestamp(951_782_400_000), "2000-02-29T00:00:00.000Z");
    }

    #[test]
    fn queues_readings_from_every_device_once_per_interval() {
        let path = temp_path();
        let mut registry = DeviceRegistry::load(path.clone()).unwrap();
        let first = registry
            .record(report(Gravity::Unknown(12.0), "wifi"), 1_000, || "a".into())
            .unwrap()
            .unwrap();
        assert_eq!(first.batch_id, None);
        assert_eq!(first.initial_batch_id, None);
        assert_eq!((first.battery_v, first.rssi), (Some(4.1), Some(-70)));
        assert_eq!(first.device.kind, "ispindel");
        assert_eq!(
            registry.record(report(Gravity::Unknown(11.4), "wifi"), 3_000, || "x".into()),
            Ok(None)
        );
        let second = registry
            .record(report(Gravity::Unknown(1.2), "wifi"), 61_000, || "b".into())
            .unwrap()
            .unwrap();
        assert!(
            (second.sg.unwrap() - 1.0047).abs() < 0.0005,
            "remembered Plato: {:?}",
            second.sg
        );
        assert_eq!(second.recorded_at, "1970-01-01T00:01:01.000Z");

        registry.upload_all_next();
        let after_sign_in = registry
            .record(report(Gravity::Unknown(1.2), "wifi"), 62_000, || "c".into())
            .unwrap();
        assert!(after_sign_in.is_some(), "a sign-in uploads right away");
        assert_eq!(
            registry.record(report(Gravity::Unknown(1.2), "wifi"), 63_000, || "x".into()),
            Ok(None)
        );

        let mut reloaded = DeviceRegistry::load(path.clone()).unwrap();
        assert_eq!(reloaded.list()[0].history.len(), 3);
        assert_eq!(reloaded.list()[0].gravity_unit, Some(GravityUnit::Plato));
        assert!(
            reloaded
                .record(report(Gravity::Unknown(1.2), "wifi"), 64_000, || "d".into())
                .unwrap()
                .is_some(),
            "a restart uploads right away"
        );
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn passes_on_the_batch_from_an_older_version_until_it_is_received() {
        let path = temp_path();
        let mut registry = DeviceRegistry::load(path.clone()).unwrap();
        registry
            .record(report(Gravity::Sg(1.05), "wifi"), 0, || "a".into())
            .unwrap();
        registry
            .update("ispindel-123", |device| {
                device.batch_id = Some(BATCH.into())
            })
            .unwrap();

        let mut registry = DeviceRegistry::load(path.clone()).unwrap();
        let reading = registry
            .record(report(Gravity::Sg(1.05), "wifi"), 1_000, || "b".into())
            .unwrap()
            .unwrap();
        assert_eq!(reading.batch_id, None);
        assert_eq!(reading.initial_batch_id.as_deref(), Some(BATCH));

        registry
            .batches_received(&HashSet::from(["ispindel-123".to_string()]))
            .unwrap();
        assert_eq!(
            DeviceRegistry::load(path.clone()).unwrap().list()[0].batch_id,
            None
        );
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn records_temperature_controllers_without_gravity() {
        let path = temp_path();
        let mut registry = DeviceRegistry::load(path.clone()).unwrap();
        let mut controller = report(Gravity::Sg(1.0), "wifi");
        controller.kind = "inkbird";
        controller.gravity = None;
        controller.target_temperature_c = Some(18.0);
        let reading = registry
            .record(controller.clone(), 0, || "a".into())
            .unwrap()
            .unwrap();
        assert_eq!(reading.sg, None);
        assert_eq!(reading.target_temperature_c, Some(18.0));
        let sent = serde_json::to_value(&reading).unwrap();
        assert!(sent.get("sg").is_none(), "{sent}");

        controller.target_temperature_c = Some(300.0);
        registry
            .record(controller.clone(), 1, || "b".into())
            .unwrap();
        let saved = registry.list().remove(0);
        assert_eq!(saved.latest.target_temperature_c, None);

        controller.temperature_c = None;
        assert_eq!(
            registry.record(controller, 2, || "c".into()),
            Err(RecordError::InvalidGravity)
        );
        assert_eq!(DeviceRegistry::load(path.clone()).unwrap().list().len(), 1);
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn slow_devices_are_limited_to_one_reading_per_fifteen_minutes() {
        let mut brewfather = report(Gravity::Sg(1.05), "wifi");
        brewfather.kind = "brewfather";
        for device in [brewfather, report(Gravity::Sg(1.05), "bluetooth")] {
            let path = temp_path();
            let mut registry = DeviceRegistry::load(path.clone()).unwrap();
            let mut uploads = |at_ms| {
                registry
                    .record(device.clone(), at_ms, || "a".into())
                    .unwrap()
                    .is_some()
            };
            assert!(uploads(1_000));
            assert!(!uploads(900_999));
            assert!(uploads(901_000));
            fs::remove_dir_all(path.parent().unwrap()).unwrap();
        }
    }

    #[test]
    fn rejects_out_of_range_readings_and_caps_new_devices() {
        let path = temp_path();
        let mut registry = DeviceRegistry::load(path.clone()).unwrap();
        let mut hot = report(Gravity::Sg(1.05), "wifi");
        hot.temperature_c = Some(150.0);
        assert_eq!(
            registry.record(hot, 0, || "x".into()),
            Err(RecordError::InvalidTemperature)
        );
        assert_eq!(
            registry.record(report(Gravity::Sg(0.5), "wifi"), 0, || "x".into()),
            Err(RecordError::InvalidGravity)
        );

        for index in 0..MAX_DEVICES {
            let mut device = report(Gravity::Sg(1.05), "wifi");
            device.external_id = format!("ispindel-{index}");
            registry.record(device, 0, || "x".into()).unwrap();
        }
        assert_eq!(
            registry.record(report(Gravity::Sg(1.05), "wifi"), 0, || "x".into()),
            Err(RecordError::TooManyDevices)
        );
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn renames_devices_and_forgets_old_batches_on_sign_out() {
        let path = temp_path();
        let mut registry = DeviceRegistry::load(path.clone()).unwrap();
        registry
            .record(report(Gravity::Sg(1.05), "bluetooth"), 0, || "x".into())
            .unwrap();
        registry
            .update("ispindel-123", |device| {
                device.batch_id = Some(BATCH.into())
            })
            .unwrap();
        assert!(registry.rename("missing", "Name").is_err());
        registry.rename("ispindel-123", "  Fermenter   2 ").unwrap();
        registry.clear_assignments().unwrap();

        let device = &DeviceRegistry::load(path.clone()).unwrap().list()[0];
        assert_eq!(device.batch_id, None);
        assert_eq!(device.name, "Fermenter 2");
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }
}
