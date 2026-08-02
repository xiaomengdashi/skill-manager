use super::model::{InstallKind, ScanResult, SkillEntry, SourceStatus, SourceTool};
use super::sources::{all_scan_roots, ScanMode, ScanRoot};
use chrono::Utc;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::fs;
use std::io::Read;
use std::path::Path;
use walkdir::WalkDir;

const SKIP_DIR_NAMES: &[&str] = &[
    "node_modules",
    ".git",
    "target",
    "dist",
    ".cache",
    "__pycache__",
];

const MAX_EXTRA_FILES: usize = 40;
const MAX_WALK_DEPTH: usize = 10;
const MAX_PREVIEW_READ: usize = 64 * 1024;

pub fn scan_all() -> ScanResult {
    let roots = all_scan_roots();
    let mut skills: Vec<SkillEntry> = Vec::new();
    let mut sources: Vec<SourceStatus> = Vec::new();

    for root in &roots {
        let exists = root.path.exists();
        let mut count = 0usize;
        if exists {
            let found = match root.mode {
                ScanMode::Flat | ScanMode::FlatSystem => scan_flat(root),
                ScanMode::NestedSkills => scan_nested(root),
            };
            count = found.len();
            skills.extend(found);
        }
        sources.push(SourceStatus {
            source: root.source.clone(),
            root: root.path.display().to_string(),
            kind: root.kind.clone(),
            writable: root.writable,
            exists,
            skill_count: count,
            label: root.label.clone(),
        });
    }

    // Codex flat user dir must not double-count .system
    skills.retain(|s| {
        !(s.source == SourceTool::Codex
            && s.install_kind == InstallKind::UserDir
            && s.path.contains("/.codex/skills/.system"))
    });

    skills.sort_by(|a, b| {
        a.source
            .as_str()
            .cmp(b.source.as_str())
            .then(a.name.to_lowercase().cmp(&b.name.to_lowercase()))
            .then(a.path.cmp(&b.path))
    });

    let total = skills.len();
    ScanResult {
        skills,
        sources,
        scanned_at: Utc::now().to_rfc3339(),
        total,
    }
}

fn scan_flat(root: &ScanRoot) -> Vec<SkillEntry> {
    let mut out = Vec::new();
    let Ok(entries) = fs::read_dir(&root.path) else {
        return out;
    };

    for entry in entries.flatten() {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();

        if name == ".DS_Store" {
            continue;
        }

        // Skip Codex .system when scanning the user flat root
        if name == ".system" && root.mode == ScanMode::Flat {
            continue;
        }

        // Skip other hidden entries in flat user dirs
        if name.starts_with('.') && root.mode == ScanMode::Flat {
            continue;
        }

        // Marker files under system roots
        if root.mode == ScanMode::FlatSystem && path.is_file() && name.starts_with('.') {
            continue;
        }

        // Skip shared helper dirs
        if name == "_shared" {
            continue;
        }

        // AionUi auto-inject: scan nested skill dirs
        if name == "auto-inject" && root.source == SourceTool::AionUi {
            if let Ok(sub) = fs::read_dir(&path) {
                for sub_entry in sub.flatten() {
                    let sub_path = sub_entry.path();
                    if is_dir_like(&sub_path) {
                        if let Some(skill) = skill_from_dir(root, &sub_path) {
                            out.push(skill);
                        }
                    }
                }
            }
            continue;
        }

        if is_dir_like(&path) {
            if let Some(skill) = skill_from_dir(root, &path) {
                out.push(skill);
            }
        } else if path.is_file() {
            if path.extension().and_then(|e| e.to_str()) == Some("md") {
                if let Some(skill) = skill_from_single_file(root, &path) {
                    out.push(skill);
                }
            }
        }
    }
    out
}

fn is_dir_like(path: &Path) -> bool {
    if path.is_dir() {
        return true;
    }
    // symlink to directory
    path.symlink_metadata()
        .map(|m| m.file_type().is_symlink())
        .unwrap_or(false)
        && path.canonicalize().map(|p| p.is_dir()).unwrap_or(false)
}

