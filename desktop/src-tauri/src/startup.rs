// Read the real per-user registration whenever Settings opens. Windows can
// still override it via Startup Apps. Never accept a path from the webview.
#[tauri::command]
pub fn start_with_system(
    window: tauri::WebviewWindow,
    enabled: Option<bool>,
) -> Result<bool, String> {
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
        if command.encode_utf16().count() > 260 {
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
fn registration(enabled: Option<bool>, command: &str) -> std::io::Result<bool> {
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
                Err(e) if e.kind() == ErrorKind::NotFound => return Ok(false),
                result => result?,
            }
        }
    };
    // The installer keeps the old value name on upgrades so Windows can
    // retain a user's Startup Apps override. Only manage our own executable.
    let legacy = match key.get_value::<String, _>(LEGACY) {
        Ok(value) => value == command,
        Err(e) if e.kind() == ErrorKind::NotFound => false,
        Err(e) => return Err(e),
    };
    let read = || match key.get_value::<String, _>(NAME) {
        Ok(value) if value == command => Ok(true),
        Ok(_) => Err(std::io::Error::other(
            "Another startup entry already uses this name.",
        )),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(false),
        Err(e) => Err(e),
    };
    let current = read()?;
    match enabled {
        Some(true) if !current && !legacy => key.set_value(NAME, &command)?,
        Some(false) => {
            if current {
                key.delete_value(NAME)?;
            }
            if legacy {
                key.delete_value(LEGACY)?;
            }
        }
        _ => return Ok(current || legacy),
    }
    read()
}
