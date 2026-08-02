use crate::fsutil::{
    assert_writable_path, create_symlink, ensure_parent_writable_root, remove_skill_at,
    sanitize_skill_name,
};
use crate::scanner::sources::find_root_for_path;
use crate::scanner::{
    build_skill_md_with_extra, make_id, CreateSkillRequest, CreateSymlinkRequest, InstallKind,
    SkillEntry, UpdateSkillRequest,
};
use serde_json::json;
use std::fs;
use std::path::PathBuf;

#[tauri::command]
pub fn create_skill(req: CreateSkillRequest) -> Result<SkillEntry, String> {
    let name = sanitize_skill_name(&req.name).map_err(|e| e.to_string())?;
    let root = PathBuf::from(&req.root);
    let root = ensure_parent_writable_root(&root).map_err(|e| e.to_string())?;

    let skill_dir = root.join(&name);
    if skill_dir.exists() || skill_dir.symlink_metadata().is_ok() {
        return Err(format!("already exists: {}", skill_dir.display()));
    }

    assert_writable_path(&skill_dir).map_err(|e| e.to_string())?;
    fs::create_dir_all(&skill_dir).map_err(|e| e.to_string())?;

    let body = req.body.unwrap_or_default();
    let content = build_skill_md_with_extra(&name, &req.description, &body, None);
    let skill_md = skill_dir.join("SKILL.md");
    fs::write(&skill_md, content).map_err(|e| e.to_string())?;

    let source_root = find_root_for_path(&skill_dir);
    let source = source_root
        .as_ref()
        .map(|r| r.source.clone())
        .unwrap_or(crate::scanner::SourceTool::Other);
    let label = source_root
        .as_ref()
        .map(|r| r.label.clone())
        .unwrap_or_else(|| root.display().to_string());

    let path_str = skill_dir.display().to_string();
    let description = req.description;
    Ok(SkillEntry {
        id: make_id(&path_str),
        name: name.clone(),
        description: description.clone(),
        path: path_str,
        skill_md_path: skill_md.display().to_string(),
        source,
        install_kind: InstallKind::UserDir,
        writable: true,
        is_symlink: false,
        symlink_target: None,
        real_path: skill_dir
            .canonicalize()
            .ok()
            .map(|p| p.display().to_string()),
        frontmatter: json!({ "name": name, "description": description }),
        extra_files: vec![],
        is_single_file: false,
        root_label: label,
    })
}

#[tauri::command]
pub fn update_skill(req: UpdateSkillRequest) -> Result<(), String> {
    let path = PathBuf::from(&req.path);
    assert_writable_path(&path).map_err(|e| e.to_string())?;

    // Refuse updating through a symlink path? Plan: writable user dirs can be symlinks
    // (e.g. zcode links). Editing a symlink skill should edit the *target* content only if
    // the target is also writable — safer: only allow update when path itself is under
    // writable root AND if symlink, write to skill_md via the path (follow for content).
    let is_symlink = path
        .symlink_metadata()
        .map(|m| m.file_type().is_symlink())
        .unwrap_or(false);

    // For symlink skills, still allow writing SKILL.md of the resolved target only if
    // target is under a writable root. Otherwise reject.
    let skill_md = if path.is_file() {
        path.clone()
    } else {
        let md = path.join("SKILL.md");
        if md.exists() {
            md
        } else {
            return Err("SKILL.md not found".into());
        }
    };

    if is_symlink {
        // resolve real skill md
        let real = skill_md.canonicalize().map_err(|e| e.to_string())?;
        assert_writable_path(&real)
            .map_err(|_| "symlink target is not writable; only unlink is allowed".to_string())?;
        let content = build_skill_md_with_extra(
            &req.name,
            &req.description,
            &req.body,
            req.frontmatter_extra.as_ref(),
        );
        fs::write(&real, content).map_err(|e| e.to_string())?;
        return Ok(());
    }

    assert_writable_path(&skill_md).map_err(|e| e.to_string())?;
    let content = build_skill_md_with_extra(
        &req.name,
        &req.description,
        &req.body,
        req.frontmatter_extra.as_ref(),
    );
    fs::write(&skill_md, content).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn delete_skill(path: String) -> Result<String, String> {
    let p = PathBuf::from(&path);
    remove_skill_at(&p).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn create_symlink_skill(req: CreateSymlinkRequest) -> Result<SkillEntry, String> {
    let link_name = sanitize_skill_name(&req.link_name).map_err(|e| e.to_string())?;
    let link_root = PathBuf::from(&req.link_root);
    let link_root = ensure_parent_writable_root(&link_root).map_err(|e| e.to_string())?;
    let target = PathBuf::from(&req.target_path);
    if !target.exists() {
        return Err(format!("target not found: {}", req.target_path));
    }

    let link_path = link_root.join(&link_name);
    create_symlink(&link_path, &target).map_err(|e| e.to_string())?;

    let skill_md = if target.is_file() {
        target.clone()
    } else {
        target.join("SKILL.md")
    };
    let (fm, name, desc) = if skill_md.exists() {
        crate::scanner::parse_skill_md_meta(&skill_md)
    } else {
        (json!({}), link_name.clone(), String::new())
    };
    let name = if name.is_empty() {
        link_name.clone()
    } else {
        name
    };

    let source_root = find_root_for_path(&link_path);
    let source = source_root
        .as_ref()
        .map(|r| r.source.clone())
        .unwrap_or(crate::scanner::SourceTool::Other);
    let label = source_root
        .as_ref()
        .map(|r| r.label.clone())
        .unwrap_or_else(|| link_root.display().to_string());

    let path_str = link_path.display().to_string();
    Ok(SkillEntry {
        id: make_id(&path_str),
        name,
        description: desc,
        path: path_str,
        skill_md_path: if link_path.is_file() {
            link_path.display().to_string()
        } else {
            // for symlink dir, skill md is under link path
            link_path.join("SKILL.md").display().to_string()
        },
        source,
        install_kind: InstallKind::Symlink,
        writable: true,
        is_symlink: true,
        symlink_target: Some(target.display().to_string()),
        real_path: target.canonicalize().ok().map(|p| p.display().to_string()),
        frontmatter: fm,
        extra_files: vec![],
        is_single_file: target.is_file(),
        root_label: label,
    })
}
