//! The tray icon and its menu, which shows the version and the devices that are active now.

use crate::devices::DeviceRecord;
use crate::jump_list;
use crate::scales::ScaleRecord;
use serde::Deserialize;
use std::sync::Mutex;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Wry};

const MAX_LISTED: usize = 15;
const MAX_LABEL: usize = 60;
/// Hydrometers broadcast every few seconds and scales every 30 seconds.
const BLUETOOTH_ACTIVE_MS: u64 = 2 * 60 * 1000;
/// Most Wi-Fi devices send every 15 minutes, so one missed reading is fine.
const WIFI_ACTIVE_MS: u64 = 35 * 60 * 1000;
/// The version, the connection, a line and the heading come before the devices.
const FIRST_DEVICE: usize = 4;

/// The connection to Batchlogg.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Connection {
    SignedOut,
    Connected,
    /// With the number of readings that wait to be sent.
    Offline(usize),
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Labels {
    show: String,
    quit: String,
    active: String,
    none: String,
    /// With {count} for how many are left out.
    more: String,
    signed_out: String,
    connected: String,
    offline: String,
    /// With {count} for how many readings are waiting.
    offline_waiting: String,
}

impl Default for Labels {
    fn default() -> Self {
        Self {
            show: "Open Batchlogg Connect".into(),
            quit: "Quit Batchlogg Connect".into(),
            active: "Active devices".into(),
            none: "No active devices".into(),
            more: "{count} more".into(),
            signed_out: "Not logged in".into(),
            connected: "Connected to Batchlogg".into(),
            offline: "No connection to Batchlogg".into(),
            offline_waiting: "No connection to Batchlogg ({count} readings waiting)".into(),
        }
    }
}

struct Items {
    connection: MenuItem<Wry>,
    heading: MenuItem<Wry>,
    show: MenuItem<Wry>,
    quit: MenuItem<Wry>,
    devices: Vec<MenuItem<Wry>>,
    texts: Vec<String>,
}

pub struct Tray {
    menu: Menu<Wry>,
    items: Mutex<Items>,
    labels: Mutex<Labels>,
    /// Cameras are only known to the window, which tells when one is shared.
    cameras: Mutex<Vec<String>>,
}

/// Windows underlines the letter after a single ampersand.
fn clean(text: &str) -> String {
    let short: String = text.trim().chars().take(MAX_LABEL).collect();
    short.replace('&', "&&")
}

/// The names of the devices that have been heard from lately.
pub fn active_names(
    devices: &[DeviceRecord],
    scales: &[ScaleRecord],
    cameras: &[String],
    now_ms: u64,
) -> Vec<String> {
    let recent = |at_ms: u64, limit: u64| now_ms.saturating_sub(at_ms) <= limit;
    let mut names: Vec<String> = devices
        .iter()
        .filter(|device| {
            let bluetooth = device.transport == "bluetooth";
            let limit = if bluetooth {
                BLUETOOTH_ACTIVE_MS
            } else {
                WIFI_ACTIVE_MS
            };
            recent(device.latest.at_ms, limit)
        })
        .map(|device| device.name.clone())
        .chain(
            scales
                .iter()
                .filter(|scale| recent(scale.latest.at_ms, BLUETOOTH_ACTIVE_MS))
                .map(|scale| scale.name.clone()),
        )
        .collect();
    names.sort_by_key(|name| name.to_lowercase());
    names.extend(cameras.iter().cloned());
    names
}

fn connection_line(connection: Connection, labels: &Labels) -> String {
    match connection {
        Connection::SignedOut => labels.signed_out.clone(),
        Connection::Connected => labels.connected.clone(),
        Connection::Offline(0) => labels.offline.clone(),
        Connection::Offline(count) => labels
            .offline_waiting
            .replace("{count}", &count.to_string()),
    }
}

fn device_lines(names: &[String], labels: &Labels) -> Vec<String> {
    let mut lines: Vec<String> = names.iter().take(MAX_LISTED).cloned().collect();
    if names.len() > MAX_LISTED {
        let count = (names.len() - MAX_LISTED).to_string();
        lines.push(labels.more.replace("{count}", &count));
    }
    lines
}