fn scan_nested(root: &ScanRoot) -> Vec<SkillEntry> {
    let mut out = Vec::new();
    if !root.path.exists() {
        return out;
    }

    let walker = WalkDir::new(&root.path)
        .follow_links(false)
        .max_depth(MAX_WALK_DEPTH)
        .into_iter()
        .filter_entry(|e| {
            let name = e.file_name().to_string_lossy();
            !SKIP_DIR_NAMES.iter().any(|s| *s == name)
        });

    for entry in walker.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let file_name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
        if file_name != "SKILL.md" {
            continue;
        }
        let skill_dir = match path.parent() {
            Some(p) => p,
            None => continue,
        };

        let parent_name = skill_dir
            .parent()
            .and_then(|p| p.file_name())
            .and_then(|n| n.to_str())
            .unwrap_or("");
        let path_str = skill_dir.to_string_lossy();
        if parent_name != "skills" && !path_str.contains("/skills/") {
            continue;
        }

        if let Some(skill) = skill_from_dir(root, skill_dir) {
            out.push(skill);
        }
    }
    out
}

fn skill_from_dir(root: &ScanRoot, dir: &Path) -> Option<SkillEntry> {
    let skill_md = dir.join("SKILL.md");
    if skill_md.exists() {
        return build_entry(root, dir, &skill_md, false);
    }
    let lower = dir.join("skill.md");
    if lower.exists() {
        return build_entry(root, dir, &lower, false);
    }
    None
}

fn skill_from_single_file(root: &ScanRoot, file: &Path) -> Option<SkillEntry> {
    build_entry(root, file, file, true)
}

fn build_entry(
    root: &ScanRoot,
    path: &Path,
    skill_md_path: &Path,
    is_single_file: bool,
) -> Option<SkillEntry> {
    let meta = path.symlink_metadata().ok()?;
    let is_symlink = meta.file_type().is_symlink();
    let symlink_target = if is_symlink {
        fs::read_link(path).ok().map(|t| {
            if t.is_absolute() {
                t.display().to_string()
            } else {
                path.parent()
                    .unwrap_or(Path::new("/"))
                    .join(t)
                    .display()
                    .to_string()
            }
        })
    } else {
        None
    };

    let real_path = path.canonicalize().ok().map(|p| p.display().to_string());
    let (frontmatter, name_from_fm, desc_from_fm) = parse_skill_md_meta(skill_md_path);

    let fallback_name = if is_single_file {
        path.file_stem()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_else(|| "unnamed".into())
    } else {
        path.file_name()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_else(|| "unnamed".into())
    };

    let name = if name_from_fm.is_empty() {
        fallback_name
    } else {
        name_from_fm
    };

    let mut install_kind = root.kind.clone();
    if is_symlink && root.writable {
        install_kind = InstallKind::Symlink;
    }

    let extra_files = if is_single_file {
        vec![]
    } else {
        list_extra_files(path, skill_md_path)
    };

    let path_str = path.display().to_string();
    let id = make_id(&path_str);

    Some(SkillEntry {
        id,
        name,
        description: desc_from_fm,
        path: path_str,
        skill_md_path: skill_md_path.display().to_string(),
        source: root.source.clone(),
        install_kind,
        writable: root.writable,
        is_symlink,
        symlink_target,
        real_path,
        frontmatter,
        extra_files,
        is_single_file,
        root_label: root.label.clone(),
    })
}

fn list_extra_files(skill_dir: &Path, skill_md: &Path) -> Vec<String> {
    let mut files = Vec::new();
    let walker = WalkDir::new(skill_dir)
        .follow_links(false)
        .max_depth(3)
        .into_iter()
        .filter_entry(|e| {
            let name = e.file_name().to_string_lossy();
            !SKIP_DIR_NAMES.iter().any(|s| *s == name)
        });

    for entry in walker.flatten() {
        if !entry.file_type().is_file() {
            continue;
        }
        let p = entry.path();
        if p == skill_md {
            continue;
        }
        if let Ok(rel) = p.strip_prefix(skill_dir) {
            files.push(rel.display().to_string());
        }
        if files.len() >= MAX_EXTRA_FILES {
            break;
        }
    }
    files.sort();
    files
}

pub fn parse_skill_md_meta(path: &Path) -> (Value, String, String) {
    let content = read_text_limited(path, MAX_PREVIEW_READ).unwrap_or_default();
    let (fm, name, desc, _) = split_frontmatter_body(&content);
    (fm, name, desc)
}

