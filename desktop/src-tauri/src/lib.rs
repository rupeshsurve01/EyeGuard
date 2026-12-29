mod activity;
mod session;
mod startup;
mod tray;
use tauri::Manager;

// Learn more about Tauri commands at https://tauri.app/develop/calling-rust/
#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            #[cfg(windows)]
            if let Err(error) = session::install(app) {
                eprintln!("Windows session notifications unavailable: {error}");
            }
            if let Err(error) = tray::install(app) {
                eprintln!("Tray unavailable, closing will quit EyeGuard: {error}");
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == "main" {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    if window.app_handle().tray_by_id("eyeguard").is_some() && window.hide().is_ok() {
                        api.prevent_close();
                    }
                }
            }
            if window.label() == "main" && matches!(event, tauri::WindowEvent::Destroyed) {
                if let Some(nudge) = window.app_handle().get_webview_window("nudge") {
                    let _ = nudge.destroy();
                }
            }
        })
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            greet,
            session::session_locked,
            startup::start_with_system,
            tray::camera_status,
            activity::get_activity_status,
            activity::get_idle_time
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