impl Tray {
    pub fn create(
        app: &AppHandle,
        show_window: fn(&AppHandle),
        quit_app: fn(&AppHandle),
    ) -> tauri::Result<Self> {
        let labels = Labels::default();
        let fixed = |id: &str, text: &str| MenuItem::with_id(app, id, text, false, None::<&str>);
        let version = fixed(
            "version",
            &format!("Batchlogg Connect {}", app.package_info().version),
        )?;
        // The first check follows in a few seconds.
        let connection = fixed("connection", "…")?;
        let heading = fixed("devices", &labels.none)?;
        let show = MenuItem::with_id(app, "show", &labels.show, true, None::<&str>)?;
        let quit = MenuItem::with_id(app, "quit", &labels.quit, true, None::<&str>)?;
        let menu = Menu::with_items(
            app,
            &[
                &version,
                &connection,
                &PredefinedMenuItem::separator(app)?,
                &heading,
                &PredefinedMenuItem::separator(app)?,
                &show,
                &quit,
            ],
        )?;
        let mut tray = TrayIconBuilder::with_id("main")
            .tooltip("Batchlogg Connect")
            .menu(&menu)
            .show_menu_on_left_click(false)
            .on_menu_event(move |app, event| match event.id.as_ref() {
                "quit" => quit_app(app),
                _ => show_window(app),
            })
            .on_tray_icon_event(move |tray, event| {
                if let TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                } = event
                {
                    show_window(tray.app_handle());
                }
            });
        if let Some(icon) = app.default_window_icon() {
            tray = tray.icon(icon.clone());
        }
        tray.build(app)?;
        Ok(Self {
            menu,
            items: Mutex::new(Items {
                connection,
                heading,
                show,
                quit,
                devices: Vec::new(),
                texts: Vec::new(),
            }),
            labels: Mutex::new(labels),
            cameras: Mutex::default(),
        })
    }

    pub fn set_labels(&self, labels: Labels) {
        *self.labels.lock().unwrap() = labels;
    }

    pub fn set_cameras(&self, names: Vec<String>) {
        *self.cameras.lock().unwrap() = names;
    }

    pub fn cameras(&self) -> Vec<String> {
        self.cameras.lock().unwrap().clone()
    }

    /// The same content for the menu on the taskbar button.
    pub fn jump_list(
        &self,
        app: &AppHandle,
        connection: Connection,
        names: &[String],
    ) -> jump_list::Content {
        let labels = self.labels.lock().unwrap().clone();
        let heading = if names.is_empty() {
            &labels.none
        } else {
            &labels.active
        };
        jump_list::Content {
            version: format!("Batchlogg Connect {}", app.package_info().version),
            connection: connection_line(connection, &labels),
            devices_heading: heading.clone(),
            devices: names.to_vec(),
            quit: labels.quit,
        }
    }

    /// Changes the texts in place, so an open menu is not closed. Must not be called on the main thread,
    /// which makes the changes.
    pub fn update(
        &self,
        app: &AppHandle,
        connection: Connection,
        names: &[String],
    ) -> tauri::Result<()> {
        let labels = self.labels.lock().unwrap().clone();
        let lines = device_lines(names, &labels);
        let heading = if lines.is_empty() {
            &labels.none
        } else {
            &labels.active
        };
        let mut texts = vec![
            clean(heading),
            clean(&labels.show),
            clean(&labels.quit),
            clean(&connection_line(connection, &labels)),
        ];
        let lines: Vec<String> = lines.iter().map(|line| clean(line)).collect();
        texts.extend(lines.iter().cloned());
        let mut items = self.items.lock().unwrap();
        if items.texts == texts {
            return Ok(());
        }
        items.heading.set_text(&texts[0])?;
        items.show.set_text(&texts[1])?;
        items.quit.set_text(&texts[2])?;
        items.connection.set_text(&texts[3])?;
        while items.devices.len() > lines.len() {
            self.menu
                .remove_at(FIRST_DEVICE + items.devices.len() - 1)?;
            items.devices.pop();
        }
        for (index, line) in lines.iter().enumerate() {
            match items.devices.get(index) {
                Some(item) => item.set_text(line)?,
                None => {
                    let id = format!("device-{index}");
                    let item = MenuItem::with_id(app, id, line, true, None::<&str>)?;
                    self.menu.insert(&item, FIRST_DEVICE + index)?;
                    items.devices.push(item);
                }
            }
        }
        items.texts = texts;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::devices::DeviceSample;
    use crate::scales::ScaleSample;

    fn device(name: &str, transport: &str, at_ms: u64) -> DeviceRecord {
        DeviceRecord {
            external_id: name.into(),
            kind: "other".into(),
            transport: transport.into(),
            name: name.into(),
            batch_id: None,
            gravity_unit: None,
            latest: DeviceSample {
                sg: None,
                temperature_c: Some(18.0),
                target_temperature_c: None,
                battery_v: None,
                rssi: None,
                at_ms,
            },
            history: Vec::new(),
            upload_next: false,
        }
    }

    #[test]
    fn lists_only_devices_heard_from_lately() {
        let now = 100 * 60 * 1000;
        let minutes = |ago: u64| now - ago * 60 * 1000;
        let devices = [
            device("Tilt Red", "bluetooth", minutes(1)),
            device("Tilt Blue", "bluetooth", minutes(5)),
            device("fridge", "wifi", minutes(20)),
            device("iSpindel", "wifi", minutes(40)),
        ];
        let scale = ScaleRecord {
            external_id: "a".into(),
            name: "KegScale".into(),
            container_id: None,
            latest: ScaleSample {
                weight_kg: Some(1.0),
                remaining_l: None,
                temperature_c: None,
                battery_v: None,
                rssi: None,
                at_ms: minutes(0),
            },
            uploaded_at_ms: None,
        };
        assert_eq!(
            active_names(&devices, &[scale], &["Camera".into()], now),
            ["fridge", "KegScale", "Tilt Red", "Camera"]
        );
    }

    #[test]
    fn says_how_many_readings_wait() {
        let labels = Labels::default();
        let line = |connection| connection_line(connection, &labels);
        assert_eq!(line(Connection::Connected), "Connected to Batchlogg");
        assert_eq!(line(Connection::Offline(0)), "No connection to Batchlogg");
        assert_eq!(
            line(Connection::Offline(12)),
            "No connection to Batchlogg (12 readings waiting)"
        );
        assert_eq!(line(Connection::SignedOut), "Not logged in");
    }

    #[test]
    fn shortens_long_lists_and_shows_ampersands() {
        let names: Vec<String> = (0..17).map(|index| format!("Device {index}")).collect();
        let lines = device_lines(&names, &Labels::default());
        assert_eq!(lines.len(), MAX_LISTED + 1);
        assert_eq!(lines[MAX_LISTED], "2 more");
        assert_eq!(clean(" Hops & malt "), "Hops && malt");
    }
}
