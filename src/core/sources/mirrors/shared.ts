import { lstat, mkdir, readdir, readFile, readlink, rm, stat, symlink } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { managerHomePath } from "../../paths";

export const mirrorKey = (id: string) => `mirror:${id}`;
export const mirrorPath = (id: string) => join(managerHomePath(), "mirrors", id);

export const CLAUDE_MANIFESTS = [".claude-plugin/plugin.json", ".zcode-plugin/plugin.json", "plugin.json"];
export const CODEX_MANIFESTS = [".codex-plugin/plugin.json", "plugin.json"];
export const GROK_MANIFESTS = [".grok-plugin/plugin.json", ".claude-plugin/plugin.json", "plugin.json"];
export const ANTIGRAVITY_MANIFESTS = ["plugin.json", ".antigravity-plugin/plugin.json", ".gemini-plugin/plugin.json", ".claude-plugin/plugin.json"];

export interface PluginInstall {
  id: string;
  installPath: string;
  scope?: string;
  enabled?: boolean;
}

export async function readJson(file: string): Promise<Record<string, any> | null> {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch {
    return null;
  }
}

/** 去掉 JSONC 里的 `//`、`/* ... *\/` 注释以及对象/数组尾随逗号（保留字符串字面量内部字符）。 */
export function stripJsonc(text: string): string {
  const input = text.replace(/^\uFEFF/, "");
  let out = "";
  let inString = false;
  let escaped = false;
  let i = 0;

  while (i < input.length) {
    const ch = input[i];
    if (inString) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      i += 1;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === "/" && input[i + 1] === "/") {
      i += 2;
      while (i < input.length && input[i] !== "\n" && input[i] !== "\r") i += 1;
      continue;
    }
    if (ch === "/" && input[i + 1] === "*") {
      i += 2;
      while (i < input.length && !(input[i] === "*" && input[i + 1] === "/")) i += 1;
      i += 2;
      continue;
    }
    out += ch;
    i += 1;
  }

  // 去掉 `,]` 或 `,}` 中的尾随逗号（同样跳过字符串内部）。
  let cleaned = "";
  inString = false;
  escaped = false;
  for (let j = 0; j < out.length; j += 1) {
    const ch = out[j];
    if (inString) {
      cleaned += ch;
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      cleaned += ch;
      continue;
    }
    if (ch === ",") {
      let k = j + 1;
      while (k < out.length && /\s/.test(out[k])) k += 1;
      if (out[k] === "}" || out[k] === "]") continue;
    }
    cleaned += ch;
  }
  return cleaned;
}

export async function readJsonc(file: string): Promise<Record<string, any> | null> {
  try {
    const text = await readFile(file, "utf8");
    try {
      return JSON.parse(text);
    } catch {
      return JSON.parse(stripJsonc(text));
    }
  } catch {
    return null;
  }
}

export async function isDirectory(target: string) {
  return !!(await stat(target).catch(() => null))?.isDirectory();
}

export async function isFile(target: string) {
  return !!(await stat(target).catch(() => null))?.isFile();
}

export function unique(paths: string[]) {
  const seen = new Set<string>();
  const found: string[] = [];
  for (const path of paths) {
    if (seen.has(path)) continue;
    seen.add(path);
    found.push(path);
  }
  return found;
}

/** 按技能目录名去重（先出现的目录优先），避免同一 Agent 多套安装目录产生同名重复镜像。 */
export function uniqueByBasename(paths: string[]) {
  const seen = new Set<string>();
  const found: string[] = [];
  for (const path of paths) {
    const name = basename(path);
    if (seen.has(name)) continue;
    seen.add(name);
    found.push(path);
  }
  return found;
}

export function expandHome(value: string, home: string) {
  if (value === "~") return home;
  if (value.startsWith("~/") || value.startsWith("~\\")) return join(home, value.slice(2));
  return value;
}

