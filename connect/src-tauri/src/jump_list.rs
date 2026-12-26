//! The menu Windows shows for a right-click on the taskbar button. It has the same content as the tray menu.
//! Windows adds rows for opening, pinning and closing Connect itself.

/// Quits the Connect that is running, when Connect is started with it.
pub const QUIT_ARG: &str = "--quit";

/// The texts to show.
#[derive(Clone, Debug, PartialEq)]
pub struct Content {
    /// The version, shown as a heading.
    pub version: String,
    pub connection: String,
    /// A heading for the devices, or that there are none.
    pub devices_heading: String,
    pub devices: Vec<String>,
    pub quit: String,
}

#[derive(Default)]
pub struct JumpList {
    shown: Option<Content>,
}

impl JumpList {
    /// Changes the menu when the content is new. Windows keeps it until it is replaced or cleared.
    pub fn update(&mut self, app_id: &str, content: Content) -> Result<(), String> {
        if self.shown.as_ref() == Some(&content) {
            return Ok(());
        }
        let (id, next) = (app_id.to_string(), content.clone());
        on_com_thread(move || platform::show(&id, &next))?;
        self.shown = Some(content);
        Ok(())
    }
}

/// Removes the menu, so it does not show old devices for a Connect that is not running.
pub fn clear(app_id: &str) {
    let id = app_id.to_string();
    if let Err(error) = on_com_thread(move || platform::clear(&id)) {
        eprintln!("Could not clear the taskbar menu: {error}");
    }
}

/// Gives the window, the shortcuts and the menu the same identity, which the installer also uses. Must be
/// called before a window is made.
pub fn set_app_id(app_id: &str) {
    if let Err(error) = platform::set_app_id(app_id) {
        eprintln!("Could not set the taskbar identity: {error}");
    }
}

/// The menu needs a kind of thread that the async runtime does not have.
fn on_com_thread(work: impl FnOnce() -> Result<(), String> + Send + 'static) -> Result<(), String> {
    std::thread::spawn(work)
        .join()
        .map_err(|_| "The taskbar menu failed".to_string())?
}

#[cfg(windows)]
mod platform {
    use super::{Content, QUIT_ARG};
    use windows::Win32::Foundation::PROPERTYKEY;
    use windows::Win32::System::Com::StructuredStorage::PROPVARIANT;
    use windows::Win32::System::Com::{
        CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, CoCreateInstance, CoInitializeEx,
        CoUninitialize,
    };
    use windows::Win32::UI::Shell::Common::{IObjectArray, IObjectCollection};
    use windows::Win32::UI::Shell::PropertiesSystem::IPropertyStore;
    use windows::Win32::UI::Shell::{
        DestinationList, EnumerableObjectCollection, ICustomDestinationList, IShellLinkW,
        SetCurrentProcessExplicitAppUserModelID, ShellLink,
    };
    use windows::core::{GUID, HSTRING, Interface, Result};

    const TITLE: PROPERTYKEY = PROPERTYKEY {
        fmtid: GUID::from_u128(0xf29f85e0_4ff9_1068_ab91_08002b27b3d9),
        pid: 2,
    };
    const MAX_ARGUMENTS: usize = 1024;

    struct Com;

