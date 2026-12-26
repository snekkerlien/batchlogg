//! Temperature controllers that Connect reads itself: Inkbird ITC-308 Wi-Fi and sensors on a Brewblox
//! server. Connect only listens to them and never changes a temperature.

use crate::credentials;
use crate::devices::DeviceReport;
use crate::mqtt::Subscription;
use crate::queue::write_atomically;
use crate::tuya;
use crate::wifi::ReportHandler;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::fs;
use std::net::{IpAddr, SocketAddr, ToSocketAddrs};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const FORMAT: &str = "batchlogg-connect-controllers";
const MAX_CONTROLLERS: usize = 10;
const MAX_NAME: usize = 80;
const MQTT_PORT: u16 = 1883;
/// Brewblox services send their values here all the time.
const HISTORY_TOPIC: &str = "brewcast/history/#";
const SEARCH_TIME: Duration = Duration::from_secs(20);
const MAX_SENSORS: usize = 300;
const MAX_DEPTH: usize = 8;
const READ_INTERVAL: Duration = Duration::from_secs(60);
const RETRY_INTERVAL: Duration = Duration::from_secs(30);
/// How often a Brewblox value is passed on. The device list decides how often it is uploaded.
const REPORT_INTERVAL: Duration = Duration::from_secs(10);
/// A sensor that has been silent for this long no longer counts.
const VALUE_LIFETIME: Duration = Duration::from_secs(5 * 60);

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
enum Source {
    #[serde(rename_all = "camelCase")]
    Inkbird { address: String, device_id: String },
    #[serde(rename_all = "camelCase")]
    Brewblox {
        address: String,
        temperature: String,
        target: Option<String>,
    },
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Controller {
    /// Also the ID of its readings, so adding it again continues the same device.
    id: String,
    name: String,
    #[serde(flatten)]
    source: Source,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum NewController {
    #[serde(rename_all = "camelCase")]
    Inkbird {
        name: String,
        address: String,
        device_id: String,
        local_key: String,
    },
    #[serde(rename_all = "camelCase")]
    Brewblox {
        name: String,
        address: String,
        temperature: String,
        target: Option<String>,
    },
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Sensor {
    pub key: String,
    #[serde(rename = "valueC")]
    pub value_c: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ControllerInfo {
    #[serde(flatten)]
    controller: Controller,
    /// None until the first answer or problem.
    connected: Option<bool>,
    error: Option<&'static str>,
}

/// A controller that has answered, with its key when it has one.
pub struct Checked {
    controller: Controller,
    key: Option<String>,
}

fn now_seconds() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |time| time.as_secs())
}

fn is_local(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(ip) => ip.is_private() || ip.is_link_local() || ip.is_loopback(),
        IpAddr::V6(_) => false,
    }
}

/// Finds an address on the local network. Connect never contacts controllers anywhere else.
fn resolve(address: &str, default_port: u16) -> Result<SocketAddr, &'static str> {
    let (host, port) = match address.rsplit_once(':') {
        Some((host, port)) => (host, port.parse().map_err(|_| "controllerInvalidAddress")?),
        None => (address, default_port),
    };
    (host, port)
        .to_socket_addrs()
        .map_err(|_| "controllerInvalidAddress")?
        .find(|found| is_local(found.ip()))
        .ok_or("controllerInvalidAddress")
}

/// Accepts an address copied from a browser, such as http://192.168.1.20/ui.
fn clean_address(address: &str) -> Result<String, &'static str> {
    let address = address.trim();
    let address = address
        .strip_prefix("http://")
        .or_else(|| address.strip_prefix("https://"))
        .unwrap_or(address);
    let host = address.split('/').next().unwrap_or_default();
    let valid = !host.is_empty()
        && host.len() <= 200
        && host
            .chars()
            .all(|letter| letter.is_ascii_alphanumeric() || matches!(letter, '.' | '-' | ':'));
    valid
        .then(|| host.to_ascii_lowercase())
        .ok_or("controllerInvalidAddress")
}

fn clean_name(name: &str, fallback: &str) -> String {
    let name = name.split_whitespace().collect::<Vec<_>>().join(" ");
    let name = if name.is_empty() { fallback } else { &name };
    name.chars().take(MAX_NAME).collect()
}

fn make_id(kind: &str, identity: &str) -> String {
    let digest = Sha256::digest(identity);
    let hex: String = digest[..8].iter().map(|b| format!("{b:02x}")).collect();
    format!("{kind}-{hex}")
}

