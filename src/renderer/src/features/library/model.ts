import type { RootView, SkillView } from "../../../../shared/types";
import { hasKey, translate, type Lang } from "../../i18n";
import type { Filters } from "../../store";

export interface Section {
  /** 分类 id；null 表示未分类。 */
  id: string | null;
  name: string | null;
  skills: SkillView[];
}

export interface Group {
  root: RootView;
  sections: Section[];
  /** 过滤后的技能数 */
  count: number;
}

export const skillKey = (root: string, name: string) => `${root}\u0000${name}`;

export const sectionCollapseKey = (root: string, sectionId: string | null, workspace?: string) =>
  `section:${workspace ?? ""}\u0000${root}\u0000${sectionId ?? ""}`;

export const hasProblem = (skill: SkillView) => skill.diagnostics.length > 0 || !skill.loadable;

/** 来源里有没有（还会显示的）技能；侧栏只列有技能的 Agent。 */
export const hasSkills = (root: Pick<RootView, "skills">) => root.skills.length > 0;

/** 软链接指向别处的技能。镜像来源整体由软链接搭成（只是实现方式），不算「链接的技能」。 */
export const isLinked = (root: Pick<RootView, "kind">, skill: Pick<SkillView, "linked">) => skill.linked === true && root.kind !== "mirror";

/**
 * 隐藏链接的技能：返回去掉它们之后的来源，并记下每个来源藏了几个（来源里一个都不剩时，用它说明原因）。
 * 来源本身保留：一个 Agent 的目录里全是链接，它依然是存在的 Agent。
 */
export function withoutLinked(roots: RootView[], hide: boolean): { roots: RootView[]; hidden: Record<string, number> } {
  const hidden: Record<string, number> = {};
  if (!hide) return { roots, hidden };
  const result = roots.map((root) => {
    const kept = root.skills.filter((skill) => !isLinked(root, skill));
    if (kept.length === root.skills.length) return root;
    hidden[root.key] = root.skills.length - kept.length;
    return { ...root, skills: kept };
  });
  return { roots: result, hidden };
}

/** 来源的显示名：优先查词典（支持中英文），自定义来源直接用用户起的名字。 */
export function rootLabel(lang: Lang, root: Pick<RootView, "key" | "label" | "localeKey"> & { custom?: boolean }) {
  if (root.custom || root.key.startsWith("custom:")) return root.label;
  const key = `root.${root.localeKey ?? root.key.replace(/^project-/, "").replace(/:.*$/, "")}`;
  return hasKey(lang, key) ? translate(lang, key) : root.label;
}

export function matches(skill: SkillView, query: string) {
  const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;
  const haystack = `${skill.name}\n${skill.declaredName}\n${skill.description}`.toLowerCase();
  return tokens.every((token) => haystack.includes(token));
}

/** 按手动排序优先、名称兜底的规则整理一个分类里的技能。 */
function ordered(skills: SkillView[], order: string[] | undefined) {
  const position = new Map((order ?? []).map((name, index) => [name, index]));
  return [...skills].sort((a, b) => {
    const left = position.get(a.name) ?? Number.MAX_SAFE_INTEGER;
    const right = position.get(b.name) ?? Number.MAX_SAFE_INTEGER;
    return left - right || a.name.localeCompare(b.name);
  });
}

export function buildGroups(roots: RootView[], filters: Filters): Group[] {
  const filtering = filters.query.trim() !== "" || filters.problems;
  const groups: Group[] = [];
  for (const root of roots) {
    if (filters.source !== "all" && filters.source !== root.key) continue;
    const kept = root.skills.filter((skill) => matches(skill, filters.query) && (!filters.problems || hasProblem(skill)));
    if (filtering && kept.length === 0) continue;
    const known = new Set(root.categories.map((category) => category.id));
    const sections: Section[] = root.categories.map((category) => ({
      id: category.id,
      name: category.name,
      skills: ordered(kept.filter((skill) => skill.categoryId === category.id), root.categoryOrder?.[category.id]),
    }));
    const loose = ordered(kept.filter((skill) => !skill.categoryId || !known.has(skill.categoryId)), root.categoryOrder?.[""]);
    // 没有任何分类时只有一个无标题的区；有分类时「未分类」单独成区。
    if (loose.length > 0 || root.categories.length === 0) sections.push({ id: null, name: null, skills: loose });
    // 过滤时空分类没有意义，直接隐藏
    const visible = filtering ? sections.filter((section) => section.skills.length > 0) : sections;
    groups.push({ root, sections: visible, count: kept.length });
  }
  return groups;
}

/** 键盘上下移动用的扁平序列（折叠的来源与分类不参与，筛选中自动展开）。 */
export function flatten(
  groups: Group[],
  collapsed: Record<string, boolean>,
  options?: { solo?: boolean; filtering?: boolean; workspace?: string },
) {
  const solo = !!options?.solo;
  const filtering = !!options?.filtering;
  const workspace = options?.workspace;
  const result: { root: string; name: string }[] = [];
  for (const group of groups) {
    if (!solo && !filtering && collapsed[group.root.key]) continue;
    for (const section of group.sections) {
      const hasHeader = section.id !== null || group.root.categories.length > 0;
      if (hasHeader && !filtering && collapsed[sectionCollapseKey(group.root.key, section.id, workspace)]) continue;
      for (const skill of section.skills) result.push({ root: group.root.key, name: skill.name });
    }
  }
  return result;
}
