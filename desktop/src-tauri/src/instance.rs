//! One BlinkSentry process per Windows sign-in session.
use std::io;
use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
use windows_sys::Win32::{
    Foundation::{ERROR_ALREADY_EXISTS, GetLastError, SetLastError, WAIT_OBJECT_0},
    System::Threading::{CreateEventW, INFINITE, SetEvent, WaitForSingleObject},
};

pub struct Instance(OwnedHandle);

pub fn acquire(background: bool) -> io::Result<Option<Instance>> {
    acquire_named(r"Local\BlinkSentry.MainWindow.v1", background)
}

// Creation and ownership are atomic. An early second launch can signal the
// auto-reset event even before the primary has finished setting up its tray.
fn acquire_named(name: &str, background: bool) -> io::Result<Option<Instance>> {
    let wide: Vec<u16> = name.encode_utf16().chain([0]).collect();
    // SAFETY: wide is NUL-terminated. Each successful call returns a new
    // handle, transferred once to OwnedHandle, including for existing events.
    let (raw, error) = unsafe {
        SetLastError(0);
        let raw = CreateEventW(std::ptr::null(), 0, 0, wide.as_ptr());
        (raw, GetLastError())
    };
    if raw.is_null() {
        return Err(io::Error::from_raw_os_error(error as i32));
    }
    let event = unsafe { OwnedHandle::from_raw_handle(raw) };
    if error != ERROR_ALREADY_EXISTS {
        return Ok(Some(Instance(event)));
    }
    if !background && unsafe { SetEvent(event.as_raw_handle()) } == 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(None)
}

impl Instance {
    pub fn listen(self, app: tauri::AppHandle) -> io::Result<()> {
        // Block without polling. The event carries no arguments or camera
        // commands. Only the main window can be brought forward.
        std::thread::Builder::new()
            .name("blinksentry-activation".into())
            .spawn(move || {
                while unsafe { WaitForSingleObject(self.0.as_raw_handle(), INFINITE) }
                    == WAIT_OBJECT_0
                {
                    let handle = app.clone();
                    if app
                        .run_on_main_thread(move || crate::tray::restore(&handle))
                        .is_err()
                    {
                        break;
                    }
                }
            })?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows_sys::Win32::Foundation::WAIT_TIMEOUT;

    #[test]
    fn launches_share_one_event_until_quit() {
        // Run just this test in the child, without starting Tauri or a camera.
        const EVENT: &str = "BLINKSENTRY_TEST_EVENT";
        const MODE: &str = "BLINKSENTRY_TEST_MODE";
        if let Ok(name) = std::env::var(EVENT) {
            let background = std::env::var(MODE).unwrap() == "background";
            assert!(acquire_named(&name, background).unwrap().is_none());
            return;
        }

        let name = format!(r"Local\BlinkSentry.test.{}", std::process::id());
        let first = acquire_named(&name, true).unwrap().unwrap();
        let launch = |mode: &str| {
            let status = std::process::Command::new(std::env::current_exe().unwrap())
                .args([
                    "--exact",
                    "instance::tests::launches_share_one_event_until_quit",
                ])
                .env(EVENT, &name)
                .env(MODE, mode)
                .status()
                .unwrap();
            assert!(status.success(), "secondary launch failed: {status}");
        };
        let poll = || unsafe { WaitForSingleObject(first.0.as_raw_handle(), 0) };
        launch("background");
        assert_eq!(poll(), WAIT_TIMEOUT, "background launch must stay quiet");
        for _ in 0..2 {
            launch("manual");
            assert_eq!(poll(), WAIT_OBJECT_0, "manual launch should restore");
            assert_eq!(poll(), WAIT_TIMEOUT, "one restore per signal");
        }
        drop(first);
        assert!(acquire_named(&name, false).unwrap().is_some());
    }
}
