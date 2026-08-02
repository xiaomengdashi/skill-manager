use super::model::{InstallKind, SourceTool};
use dirs::home_dir;
use std::path::PathBuf;

#[derive(Debug, Clone)]
pub struct ScanRoot {
    pub source: SourceTool,
    pub path: PathBuf,
    pub kind: InstallKind,
    pub writable: bool,
    pub label: String,
    /// Flat user skills directory: each child dir with SKILL.md, or top-level *.md
    pub mode: ScanMode,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ScanMode {
    /// Direct children of this dir are skills (dir+SKILL.md or top-level .md)
    Flat,
    /// Walk nested tree looking for **/skills/*/SKILL.md
    NestedSkills,
    /// Direct children are skills; treat as system/builtin
    FlatSystem,
}

pub fn all_scan_roots() -> Vec<ScanRoot> {
    let Some(home) = home_dir() else {
        return vec![];
    };

    let mut roots = Vec::new();

    // Claude
    roots.push(ScanRoot {
        source: SourceTool::Claude,
        path: home.join(".claude/skills"),
        kind: InstallKind::UserDir,
        writable: true,
        label: "~/.claude/skills".into(),
        mode: ScanMode::Flat,
    });
    roots.push(ScanRoot {
        source: SourceTool::Claude,
        path: home.join(".claude/plugins/cache"),
        kind: InstallKind::PluginCache,
        writable: false,
        label: "~/.claude/plugins/cache".into(),
        mode: ScanMode::NestedSkills,
    });
    roots.push(ScanRoot {
        source: SourceTool::Claude,
        path: home.join(".claude/plugins/marketplaces"),
        kind: InstallKind::PluginCache,
        writable: false,
        label: "~/.claude/plugins/marketplaces".into(),
        mode: ScanMode::NestedSkills,
    });

    // ZCode
    roots.push(ScanRoot {
        source: SourceTool::ZCode,
        path: home.join(".zcode/skills"),
        kind: InstallKind::UserDir,
        writable: true,
        label: "~/.zcode/skills".into(),
        mode: ScanMode::Flat,
    });
    roots.push(ScanRoot {
        source: SourceTool::ZCode,
        path: home.join(".zcode/cli/plugins/cache"),
        kind: InstallKind::PluginCache,
        writable: false,
        label: "~/.zcode/cli/plugins/cache".into(),
        mode: ScanMode::NestedSkills,
    });

    // Unified writable skill directory used by Skill Manager consolidation.
    roots.push(ScanRoot {
        source: SourceTool::Agents,
        path: home.join(".agents/skills"),
        kind: InstallKind::UserDir,
        writable: true,
        label: "~/.agents/skills".into(),
        mode: ScanMode::Flat,
    });

    // OpenCode
    roots.push(ScanRoot {
        source: SourceTool::Opencode,
        path: home.join(".config/opencode/skills"),
        kind: InstallKind::UserDir,
        writable: true,
        label: "~/.config/opencode/skills".into(),
        mode: ScanMode::Flat,
    });

    // Qoder
    roots.push(ScanRoot {
        source: SourceTool::Qoder,
        path: home.join(".qoder/skills"),
        kind: InstallKind::UserDir,
        writable: true,
        label: "~/.qoder/skills".into(),
        mode: ScanMode::Flat,
    });
    roots.push(ScanRoot {
        source: SourceTool::Qoder,
        path: home.join(".qoder/plugins/cache"),
        kind: InstallKind::PluginCache,
        writable: false,
        label: "~/.qoder/plugins/cache".into(),
        mode: ScanMode::NestedSkills,
    });

    // Codex
    roots.push(ScanRoot {
        source: SourceTool::Codex,
        path: home.join(".codex/skills"),
        kind: InstallKind::UserDir,
        writable: true,
        label: "~/.codex/skills".into(),
        mode: ScanMode::Flat,
    });
    roots.push(ScanRoot {
        source: SourceTool::Codex,
        path: home.join(".codex/skills/.system"),
        kind: InstallKind::System,
        writable: false,
        label: "~/.codex/skills/.system".into(),
        mode: ScanMode::FlatSystem,
    });
    roots.push(ScanRoot {
        source: SourceTool::Codex,
        path: home.join(".codex/plugins/cache"),
        kind: InstallKind::PluginCache,
        writable: false,
        label: "~/.codex/plugins/cache".into(),
        mode: ScanMode::NestedSkills,
    });

    // Trae
    roots.push(ScanRoot {
        source: SourceTool::Trae,
        path: home.join(".trae/skills"),
        kind: InstallKind::UserDir,
        writable: true,
        label: "~/.trae/skills".into(),
        mode: ScanMode::Flat,
    });
    roots.push(ScanRoot {
        source: SourceTool::Trae,
        path: home.join(".trae/builtin_skills"),
        kind: InstallKind::Builtin,
        writable: false,
        label: "~/.trae/builtin_skills".into(),
        mode: ScanMode::FlatSystem,
    });

    // Cursor user-level skills-cursor directory (Cursor puts skills here in a flat layout).
    roots.push(ScanRoot {
        source: SourceTool::Cursor,
        path: home.join(".cursor/skills-cursor"),
        kind: InstallKind::UserDir,
        writable: true,
        label: "~/.cursor/skills-cursor".into(),
        mode: ScanMode::Flat,
    });
    // Cursor plugins cache (plugin-bundled skills, nested).
    roots.push(ScanRoot {
        source: SourceTool::Cursor,
        path: home.join(".cursor/plugins/cache"),
        kind: InstallKind::PluginCache,
        writable: false,
        label: "~/.cursor/plugins/cache".into(),
        mode: ScanMode::NestedSkills,
    });
    // Cursor plugins marketplaces (marketplace-bundled skills, nested).
    roots.push(ScanRoot {
        source: SourceTool::Cursor,
        path: home.join(".cursor/plugins/marketplaces"),
        kind: InstallKind::PluginCache,
        writable: false,
        label: "~/.cursor/plugins/marketplaces".into(),
        mode: ScanMode::NestedSkills,
    });

    // Gemini (nested under plugins)
    roots.push(ScanRoot {
        source: SourceTool::Gemini,
        path: home.join(".gemini"),
        kind: InstallKind::Builtin,
        writable: false,
        label: "~/.gemini".into(),
        mode: ScanMode::NestedSkills,
    });

    // AionUi
    roots.push(ScanRoot {
        source: SourceTool::AionUi,
        path: home.join("Library/Application Support/AionUi/config/skills"),
        kind: InstallKind::UserDir,
        writable: true,
        label: "~/Library/Application Support/AionUi/config/skills".into(),
        mode: ScanMode::NestedSkills,
    });
    roots.push(ScanRoot {
        source: SourceTool::AionUi,
        path: home.join(".aionui/builtin-skills"),
        kind: InstallKind::Builtin,
        writable: false,
        label: "~/.aionui/builtin-skills".into(),
        mode: ScanMode::FlatSystem,
    });

    roots
}

/// Writable roots where new skills / symlinks can be created.
pub fn writable_roots() -> Vec<ScanRoot> {
    all_scan_roots()
        .into_iter()
        .filter(|r| r.writable)
        .collect()
}

pub fn find_root_for_path(path: &std::path::Path) -> Option<ScanRoot> {
    let roots = all_scan_roots();
    let mut best: Option<ScanRoot> = None;
    for root in roots {
        if !root.path.exists() {
            continue;
        }
        let root_canon = root
            .path
            .canonicalize()
            .unwrap_or_else(|_| root.path.clone());
        let path_canon = path.canonicalize().unwrap_or_else(|_| path.to_path_buf());
        if path_canon.starts_with(&root_canon) {
            let better = match &best {
                None => true,
                Some(b) => {
                    let b_len = b.path.canonicalize().unwrap_or_else(|_| b.path.clone());
                    root_canon.components().count() > b_len.components().count()
                }
            };
            if better {
                best = Some(root);
            }
        }
    }
    best
}
