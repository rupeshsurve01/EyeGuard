// Only the main window owns the camera. Minimize and hide are not lock events.
#[cfg(windows)]
use tauri::{AppHandle, Emitter, Manager};
#[cfg(windows)]
use windows_sys::Win32::{
    Foundation::{HWND, LPARAM, LRESULT, WPARAM},
    System::RemoteDesktop::{
        NOTIFY_FOR_THIS_SESSION, WTSRegisterSessionNotification, WTSUnRegisterSessionNotification,
    },
    UI::{
        Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass},
        WindowsAndMessaging::{
            WM_NCDESTROY, WM_WTSSESSION_CHANGE, WTS_SESSION_LOCK, WTS_SESSION_UNLOCK,
        },
    },
};

#[cfg(windows)]
static SESSION: std::sync::Mutex<Option<(AppHandle, bool)>> = std::sync::Mutex::new(None);

#[tauri::command]
pub fn session_locked() -> Result<bool, String> {
    #[cfg(windows)]
    return SESSION
        .lock()
        .unwrap()
        .as_ref()
        .map(|(_, locked)| *locked)
        .ok_or_else(|| "Windows lock detection is unavailable. Restart BlinkSentry to retry.".into());
    #[cfg(not(windows))]
    Ok(false)
}

#[cfg(windows)]
pub fn install(app: &tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let main = app
        .get_webview_window("main")
        .ok_or("Missing main window")?;
    let hwnd = main.hwnd()?.0;
    // Tauri runs setup on the window thread. Avoid passing raw Rust pointers
    // through Win32. Unregister the listener when the main HWND is destroyed.
    unsafe {
        if SetWindowSubclass(hwnd, Some(session_proc), 1, 0) == 0 {
            return Err("Cannot install session listener".into());
        }
        if WTSRegisterSessionNotification(hwnd, NOTIFY_FOR_THIS_SESSION) == 0 {
            let error = std::io::Error::last_os_error();
            RemoveWindowSubclass(hwnd, Some(session_proc), 1);
            return Err(error.into());
        }
    }
    *SESSION.lock().unwrap() = Some((app.handle().clone(), false));
    Ok(())
}

#[cfg(windows)]
unsafe extern "system" fn session_proc(
    hwnd: HWND,
    message: u32,
    event: WPARAM,
    param: LPARAM,
    id: usize,
    _: usize,
) -> LRESULT {
    if message == WM_WTSSESSION_CHANGE
        && matches!(event as u32, WTS_SESSION_LOCK | WTS_SESSION_UNLOCK)
    {
        let locked = event as u32 == WTS_SESSION_LOCK;
        let handle = SESSION.lock().unwrap().as_mut().map(|(handle, state)| {
            *state = locked;
            handle.clone()
        });
        if let Some(handle) = handle {
            let _ = handle.emit_to("main", "session-locked", locked);
        }
    } else if message == WM_NCDESTROY {
        unsafe {
            WTSUnRegisterSessionNotification(hwnd);
            RemoveWindowSubclass(hwnd, Some(session_proc), id);
        }
        SESSION.lock().unwrap().take();
    }
    unsafe { DefSubclassProc(hwnd, message, event, param) }
}
