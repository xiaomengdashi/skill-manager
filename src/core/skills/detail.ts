import type { ScopeOptions } from "../../shared/types";
import { rootByKey } from "../sources/roots";
import { projectRoots } from "../workspaces";
import { parseSkillDoc } from "./parse";
import { entryOf, entryForRoot } from "./scan";
import { promises as fs } from "node:fs";

export async function skillDetail(key: string, name: string, options: ScopeOptions & { workspaceBound?: boolean } = {}) {
  const scopedRoots = await projectRoots(options.projectCwds);
  const root = options.workspaceBound ? scopedRoots.find((item) => item.key === key) : rootByKey(key) || scopedRoots.find((item) => item.key === key);
  if (!root)
    return {
      ok: false,
      error: `未知技能来源: ${key}`,
      code: "error.root.unknown",
      params: { root: key },
    };
  const entry = await entryForRoot(root, name);
  if (!entry)
    return {
      ok: false,
      error: `技能不存在: ${name}`,
      code: "error.skill.notFound",
      params: { name },
    };
  let raw;
  try {
    raw = await fs.readFile(entry.realDocPath || entry.docPath, "utf8");
  } catch {
    return {
      ok: false,
      error: `技能不存在: ${name}`,
      code: "error.skill.notFound",
      params: { name },
    };
  }
  const doc = parseSkillDoc(raw);
  const summary = entryOf(name, entry.kind, entry.docPath, doc);
  return {
    root: root.key,
    name,
    declaredName: summary.declaredName,
    description: summary.description,
    path: entry.docPath,
    kind: entry.kind,
    body: doc.body.trim(),
    document: raw,
    frontmatter: summary.hasFrontmatter
      ? Object.fromEntries(Object.entries(doc.map))
      : null,
    diagnostics: summary.diagnostics,
    loadable: summary.loadable,
    sourceReadOnly: !root.mutable || entry.linked === true,
  };
}
