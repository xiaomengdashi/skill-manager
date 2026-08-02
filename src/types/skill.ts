export type SourceTool =
  | "claude"
  | "codex"
  | "zcode"
  | "cursor"
  | "trae"
  | "agents"
  | "opencode"
  | "qoder"
  | "gemini"
  | "aionui"
  | "other";

export type InstallKind =
  | "user_dir"
  | "symlink"
  | "plugin_cache"
  | "builtin"
  | "system";

export interface SkillEntry {
  id: string;
  name: string;
  description: string;
  path: string;
  skillMdPath: string;
  source: SourceTool;
  installKind: InstallKind;
  writable: boolean;
  isSymlink: boolean;
  symlinkTarget: string | null;
  realPath: string | null;
  frontmatter: Record<string, unknown>;
  extraFiles: string[];
  isSingleFile: boolean;
  rootLabel: string;
}

export interface SourceStatus {
  source: SourceTool;
  root: string;
  kind: InstallKind;
  writable: boolean;
  exists: boolean;
  skillCount: number;
  label: string;
}

export interface ScanResult {
  skills: SkillEntry[];
  sources: SourceStatus[];
  scannedAt: string;
  total: number;
}

export interface SkillContent {
  path: string;
  skillMdPath: string;
  raw: string;
  body: string;
  frontmatter: Record<string, unknown>;
  name: string;
  description: string;
}

export interface FileNode {
  name: string;
  path: string;
  relativePath: string;
  isDir: boolean;
  children: FileNode[];
}

export interface AppConfig {
  theme: "system" | "light" | "dark";
  showReadonly: boolean;
  dedupeView: boolean;
  hideSources: string[];
}

export interface SkillUpdateStatus {
  path: string;
  repoPath: string | null;
  branch: string | null;
  hasRemote: boolean;
  dirty: boolean;
  canUpdate: boolean;
  reason: string | null;
}

export interface SkillUpdateResult {
  repoPath: string;
  branch: string | null;
  output: string;
}

export interface WritableRoot {
  source: SourceTool;
  path: string;
  label: string;
  exists: boolean;
  kind: InstallKind;
}

export interface ConsolidationReport {
  targetRoot: string;
  groups: number;
  consolidated: number;
  linked: number;
  skipped: number;
  messages: string[];
}

export const SOURCE_LABELS: Record<SourceTool, string> = {
  claude: "Claude Code",
  codex: "Codex",
  zcode: "ZCode",
  cursor: "Cursor",
  trae: "Trae",
  agents: "Agents",
  opencode: "OpenCode",
  qoder: "Qoder",
  gemini: "Gemini",
  aionui: "AionUi",
  other: "Other",
};

export const KIND_LABELS: Record<InstallKind, string> = {
  user_dir: "用户目录",
  symlink: "符号链接",
  plugin_cache: "插件缓存",
  builtin: "内置",
  system: "系统",
};

export const SOURCE_ORDER: SourceTool[] = [
  "claude",
  "codex",
  "zcode",
  "cursor",
  "trae",
  "agents",
  "opencode",
  "qoder",
  "gemini",
  "aionui",
  "other",
];
