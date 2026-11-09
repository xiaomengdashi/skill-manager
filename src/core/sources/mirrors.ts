import { lstat, mkdir, readdir, readFile, readlink, rm, stat, symlink } from "node:fs/promises";
import { basename, join } from "node:path";
import { appsPath, homePath, managerHomePath } from "../paths";

/**
 * 有些 Agent 把「内置技能」和「插件技能」藏在应用包或版本缓存目录里，路径还会随版本变化。
 * 这里把它们镜像成管理器自己数据目录下的一组软链接（每个技能一条），作为只读来源展示；
 * 管理器只读它们，从不写进 Agent 自己的目录。
 */
export interface MirrorDefinition {
  id: string;
  label: string;
  localeKey: string;
  /** 内置技能默认在界面里折叠隐藏，插件与用户安装的技能始终可见。 */
  builtin: boolean;
}

export const MIRRORS: MirrorDefinition[] = [
  { id: "zcode-builtin", label: "ZCode 内置", localeKey: "zcodeBuiltin", builtin: true },
  { id: "zcode-plugins", label: "ZCode 插件", localeKey: "zcodePlugins", builtin: false },
  { id: "codex-builtin", label: "Codex 内置", localeKey: "codexBuiltin", builtin: true },
  { id: "codex-plugins", label: "Codex 插件", localeKey: "codexPlugins", builtin: false },
  { id: "minimax-plugins", label: "MiniMax Code 插件", localeKey: "minimaxPlugins", builtin: false },
];

export const mirrorKey = (id: string) => `mirror:${id}`;
export const mirrorPath = (id: string) => join(managerHomePath(), "mirrors", id);

// ── 小工具 ──────────────────────────────────────────────────────────────────

async function readJson(file: string): Promise<Record<string, any> | null> {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch {
    return null;
  }
}

async function isDirectory(target: string) {
  return !!(await stat(target).catch(() => null))?.isDirectory();
}

/** root 下直接包含 SKILL.md 的技能文件夹，按名称排序。 */
async function skillFoldersIn(root: string) {
  let entries;
  try {
    entries = await readdir(root, { withFileTypes: true });
  } catch {
    return [];
  }
  const found: string[] = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name.startsWith(".")) continue;
    const dir = join(root, entry.name);
    const doc = await stat(join(dir, "SKILL.md")).catch(() => null);
    if (doc?.isFile()) found.push(dir);
  }
  return found;
}

const pluginSkills = (pluginDir: string) => skillFoldersIn(join(pluginDir, "skills"));

/** 让 dir 里恰好每个目标技能文件夹各有一条软链接；其余内容都是我们自己建的，可以清掉。 */
async function syncLinkDir(dir: string, targets: string[]) {
  await mkdir(dir, { recursive: true });
  const wanted = new Map<string, string>();
  for (const target of targets) {
    const base = basename(target);
    let name = base;
    for (let index = 2; wanted.has(name); index++) name = `${base}-${index}`;
    wanted.set(name, target);
  }
  for (const entry of await readdir(dir)) {
    const link = join(dir, entry);
    const info = await lstat(link);
    const target = info.isSymbolicLink() ? await readlink(link) : null;
    if (wanted.get(entry) === target) {
      wanted.delete(entry);
      continue;
    }
    await rm(link, { recursive: true, force: true });
  }
  // Windows 上目录符号链接需要管理员权限，junction 不需要。
  for (const [name, target] of wanted) await symlink(target, join(dir, name), process.platform === "win32" ? "junction" : undefined);
  return targets.length;
}

// ── 各 Agent 的内置与插件技能 ───────────────────────────────────────────────

const ZCODE_MANIFESTS = [".claude-plugin/plugin.json", "plugin.json", ".zcode-plugin/plugin.json"];

async function pluginName(dir: string) {
  for (const relative of ZCODE_MANIFESTS) {
    const manifest = await readJson(join(dir, relative));
    if (manifest && typeof manifest.name === "string") return manifest.name;
  }
  return null;
}