fn parse_key(key: &str) -> Result<tuya::Key, &'static str> {
    key.as_bytes().try_into().map_err(|_| "inkbirdInvalidKey")
}

/// Every temperature in a Brewblox message, in °C. Names end with their unit, such as
/// "spark-one/Beer Sensor/value[degC]".
fn temperatures(message: &[u8]) -> Vec<Sensor> {
    fn collect(path: &str, value: &Value, depth: usize, found: &mut Vec<Sensor>) {
        if found.len() >= MAX_SENSORS {
            return;
        }
        if let Value::Object(fields) = value {
            if depth < MAX_DEPTH {
                for (name, value) in fields {
                    collect(&format!("{path}/{name}"), value, depth + 1, found);
                }
            }
            return;
        }
        let Some(number) = value.as_f64() else {
            return;
        };
        let value_c = if path.ends_with("[degC]") {
            number
        } else if path.ends_with("[degF]") {
            (number - 32.0) * 5.0 / 9.0
        } else {
            return;
        };
        if (-20.0..=110.0).contains(&value_c) && path.len() <= 300 {
            found.push(Sensor {
                key: path.to_string(),
                value_c,
            });
        }
    }
    let Ok(message) = serde_json::from_slice::<Value>(message) else {
        return Vec::new();
    };
    let (Some(key), Some(data)) = (message["key"].as_str(), message.get("data")) else {
        return Vec::new();
    };
    let mut found = Vec::new();
    collect(key, data, 0, &mut found);
    found
}

/// Listens until the wanted sensors have been heard, or for the whole search time to list them all.
fn search(address: &str, wanted: Option<&str>) -> Result<Vec<Sensor>, &'static str> {
    let mut subscription = Subscription::open(resolve(address, MQTT_PORT)?, HISTORY_TOPIC)?;
    let started = Instant::now();
    let mut found = BTreeMap::new();
    while started.elapsed() < SEARCH_TIME && found.len() < MAX_SENSORS {
        if let Some(message) = subscription.next_message()? {
            let sensors = temperatures(&message);
            found.extend(
                sensors
                    .into_iter()
                    .map(|sensor| (sensor.key, sensor.value_c)),
            );
        }
        if wanted.is_some_and(|key| found.contains_key(key)) {
            break;
        }
    }
    Ok(found
        .into_iter()
        .map(|(key, value_c)| Sensor { key, value_c })
        .collect())
}

pub fn find_sensors(address: &str) -> Result<Vec<Sensor>, &'static str> {
    let found = search(&clean_address(address)?, None)?;
    if found.is_empty() {
        return Err("brewbloxNoSensors");
    }
    Ok(found)
}

/// The block that a value belongs to, for its name.
fn block_name(key: &str) -> &str {
    let mut parts = key.rsplit('/');
    parts.next();
    parts.next().unwrap_or(key)
}

/// Reads a new controller once, so a wrong address or key is found before it is saved.
pub fn check(new: NewController) -> Result<Checked, &'static str> {
    match new {
        NewController::Inkbird {
            name,
            address,
            device_id,
            local_key,
        } => {
            let address = clean_address(&address)?;
            let device_id = device_id.trim().to_string();
            let valid = (10..=40).contains(&device_id.len())
                && device_id
                    .chars()
                    .all(|letter| letter.is_ascii_alphanumeric());
            if !valid {
                return Err("inkbirdInvalidId");
            }
            let local_key = local_key.trim().to_string();
            let key = parse_key(&local_key)?;
            let found = resolve(&address, tuya::PORT)?;
            match tuya::read(found, &device_id, &key, None, now_seconds()) {
                // It answered, so the address and the key are right.
                Ok(_) | Err("inkbirdSensorFault") => {}
                Err(error) => return Err(error),
            }
            Ok(Checked {
                controller: Controller {
                    id: make_id("inkbird", &device_id),
                    name: clean_name(&name, "Inkbird ITC-308"),
                    source: Source::Inkbird { address, device_id },
                },
                key: Some(local_key),
            })
        }
        NewController::Brewblox {
            name,
            address,
            temperature,
            target,
        } => {
            let address = clean_address(&address)?;
            let heard = search(&address, Some(&temperature))?;
            if !heard.iter().any(|sensor| sensor.key == temperature) {
                return Err("controllerNoTemperature");
            }
            Ok(Checked {
                controller: Controller {
                    id: make_id("brewblox", &format!("{address} {temperature}")),
                    name: clean_name(&name, block_name(&temperature)),
                    source: Source::Brewblox {
                        address,
                        temperature,
                        target: target.filter(|target| !target.is_empty()),
                    },
                },
                key: None,
            })
        }
    }
}

