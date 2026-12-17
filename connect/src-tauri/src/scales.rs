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
    pub weight_kg: f64,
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
    /// The taproom keg or gas cylinder standing on the scale.
    pub container_id: Option<String>,
    pub latest: ScaleSample,
    /// When the last uploaded weight was measured. Cleared when the scale is moved to another
    /// container so the next weight is sent right away.
    pub uploaded_at_ms: Option<u64>,
    /// Set when Batchlogg needs the container's empty weight before it can use this scale.
    #[serde(default)]
    pub needs_tare: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScaleUpload {
    #[serde(skip)]
    pub external_id: String,
    #[serde(skip)]
    pub at_ms: u64,
    pub container_id: String,
    pub gross_weight_kg: f64,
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
            Ok(text) => match parse_scales(&text) {
                Some(scales) => scales,
                None => {
                    fs::rename(&path, path.with_extension("corrupt.json")).map_err(|error| {
                        format!("The scale list is unreadable and could not be moved aside: {error}")
                    })?;
                    BTreeMap::new()
                }
            },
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
        let sample = ScaleSample {
            weight_kg: (report.weight_kg * 1000.0).round() / 1000.0,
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
                needs_tare: false,
            },
        );
        self.save()
    }

    /// Weights to send: one per assigned scale whose weight is new and whose interval has passed.
    pub fn due(&self) -> Vec<ScaleUpload> {
        self.scales
            .values()
            .filter_map(|scale| {
                let container_id = scale.container_id.clone()?;
                let due = match scale.uploaded_at_ms {
                    None => true,
                    Some(uploaded) => {
                        scale.latest.at_ms.saturating_sub(uploaded) >= UPLOAD_INTERVAL_MS
                    }
                };
                due.then(|| ScaleUpload {
                    external_id: scale.external_id.clone(),
                    at_ms: scale.latest.at_ms,
                    container_id,
                    gross_weight_kg: scale.latest.weight_kg,
                    recorded_at: iso_timestamp(scale.latest.at_ms),
                })
            })
            .collect()
    }

    /// Records the server's answer for a sent weight. A container that no longer exists is
    /// unassigned; one without an empty weight is retried after the next interval.
    pub fn finish(&mut self, upload: &ScaleUpload, rejection: Option<&str>) -> Result<(), String> {
        let Some(scale) = self.scales.get_mut(&upload.external_id) else {
            return Ok(());
        };
        if scale.container_id.as_deref() != Some(upload.container_id.as_str()) {
            return Ok(());
        }
        scale.uploaded_at_ms = Some(upload.at_ms);
        scale.needs_tare = rejection == Some("missing_tare");
        if rejection == Some("container_not_found") {
            scale.container_id = None;
        }
        self.save()
    }

    /// Puts a scale under a taproom container. A container can only stand on one scale, so any
    /// other scale under it is unassigned.
    pub fn assign(&mut self, external_id: &str, container_id: Option<String>) -> Result<(), String> {
        let container_id = container_id
            .map(|id| id.trim().to_lowercase())
            .filter(|id| !id.is_empty());
        if container_id
            .as_deref()
            .is_some_and(|id| uuid::Uuid::parse_str(id).is_err())
        {
            return Err("Invalid keg".to_string());
        }
        if !self.scales.contains_key(external_id) {
            return Err("Unknown scale".to_string());
        }
        for scale in self.scales.values_mut() {
            if scale.external_id == external_id {
                if scale.container_id != container_id {
                    scale.uploaded_at_ms = None;
                    scale.needs_tare = false;
                }
                scale.container_id = container_id.clone();
            } else if container_id.is_some() && scale.container_id == container_id {
                scale.container_id = None;
                scale.needs_tare = false;
            }
        }
        self.save()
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

    /// Taproom containers belong to the signed-in account, so assignments are dropped on sign-out.
    pub fn clear_assignments(&mut self) -> Result<(), String> {
        if self.scales.values().all(|scale| scale.container_id.is_none()) {
            return Ok(());
        }
        for scale in self.scales.values_mut() {
            scale.container_id = None;
            scale.uploaded_at_ms = None;
            scale.needs_tare = false;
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
            weight_kg,
            temperature_c: Some(4.0),
            battery_v: Some(3.9),
            rssi: Some(-70),
        }
    }

    #[test]
    fn sends_assigned_weights_once_per_interval() {
        let path = temp_path();
        let mut registry = ScaleRegistry::load(path.clone()).unwrap();
        registry.record(report("a", 20.0), 1_000).unwrap();
        assert!(registry.due().is_empty(), "unassigned scales are not sent");

        registry.assign("a", Some(KEG.to_uppercase())).unwrap();
        let first = registry.due();
        assert_eq!(first.len(), 1, "the first weight after assignment is sent right away");
        assert_eq!(first[0].container_id, KEG);
        registry.finish(&first[0], None).unwrap();

        registry.record(report("a", 19.5), 1_000 + UPLOAD_INTERVAL_MS - 1).unwrap();
        assert!(registry.due().is_empty());
        registry.record(report("a", 19.0), 1_000 + UPLOAD_INTERVAL_MS).unwrap();
        let next = registry.due();
        assert_eq!(next[0].gross_weight_kg, 19.0);

        registry.finish(&next[0], Some("missing_tare")).unwrap();
        assert!(registry.list()[0].needs_tare);
        registry.record(report("a", 19.0), 1_000 + 3 * UPLOAD_INTERVAL_MS).unwrap();
        let retry = registry.due();
        registry.finish(&retry[0], Some("container_not_found")).unwrap();
        assert_eq!(registry.list()[0].container_id, None);
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn a_container_stands_on_one_scale_and_sign_out_clears_assignments() {
        let path = temp_path();
        let mut registry = ScaleRegistry::load(path.clone()).unwrap();
        registry.record(report("a", 20.0), 0).unwrap();
        registry.record(report("b", 5.0), 0).unwrap();
        assert!(registry.assign("a", Some("keg-1".into())).is_err());
        registry.assign("a", Some(KEG.into())).unwrap();
        registry.assign("b", Some(KEG.into())).unwrap();
        let scales = registry.list();
        assert_eq!(scales[0].container_id, None);
        assert_eq!(scales[1].container_id.as_deref(), Some(KEG));

        registry.rename("b", "  CO2   scale ").unwrap();
        registry.clear_assignments().unwrap();
        let reloaded = ScaleRegistry::load(path.clone()).unwrap().list();
        assert_eq!(reloaded[1].container_id, None);
        assert_eq!(reloaded[1].name, "CO2 scale");
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn caps_how_many_scales_are_remembered() {
        let path = temp_path();
        let mut registry = ScaleRegistry::load(path.clone()).unwrap();
        for index in 0..MAX_SCALES {
            registry.record(report(&format!("s{index}"), 1.0), 0).unwrap();
        }
        assert!(registry.record(report("extra", 1.0), 0).is_err());
        registry.record(report("s0", 2.0), 1).unwrap();
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }
}
