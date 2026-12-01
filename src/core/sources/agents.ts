import type { SkillRoot } from "../../shared/types";
import { agentsHome, homePath } from "../paths";
import { MIRRORS, mirrorKey, mirrorPath } from "./mirrors";
import { loadRootPathConfig } from "./config";
import { EXTERNAL_SOURCE_ORDER, isCustomSourceKey } from "./keys";
import { join } from "node:path";


export function rankSources<T extends {key: string; native?: boolean; rank?: number; localeKey?: string}>(sources: T[], startRank: number) {
  const order = (root: T) => EXTERNAL_SOURCE_ORDER.indexOf(root.key);
  const external = sources.filter((root) => !root.native);
  const custom = external.filter((root) => isCustomSourceKey(root.key));
  const preset = external.filter((root) => !isCustomSourceKey(root.key));
  // 先逐项校验；单元素数组不会调用 sort 比较器，也不能漏过未登记来源。
  for (const root of preset) {
    if (order(root) < 0) throw new Error(`技能来源未登记到 EXTERNAL_SOURCE_ORDER: ${root.key}`);
  }
  preset.sort((a, b) => order(a) - order(b));
  const ranks = new Map<string, number>(preset.map((root, index) => [root.key, startRank + index * 10]));
  // 自定义来源不参与白名单校验，按登记顺序稳定排在预设来源之后。
  const customBase = startRank + preset.length * 10;
  custom.forEach((root, index) => ranks.set(root.key, customBase + index * 10));
  return sources.map((root) => ({ ...root, rank: root.native ? root.rank! : ranks.get(root.key)! }))
    .sort((a, b) => a.rank - b.rank);
}

export const PROJECT_SOURCES = rankSources([
  { key: "agents", directory: ".agents", localeKey: "projectAgents", label: "Project Agent", rank: 100, mutable: true, native: true },
  // 登记工作区默认开放 .agents/skills（原生项目 100）；其余项目来源按统一 Agent 顺序生成 210–320。
  { key: "copilot", directory: ".github", localeKey: "copilot", label: "Copilot" },
  { key: "codex", directory: ".codex", localeKey: "codex", label: "Codex" },
  { key: "claude", directory: ".claude", localeKey: "claude", label: "Claude Code" },
  { key: "gemini", directory: ".gemini", localeKey: "gemini", label: "Gemini" },
  { key: "opencode", directory: ".opencode", localeKey: "opencode", label: "OpenCode" },
  { key: "cursor", directory: ".cursor", localeKey: "cursor", label: "Cursor" },
  { key: "windsurf", directory: ".windsurf", localeKey: "windsurf", label: "Windsurf" },
  { key: "trae", directory: ".trae", localeKey: "trae", label: "Trae" },
  { key: "trae-cn", directory: ".trae-cn", localeKey: "traeCn", label: "Trae CN" },
  { key: "roo", directory: ".roo", localeKey: "roo", label: "Roo" },
  { key: "codebuddy", directory: ".codebuddy", localeKey: "codebuddy", label: "CodeBuddy" },
  { key: "workbuddy", directory: ".workbuddy", localeKey: "workbuddy", label: "WorkBuddy" },
  // Qoder CN CLI 的项目技能也写在 .qoder/skills，与国际版 Qoder 共用。
  { key: "qoder", directory: ".qoder", localeKey: "qoder", label: "Qoder" },
  { key: "lingma", directory: ".lingma", localeKey: "lingma", label: "Qoder CN" },
], 210);

export const PROJECT_ROOT_KEY_RE = new RegExp(
  `^project-(?:${[...PROJECT_SOURCES]
    .map((source) => source.key)
    .sort((left, right) => right.length - left.length)
    .join("|")}):[a-f0-9]{16}$`,
);

export function projectSourceDefinition(kind?: string) {
  return PROJECT_SOURCES.find((source) => `project-${source.key}` === kind);
}