#[derive(Default)]
struct Status {
    connected: Option<bool>,
    error: Option<&'static str>,
}

struct Running {
    controller: Controller,
    status: Arc<Mutex<Status>>,
    stopped: Arc<AtomicBool>,
}

impl Drop for Running {
    fn drop(&mut self) {
        self.stopped.store(true, Ordering::SeqCst);
    }
}

type ChangeHandler = Arc<dyn Fn(StatusChange) + Send + Sync>;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StatusChange {
    id: String,
    connected: bool,
    error: Option<&'static str>,
}

/// What the thread of one controller needs.
struct Worker {
    controller: Controller,
    status: Arc<Mutex<Status>>,
    stopped: Arc<AtomicBool>,
    on_report: ReportHandler,
    on_change: ChangeHandler,
}

impl Worker {
    fn is_stopped(&self) -> bool {
        self.stopped.load(Ordering::SeqCst)
    }

    fn wait(&self, time: Duration) {
        let started = Instant::now();
        while !self.is_stopped() && started.elapsed() < time {
            std::thread::sleep(Duration::from_millis(250));
        }
    }

    fn set_status(&self, error: Option<&'static str>) {
        let connected = error.is_none();
        {
            let mut status = self.status.lock().unwrap();
            if status.connected == Some(connected) && status.error == error {
                return;
            }
            *status = Status {
                connected: Some(connected),
                error,
            };
        }
        if !self.is_stopped() {
            (self.on_change)(StatusChange {
                id: self.controller.id.clone(),
                connected,
                error,
            });
        }
    }

    fn report(&self, kind: &'static str, temperature_c: f64, target_temperature_c: Option<f64>) {
        if self.is_stopped() {
            return;
        }
        let report = DeviceReport {
            external_id: self.controller.id.clone(),
            kind,
            transport: "wifi",
            name: self.controller.name.clone(),
            gravity: None,
            temperature_c: Some(temperature_c),
            target_temperature_c,
            battery_v: None,
            rssi: None,
        };
        if let Err(error) = (self.on_report)(report) {
            eprintln!("A temperature controller reading was not saved: {error}");
        }
    }

    fn run(&self) {
        match &self.controller.source {
            Source::Inkbird { address, device_id } => self.read_inkbird(address, device_id),
            Source::Brewblox {
                address,
                temperature,
                target,
            } => {
                while !self.is_stopped() {
                    if let Err(error) =
                        self.listen_to_brewblox(address, temperature, target.as_deref())
                    {
                        self.set_status(Some(error));
                    }
                    self.wait(RETRY_INTERVAL);
                }
            }
        }
    }

    fn read_inkbird(&self, address: &str, device_id: &str) {
        let mut version = None;
        while !self.is_stopped() {
            let result = credentials::load_controller_key(&self.controller.id)
                .map_err(|_| "inkbirdKeyMissing")
                .and_then(|key| parse_key(&key))
                .and_then(|key| {
                    let address = resolve(address, tuya::PORT)?;
                    tuya::read(address, device_id, &key, version, now_seconds())
                });
            match result {
                Ok((reading, found)) => {
                    version = Some(found);
                    self.set_status(None);
                    self.report("inkbird", reading.temperature_c, reading.target_c);
                }
                Err(error) => {
                    // An update can change the version.
                    version = None;
                    self.set_status(Some(error));
                }
            }
            self.wait(READ_INTERVAL);
        }
    }

    fn listen_to_brewblox(
        &self,
        address: &str,
        temperature: &str,
        target: Option<&str>,
    ) -> Result<(), &'static str> {
        let mut subscription = Subscription::open(resolve(address, MQTT_PORT)?, HISTORY_TOPIC)?;
        let mut last_heard = Instant::now();
        let mut last_report: Option<Instant> = None;
        let mut target_value: Option<(f64, Instant)> = None;
        while !self.is_stopped() {
            if last_heard.elapsed() > VALUE_LIFETIME {
                self.set_status(Some("controllerNoTemperature"));
            }
            let Some(message) = subscription.next_message()? else {
                continue;
            };
            let sensors = temperatures(&message);
            let value = |key: &str| {
                let sensor = sensors.iter().find(|sensor| sensor.key == key);
                sensor.map(|sensor| sensor.value_c)
            };
            if let Some(value) = target.and_then(value) {
                target_value = Some((value, Instant::now()));
            }
            let Some(value) = value(temperature) else {
                continue;
            };
            last_heard = Instant::now();
            self.set_status(None);
            if last_report.is_some_and(|time| time.elapsed() < REPORT_INTERVAL) {
                continue;
            }
            last_report = Some(Instant::now());
            let target = target_value.filter(|(_, time)| time.elapsed() < VALUE_LIFETIME);
            self.report("brewblox", value, target.map(|(value, _)| value));
        }
        Ok(())
    }
}

