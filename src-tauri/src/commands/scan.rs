use crate::scanner::{scan_all, ScanResult};

#[tauri::command]
pub fn scan_skills() -> Result<ScanResult, String> {
    Ok(scan_all())
}

#[tauri::command]
pub fn list_writable_roots() -> Result<Vec<serde_json::Value>, String> {
    Ok(crate::fsutil::list_writable_root_infos())
}
