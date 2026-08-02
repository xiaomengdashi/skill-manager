use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "snake_case")]
pub enum SourceTool {
    Claude,
    Codex,
    #[serde(rename = "zcode")]
    ZCode,
    Cursor,
    Trae,
    Agents,
    Opencode,
    Qoder,
    Gemini,
    AionUi,
    Other,
}

#[cfg(test)]
mod tests {
    use super::SourceTool;

    #[test]
    fn zcode_source_uses_frontend_key() {
        assert_eq!(
            serde_json::to_string(&SourceTool::ZCode).unwrap(),
            "\"zcode\""
        );
    }
}

impl SourceTool {
    pub fn as_str(&self) -> &'static str {
        match self {
            SourceTool::Claude => "claude",
            SourceTool::Codex => "codex",
            SourceTool::ZCode => "zcode",
            SourceTool::Cursor => "cursor",
            SourceTool::Trae => "trae",
            SourceTool::Agents => "agents",
            SourceTool::Opencode => "opencode",
            SourceTool::Qoder => "qoder",
            SourceTool::Gemini => "gemini",
            SourceTool::AionUi => "aionui",
            SourceTool::Other => "other",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "snake_case")]
pub enum InstallKind {
    UserDir,
    Symlink,
    PluginCache,
    Builtin,
    System,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillEntry {
    pub id: String,
    pub name: String,
    pub description: String,
    pub path: String,
    pub skill_md_path: String,
    pub source: SourceTool,
    pub install_kind: InstallKind,
    pub writable: bool,
    pub is_symlink: bool,
    pub symlink_target: Option<String>,
    pub real_path: Option<String>,
    pub frontmatter: Value,
    pub extra_files: Vec<String>,
    pub is_single_file: bool,
    pub root_label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceStatus {
    pub source: SourceTool,
    pub root: String,
    pub kind: InstallKind,
    pub writable: bool,
    pub exists: bool,
    pub skill_count: usize,
    pub label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanResult {
    pub skills: Vec<SkillEntry>,
    pub sources: Vec<SourceStatus>,
    pub scanned_at: String,
    pub total: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillContent {
    pub path: String,
    pub skill_md_path: String,
    pub raw: String,
    pub body: String,
    pub frontmatter: Value,
    pub name: String,
    pub description: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileNode {
    pub name: String,
    pub path: String,
    pub relative_path: String,
    pub is_dir: bool,
    pub children: Vec<FileNode>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppConfig {
    pub theme: String,
    pub show_readonly: bool,
    pub dedupe_view: bool,
    pub hide_sources: Vec<String>,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            theme: "system".into(),
            show_readonly: true,
            dedupe_view: false,
            hide_sources: vec![],
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateSkillRequest {
    pub root: String,
    pub name: String,
    pub description: String,
    pub body: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateSkillRequest {
    pub path: String,
    pub name: String,
    pub description: String,
    pub body: String,
    pub frontmatter_extra: Option<Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillUpdateStatus {
    pub path: String,
    pub repo_path: Option<String>,
    pub branch: Option<String>,
    pub has_remote: bool,
    pub dirty: bool,
    pub can_update: bool,
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillUpdateResult {
    pub repo_path: String,
    pub branch: Option<String>,
    pub output: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateSymlinkRequest {
    pub link_root: String,
    pub link_name: String,
    pub target_path: String,
}