pub fn split_frontmatter_body(content: &str) -> (Value, String, String, String) {
    let trimmed = content.trim_start_matches('\u{feff}');
    if !trimmed.starts_with("---") {
        return (json!({}), String::new(), String::new(), content.to_string());
    }
    let rest = &trimmed[3..];
    let rest = rest
        .strip_prefix('\n')
        .or_else(|| rest.strip_prefix("\r\n"))
        .unwrap_or(rest);

    // Find closing ---
    let end = rest.find("\n---").or_else(|| rest.find("\r\n---"));
    let Some(end) = end else {
        return (json!({}), String::new(), String::new(), content.to_string());
    };

    let yaml_str = &rest[..end];
    let after = if rest[end..].starts_with("\r\n---") {
        &rest[end + 5..]
    } else {
        &rest[end + 4..]
    };
    let body = after
        .strip_prefix('\n')
        .or_else(|| after.strip_prefix("\r\n"))
        .unwrap_or(after)
        .to_string();

    let fm = yaml_str_to_json(yaml_str);
    let name = fm
        .get("name")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let description = fm
        .get("description")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    (fm, name, description, body)
}

fn yaml_str_to_json(yaml_str: &str) -> Value {
    match serde_yaml::from_str::<serde_yaml::Value>(yaml_str) {
        Ok(v) => yaml_value_to_json(v),
        Err(_) => json!({}),
    }
}

fn yaml_value_to_json(v: serde_yaml::Value) -> Value {
    match v {
        serde_yaml::Value::Null => Value::Null,
        serde_yaml::Value::Bool(b) => Value::Bool(b),
        serde_yaml::Value::Number(n) => {
            if let Some(i) = n.as_i64() {
                json!(i)
            } else if let Some(u) = n.as_u64() {
                json!(u)
            } else if let Some(f) = n.as_f64() {
                json!(f)
            } else {
                Value::Null
            }
        }
        serde_yaml::Value::String(s) => Value::String(s),
        serde_yaml::Value::Sequence(seq) => {
            Value::Array(seq.into_iter().map(yaml_value_to_json).collect())
        }
        serde_yaml::Value::Mapping(map) => {
            let mut obj = serde_json::Map::new();
            for (k, val) in map {
                let key = match k {
                    serde_yaml::Value::String(s) => s,
                    other => format!("{:?}", other),
                };
                obj.insert(key, yaml_value_to_json(val));
            }
            Value::Object(obj)
        }
        serde_yaml::Value::Tagged(t) => yaml_value_to_json(t.value),
    }
}

pub fn read_text_limited(path: &Path, max: usize) -> Result<String, String> {
    let mut file = fs::File::open(path).map_err(|e| e.to_string())?;
    let mut buf = vec![0u8; max];
    let n = file.read(&mut buf).map_err(|e| e.to_string())?;
    buf.truncate(n);
    String::from_utf8(buf).map_err(|e| e.to_string())
}

pub fn read_full_text(path: &Path) -> Result<String, String> {
    fs::read_to_string(path).map_err(|e| e.to_string())
}

pub fn make_id(path: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(path.as_bytes());
    let result = hasher.finalize();
    hex::encode(&result[..16])
}

pub fn build_skill_md_with_extra(
    name: &str,
    description: &str,
    body: &str,
    extra: Option<&Value>,
) -> String {
    let mut map = serde_yaml::Mapping::new();
    map.insert(
        serde_yaml::Value::String("name".into()),
        serde_yaml::Value::String(name.into()),
    );
    map.insert(
        serde_yaml::Value::String("description".into()),
        serde_yaml::Value::String(description.into()),
    );
    if let Some(Value::Object(obj)) = extra {
        for (k, v) in obj {
            if k == "name" || k == "description" {
                continue;
            }
            if let Ok(yv) = serde_yaml::to_value(v) {
                map.insert(serde_yaml::Value::String(k.clone()), yv);
            }
        }
    }
    let yaml = serde_yaml::to_string(&serde_yaml::Value::Mapping(map))
        .unwrap_or_else(|_| format!("name: \"{}\"\ndescription: \"{}\"\n", name, description));
    let yaml_body = yaml
        .trim_start_matches("---")
        .trim_start_matches('\n')
        .trim_end()
        .to_string();
    let mut out = format!("---\n{}\n---\n\n", yaml_body);
    let body = if body.trim().is_empty() {
        format!("# {}\n\n{}\n", name, description)
    } else {
        body.to_string()
    };
    out.push_str(&body);
    if !body.ends_with('\n') {
        out.push('\n');
    }
    out
}

