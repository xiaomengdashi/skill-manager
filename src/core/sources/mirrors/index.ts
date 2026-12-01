import { rm } from "node:fs/promises";
import { join } from "node:path";
import { appsPath, homePath } from "../../paths";
import { mirrorKey, mirrorPath, publish, skillFoldersIn, uniqueByBasename } from "./shared";

export { mirrorKey, mirrorPath };

/**
 * 纯内置技能镜像：只扫描各 Agent 随应用附带的纯 `SKILL.md` 目录（默认在设置里折叠隐藏）。
 * 严禁把插件（含 `plugin.json` 的内置插件或市场插件）拆成技能放进技能库——插件统一由 `src/core/plugins` 管理。
 */
export interface MirrorDefinition {
  id: string;
  label: string;
  localeKey: string;
  builtin: boolean;
  /** 返回按优先级排列的纯内置技能根目录列表，只收集直接包含 SKILL.md 的子目录并按名称去重。 */
  dirs: (home: string) => string[];
}

export const MIRRORS: MirrorDefinition[] = [
  {
    id: "zcode-builtin",
    label: "ZCode 内置",
    localeKey: "zcodeBuiltin",
    builtin: true,
    // ZCode.app/Contents/Resources/glm/packages/*-plugin 是内置插件（归插件页），
    // 只有 packages/bundled-skills/skills 是纯内置技能目录。
    dirs: () =>
      process.platform === "darwin"
        ? [join(appsPath(), "ZCode.app", "Contents", "Resources", "glm", "packages", "bundled-skills", "skills")]
        : [],
  },
  {
    id: "codex-builtin",
    label: "Codex 内置",
    localeKey: "codexBuiltin",
    builtin: true,
    // Codex 纯内置技能位于 ~/.codex/skills/.system；openai-bundled / openai-primary-runtime 属于内置插件（归插件页）。
    dirs: (home) => [join(home, ".codex", "skills", ".system")],
  },
  {
    id: "grok-builtin",
    label: "Grok Build 内置",
    localeKey: "grokBuiltin",
    builtin: true,
    dirs: (home) => [join(home, ".grok", "bundled", "skills")],
  },
  {
    id: "antigravity-builtin",
    label: "Antigravity 内置",
    localeKey: "antigravityBuiltin",
    builtin: true,
    // Antigravity 内置技能位于 builtin/skills（16 个纯 SKILL.md）；builtin/plugins/swarm 属于内置插件（归插件页）。
    dirs: (home) => [
      join(home, ".gemini", "antigravity-cli", "builtin", "skills"),
      join(home, ".gemini", "antigravity", "builtin", "skills"),
    ],
  },
  {
    id: "trae-builtin",
    label: "Trae 内置",
    localeKey: "traeBuiltin",
    builtin: true,
    // Trae 纯内置技能位于 builtin_skills 与 builtin/baseline/global/skills（自动跳过不含 SKILL.md 的 _shared）。
    dirs: (home) => [
      join(home, ".trae", "builtin_skills"),
      join(home, ".trae", "builtin", "baseline", "global", "skills"),
      join(home, ".trae-cn", "builtin_skills"),
      join(home, ".trae-cn", "builtin", "baseline", "global", "skills"),
    ],
  },
  {
    id: "cursor-builtin",
    label: "Cursor 内置",
    localeKey: "cursorBuiltin",
    builtin: true,
    dirs: (home) => [join(home, ".cursor", "skills-cursor")],
  },
];

const LEGACY_PLUGIN_MIRRORS = [
  "zcode-plugins",
  "claude-plugins",
  "codex-plugins",
  "grok-plugins",
  "pi-plugins",
  "openclaw-plugins",
  "antigravity-plugins",
  "minimax-plugins",
];

async function syncBuiltinSkillMirror(mirror: MirrorDefinition, home: string) {
  const targets: string[] = [];
  for (const dir of mirror.dirs(home)) {
    targets.push(...(await skillFoldersIn(dir)));
  }
  await publish(mirror.id, uniqueByBasename(targets));
}

let inflight: Promise<void> | null = null;

/**
 * 刷新纯内置技能镜像目录，并清理旧版 `*-plugins` 技能镜像目录。
 */
export function syncMirrors(): Promise<void> {
  if (inflight) return inflight;
  const home = homePath();
  inflight = Promise.allSettled([
    ...MIRRORS.map((mirror) => syncBuiltinSkillMirror(mirror, home)),
    ...LEGACY_PLUGIN_MIRRORS.map((id) => rm(mirrorPath(id), { recursive: true, force: true })),
  ])
    .then(() => undefined)
    .finally(() => {
      inflight = null;
    });
  return inflight;
}
