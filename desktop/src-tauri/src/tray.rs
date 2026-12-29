use tauri::{
    AppHandle, Emitter, Manager,
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};

fn restore(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

#[tauri::command]
pub fn camera_status(app: AppHandle, status: String) -> Result<(), String> {
    let text = match status.as_str() {
        "live" => "EyeGuard | Camera on",
        "starting" => "EyeGuard | Camera starting",
        "paused" => "EyeGuard | Camera paused until unlock",
        _ => "EyeGuard | Camera off",
    };
    if let Some(icon) = app.tray_by_id("eyeguard") {
        icon.set_tooltip(Some(text)).map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub fn install(app: &mut tauri::App) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Open EyeGuard", true, None::<&str>)?;
    let stop = MenuItem::with_id(app, "stop", "Stop camera", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit EyeGuard", true, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&open, &stop, &separator, &quit])?;
    let Some(icon) = app.default_window_icon() else {
        return Ok(());
    };
    TrayIconBuilder::with_id("eyeguard")
        .icon(icon.clone())
        .tooltip("EyeGuard | Camera off")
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
