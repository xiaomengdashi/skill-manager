use crate::fsutil::{assert_under_any_root, open_path_in_os};
use crate::scanner::{
    list_file_tree, read_full_text, split_frontmatter_body, FileNode, SkillContent,
};
use std::path::PathBuf;

#[tauri::command]
pub fn get_skill_content(path: String) -> Result<SkillContent, String> {
    let skill_path = PathBuf::from(&path);
    assert_under_any_root(&skill_path).map_err(|e| e.to_string())?;

    let skill_md_path = if skill_path.is_file() {
        skill_path.clone()
    } else {
        let md = skill_path.join("SKILL.md");
        if md.exists() {
            md
        } else {
            let lower = skill_path.join("skill.md");
            if lower.exists() {
                lower
            } else {
                return Err(format!("SKILL.md not found under {}", path));
            }
        }
    };

    let raw = read_full_text(&skill_md_path)?;
    let (frontmatter, name, description, body) = split_frontmatter_body(&raw);

    let name = if name.is_empty() {
        skill_path
            .file_stem()
            .or_else(|| skill_path.file_name())
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_else(|| "unnamed".into())
    } else {
        name
    };

    Ok(SkillContent {
        path,
        skill_md_path: skill_md_path.display().to_string(),
        raw,
        body,
        frontmatter,
        name,
        description,
    })
}

#[tauri::command]
pub fn list_skill_files(path: String) -> Result<FileNode, String> {
    let skill_path = PathBuf::from(&path);
    assert_under_any_root(&skill_path).map_err(|e| e.to_string())?;
    if !skill_path.exists() {
        // dangling symlink still listable via symlink metadata
        if skill_path.symlink_metadata().is_err() {
            return Err(format!("path not found: {}", path));
        }
    }
    list_file_tree(&skill_path, 4)
}

#[tauri::command]
pub fn read_skill_file(path: String) -> Result<String, String> {
    let file_path = PathBuf::from(&path);
    assert_under_any_root(&file_path).map_err(|e| e.to_string())?;
    if !file_path.is_file() {
        return Err(format!("not a file: {}", path));
    }
    // size limit 1MB
    let meta = std::fs::metadata(&file_path).map_err(|e| e.to_string())?;
    if meta.len() > 1024 * 1024 {
        return Err("file too large (>1MB)".into());
    }
    read_full_text(&file_path)
}

#[tauri::command]
pub fn open_in_os(path: String) -> Result<(), String> {
    let p = PathBuf::from(&path);
    open_path_in_os(&p).map_err(|e| e.to_string())
}
