mod commands;
mod fsutil;
mod scanner;

use commands::{
    consolidate_duplicate_skills, create_skill, create_symlink_skill, delete_skill, get_config,
    get_skill_content, get_skill_update_status, list_skill_files, list_writable_roots, open_in_os,
    read_skill_file, save_config, scan_skills, update_skill, update_skill_from_remote,
};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            scan_skills,
            consolidate_duplicate_skills,
            list_writable_roots,
            get_skill_content,
            list_skill_files,
            read_skill_file,
            open_in_os,
            create_skill,
            update_skill,
            delete_skill,
            create_symlink_skill,
            get_config,
            save_config,
            get_skill_update_status,
            update_skill_from_remote,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
