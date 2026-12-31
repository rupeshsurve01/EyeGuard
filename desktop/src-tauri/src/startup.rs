#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Startup {
    Off,
    Window, // Registrations created before background launch was added.
    Tray,
}

const BACKGROUND: &str = "--background";

pub fn is_background_request() -> bool {
    std::env::args_os()
        .nth(1)
        .is_some_and(|arg| arg == BACKGROUND)
}

fn mode(value: &str, exe: &str) -> Option<Startup> {
    if value == exe {
        Some(Startup::Window)
    } else if value == format!("{exe} {BACKGROUND}") {
        Some(Startup::Tray)
    } else {
        None
    }
}

// A manual launch, a webview reload or a missing tray must never start monitoring.
#[tauri::command]
pub fn background_launch(window: tauri::WebviewWindow) -> bool {
    use std::sync::atomic::{AtomicBool, Ordering};
    use tauri::Manager;
    static CONSUMED: AtomicBool = AtomicBool::new(false);
    window.label() == "main"
        && !CONSUMED.swap(true, Ordering::Relaxed)
        && is_background_request()
        && window
            .app_handle()
            .tray_by_id(crate::tray::TRAY_ID)
            .is_some()
        && matches!(start_with_system(window, None), Ok(Startup::Tray))
}

// Read the real per-user registration whenever Settings opens. Windows can
// still override it via Startup Apps. Never accept a path from the webview.
#[tauri::command]
pub fn start_with_system(
    window: tauri::WebviewWindow,
    enabled: Option<bool>,
) -> Result<Startup, String> {
    if window.label() != "main" {
        return Err("Only the main window can change startup.".into());
    }
    #[cfg(windows)]
    {
        use windows_sys::Win32::{
            Foundation::APPMODEL_ERROR_NO_PACKAGE,
            Storage::Packaging::Appx::GetCurrentPackageFullName,
        };
        if cfg!(debug_assertions) {
            return Err(
                "Available in the Windows release build. Development requires a running server."
                    .into(),
            );
        }
        // Packaged builds need a manifest StartupTask, not a versioned EXE path.
        if unsafe { GetCurrentPackageFullName(&mut 0, std::ptr::null_mut()) }
            != APPMODEL_ERROR_NO_PACKAGE
        {
            return Err("Startup registration is unavailable in this package.".into());
        }
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        let command = format!(
            "\"{}\"",
            exe.to_str().ok_or("Unsupported application path")?
        );
        if enabled == Some(true) && command.encode_utf16().count() + 1 + BACKGROUND.len() > 260 {
            return Err("The installation path is too long for Windows startup.".into());
        }
        registration(enabled, &command).map_err(|e| format!("Windows startup settings: {e}"))
    }
    #[cfg(not(windows))]
    {
        let _ = enabled;
        Err("Startup is available on Windows only.".into())
    }
}

#[cfg(windows)]
fn registration(enabled: Option<bool>, command: &str) -> std::io::Result<Startup> {
    use std::io::ErrorKind;
    use winreg::{RegKey, enums::*};
    const RUN: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
    const NAME: &str = "BlinkSentry";
    const LEGACY: &str = "EyeGuard";
    let user = RegKey::predef(HKEY_CURRENT_USER);
    let key = match enabled {
        Some(true) => user.create_subkey(RUN)?.0,
        other => {
            let flags = if other.is_some() {
                KEY_READ | KEY_SET_VALUE
            } else {
                KEY_READ
            };
            match user.open_subkey_with_flags(RUN, flags) {
                Err(e) if e.kind() == ErrorKind::NotFound => return Ok(Startup::Off),
                result => result?,
            }
        }
    };
    // The installer keeps the old value name on upgrades so Windows can
    // retain a user's Startup Apps override. Only manage our own executable.
    let legacy = match key.get_value::<String, _>(LEGACY) {
        Ok(value) => mode(&value, command),
        Err(e) if e.kind() == ErrorKind::NotFound => None,
        Err(e) => return Err(e),
    };
    let current = match key.get_value::<String, _>(NAME) {
        Ok(value) => Some(mode(&value, command).ok_or_else(|| {
            std::io::Error::other("Another startup entry already uses this name.")
        })?),
        Err(e) if e.kind() == ErrorKind::NotFound => None,
        Err(e) => return Err(e),
    };
    match enabled {
        Some(true) => {
            let name = if legacy.is_some() { LEGACY } else { NAME };
            key.set_value(name, &format!("{command} {BACKGROUND}"))?;
            if legacy.is_some() && current.is_some() {
                key.delete_value(NAME)?;
            }
            Ok(Startup::Tray)
        }
        Some(false) => {
            if current.is_some() {
                key.delete_value(NAME)?;
            }
            if legacy.is_some() {
                key.delete_value(LEGACY)?;
            }
            Ok(Startup::Off)
        }
        None => Ok(current.or(legacy).unwrap_or(Startup::Off)),
    }
}

#[test]
fn accepts_only_owned_startup_commands() {
    let path = r#""C:\App Folder\blinksentry.exe""#;
    assert_eq!(mode(path, path), Some(Startup::Window));
    assert_eq!(
        mode(&format!("{path} --background"), path),
        Some(Startup::Tray)
    );
    assert_eq!(mode(&format!("{path} --other"), path), None);
    assert_eq!(mode("another.exe --background", path), None);
}