    impl Com {
        fn start() -> Result<Self> {
            unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) }.ok()?;
            Ok(Self)
        }
    }

    impl Drop for Com {
        fn drop(&mut self) {
            unsafe { CoUninitialize() };
        }
    }

    pub fn set_app_id(app_id: &str) -> std::result::Result<(), String> {
        unsafe { SetCurrentProcessExplicitAppUserModelID(&HSTRING::from(app_id)) }
            .map_err(|error| error.to_string())
    }

    pub fn clear(app_id: &str) -> std::result::Result<(), String> {
        let run = || -> Result<()> {
            let _com = Com::start()?;
            let list: ICustomDestinationList =
                unsafe { CoCreateInstance(&DestinationList, None, CLSCTX_INPROC_SERVER) }?;
            unsafe { list.DeleteList(&HSTRING::from(app_id)) }
        };
        run().map_err(|error| error.to_string())
    }

    pub fn show(app_id: &str, content: &Content) -> std::result::Result<(), String> {
        build(app_id, content).map_err(|error| error.to_string())
    }

    fn build(app_id: &str, content: &Content) -> Result<()> {
        let _com = Com::start()?;
        unsafe {
            let list: ICustomDestinationList =
                CoCreateInstance(&DestinationList, None, CLSCTX_INPROC_SERVER)?;
            list.SetAppID(&HSTRING::from(app_id))?;
            let mut slots = 0;
            let removed = removed_arguments(&list.BeginList::<IObjectArray>(&mut slots)?);

            // Every row starts Connect, which shows the window that is already open.
            let mut status = vec![(content.connection.as_str(), "--show=connection".to_string())];
            if content.devices.is_empty() {
                status.push((&content.devices_heading, "--show=devices".to_string()));
            }
            let devices: Vec<_> = content
                .devices
                .iter()
                .take((slots as usize).saturating_sub(status.len()))
                .enumerate()
                .map(|(index, name)| (name.as_str(), format!("--show=device-{index}")))
                .collect();
            for (heading, rows) in [
                (&content.version, status),
                (&content.devices_heading, devices),
            ] {
                // Windows refuses the whole group when it has a row the user has just removed.
                let rows: Vec<_> = rows
                    .into_iter()
                    .filter(|(_, arguments)| !removed.contains(arguments))
                    .collect();
                if rows.is_empty() {
                    continue;
                }
                // Also refused when the user has turned off recent items in Windows.
                if let Err(error) = list.AppendCategory(&HSTRING::from(heading), &links(&rows)?) {
                    eprintln!("Windows did not accept a group in the taskbar menu: {error}");
                }
            }
            list.AddUserTasks(&links(&[(&content.quit, QUIT_ARG.to_string())])?)?;
            list.CommitList()
        }
    }

    fn links(rows: &[(&str, String)]) -> Result<IObjectArray> {
        let program = HSTRING::from(std::env::current_exe().unwrap_or_default().as_path());
        unsafe {
            let collection: IObjectCollection =
                CoCreateInstance(&EnumerableObjectCollection, None, CLSCTX_INPROC_SERVER)?;
            for (title, arguments) in rows {
                let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
                link.SetPath(&program)?;
                link.SetArguments(&HSTRING::from(arguments))?;
                link.SetIconLocation(&program, 0)?;
                let store: IPropertyStore = link.cast()?;
                store.SetValue(&TITLE, &PROPVARIANT::from(*title))?;
                store.Commit()?;
                collection.AddObject(&link)?;
            }
            collection.cast()
        }
    }

    fn removed_arguments(removed: &IObjectArray) -> Vec<String> {
        let count = unsafe { removed.GetCount() }.unwrap_or(0);
        (0..count)
            .filter_map(|index| unsafe {
                let link: IShellLinkW = removed.GetAt(index).ok()?;
                let mut text = [0u16; MAX_ARGUMENTS];
                link.GetArguments(&mut text).ok()?;
                let end = text.iter().position(|unit| *unit == 0)?;
                Some(String::from_utf16_lossy(&text[..end]))
            })
            .collect()
    }
}

#[cfg(not(windows))]
mod platform {
    use super::Content;

    pub fn set_app_id(_app_id: &str) -> Result<(), String> {
        Ok(())
    }

    pub fn clear(_app_id: &str) -> Result<(), String> {
        Ok(())
    }

    pub fn show(_app_id: &str, _content: &Content) -> Result<(), String> {
        Ok(())
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    #[test]
    fn windows_accepts_the_menu() {
        let app_id = "com.batchlogg.connect.test";
        let mut list = JumpList::default();
        let mut content = Content {
            version: "Batchlogg Connect 0.1.0".into(),
            connection: "Connected to Batchlogg".into(),
            devices_heading: "Active devices".into(),
            devices: (0..15).map(|index| format!("Tilt & {index}")).collect(),
            quit: "Quit Batchlogg Connect".into(),
        };
        list.update(app_id, content.clone()).unwrap();
        content.devices.clear();
        content.devices_heading = "No active devices".into();
        list.update(app_id, content).unwrap();
        clear(app_id);
    }
}
