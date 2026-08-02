use crate::fsutil::{assert_writable_path, create_symlink, sanitize_skill_name};
use crate::scanner::{scan_all, SkillEntry};
use serde::Serialize;
use std::cmp::Ordering;
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConsolidationReport {
    pub target_root: String,
    pub groups: usize,
    pub consolidated: usize,
    pub linked: usize,
    pub skipped: usize,
    pub messages: Vec<String>,
}

#[tauri::command]
pub fn consolidate_duplicate_skills() -> Result<ConsolidationReport, String> {
    let home = dirs::home_dir().ok_or_else(|| "无法确定用户目录".to_string())?;
    let target_root = home.join(".agents/skills");
    fs::create_dir_all(&target_root).map_err(|e| e.to_string())?;
    assert_writable_path(&target_root).map_err(|e| e.to_string())?;

    let mut groups: BTreeMap<String, Vec<SkillEntry>> = BTreeMap::new();
    for skill in scan_all().skills {
        groups
            .entry(normalized_name(&skill.name))
            .or_default()
            .push(skill);
    }

    let duplicate_groups: Vec<Vec<SkillEntry>> = groups
        .into_values()
        .filter(|items| items.len() > 1)
        .collect();
    let mut report = ConsolidationReport {
        target_root: target_root.display().to_string(),
        groups: duplicate_groups.len(),
        consolidated: 0,
        linked: 0,
        skipped: 0,
        messages: vec![],
    };

    for mut group in duplicate_groups {
        group.sort_by(compare_candidates);
        let canonical = &group[0];
        let Some(target_name) = target_name(canonical) else {
            report.skipped += 1;
            report
                .messages
                .push(format!("跳过 {}：名称无法安全转换为目录名", canonical.name));
            continue;
        };
        let target = target_root.join(target_name);

        if path_exists(&target) {
            if !same_entity(&target, Path::new(&canonical.path)) {
                report.skipped += 1;
                report.messages.push(format!(
                    "跳过 {}：目标已存在且不是同一实体 ({})",
                    canonical.name,
                    target.display()
                ));
                continue;
            }
        } else if let Err(error) = materialize_canonical(canonical, &target) {
            report.skipped += 1;
            report
                .messages
                .push(format!("跳过 {}：{}", canonical.name, error));
            continue;
        }

        report.consolidated += 1;
        let target_canonical = target.canonicalize().unwrap_or_else(|_| target.clone());

        for skill in &group {
            let source = PathBuf::from(&skill.path);
            if source == target || !is_writable_source(&source) {
                continue;
            }
            if source.symlink_metadata().is_err() {
                continue;
            }
            if same_entity(&source, &target_canonical) {
                continue;
            }

            if let Err(error) = replace_with_link(&source, &target) {
                report.skipped += 1;
                report
                    .messages
                    .push(format!("{} 的链接未创建：{}", skill.name, error));
            } else {
                report.linked += 1;
            }
        }
    }

    if report.groups == 0 {
        report.messages.push("没有发现同名 Skill".into());
    }
    Ok(report)
}

fn normalized_name(name: &str) -> String {
    name.trim().to_lowercase()
}

fn target_name(skill: &SkillEntry) -> Option<String> {
    let path = Path::new(&skill.path);
    let fallback = path
        .file_stem()
        .or_else(|| path.file_name())
        .and_then(|name| name.to_str())?;
    let name = sanitize_skill_name(&skill.name)
        .or_else(|_| sanitize_skill_name(fallback))
        .ok()?;
    if skill.is_single_file {
        Some(format!("{}.md", name))
    } else {
        Some(name)
    }
}

fn compare_candidates(left: &SkillEntry, right: &SkillEntry) -> Ordering {
    compare_version(
        version_from_path(&right.path),
        version_from_path(&left.path),
    )
    .then_with(|| modified_time(&right.path).cmp(&modified_time(&left.path)))
    .then_with(|| left.path.cmp(&right.path))
}

fn version_from_path(path: &str) -> Option<Vec<u64>> {
    let path = Path::new(path);
    let mut previous = None;
    for component in path.components() {
        if component.as_os_str() == "skills" {
            return previous
                .and_then(|value: std::ffi::OsString| value.to_str().map(parse_version))
                .flatten();
        }
        previous = Some(component.as_os_str().to_os_string());
    }
    None
}

fn parse_version(value: &str) -> Option<Vec<u64>> {
    let value = value.strip_prefix('v').unwrap_or(value);
    let parts: Vec<u64> = value
        .split('.')
        .map(str::parse)
        .collect::<Result<_, _>>()
        .ok()?;
    if parts.is_empty() {
        None
    } else {
        Some(parts)
    }
}

fn compare_version(left: Option<Vec<u64>>, right: Option<Vec<u64>>) -> Ordering {
    match (left, right) {
        (Some(left), Some(right)) => left.cmp(&right),
        (Some(_), None) => Ordering::Greater,
        (None, Some(_)) => Ordering::Less,
        (None, None) => Ordering::Equal,
    }
}