/** root 下直接包含 SKILL.md 的技能文件夹，按名称排序。 */
export async function skillFoldersIn(root: string) {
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

/** 清单里的 skills 字段：一个目录、一组目录，或指向 SKILL.md 的路径。 */
export async function targetsFromSkillList(root: string, field: unknown) {
  const entries = typeof field === "string" ? [field] : Array.isArray(field) ? field.filter((item): item is string => typeof item === "string") : [];
  const found: string[] = [];
  for (const relative of entries) {
    if (!relative || relative.includes("\0")) continue;
    const abs = join(root, relative);
    const info = await stat(abs).catch(() => null);
    if (!info) continue;
    if (info.isFile() && basename(abs).toLowerCase() === "skill.md") found.push(dirname(abs));
    else if (info.isDirectory()) {
      const doc = await stat(join(abs, "SKILL.md")).catch(() => null);
      if (doc?.isFile()) found.push(abs);
      else found.push(...(await skillFoldersIn(abs)));
    }
  }
  return found;
}

/** 插件清单声明的技能，再加上约定的 skills/ 目录。停用的插件不会走到这里。 */
export async function skillsOf(dir: string, manifests: string[], jsonc = false) {
  let declared: string[] = [];
  for (const relative of manifests) {
    const manifest = jsonc ? await readJsonc(join(dir, relative)) : await readJson(join(dir, relative));
    if (!manifest || !("skills" in manifest)) continue;
    declared = await targetsFromSkillList(dir, manifest.skills);
    break;
  }
  return unique([...declared, ...(await skillFoldersIn(join(dir, "skills")))]);
}

export async function childDirs(root: string) {
  let entries;
  try {
    entries = await readdir(root, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries.filter((entry) => entry.isDirectory() && !entry.name.startsWith(".")).map((entry) => join(root, entry.name));
}

/** 没有技能、镜像目录也还没建过时不创建空目录；曾经建过的要清掉过期链接。 */
export async function publish(id: string, targets: string[]) {
  const dir = mirrorPath(id);
  if (!targets.length && !(await isDirectory(dir))) return;
  await syncLinkDir(dir, targets);
}

/** 让 dir 里恰好每个目标技能文件夹各有一条软链接；其余内容都是我们自己建的，可以清掉。 */
export async function syncLinkDir(dir: string, targets: string[]) {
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

/**
 * Claude Code 的 installed_plugins.json 有两版：
 * v1 是 `{ plugins: [{ id, installPath, scope }] }`（ZCode 仍是这版），
 * v2 是 `{ plugins: { "<id>": [{ installPath, scope }] } }`。
 */
export function installsFrom(doc: Record<string, any> | null): PluginInstall[] {
  const plugins = doc?.plugins;
  if (Array.isArray(plugins)) {
    return plugins.flatMap((plugin) => {
      if (typeof plugin?.id !== "string" || typeof plugin.installPath !== "string") return [];
      return [{ id: plugin.id, installPath: plugin.installPath, scope: typeof plugin.scope === "string" ? plugin.scope : undefined, enabled: typeof plugin.enabled === "boolean" ? plugin.enabled : undefined }];
    });
  }
  if (!plugins || typeof plugins !== "object") return [];
  const found: PluginInstall[] = [];
  for (const [id, records] of Object.entries(plugins)) {
    for (const record of Array.isArray(records) ? records : [records]) {
      if (!record || typeof record !== "object" || typeof (record as { installPath?: unknown }).installPath !== "string") continue;
      const item = record as { installPath: string; scope?: unknown; enabled?: unknown };
      found.push({
        id,
        installPath: item.installPath,
        scope: typeof item.scope === "string" ? item.scope : undefined,
        enabled: typeof item.enabled === "boolean" ? item.enabled : undefined,
      });
    }
  }
  return found;
}

export function userScope(install: PluginInstall) {
  return install.scope === undefined || install.scope === "user";
}