/** 只读的用户级 Agent 技能目录：<home>/<home 片段>/skills。key 必须登记在 EXTERNAL_SOURCE_ORDER 里。 */
const USER_AGENTS: { key: string; label: string; home: string[]; localeKey?: string; skillsDir?: string; builtin?: boolean }[] = [
  { key: "ccswitch", label: "CC Switch", home: [".cc-switch"] },
  { key: "codex", label: "Codex", home: [".codex"] },
  { key: "claude", label: "Claude Code", home: [".claude"] },
  { key: "gemini", label: "Gemini", home: [".gemini"] },
  { key: "opencode", label: "OpenCode", home: [".config", "opencode"] },
  { key: "cursor", label: "Cursor", home: [".cursor"] },
  { key: "copilot", label: "Copilot", home: [".copilot"] },
  { key: "windsurf", label: "Windsurf", home: [".codeium", "windsurf"] },
  { key: "windsurf-user", label: "Windsurf 主目录", home: [".windsurf"], localeKey: "windsurfUser" },
  { key: "trae", label: "Trae", home: [".trae"] },
  { key: "trae-cn", label: "Trae 国内版", home: [".trae-cn"], localeKey: "traeCn" },
  { key: "openclaw", label: "OpenClaw", home: [".openclaw"] },
  { key: "clawdbot", label: "OpenClaw 旧目录", home: [".clawdbot"] },
  { key: "roo", label: "Roo", home: [".roo"] },
  { key: "codebuddy", label: "CodeBuddy", home: [".codebuddy"] },
  { key: "workbuddy", label: "WorkBuddy", home: [".workbuddy"], localeKey: "workbuddy" },
  { key: "qoder", label: "Qoder", home: [".qoder"], localeKey: "qoder" },
  { key: "qoder-cn", label: "Qoder CN CLI", home: [".qoder-cn"], localeKey: "qoderCn" },
  { key: "lingma", label: "Qoder CN", home: [".lingma"], localeKey: "lingma" },
  { key: "antigravity", label: "Google Antigravity", home: [".gemini", "config"], localeKey: "antigravity" },
  { key: "pi", label: "Pi", home: [".pi", "agent"] },
  { key: "grok-build", label: "Grok Build", home: [".grok"] },
  { key: "minimax-builtin", label: "MiniMax Code 内置", home: [".minimax"], skillsDir: ".builtin-skills", localeKey: "minimaxBuiltin", builtin: true },
];

/**
 * 公共 Agent 与常见 Agent 工具的用户级技能目录。公共 Agent（~/.agents/skills）是唯一可写的用户级来源，
 * 其余外部来源只读。外部来源的目录可被用户在界面里改写，也可追加自定义来源。
 */
export function userRoots(): SkillRoot[] {
  const home = homePath();
  const roots: (Omit<SkillRoot, "rank"> & { rank?: number })[] = [
    { key: "agents", path: join(agentsHome(), "skills"), label: "公共 Agent", mutable: true, native: true, rank: 400 },
    ...USER_AGENTS.map((agent) => ({
      key: agent.key,
      ...(agent.localeKey ? { localeKey: agent.localeKey } : {}),
      path: join(home, ...agent.home, agent.skillsDir ?? "skills"),
      label: agent.label,
      mutable: false,
      native: false,
      ...(agent.builtin ? { builtin: true } : {}),
    })),
  ];
  const config = loadRootPathConfig();
  for (const root of roots) {
    const override = config.paths[root.key];
    if (!override) continue;
    root.defaultPath = root.path;
    root.path = override;
  }
  // 用户登记的自定义来源：只读扫描，目录与显示名由用户自己给。
  for (const custom of config.customSources) {
    roots.push({
      key: custom.id,
      path: custom.path,
      label: custom.label,
      ...(custom.group ? { group: custom.group } : {}),
      mutable: false,
      native: false,
      custom: true,
    });
  }
  // Agent 自带技能的镜像来源：目录由 syncMirrors 维护，这里只给出定义，不存在时界面自然不显示。
  const mirrors: SkillRoot[] = MIRRORS.map((mirror, index) => ({
    key: mirrorKey(mirror.id),
    path: mirrorPath(mirror.id),
    label: mirror.label,
    localeKey: mirror.localeKey,
    kind: "mirror",
    mutable: false,
    native: false,
    builtin: mirror.builtin,
    rank: 0,
  }));
  // 顺序：预设 Agent → 它们的镜像来源 → 用户自定义来源。
  const ranked = rankSources(roots, 500);
  const presets = ranked.filter((root) => !root.custom);
  const customs = ranked.filter((root) => root.custom);
  const top = presets.reduce((max, root) => Math.max(max, root.rank), 500);
  mirrors.forEach((mirror, index) => (mirror.rank = top + 1 + index));
  const customStart = top + mirrors.length + 1;
  customs.forEach((custom, index) => (custom.rank = customStart + index * 10));
  return [...presets, ...mirrors, ...customs];
}