pub fn list_file_tree(
    skill_path: &Path,
    max_depth: usize,
) -> Result<super::model::FileNode, String> {
    let name = skill_path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| skill_path.display().to_string());

    if skill_path.is_file() {
        return Ok(super::model::FileNode {
            name,
            path: skill_path.display().to_string(),
            relative_path: ".".into(),
            is_dir: false,
            children: vec![],
        });
    }

    fn walk(
        dir: &Path,
        root: &Path,
        depth: usize,
        max_depth: usize,
    ) -> Vec<super::model::FileNode> {
        if depth > max_depth {
            return vec![];
        }
        let mut nodes = Vec::new();
        let Ok(rd) = fs::read_dir(dir) else {
            return nodes;
        };
        let mut entries: Vec<_> = rd.flatten().collect();
        entries.sort_by_key(|e| {
            (
                !e.path().metadata().map(|m| m.is_dir()).unwrap_or(false),
                e.file_name(),
            )
        });
        for entry in entries {
            let p = entry.path();
            let fname = entry.file_name().to_string_lossy().to_string();
            if SKIP_DIR_NAMES.iter().any(|s| *s == fname) || fname == ".DS_Store" {
                continue;
            }
            let rel = p
                .strip_prefix(root)
                .map(|r| r.display().to_string())
                .unwrap_or_else(|_| fname.clone());
            let is_directory = fs::metadata(&p).map(|m| m.is_dir()).unwrap_or(false);
            if is_directory {
                let children = walk(&p, root, depth + 1, max_depth);
                nodes.push(super::model::FileNode {
                    name: fname,
                    path: p.display().to_string(),
                    relative_path: rel,
                    is_dir: true,
                    children,
                });
            } else {
                nodes.push(super::model::FileNode {
                    name: fname,
                    path: p.display().to_string(),
                    relative_path: rel,
                    is_dir: false,
                    children: vec![],
                });
            }
        }
        nodes
    }

    let children = walk(skill_path, skill_path, 1, max_depth);
    Ok(super::model::FileNode {
        name,
        path: skill_path.display().to_string(),
        relative_path: "".into(),
        is_dir: true,
        children,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_frontmatter_basic() {
        let content = "---\nname: demo\ndescription: hello world\n---\n\n# Demo\n";
        let (fm, name, desc, body) = split_frontmatter_body(content);
        assert_eq!(name, "demo");
        assert_eq!(desc, "hello world");
        assert!(body.contains("# Demo"));
        assert_eq!(fm["name"], "demo");
    }

    #[test]
    fn scan_runs_without_panic() {
        let result = scan_all();
        println!("total skills: {}", result.total);
        println!("sources: {}", result.sources.len());
        for s in &result.sources {
            if s.exists {
                println!("  {} {} -> {}", s.label, s.skill_count, s.root);
            }
        }
        // Should find at least some skills on this developer machine
        assert!(result.sources.iter().any(|s| s.exists));
    }
}

#[cfg(test)]
mod crud_tests {
    use crate::commands::write::{create_skill, delete_skill};
    use crate::scanner::CreateSkillRequest;
    use std::path::PathBuf;

    #[test]
    fn create_and_delete_skill_in_agents() {
        let home = dirs::home_dir().expect("home");
        let root = home.join(".config/opencode/skills");
        if !root.exists() {
            std::fs::create_dir_all(&root).unwrap();
        }
        let name = format!("_sm_test_{}", std::process::id());

        let skill_dir = root.join(&name);
        if skill_dir.exists() {
            let _ = std::fs::remove_dir_all(&skill_dir);
        }

        let entry = create_skill(CreateSkillRequest {
            root: root.display().to_string(),
            name: name.clone(),
            description: "skill-manager integration test".into(),
            body: Some("# test\n".into()),
        })
        .expect("create_skill");

        assert!(PathBuf::from(&entry.path).join("SKILL.md").exists());
        let content = std::fs::read_to_string(PathBuf::from(&entry.path).join("SKILL.md")).unwrap();
        assert!(content.contains("skill-manager integration test"));

        let result = delete_skill(entry.path.clone()).expect("delete_skill");
        assert_eq!(result, "dir_deleted");
        assert!(!skill_dir.exists());
    }
}
