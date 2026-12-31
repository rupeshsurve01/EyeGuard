mod activity;
#[cfg(windows)]
mod instance;
mod session;
mod startup;
mod tray;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Decide before Tauri creates any webviews, timers or tray icons.
    #[cfg(windows)]
    let Some(instance) = instance::acquire(startup::is_background_request())
        .expect("Cannot check for a running BlinkSentry instance")
    else {
        return;
    };

    tauri::Builder::default()
        .setup(move |app| {
            #[cfg(windows)]
            if let Err(error) = session::install(app) {
                eprintln!("Windows session notifications unavailable: {error}");
            }
            if let Err(error) = tray::install(app) {
                eprintln!("Tray unavailable, closing will quit BlinkSentry: {error}");
            }
            #[cfg(windows)]
            instance.listen(app.handle().clone())?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == "main" {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    if window.app_handle().tray_by_id(tray::TRAY_ID).is_some() && window.hide().is_ok() {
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
        .invoke_handler(tauri::generate_handler![
            session::session_locked,
            startup::start_with_system,
            startup::background_launch,
            tray::prepare_reminder,
            tray::camera_status,
            activity::get_idle_time
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
