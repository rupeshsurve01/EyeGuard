#[cfg(windows)]
use windows_sys::Win32::System::SystemInformation::GetTickCount;

#[cfg(windows)]
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
    GetLastInputInfo,
    LASTINPUTINFO,
};

#[tauri::command]
pub fn get_activity_status() -> String {
    "EyeGuard activity tracker is ready".to_string()
}

#[tauri::command]
pub fn get_idle_time() -> u64 {
    #[cfg(windows)]
    {
        let mut last_input = LASTINPUTINFO {
            cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32,
            dwTime: 0,
        };

        let result = unsafe {
            GetLastInputInfo(&mut last_input)
        };

        if result == 0 {
            return 0;
        }

        let current_tick = unsafe {
            GetTickCount()
        };

        let idle_ms = current_tick.saturating_sub(last_input.dwTime);

        (idle_ms / 1000) as u64
    }

    #[cfg(not(windows))]
    {
        0
    }
}