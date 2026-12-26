use serde::{Deserialize, Serialize};
use std::collections::{HashSet, VecDeque};
use std::fs;
use std::path::{Path, PathBuf};

pub const QUEUE_FORMAT: &str = "batchlogg-connect-upload-queue";
pub const QUEUE_VERSION: u32 = 1;
/// Roughly a week of readings from several hydrometers; the oldest readings are dropped first.
pub const MAX_QUEUED_READINGS: usize = 10_000;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QueuedDevice {
    pub external_id: String,
    pub kind: String,
    pub transport: String,
    pub name: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QueuedReading {
    pub id: String,
    /// Only set on readings queued by Connect 0.1.4 or older, where the batch was chosen on this PC.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub batch_id: Option<String>,
    /// The batch chosen before Connect was updated, passed on until Batchlogg has it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub initial_batch_id: Option<String>,
    /// Missing for temperature controllers.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sg: Option<f64>,
    pub temperature_c: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target_temperature_c: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub battery_v: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rssi: Option<i32>,
    pub recorded_at: String,
    pub device: QueuedDevice,
}

#[derive(Serialize, Deserialize)]
struct QueueFile {
    format: String,
    version: u32,
    readings: Vec<QueuedReading>,
}

pub struct UploadQueue {
    path: PathBuf,
    readings: VecDeque<QueuedReading>,
}

impl UploadQueue {
    /// Loads the queue from disk. A missing file starts an empty queue; an unreadable one is moved
    /// aside instead of being overwritten so it can be inspected later.
    pub fn load(path: PathBuf) -> Result<Self, String> {
        let readings = match fs::read_to_string(&path) {
            Ok(text) => {
                match parse_queue(&text) {
                    Some(readings) => readings,
                    None => {
                        let aside = path.with_extension("corrupt.json");
                        fs::rename(&path, &aside).map_err(|error| {
                        format!("The upload queue is unreadable and could not be moved aside: {error}")
                    })?;
                        VecDeque::new()
                    }
                }
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => VecDeque::new(),
            Err(error) => return Err(format!("Could not read the upload queue: {error}")),
        };
        Ok(Self { path, readings })
    }

    pub fn len(&self) -> usize {
        self.readings.len()
    }

    pub fn is_empty(&self) -> bool {
        self.readings.is_empty()
    }

    pub fn push(&mut self, reading: QueuedReading) -> Result<(), String> {
        if self.readings.iter().any(|queued| queued.id == reading.id) {
            return Ok(());
        }
        self.readings.push_back(reading);
        while self.readings.len() > MAX_QUEUED_READINGS {
            self.readings.pop_front();
        }
        self.save()
    }

    pub fn next_batch(&self, limit: usize) -> Vec<QueuedReading> {
        self.readings.iter().take(limit).cloned().collect()
    }

    pub fn remove(&mut self, ids: &HashSet<String>) -> Result<(), String> {
        if ids.is_empty() {
            return Ok(());
        }
        let before = self.readings.len();
        self.readings
            .retain(|reading| !ids.contains(&reading.id.to_lowercase()));
        if self.readings.len() == before {
            return Ok(());
        }
        self.save()
    }

    pub fn clear(&mut self) -> Result<(), String> {
        self.readings.clear();
        self.save()
    }

    fn save(&self) -> Result<(), String> {
        let file = QueueFile {
            format: QUEUE_FORMAT.to_string(),
            version: QUEUE_VERSION,
            readings: self.readings.iter().cloned().collect(),
        };
        let text = serde_json::to_string(&file).map_err(|error| error.to_string())?;
        write_atomically(&self.path, &text)
    }
}

fn parse_queue(text: &str) -> Option<VecDeque<QueuedReading>> {
    let file: QueueFile = serde_json::from_str(text).ok()?;
    if file.format != QUEUE_FORMAT || file.version != QUEUE_VERSION {
        return None;
    }
    Some(file.readings.into())
}

pub fn write_atomically(path: &Path, text: &str) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|error| format!("Could not create {}: {error}", parent.display()))?;
    }
    let temporary = path.with_extension(format!("{}.tmp", uuid::Uuid::new_v4().simple()));
    fs::write(&temporary, text)
        .map_err(|error| format!("Could not write {}: {error}", temporary.display()))?;
    fs::rename(&temporary, path).map_err(|error| {
        let _ = fs::remove_file(&temporary);
        format!("Could not save {}: {error}", path.display())
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn reading(id: &str) -> QueuedReading {
        QueuedReading {
            id: id.to_string(),
            batch_id: Some("11111111-1111-4111-8111-111111111111".to_string()),
            initial_batch_id: None,
            sg: Some(1.012),
            temperature_c: Some(19.5),
            target_temperature_c: None,
            battery_v: None,
            rssi: None,
            recorded_at: "2026-12-17T09:00:00.000Z".to_string(),
            device: QueuedDevice {
                external_id: "tilt-red".to_string(),
                kind: "tilt".to_string(),
                transport: "bluetooth".to_string(),
                name: "Tilt Red".to_string(),
            },
        }
    }

    fn temp_path(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "batchlogg-connect-test-{}",
            uuid::Uuid::new_v4().simple()
        ));
        fs::create_dir_all(&dir).unwrap();
        dir.join(name)
    }

    #[test]
    fn persists_and_reloads_readings() {
        let path = temp_path("upload-queue.json");
        let mut queue = UploadQueue::load(path.clone()).unwrap();
        queue.push(reading("a")).unwrap();
        queue.push(reading("b")).unwrap();
        queue.push(reading("a")).unwrap();

        let reloaded = UploadQueue::load(path.clone()).unwrap();
        assert_eq!(reloaded.len(), 2);
        assert_eq!(reloaded.next_batch(1), vec![reading("a")]);
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn keeps_readings_queued_by_older_versions() {
        let path = temp_path("upload-queue.json");
        fs::write(
            &path,
            r#"{"format":"batchlogg-connect-upload-queue","version":1,"readings":[{"id":"a","batchId":"11111111-1111-4111-8111-111111111111","sg":1.012,"temperatureC":19.5,"recordedAt":"2026-12-17T09:00:00.000Z","device":{"externalId":"tilt-red","kind":"tilt","transport":"bluetooth","name":"Tilt Red"}}]}"#,
        )
        .unwrap();
        let queue = UploadQueue::load(path.clone()).unwrap();
        assert_eq!(queue.next_batch(10), vec![reading("a")]);
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn removes_uploaded_readings_case_insensitively() {
        let path = temp_path("upload-queue.json");
        let mut queue = UploadQueue::load(path.clone()).unwrap();
        queue.push(reading("a")).unwrap();
        queue.push(reading("b")).unwrap();
        queue.remove(&HashSet::from(["a".to_string()])).unwrap();

        let reloaded = UploadQueue::load(path.clone()).unwrap();
        assert_eq!(reloaded.next_batch(10), vec![reading("b")]);
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn persists_simulated_gravitymon_wifi_readings_through_the_upload_queue() {
        let path = temp_path("upload-queue.json");
        let reading = QueuedReading {
            id: "123e4567-e89b-42d3-a456-426614174000".to_string(),
            batch_id: Some("11111111-1111-4111-8111-111111111111".to_string()),
            initial_batch_id: None,
            sg: Some(1.046),
            target_temperature_c: None,
            temperature_c: Some(20.1),
            battery_v: Some(4.08),
            rssi: Some(-60),
            recorded_at: "2026-12-17T09:00:00.000Z".to_string(),
            device: QueuedDevice {
                external_id: "gravitymon-simulator".to_string(),
                kind: "gravitymon".to_string(),
                transport: "wifi".to_string(),
                name: "Simulated GravityMon".to_string(),
            },
        };
        let mut queue = UploadQueue::load(path.clone()).unwrap();

        queue.push(reading.clone()).unwrap();

        let reloaded = UploadQueue::load(path.clone()).unwrap();
        assert_eq!(reloaded.len(), 1);
        assert_eq!(reloaded.next_batch(100), vec![reading]);
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn drops_oldest_readings_beyond_the_cap() {
        let path = temp_path("upload-queue.json");
        let mut queue = UploadQueue::load(path.clone()).unwrap();
        for index in 0..MAX_QUEUED_READINGS {
            queue.readings.push_back(reading(&index.to_string()));
        }
        queue.push(reading("newest")).unwrap();

        assert_eq!(queue.len(), MAX_QUEUED_READINGS);
        assert_eq!(queue.next_batch(1)[0].id, "1");
        assert_eq!(queue.readings.back().unwrap().id, "newest");
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn moves_unrecognized_queue_files_aside() {
        let path = temp_path("upload-queue.json");
        fs::write(
            &path,
            r#"{"format":"something-else","version":1,"readings":[]}"#,
        )
        .unwrap();

        let queue = UploadQueue::load(path.clone()).unwrap();
        assert!(queue.is_empty());
        assert!(!path.exists());
        assert!(path.with_extension("corrupt.json").exists());
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }
}
