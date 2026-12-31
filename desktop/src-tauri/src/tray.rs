use tauri::{
    AppHandle, Emitter, Manager,
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};

pub const TRAY_ID: &str = "blinksentry";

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
        "failed" => "BlinkSentry | Camera off. Open BlinkSentry to retry.",
        _ => "BlinkSentry | Camera off",
    };
    if let Some(icon) = app.tray_by_id(TRAY_ID) {
        icon.set_tooltip(Some(text)).map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub fn install(app: &mut tauri::App) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Open BlinkSentry", true, None::<&str>)?;
    let stop = MenuItem::with_id(app, "stop", "Stop camera", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit BlinkSentry", true, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&open, &stop, &separator, &quit])?;
    TrayIconBuilder::with_id(TRAY_ID)
        .icon(tauri::include_image!("icons/32x32.png"))
        .tooltip("BlinkSentry | Camera off")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => restore(app),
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
