// Promptolog keeps its logic in the TypeScript front end (see ../src/lib).
// The Rust side wires up the plugins the front end calls:
//   fs               read/write the prompt files
//   dialog           "choose folder" panel
//   clipboard        copy a prompt
//   global-shortcut  quick capture from any app
//   updater          look for a new version in the releases on GitHub, fetch and install it
//   process          start the app again once it is replaced
// and does the one thing the front end has no event for: on macOS, showing the
// window again when the Dock icon is clicked. Closing the window only hides it
// (see hideWhenClosed in ../src/lib/platform.ts); the app stays in the menu bar.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            #[cfg(desktop)]
            app.handle().plugin(tauri_plugin_updater::Builder::new().build())?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Promptolog")
        .run(|_app, _event| {
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { has_visible_windows: false, .. } = _event {
                use tauri::Manager;
                if let Some(window) = _app.get_webview_window("main") {
                    let _ = window.show();
                    let _ = window.set_focus();
                }
            }
        });
}
