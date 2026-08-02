use crate::scanner::sources::{all_scan_roots, find_root_for_path, writable_roots};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, thiserror::Error)]
pub enum FsError {
    #[error("path not found: {0}")]
    NotFound(String),
    #[error("not writable: {0}")]
    NotWritable(String),
    #[error("path escapes allowed roots: {0}")]
    PathEscape(String),
    #[error("invalid name: {0}")]
    InvalidName(String),
    #[error("already exists: {0}")]
    AlreadyExists(String),
    #[error("io error: {0}")]
    Io(String),
}

impl From<FsError> for String {
    fn from(e: FsError) -> Self {
        e.to_string()
    }
}

/// Ensure path is under a known scan root (for reads) or writable root (for writes).
pub fn assert_under_any_root(path: &Path) -> Result<(), FsError> {
    if find_root_for_path(path).is_some() {
        return Ok(());
    }
    // also allow exact match before canonicalize for non-existing create targets
    let path_str = path.display().to_string();
    for root in all_scan_roots() {
        let root_str = root.path.display().to_string();
        if path_str.starts_with(&root_str) {
            return Ok(());
        }
    }
    Err(FsError::PathEscape(path.display().to_string()))
}

pub fn assert_writable_path(path: &Path) -> Result<(), FsError> {
    // Prefer longest matching writable root
    let mut matched = false;
    let path_str = path.display().to_string();
    for root in writable_roots() {
        let root_str = root.path.display().to_string();
        if path_str.starts_with(&root_str) {
            matched = true;
            break;
        }
        if let (Ok(pc), Ok(rc)) = (path.canonicalize(), root.path.canonicalize()) {
            if pc.starts_with(&rc) {
                matched = true;
                break;
            }
        }
        // parent may not exist yet for create
        if let Some(parent) = path.parent() {
            let ps = parent.display().to_string();
            if ps.starts_with(&root_str) || root.path.starts_with(parent) || parent == root.path {
                matched = true;
                break;
            }
        }
    }

    if !matched {
        if let Some(root) = find_root_for_path(path) {
            if root.writable {
                return Ok(());
            }
            return Err(FsError::NotWritable(path.display().to_string()));
        }
        return Err(FsError::PathEscape(path.display().to_string()));
    }
    Ok(())
}

pub fn sanitize_skill_name(name: &str) -> Result<String, FsError> {
    let name = name.trim();
    if name.is_empty() {
        return Err(FsError::InvalidName("name is empty".into()));
    }
    if name.contains("..") || name.contains('/') || name.contains('\\') {
        return Err(FsError::InvalidName(name.into()));
    }
    if name.starts_with('.') {
        return Err(FsError::InvalidName(name.into()));
    }
    // allow alnum, dash, underscore, plus
    if !name
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.')
    {
        return Err(FsError::InvalidName(format!(
            "only alnum, -, _, . allowed: {}",
            name
        )));
    }
    Ok(name.to_string())
}

pub fn remove_skill_at(path: &Path) -> Result<String, FsError> {
    assert_writable_path(path)?;
    if !path.exists() && !path.symlink_metadata().is_ok() {
        // dangling symlink: symlink_metadata may still succeed
        if path.symlink_metadata().is_err() {
            return Err(FsError::NotFound(path.display().to_string()));
        }
    }

    let meta = path
        .symlink_metadata()
        .map_err(|e| FsError::Io(e.to_string()))?;

    if meta.file_type().is_symlink() {
        // Only unlink — never follow
        fs::remove_file(path).map_err(|e| FsError::Io(e.to_string()))?;
        return Ok("unlinked".into());
    }

    if meta.is_file() {
        fs::remove_file(path).map_err(|e| FsError::Io(e.to_string()))?;
        return Ok("file_deleted".into());
    }

    if meta.is_dir() {
        fs::remove_dir_all(path).map_err(|e| FsError::Io(e.to_string()))?;
        return Ok("dir_deleted".into());
    }

    Err(FsError::Io("unknown file type".into()))
}

pub fn create_symlink(link_path: &Path, target: &Path) -> Result<(), FsError> {
    assert_writable_path(link_path)?;
    if link_path.exists() || link_path.symlink_metadata().is_ok() {
        if link_path.symlink_metadata().is_ok() {
            return Err(FsError::AlreadyExists(link_path.display().to_string()));
        }
    }
    if !target.exists() {
        return Err(FsError::NotFound(target.display().to_string()));
    }

    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(target, link_path).map_err(|e| FsError::Io(e.to_string()))?;
    }
    #[cfg(windows)]
    {
        if target.is_dir() {
            std::os::windows::fs::symlink_dir(target, link_path)
                .map_err(|e| FsError::Io(e.to_string()))?;
        } else {
            std::os::windows::fs::symlink_file(target, link_path)
                .map_err(|e| FsError::Io(e.to_string()))?;
        }
    }
    Ok(())
}

pub fn config_path() -> Result<PathBuf, FsError> {
    let base = dirs::config_dir().ok_or_else(|| FsError::Io("no config dir".into()))?;
    Ok(base.join("skill-manager").join("config.json"))
}

pub fn ensure_config_dir() -> Result<PathBuf, FsError> {
    let path = config_path()?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| FsError::Io(e.to_string()))?;
    }
    Ok(path)
}

pub fn open_path_in_os(path: &Path) -> Result<(), FsError> {
    assert_under_any_root(path).or_else(|_| {
        // allow opening home-relative skill paths that exist
        if path.exists() {
            Ok(())
        } else {
            Err(FsError::NotFound(path.display().to_string()))
        }
    })?;

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(path)
            .spawn()
            .map_err(|e| FsError::Io(e.to_string()))?;
    }
    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(path)
            .spawn()
            .map_err(|e| FsError::Io(e.to_string()))?;
    }
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg(path)
            .spawn()
            .map_err(|e| FsError::Io(e.to_string()))?;
    }
    Ok(())
}

pub fn list_writable_root_infos() -> Vec<serde_json::Value> {
    writable_roots()
        .into_iter()
        .map(|r| {
            serde_json::json!({
                "source": r.source,
                "path": r.path.display().to_string(),
                "label": r.label,
                "exists": r.path.exists(),
                "kind": r.kind,
            })
        })
        .collect()
}

pub fn ensure_parent_writable_root(root_path: &Path) -> Result<PathBuf, FsError> {
    let roots = writable_roots();
    for r in roots {
        if r.path == root_path
            || r.path.canonicalize().ok().as_ref()
                == Some(
                    &root_path
                        .canonicalize()
                        .unwrap_or_else(|_| root_path.to_path_buf()),
                )
        {
            if !r.path.exists() {
                fs::create_dir_all(&r.path).map_err(|e| FsError::Io(e.to_string()))?;
            }
            return Ok(r.path);
        }
        // also match by display string
        if r.path.display().to_string() == root_path.display().to_string() {
            if !r.path.exists() {
                fs::create_dir_all(&r.path).map_err(|e| FsError::Io(e.to_string()))?;
            }
            return Ok(r.path);
        }
    }
    // try string match on expanded path
    let expanded = root_path.to_path_buf();
    for r in writable_roots() {
        if r.path == expanded {
            if !r.path.exists() {
                fs::create_dir_all(&r.path).map_err(|e| FsError::Io(e.to_string()))?;
            }
            return Ok(r.path);
        }
    }
    Err(FsError::NotWritable(root_path.display().to_string()))
}
