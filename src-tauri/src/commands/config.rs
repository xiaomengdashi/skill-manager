use crate::fsutil::{config_path, ensure_config_dir};
use crate::scanner::AppConfig;
use std::fs;

#[tauri::command]
pub fn get_config() -> Result<AppConfig, String> {
    let path = config_path().map_err(|e| e.to_string())?;
    if !path.exists() {
        return Ok(AppConfig::default());
    }
    let text = fs::read_to_string(&path).map_err(|e| e.to_string())?;
    serde_json::from_str(&text).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn save_config(config: AppConfig) -> Result<(), String> {
    let path = ensure_config_dir().map_err(|e| e.to_string())?;
    let text = serde_json::to_string_pretty(&config).map_err(|e| e.to_string())?;
    fs::write(path, text).map_err(|e| e.to_string())
}