/** ZCode 从应用包里的内置插件和已安装插件加载技能（受它自己配置里的开关控制）。 */
async function syncZcode(home: string) {
  const cliDir = join(home, ".zcode", "cli");
  const config = (await readJson(join(cliDir, "config.json"))) ?? {};
  const enabled: Record<string, boolean> = config.plugins?.enabledPlugins ?? {};
  const suppressed = new Set<string>(Array.isArray(config.plugins?.suppressedBuiltins) ? config.plugins.suppressedBuiltins : []);

  const builtinTargets: string[] = [];
  const packages = join(appsPath(), "ZCode.app", "Contents", "Resources", "glm", "packages");
  const bundleExists = process.platform === "darwin" && (await isDirectory(packages));
  if (bundleExists) {
    for (const entry of (await readdir(packages, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
      if (!entry.isDirectory()) continue;
      const dir = join(packages, entry.name);
      const name = await pluginName(dir);
      if (!name || suppressed.has(`${name}@zcode-plugins-official`)) continue;
      builtinTargets.push(...(await pluginSkills(dir)));
    }
  }

  const pluginTargets: string[] = [];
  const installed = await readJson(join(cliDir, "plugins", "installed_plugins.json"));
  for (const plugin of Array.isArray(installed?.plugins) ? installed.plugins : []) {
    if (typeof plugin?.id !== "string" || typeof plugin.installPath !== "string") continue;
    if (enabled[plugin.id] === false) continue;
    pluginTargets.push(...(await pluginSkills(plugin.installPath)));
  }
  const userTargets = await skillFoldersIn(join(home, ".zcode", "skills"));

  if (bundleExists) await syncLinkDir(mirrorPath("zcode-builtin"), builtinTargets);
  if (installed || userTargets.length) await syncLinkDir(mirrorPath("zcode-plugins"), [...pluginTargets, ...userTargets]);
}

/** config.toml 里每个 [plugins."name@marketplace"] 表的 enabled = true|false。 */
async function codexSwitches(file: string) {
  const switches = new Map<string, boolean>();
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch {
    return switches;
  }
  let current: string | null = null;
  for (const line of text.split(/\r?\n/)) {
    const header = /^\s*\[(.+?)\]\s*(#.*)?$/.exec(line);
    if (header) {
      const plugin = /^plugins\."([^"]+)"$/.exec(header[1].trim());
      current = plugin ? plugin[1] : null;
      continue;
    }
    const flag = current && /^\s*enabled\s*=\s*(true|false)\s*(#.*)?$/.exec(line);
    if (flag) switches.set(current!, flag[1] === "true");
  }
  return switches;
}

/** Codex 每个版本一个缓存目录，最近写入的那个就是当前安装的版本。 */
async function newestVersion(pluginDir: string) {
  let entries;
  try {
    entries = await readdir(pluginDir, { withFileTypes: true });
  } catch {
    return null;
  }
  let best: { dir: string; time: number } | null = null;
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
    const dir = join(pluginDir, entry.name);
    const time = (await stat(dir)).mtimeMs;
    if (!best || time > best.time) best = { dir, time };
  }
  return best?.dir ?? null;
}

const CODEX_REMOTE_MARKETPLACE = "openai-curated-remote";

/** Codex 的内置技能在 ~/.codex/skills/.system 与已启用插件里；账号下的远程插件缓存在 openai-curated-remote。 */
async function syncCodex(home: string) {
  const codexHome = join(home, ".codex");
  if (!(await isDirectory(codexHome))) return;
  const switches = await codexSwitches(join(codexHome, "config.toml"));
  const cache = join(codexHome, "plugins", "cache");

  const builtinTargets = await skillFoldersIn(join(codexHome, "skills", ".system"));
  for (const [id, enabled] of switches) {
    const at = id.lastIndexOf("@");
    if (!enabled || at < 1 || id.slice(at + 1) === CODEX_REMOTE_MARKETPLACE) continue;
    const version = await newestVersion(join(cache, id.slice(at + 1), id.slice(0, at)));
    if (version) builtinTargets.push(...(await pluginSkills(version)));
  }

  const pluginTargets: string[] = [];
  const remote = join(cache, CODEX_REMOTE_MARKETPLACE);
  if (await isDirectory(remote)) {
    for (const entry of (await readdir(remote, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
      if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
      if (switches.get(`${entry.name}@${CODEX_REMOTE_MARKETPLACE}`) === false) continue;
      const version = await newestVersion(join(remote, entry.name));
      if (version) pluginTargets.push(...(await pluginSkills(version)));
    }
  }
  const memories = await skillFoldersIn(join(codexHome, "memories", "skills"));

  await syncLinkDir(mirrorPath("codex-builtin"), builtinTargets);
  await syncLinkDir(mirrorPath("codex-plugins"), [...pluginTargets, ...memories]);
}

/** 向下两层找 skills 目录并收集其中的技能文件夹（MiniMax 的插件技能嵌在缓存哈希目录里）。 */
async function skillFolderTargets(root: string, depth = 2) {
  const found: string[] = [];
  const seen = new Set<string>();
  const collect = async (dir: string) => {
    for (const folder of await skillFoldersIn(dir)) {
      if (!seen.has(folder)) {
        seen.add(folder);
        found.push(folder);
      }
    }
  };
  const walk = async (dir: string, level: number) => {
    await collect(dir);
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
      const sub = join(dir, entry.name);
      // 技能文件夹是终止节点：不再下钻其内部。
      if (seen.has(sub)) continue;
      if (entry.name === "skills") await collect(sub);
      else if (level > 0) await walk(sub, level - 1);
    }
  };
  await walk(root, depth);
  return found;
}

async function syncMinimax(home: string) {
  const targets: string[] = [];
  for (const dir of [join(home, ".minimax", "skills"), join(home, ".minimax", "v2", "plugin-cache")]) {
    targets.push(...(await skillFolderTargets(dir)));
  }
  if (targets.length) await syncLinkDir(mirrorPath("minimax-plugins"), targets);
}

let inflight: Promise<void> | null = null;

/**
 * 刷新全部镜像目录。尽力而为：某个 Agent 没装、配置读不了，只是它的镜像不出现，不影响其它来源。
 * 并发调用共用同一次同步，避免两边同时增删同一批链接。
 */
export function syncMirrors(): Promise<void> {
  if (inflight) return inflight;
  const home = homePath();
  inflight = Promise.allSettled([syncZcode(home), syncCodex(home), syncMinimax(home)])
    .then(() => undefined)
    .finally(() => {
      inflight = null;
    });
  return inflight;
}
