

// 自定义来源由用户在界面登记（roots.json 的 customSources）。key 统一带前缀，
// 与预设来源区分开，排序排到预设外部来源之后，避免插进既有顺序里改变界面分组。
export const CUSTOM_SOURCE_PREFIX = "custom:";

export const CUSTOM_SOURCE_ID_RE = /^custom:[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const MAX_CUSTOM_SOURCES = 32;

export const MAX_CUSTOM_LABEL_LENGTH = 48;

/** 扫描产品总目录时向下探索的层数（0 = 只看总目录自身的 skills）。 */
export const MAX_SOURCE_SCAN_DEPTH = 2;

export const MAX_SOURCE_SCAN_CANDIDATES = 40;

export function isCustomSourceKey(key: string) {
  return typeof key === "string" && key.startsWith(CUSTOM_SOURCE_PREFIX);
}

// 预设外部来源的统一顺序：用户级与项目级共用，兼容目录紧跟主目录。放在叶子模块里，避免 agents ↔ config 循环依赖。
// 两种作用域共用 Agent 顺序；兼容目录紧跟主目录，不扫描项目根的普通资源目录。
export const EXTERNAL_SOURCE_ORDER = [
  "ccswitch", "codex", "claude", "gemini", "opencode", "cursor", "copilot",
  "windsurf", "windsurf-user", "trae", "trae-cn", "openclaw", "clawdbot",
  "roo", "codebuddy", "workbuddy", "qoder", "qoder-cn", "lingma", "antigravity",
  "pi", "grok-build", "minimax-builtin",
];