fn modified_time(path: &str) -> std::time::SystemTime {
    fs::metadata(path)
        .and_then(|metadata| metadata.modified())
        .unwrap_or(std::time::UNIX_EPOCH)
}

fn path_exists(path: &Path) -> bool {
    path.exists() || path.symlink_metadata().is_ok()
}

fn same_entity(left: &Path, right: &Path) -> bool {
    let left = left.canonicalize().unwrap_or_else(|_| left.to_path_buf());
    let right = right.canonicalize().unwrap_or_else(|_| right.to_path_buf());
    left == right
}

fn materialize_canonical(skill: &SkillEntry, target: &Path) -> Result<(), String> {
    let source = Path::new(&skill.path);
    if source.is_dir() {
        copy_tree(&source.canonicalize().map_err(|e| e.to_string())?, target)
    } else if source.is_file() {
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        fs::copy(source, target).map_err(|e| e.to_string())?;
        Ok(())
    } else {
        Err(format!("源不存在: {}", source.display()))
    }
}

fn copy_tree(source: &Path, target: &Path) -> Result<(), String> {
    if source.is_file() {
        fs::copy(source, target).map_err(|e| e.to_string())?;
        return Ok(());
    }
    fs::create_dir_all(target).map_err(|e| e.to_string())?;
    for entry in fs::read_dir(source).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let from = entry.path();
        let to = target.join(entry.file_name());
        let metadata = from.symlink_metadata().map_err(|e| e.to_string())?;
        if metadata.file_type().is_symlink() {
            let link = fs::read_link(&from).map_err(|e| e.to_string())?;
            create_platform_symlink(&link, &to)?;
        } else if metadata.is_dir() {
            copy_tree(&from, &to)?;
        } else {
            fs::copy(&from, &to).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

fn is_writable_source(path: &Path) -> bool {
    crate::scanner::sources::all_scan_roots()
        .into_iter()
        .any(|root| root.writable && path.starts_with(root.path))
}

fn replace_with_link(source: &Path, target: &Path) -> Result<(), String> {
    let parent = source
        .parent()
        .ok_or_else(|| format!("无效源路径: {}", source.display()))?;
    let name = source
        .file_name()
        .ok_or_else(|| format!("无效源路径: {}", source.display()))?;
    let temporary = parent.join(format!(
        ".{}.skill-manager-replacing",
        name.to_string_lossy()
    ));

    if path_exists(&temporary) {
        return Err(format!("临时路径已存在: {}", temporary.display()));
    }

    // Keep a short-lived rollback path only until the new symlink is created.
    fs::rename(source, &temporary).map_err(|e| e.to_string())?;
    if let Err(error) = create_symlink(source, target) {
        let _ = fs::rename(&temporary, source);
        return Err(error.to_string());
    }

    if temporary.is_dir() {
        fs::remove_dir_all(&temporary).map_err(|e| e.to_string())?;
    } else {
        fs::remove_file(&temporary).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(unix)]
fn create_platform_symlink(target: &Path, link: &Path) -> Result<(), String> {
    std::os::unix::fs::symlink(target, link).map_err(|e| e.to_string())
}

#[cfg(windows)]
fn create_platform_symlink(target: &Path, link: &Path) -> Result<(), String> {
    if target.is_dir() {
        std::os::windows::fs::symlink_dir(target, link).map_err(|e| e.to_string())
    } else {
        std::os::windows::fs::symlink_file(target, link).map_err(|e| e.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::{compare_candidates, compare_version, parse_version, version_from_path};
    use crate::scanner::{InstallKind, SkillEntry, SourceTool};
    use std::cmp::Ordering;

    #[test]
    fn semantic_versions_choose_highest() {
        assert_eq!(
            compare_version(parse_version("6.2.0"), parse_version("6.1.1")),
            Ordering::Greater
        );
    }

    #[test]
    fn version_is_read_before_skills_directory() {
        assert_eq!(
            version_from_path("/tmp/plugin/6.1.1/skills/demo/SKILL.md"),
            Some(vec![6, 1, 1])
        );
    }

    #[test]
    fn candidate_sorting_prefers_highest_version() {
        let make = |version: &str| SkillEntry {
            id: version.into(),
            name: "demo".into(),
            description: String::new(),
            path: format!("/tmp/plugin/{version}/skills/demo"),
            skill_md_path: format!("/tmp/plugin/{version}/skills/demo/SKILL.md"),
            source: SourceTool::Claude,
            install_kind: InstallKind::PluginCache,
            writable: false,
            is_symlink: false,
            symlink_target: None,
            real_path: None,
            frontmatter: serde_json::json!({}),
            extra_files: vec![],
            is_single_file: false,
            root_label: "test".into(),
        };
        assert_eq!(
            compare_candidates(&make("6.2.0"), &make("6.1.1")),
            Ordering::Less
        );
    }
}
