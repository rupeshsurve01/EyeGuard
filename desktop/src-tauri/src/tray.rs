use tauri::{
    AppHandle, Emitter, Manager,
    menu::{Menu, MenuItem, PredefinedMenuItem, Submenu},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};

pub const TRAY_ID: &str = "blinksentry";

struct CameraControls {
    pause: Submenu<tauri::Wry>,
    resume: MenuItem<tauri::Wry>,
    stop: MenuItem<tauri::Wry>,
}

// Only the main window may request the fixed, non-focusable reminder window.
// Create it asynchronously so WebView2 startup never blocks a sync IPC call.
#[tauri::command]
pub async fn prepare_reminder(window: tauri::WebviewWindow) -> Result<bool, String> {
    if window.label() != "main" {
        return Err("Only the dashboard can prepare reminders".into());
    }
    let app = window.app_handle();
    if app.get_webview_window("nudge").is_some() {
        return Ok(false);
    }
    let config = app
        .config()
        .app
        .windows
        .iter()
        .find(|config| config.label == "nudge")
        .ok_or("Missing reminder window configuration")?;
    tauri::WebviewWindowBuilder::from_config(app, config)
        .and_then(|builder| builder.build())
        .map_err(|error| error.to_string())?;
    Ok(true)
}

pub(crate) fn restore(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

#[tauri::command]
pub fn camera_status(app: AppHandle, status: String) -> Result<(), String> {
    let text = match status.as_str() {
        "live" => "BlinkSentry | Camera on",
        "starting" => "BlinkSentry | Camera starting",
        "paused" => "BlinkSentry | Camera paused until unlock",
        "timed" => "BlinkSentry | Monitoring paused on a timer",
        "interrupted" => "BlinkSentry | Camera interrupted. Resume to retry.",
        "failed" => "BlinkSentry | Camera off. Open BlinkSentry to retry.",
        _ => "BlinkSentry | Camera off",
    };
    if let Some(icon) = app.tray_by_id(TRAY_ID) {
        icon.set_tooltip(Some(text)).map_err(|e| e.to_string())?;
    }
    if let Some(controls) = app.try_state::<CameraControls>() {
        let resumable = matches!(status.as_str(), "timed" | "interrupted");
        let active = matches!(status.as_str(), "live" | "starting" | "paused");
        controls
            .pause
            .set_enabled(status == "live")
            .map_err(|e| e.to_string())?;
        controls
            .resume
            .set_enabled(resumable)
            .map_err(|e| e.to_string())?;
        controls
            .stop
            .set_enabled(active || resumable)
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub fn install(app: &mut tauri::App) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Open BlinkSentry", true, None::<&str>)?;
    let short = MenuItem::with_id(app, "pause15", "15 minutes", true, None::<&str>)?;
    let medium = MenuItem::with_id(app, "pause30", "30 minutes", true, None::<&str>)?;
    let long = MenuItem::with_id(app, "pause60", "1 hour", true, None::<&str>)?;
    let pause = Submenu::with_items(app, "Pause monitoring", false, &[&short, &medium, &long])?;
    let resume = MenuItem::with_id(app, "resume", "Resume monitoring", false, None::<&str>)?;
    let stop = MenuItem::with_id(app, "stop", "Stop camera", false, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit BlinkSentry", true, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&open, &pause, &resume, &stop, &separator, &quit])?;
    app.manage(CameraControls {
        pause,
        resume,
        stop,
    });
    TrayIconBuilder::with_id(TRAY_ID)
        .icon(tauri::include_image!("icons/32x32.png"))
        .tooltip("BlinkSentry | Camera off")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => restore(app),
            "pause15" | "pause30" | "pause60" => {
                let minutes = match event.id.as_ref() {
                    "pause15" => 15,
                    "pause30" => 30,
                    _ => 60,
                };
                let _ = app.emit_to("main", "tray-pause-camera", minutes);
            }
            "resume" => {
                let _ = app.emit_to("main", "tray-resume-camera", ());
            }
            "stop" => {
                let _ = app.emit_to("main", "tray-stop-camera", ());
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if matches!(
                event,
                TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                }
            ) {
                restore(tray.app_handle());
            }
        })
        .build(app)?;
    Ok(())
}