#[derive(Serialize, Deserialize)]
struct ControllersFile {
    format: String,
    version: u32,
    controllers: Vec<Controller>,
}

pub struct Controllers {
    path: PathBuf,
    running: Vec<Running>,
    on_report: ReportHandler,
    on_change: ChangeHandler,
}

impl Controllers {
    /// Loads saved controllers. An unreadable file is moved aside instead of being overwritten.
    pub fn load(
        path: PathBuf,
        on_report: ReportHandler,
        on_change: ChangeHandler,
    ) -> Result<Self, String> {
        let saved = match fs::read_to_string(&path) {
            Ok(text) => {
                let file = serde_json::from_str::<ControllersFile>(&text)
                    .ok()
                    .filter(|file| file.format == FORMAT && file.version == 1);
                if file.is_none() {
                    fs::rename(&path, path.with_extension("corrupt.json")).map_err(|error| {
                        format!("The controller list is unreadable and could not be moved: {error}")
                    })?;
                }
                file.map(|file| file.controllers).unwrap_or_default()
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Vec::new(),
            Err(error) => return Err(format!("Could not read the controller list: {error}")),
        };
        Ok(Self {
            path,
            running: saved.into_iter().map(Running::new).collect(),
            on_report,
            on_change,
        })
    }

    pub fn start(&self) {
        for running in &self.running {
            self.start_one(running);
        }
    }

    fn start_one(&self, running: &Running) {
        let worker = Worker {
            controller: running.controller.clone(),
            status: running.status.clone(),
            stopped: running.stopped.clone(),
            on_report: self.on_report.clone(),
            on_change: self.on_change.clone(),
        };
        let started = std::thread::Builder::new()
            .name("temperature-controller".into())
            .spawn(move || worker.run());
        if let Err(error) = started {
            eprintln!("Could not listen to a temperature controller: {error}");
        }
    }

    pub fn list(&self) -> Vec<ControllerInfo> {
        self.running
            .iter()
            .map(|running| {
                let status = running.status.lock().unwrap();
                ControllerInfo {
                    controller: running.controller.clone(),
                    connected: status.connected,
                    error: status.error,
                }
            })
            .collect()
    }

    /// Saves a controller and starts listening to it. It replaces one with the same ID, so a new address
    /// or key can be entered by adding it again.
    pub fn add(&mut self, checked: Checked) -> Result<(), &'static str> {
        let Checked { controller, key } = checked;
        let others = self
            .running
            .iter()
            .map(|running| running.controller.clone())
            .filter(|other| other.id != controller.id);
        let mut list: Vec<Controller> = others.collect();
        if list.len() >= MAX_CONTROLLERS {
            return Err("controllerTooMany");
        }
        if let Some(key) = key {
            credentials::save_controller_key(&controller.id, &key).map_err(|error| {
                eprintln!("{error}");
                "controllerNotSaved"
            })?;
        }
        list.push(controller.clone());
        self.save(&list)?;
        self.running
            .retain(|running| running.controller.id != controller.id);
        let running = Running::new(controller);
        self.start_one(&running);
        self.running.push(running);
        Ok(())
    }

    pub fn forget(&mut self, id: &str) -> Result<(), &'static str> {
        let list = self.running.iter().map(|running| &running.controller);
        let list: Vec<Controller> = list.filter(|other| other.id != id).cloned().collect();
        self.save(&list)?;
        self.running.retain(|running| running.controller.id != id);
        if let Err(error) = credentials::clear_controller_key(id) {
            eprintln!("{error}");
        }
        Ok(())
    }

    fn save(&self, controllers: &[Controller]) -> Result<(), &'static str> {
        let file = ControllersFile {
            format: FORMAT.to_string(),
            version: 1,
            controllers: controllers.to_vec(),
        };
        serde_json::to_string(&file)
            .map_err(|error| error.to_string())
            .and_then(|text| write_atomically(&self.path, &text))
            .map_err(|error| {
                eprintln!("{error}");
                "controllerNotSaved"
            })
    }
}

