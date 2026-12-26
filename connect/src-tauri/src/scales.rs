use crate::devices::iso_timestamp;
use crate::kegscale::ScaleReport;
use crate::queue::write_atomically;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::PathBuf;

pub const SCALES_FORMAT: &str = "batchlogg-connect-scales";
pub const SCALES_VERSION: u32 = 1;
/// Anyone nearby can broadcast scale advertisements, so cap how many scales are remembered.
pub const MAX_SCALES: usize = 20;
/// Only the latest weight matters for a keg, so weights are sent at most this often per scale.
pub const UPLOAD_INTERVAL_MS: u64 = 5 * 60 * 1000;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScaleSample {
    pub weight_kg: Option<f64>,
    #[serde(default)]
    pub remaining_l: Option<f64>,
    pub temperature_c: Option<f64>,
    pub battery_v: Option<f64>,
    pub rssi: Option<i32>,
    pub at_ms: u64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScaleRecord {
    pub external_id: String,
    pub name: String,
    /// The container chosen on this PC by an older version, until Batchlogg has received it.
    pub container_id: Option<String>,
    pub latest: ScaleSample,
    /// When the last uploaded weight was measured. Cleared when the next weight should be sent
    /// right away.
    pub uploaded_at_ms: Option<u64>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScaleUpload {
    #[serde(skip)]
    pub at_ms: u64,
    pub external_id: String,
    pub name: String,
    pub initial_container_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gross_weight_kg: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub remaining_l: Option<f64>,
    pub battery_v: Option<f64>,
    pub recorded_at: String,
}

#[derive(Serialize, Deserialize)]
struct ScalesFile {
    format: String,
    version: u32,
    scales: Vec<ScaleRecord>,
}

pub struct ScaleRegistry {
    path: PathBuf,
    scales: BTreeMap<String, ScaleRecord>,
}

impl ScaleRegistry {
    /// Loads saved scales. An unreadable file is moved aside instead of being overwritten.
    pub fn load(path: PathBuf) -> Result<Self, String> {
        let scales = match fs::read_to_string(&path) {
            Ok(text) => {
                match parse_scales(&text) {
                    Some(scales) => scales,
                    None => {
                        fs::rename(&path, path.with_extension("corrupt.json")).map_err(|error| {
                        format!("The scale list is unreadable and could not be moved aside: {error}")
                    })?;
                        BTreeMap::new()
                    }
                }
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => BTreeMap::new(),
            Err(error) => return Err(format!("Could not read the scale list: {error}")),
        };
        Ok(Self { path, scales })
    }

    pub fn list(&self) -> Vec<ScaleRecord> {
        self.scales.values().cloned().collect()
    }

    /// Keeps the latest weight in memory. The list is only written when a new scale appears, since
    /// scales broadcast every 30 seconds and the next broadcast replaces a lost weight.
    pub fn record(&mut self, report: ScaleReport, now_ms: u64) -> Result<(), String> {
        let round = |value: f64| (value * 1000.0).round() / 1000.0;
        let sample = ScaleSample {
            weight_kg: report.weight_kg.map(round),
            remaining_l: report.remaining_l.map(round),
            temperature_c: report.temperature_c,
            battery_v: report.battery_v,
            rssi: report.rssi,
            at_ms: now_ms,
        };
        if let Some(scale) = self.scales.get_mut(&report.external_id) {
            scale.latest = sample;
            return Ok(());
        }
        if self.scales.len() >= MAX_SCALES {
            return Err("too_many_devices".to_string());
        }
        self.scales.insert(
            report.external_id.clone(),
            ScaleRecord {
                external_id: report.external_id,
                name: report.name,
                container_id: None,
                latest: sample,
                uploaded_at_ms: None,
            },
        );
        self.save()
    }

    /// Weights to send: one per scale whose weight is new and whose interval has passed.
    pub fn due(&self) -> Vec<ScaleUpload> {
        self.scales
            .values()
            .filter_map(|scale| {
                let due = match scale.uploaded_at_ms {
                    None => true,
                    Some(uploaded) => {
                        scale.latest.at_ms.saturating_sub(uploaded) >= UPLOAD_INTERVAL_MS
                    }
                };
                due.then(|| ScaleUpload {
                    external_id: scale.external_id.clone(),
                    at_ms: scale.latest.at_ms,
                    name: scale.name.clone(),
                    initial_container_id: scale.container_id.clone(),
                    gross_weight_kg: scale.latest.weight_kg,
                    remaining_l: scale.latest.remaining_l,
                    battery_v: scale.latest.battery_v,
                    recorded_at: iso_timestamp(scale.latest.at_ms),
                })
            })
            .collect()
    }

    /// Records that a weight was sent. Batchlogg remembers the container once it accepts the weight, so
    /// a choice made in an older version is only forgotten then.
    pub fn finish(&mut self, upload: &ScaleUpload, accepted: bool) -> Result<(), String> {
        let Some(scale) = self.scales.get_mut(&upload.external_id) else {
            return Ok(());
        };
        scale.uploaded_at_ms = Some(upload.at_ms);
        if accepted {
            scale.container_id = None;
        }
        self.save()
    }

    /// Sends every scale's next weight right away, after the app starts or an account signs in.
    pub fn upload_all_next(&mut self) {
        for scale in self.scales.values_mut() {
            scale.uploaded_at_ms = None;
        }
    }

    pub fn rename(&mut self, external_id: &str, name: &str) -> Result<(), String> {
        let name = name.split_whitespace().collect::<Vec<_>>().join(" ");
        if name.is_empty() || name.chars().count() > 80 {
            return Err("Device names must be 1 to 80 characters".to_string());
        }
        let scale = self
            .scales
            .get_mut(external_id)
            .ok_or_else(|| "Unknown scale".to_string())?;
        scale.name = name;
        self.save()
    }

    pub fn forget(&mut self, external_id: &str) -> Result<(), String> {
        if self.scales.remove(external_id).is_none() {
            return Ok(());
        }
        self.save()
    }

    /// Taproom containers belong to the signed-in account, so a remaining choice is dropped on sign-out.
    pub fn clear_assignments(&mut self) -> Result<(), String> {
        if self
            .scales
            .values()
            .all(|scale| scale.container_id.is_none())
        {
            return Ok(());
        }
        for scale in self.scales.values_mut() {
            scale.container_id = None;
        }
        self.save()
    }

    fn save(&self) -> Result<(), String> {
        let file = ScalesFile {
            format: SCALES_FORMAT.to_string(),
            version: SCALES_VERSION,
            scales: self.list(),
        };
        let text = serde_json::to_string(&file).map_err(|error| error.to_string())?;
        write_atomically(&self.path, &text)
    }
}

fn parse_scales(text: &str) -> Option<BTreeMap<String, ScaleRecord>> {
    let file: ScalesFile = serde_json::from_str(text).ok()?;
    if file.format != SCALES_FORMAT || file.version != SCALES_VERSION {
        return None;
    }
    Some(
        file.scales
            .into_iter()
            .map(|scale| (scale.external_id.clone(), scale))
            .collect(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    const KEG: &str = "11111111-1111-4111-8111-111111111111";

    fn temp_path() -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "batchlogg-connect-scales-{}",
            uuid::Uuid::new_v4().simple()
        ));
        fs::create_dir_all(&dir).unwrap();
        dir.join("scales.json")
    }

    fn report(id: &str, weight_kg: f64) -> ScaleReport {
        ScaleReport {
            external_id: id.to_string(),
            name: "KegScale 8366".to_string(),
            weight_kg: Some(weight_kg),
            remaining_l: None,
            temperature_c: Some(4.0),
            battery_v: Some(3.9),
            rssi: Some(-70),
        }
    }

    #[test]
    fn sends_every_scale_once_per_interval() {
        let path = temp_path();
        let mut registry = ScaleRegistry::load(path.clone()).unwrap();
        registry.record(report("a", 20.0), 1_000).unwrap();
        registry.rename("a", "  CO2   scale ").unwrap();
        let first = registry.due();
        assert_eq!(first.len(), 1, "a new scale is sent right away");
        assert_eq!(first[0].name, "CO2 scale");
        registry.finish(&first[0], true).unwrap();

        registry
            .record(report("a", 19.5), 1_000 + UPLOAD_INTERVAL_MS - 1)
            .unwrap();
        assert!(registry.due().is_empty());
        registry.upload_all_next();
        assert_eq!(registry.due().len(), 1);
        registry.finish(&first[0], true).unwrap();
        registry
            .record(report("a", 19.0), 1_000 + UPLOAD_INTERVAL_MS)
            .unwrap();
        assert_eq!(registry.due()[0].gross_weight_kg, Some(19.0));
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn a_choice_from_an_older_version_is_kept_until_batchlogg_accepts_it() {
        let path = temp_path();
        let saved = format!(
            r#"{{"format":"{SCALES_FORMAT}","version":1,"scales":[{{"externalId":"a","name":"KegScale","containerId":"{KEG}","latest":{{"weightKg":20.0,"temperatureC":null,"batteryV":null,"rssi":null,"atMs":1000}},"uploadedAtMs":null,"needsTare":true}}]}}"#
        );
        fs::write(&path, &saved).unwrap();
        let mut registry = ScaleRegistry::load(path.clone()).unwrap();
        let upload = registry.due().remove(0);
        assert_eq!(upload.initial_container_id.as_deref(), Some(KEG));
        registry.finish(&upload, false).unwrap();
        assert_eq!(registry.list()[0].container_id.as_deref(), Some(KEG));
        registry.finish(&upload, true).unwrap();
        let reloaded = ScaleRegistry::load(path.clone()).unwrap().list();
        assert_eq!(reloaded[0].container_id, None);

        fs::write(&path, &saved).unwrap();
        let mut registry = ScaleRegistry::load(path.clone()).unwrap();
        registry.clear_assignments().unwrap();
        assert_eq!(registry.list()[0].container_id, None);
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn caps_how_many_scales_are_remembered() {
        let path = temp_path();
        let mut registry = ScaleRegistry::load(path.clone()).unwrap();
        for index in 0..MAX_SCALES {
            registry
                .record(report(&format!("s{index}"), 1.0), 0)
                .unwrap();
        }
        assert!(registry.record(report("extra", 1.0), 0).is_err());
        registry.record(report("s0", 2.0), 1).unwrap();
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }
}
