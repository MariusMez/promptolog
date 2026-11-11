// Promptolog keeps its logic in the TypeScript front end (see ../src/lib).
// The Rust side only wires up the plugins the front end calls:
//   fs               read/write the prompt files
//   dialog           "choose folder" panel
//   clipboard        copy a prompt
//   global-shortcut  quick capture from any app
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .run(tauri::generate_context!())
        .expect("error while running Promptolog");
}