impl Running {
    fn new(controller: Controller) -> Self {
        Self {
            controller,
            status: Arc::default(),
            stopped: Arc::default(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mqtt::tests::fake_server;

    const MESSAGE: &str = r#"{"key":"spark-one","data":{"Beer Sensor":{"value[degC]":19.4},"Beer Setpoint":{"setting[degC]":18.0,"value[degC]":null},"Kettle":{"value[degF]":212},"Pump":{"state":1},"Broken":{"value[degC]":-300}}}"#;
    const SENSOR: &str = "spark-one/Beer Sensor/value[degC]";
    const TARGET: &str = "spark-one/Beer Setpoint/setting[degC]";

    #[test]
    fn finds_temperatures_with_their_unit() {
        let mut found = temperatures(MESSAGE.as_bytes());
        found.sort_by(|a, b| a.key.cmp(&b.key));
        let keys: Vec<_> = found.iter().map(|sensor| sensor.key.as_str()).collect();
        assert_eq!(keys, [SENSOR, TARGET, "spark-one/Kettle/value[degF]"]);
        assert!((found[2].value_c - 100.0).abs() < 1e-9);
        assert_eq!(block_name(SENSOR), "Beer Sensor");
        assert_eq!(temperatures(b"not json"), vec![]);
        assert_eq!(temperatures(br#"{"key":"a"}"#), vec![]);
    }

    #[test]
    fn only_accepts_addresses_on_the_local_network() {
        assert_eq!(
            clean_address(" http://Brewblox.local/ui ").unwrap(),
            "brewblox.local"
        );
        assert!(clean_address("192.168.1.5; rm").is_err());
        assert!(clean_address("").is_err());
        let found = resolve("192.168.1.5", 1883).unwrap();
        assert_eq!(found.to_string(), "192.168.1.5:1883");
        assert_eq!(resolve("10.0.0.2:1884", 1883).unwrap().port(), 1884);
        assert!(resolve("8.8.8.8", 1883).is_err());
        assert!(resolve("192.168.1.5:x", 1883).is_err());
    }

    #[test]
    fn listens_to_the_chosen_brewblox_sensor() {
        let address = fake_server(0, vec![MESSAGE.into()]).to_string();
        let checked = check(NewController::Brewblox {
            name: "  ".into(),
            address,
            temperature: SENSOR.into(),
            target: Some(TARGET.into()),
        })
        .unwrap();
        assert_eq!(checked.controller.name, "Beer Sensor");

        let folder = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        let path = folder.join("controllers.json");
        let reports = Arc::new(Mutex::new(Vec::new()));
        let sink = reports.clone();
        let mut controllers = Controllers::load(
            path.clone(),
            Arc::new(move |report| {
                sink.lock().unwrap().push(report);
                Ok(())
            }),
            Arc::new(|_| {}),
        )
        .unwrap();
        // The first server has served its only client.
        let mut controller = checked.controller;
        let Source::Brewblox { address, .. } = &mut controller.source else {
            panic!("not Brewblox")
        };
        *address = fake_server(0, vec![MESSAGE.into()]).to_string();
        let id = controller.id.clone();
        let key = None;
        controllers.add(Checked { controller, key }).unwrap();
        let started = Instant::now();
        while reports.lock().unwrap().is_empty() && started.elapsed() < Duration::from_secs(5) {
            std::thread::sleep(Duration::from_millis(20));
        }
        let report = reports.lock().unwrap().remove(0);
        assert_eq!(report.external_id, id);
        assert_eq!(report.temperature_c, Some(19.4));
        assert_eq!(report.target_temperature_c, Some(18.0));
        assert_eq!(controllers.list()[0].connected, Some(true));

        let saved = fs::read_to_string(&path).unwrap();
        assert!(serde_json::from_str::<ControllersFile>(&saved).is_ok());
        controllers.running.clear();
        fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn checks_an_inkbird_before_it_is_saved() {
        let add = |address: String, key: &str| {
            check(NewController::Inkbird {
                name: "Fridge".into(),
                address,
                device_id: "bf0123456789abcdefghij".into(),
                local_key: key.into(),
            })
        };
        let address = || tuya::tests::fake_controller(tuya::Version::V34, false).to_string();
        let checked = add(address(), " 0123456789abcdef ").ok().unwrap();
        assert_eq!(checked.key.as_deref(), Some("0123456789abcdef"));
        let saved = serde_json::to_string(&checked.controller).unwrap();
        assert!(!saved.contains("0123456789abcdef\""), "{saved}");
        assert_eq!(add(address(), "short").err(), Some("inkbirdInvalidKey"));
        assert_eq!(
            add(address(), "fedcba9876543210").err(),
            Some("inkbirdNoAnswer")
        );
    }
}
