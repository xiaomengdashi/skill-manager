import type { DiscoveredEntry, ParsedSkill, RootInput, Scan, SkillEntry, SkillRoot } from "../../shared/types";
import { KEBAB_RE, MAX_ENTRY_NAME_LENGTH, toKebab, WINDOWS_DEVICE_NAME_RE } from "../fs/names";
import { linkedDirectoryBundle } from "../fs/ops";
import { isInsideResolvedRoot, isSameOrDescendant, lstatOrNull, resolvedPath } from "../fs/path";
import { userRoots } from "../sources/agents";
import { rootDefinition } from "../sources/roots";
import { discoverReadonlyEntries, validDiscoveryName } from "./discovery";
import { parseBoolValue, parseSkillDoc, unquote } from "./parse";
import { promises as fs } from "node:fs";
import { basename, join, resolve } from "node:path";

export const MAX_SOURCE_DEPTH = 64;

/** 名称只允许一个普通路径段；不把既有技能名称限制为 kebab-case。 */
export function entryPath(root: string, name: string) {
  if (
    typeof name !== "string" ||
    name === "" ||
    name === "." ||
    name === ".." ||
    name.startsWith(".") ||
    name.length > MAX_ENTRY_NAME_LENGTH ||
    /[\\/:*?"<>|\0]/.test(name) ||
    /[. ]$/.test(name) ||
    WINDOWS_DEVICE_NAME_RE.test(name) ||
    basename(name) !== name
  )
    return null;
  const rootPath = resolve(root);
  const path = resolve(rootPath, name);
  return isSameOrDescendant(rootPath, path) && rootPath !== path ? path : null;
}

/** 按名称解析条目（bundle 优先，其次 flat）。找不到返回 null。 */
export async function resolveEntry(root: RootInput, name: string): Promise<DiscoveredEntry | null> {
  const definition = rootDefinition(root);
  if (definition && (!definition.mutable || definition.key === "agents")) {
    if (!validDiscoveryName(name)) return null;
    return (
      (await discoverReadonlyEntries(definition.path)).entries.find(
        (entry) => entry.name === name,
      ) || null
    );
  }
  const directory = definition ? definition.path : root as string;
  try {
    const bundlePath = entryPath(directory, name);
    if (bundlePath === null) return null;
    const rootPath = resolve(directory);
    const rootStat = await lstatOrNull(rootPath);
    if (!rootStat || !rootStat.isDirectory() || rootStat.isSymbolicLink())
      return null;
    const rootReal = await resolvedPath(rootPath);
    const linked = await linkedDirectoryBundle(directory, name);
    if (linked) return linked;
    const bundleStat = await lstatOrNull(bundlePath);
    if (
      bundleStat &&
      bundleStat.isDirectory() &&
      !bundleStat.isSymbolicLink()
    ) {
      const bundleDoc = join(bundlePath, "SKILL.md");
      const docStat = await lstatOrNull(bundleDoc);
      if (
        docStat &&
        docStat.isFile() &&
        !docStat.isSymbolicLink() &&
        (await isInsideResolvedRoot(rootReal, bundleDoc))
      ) {
        return {
          kind: "bundle",
          docPath: bundleDoc,
          entryPath: bundlePath,
          realDocPath: await fs.realpath(bundleDoc),
          realEntryPath: await fs.realpath(bundlePath),
          linked: false,
        };
      }
    }
    const flatDoc = resolve(rootPath, `${name}.md`);
    if (!isSameOrDescendant(rootPath, flatDoc) || rootPath === flatDoc)
      return null;
    const flatStat = await lstatOrNull(flatDoc);
    if (
      flatStat &&
      flatStat.isFile() &&
      !flatStat.isSymbolicLink() &&
      (await isInsideResolvedRoot(rootReal, flatDoc))
    ) {
      const realDocPath = await fs.realpath(flatDoc);
      return {
        kind: "flat",
        docPath: flatDoc,
        entryPath: flatDoc,
        realDocPath,
        realEntryPath: realDocPath,
        linked: false,
      };
    }
    return null;
  } catch {
    // lstat 与 realpath/readFile 之间允许来源变化，调用方统一按不存在处理。
    return null;
  }
}

export function isValidDeclaredName(name: string): boolean {
  if (typeof name !== "string") return false;
  const trimmed = name.trim();
  if (trimmed === "" || trimmed === "." || trimmed === ".." || trimmed.startsWith(".")) return false;
  if (trimmed.length > MAX_ENTRY_NAME_LENGTH) return false;
  if (/[\\/:*?"<>|\0]/.test(trimmed) || /[. ]$/.test(trimmed)) return false;
  return true;
}

export function hostAcceptableSkillName(declaredName: string): string | null {
  const trimmed = String(declaredName || "").trim();
  if (trimmed === "" || !isValidDeclaredName(trimmed)) return null;
  if (KEBAB_RE.test(trimmed)) return trimmed;
  const kebab = toKebab(trimmed);
  if (kebab && KEBAB_RE.test(kebab)) return kebab;
  return null;
}

export function entryOf(name: string, kind: string, docPath: string, doc: Pick<ParsedSkill, "map" | "hasFrontmatter">) {
  const declaredName = doc.map.name !== undefined ? unquote(doc.map.name) : "";
  const description =
    doc.map.description !== undefined ? unquote(doc.map.description) : "";
  const modelValue = parseBoolValue(doc.map["disable-model-invocation"]);
  const userValue = parseBoolValue(doc.map["user-invocable"]);
  const modelDisabled = modelValue === true;
  const userDisabled = userValue === false;
  const invocationPolicyValid =
    (doc.map["disable-model-invocation"] === undefined ||
      modelValue !== undefined) &&
    (doc.map["user-invocable"] === undefined || userValue !== undefined);
  const acceptableName = hostAcceptableSkillName(declaredName);
  const diagnostics = [];
  if (!doc.hasFrontmatter)
    diagnostics.push({
      level: "error",
      code: "diagnostic.frontmatter.missing",
    });
  if (doc.hasFrontmatter && !declaredName)
    diagnostics.push({ level: "error", code: "diagnostic.name.missing" });
  else if (declaredName && acceptableName === null)
    diagnostics.push({
      level: "error",
      code: "diagnostic.name.invalid",
      params: { name: declaredName },
    });
  if (doc.hasFrontmatter && !description)
    diagnostics.push({
      level: "error",
      code: "diagnostic.description.missing",
    });
  if (!invocationPolicyValid)
    diagnostics.push({ level: "error", code: "diagnostic.invocation.invalid" });
  return {
    name,
    declaredName,
    kind,
    docPath,
    description,
    modelInvocable: !modelDisabled,
    userInvocable: !userDisabled,
    invocationPolicyValid,
    hasFrontmatter: doc.hasFrontmatter,
    // Agent 不会接受的格式（缺 frontmatter、缺简介、名称无效）标为不可加载（loadable: false）
    loadable:
      doc.hasFrontmatter && description !== "" && acceptableName !== null,
    diagnostics,
  };
}

/** 只读来源递归发现。可写根只扫一层；顶层目录链接只读列出，写入不跟随。 */
export function scanEntries(root: RootInput, options: {metadataOnly: true}): Promise<MetadataScan>;

export function scanEntries(root: RootInput, options?: {metadataOnly?: false}): Promise<Scan>;

export async function scanEntries(root: RootInput, options: {metadataOnly?: boolean} = {}): Promise<Scan | MetadataScan> {
  const definition = rootDefinition(root);
  if (definition && (!definition.mutable || definition.key === "agents")) {
    const discovered = await discoverReadonlyEntries(definition.path);
    if (options.metadataOnly) return discovered;
    const entries = [];
    for (const entry of discovered.entries) {
      try {
        entries.push({
          ...entryOf(
            entry.name,
            entry.kind,
            entry.docPath,
            parseSkillDoc(await fs.readFile(entry.realDocPath, "utf8")),
          ),
          ...entry,
        });
      } catch {
        /* 忽略已失效或不可读技能。 */
      }
    }
    return { ...discovered, entries };
  }
  const directory = definition ? definition.path : root as string;
  const rootStat = await lstatOrNull(resolve(directory));
  if (!rootStat || !rootStat.isDirectory() || rootStat.isSymbolicLink())
    return { exists: false, entries: [] };
  let items;
  try {
    items = await fs.readdir(directory, { withFileTypes: true });
  } catch {
    return { exists: false, entries: [] };
  }
  const byName = new Map<string, SkillEntry>();
  const rootReal = await resolvedPath(directory);
  for (const it of items) {
    try {
      if (it.isSymbolicLink() || (process.platform === "win32" && it.isDirectory())) {
        const linked = await linkedDirectoryBundle(directory, it.name);
        if (linked) {
          const doc = options.metadataOnly
            ? { map: {}, hasFrontmatter: false }
            : parseSkillDoc(await fs.readFile(linked.realDocPath, "utf8"));
          byName.set(it.name, {
            ...entryOf(it.name, "bundle", linked.docPath, doc),
            ...linked,
          });
          continue;
        }
        if (it.isSymbolicLink()) continue;
      }
      if (it.isDirectory() && entryPath(directory, it.name) !== null) {
        const docPath = join(directory, it.name, "SKILL.md");
        const st = await lstatOrNull(docPath);
        if (
          !st ||
          !st.isFile() ||
          st.isSymbolicLink() ||
          !(await isInsideResolvedRoot(rootReal, docPath))
        )
          continue;
        const doc = options.metadataOnly
          ? { map: {}, hasFrontmatter: false }
          : parseSkillDoc(await fs.readFile(docPath, "utf8"));
        byName.set(it.name, {
          ...entryOf(it.name, "bundle", docPath, doc),
          entryPath: join(directory, it.name),
          realDocPath: await fs.realpath(docPath),
          realEntryPath: await fs.realpath(join(directory, it.name)),
          linked: false,
        });
      } else if (
        it.isFile() &&
        it.name.toLowerCase().endsWith(".md") &&
        it.name.toLowerCase() !== "skill.md" &&
        entryPath(directory, it.name.slice(0, -3)) !== null
      ) {
        const skillName = it.name.slice(0, -3);
        if (byName.has(skillName)) continue;
        const docPath = join(directory, it.name);
        if (!(await isInsideResolvedRoot(rootReal, docPath))) continue;
        const doc = options.metadataOnly
          ? { map: {}, hasFrontmatter: false }
          : parseSkillDoc(await fs.readFile(docPath, "utf8"));
        const realDocPath = await fs.realpath(docPath);
        byName.set(skillName, {
          ...entryOf(skillName, "flat", docPath, doc),
          entryPath: docPath,
          realDocPath,
          realEntryPath: realDocPath,
          linked: false,
        });
      }
    } catch {
      /* 跳过不可读条目 */
    }
  }
  const entries = [...byName.values()].sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  return { exists: true, entries };
}

/**
 * 并行扫描一组来源。每个来源只列出自己目录里的条目：同一个技能被多个 Agent 目录链接时，
 * 每个目录里各出现一行，软链接条目带 linked 标记，不做跨来源去重。
 */
export function scanRoots(roots: SkillRoot[], options: {metadataOnly: true}): Promise<Map<string, MetadataScan>>;

export function scanRoots(roots?: SkillRoot[], options?: {metadataOnly?: false}): Promise<Map<string, Scan>>;

export async function scanRoots(roots: SkillRoot[] = userRoots(), options: {metadataOnly?: boolean} = {}) {
  const results = await Promise.all(
    roots.map(async (root) => [root, options.metadataOnly ? await scanEntries(root, {metadataOnly: true}) : await scanEntries(root)] as const),
  );
  const scans = new Map<string, MetadataScan>();
  for (const [root, scan] of results) scans.set(root.key, scan);
  return scans;
}

/** 在某个来源里按名称定位条目，只读元数据，不解析正文。 */
export async function entryForRoot(root: SkillRoot, name: string) {
  if (!validDiscoveryName(name)) return null;
  const scan = await scanEntries(root, { metadataOnly: true });
  return scan.entries.find((entry) => entry.name === name) || null;
}

export type MetadataEntry = DiscoveredEntry & {name: string};

export interface MetadataScan {exists: boolean; entries: MetadataEntry[]; truncated?: boolean}
