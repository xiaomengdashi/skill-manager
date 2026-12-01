import { basename, isAbsolute } from "node:path";
import type { Diagnostic, OperationError, RootView, ScopeOptions, SkillView, Snapshot } from "../shared/types";
import { pathIdentity } from "./fs/path";
import { scanRoots } from "./skills/scan";
import { userRoots } from "./sources/agents";
import { loadRootPathConfig, OVERRIDABLE_ROOT_KEYS } from "./sources/config";
import { syncMirrors } from "./sources/mirrors";
import { repositoryDestinations } from "./sources/roots";
import { readManagerState } from "./store";
import { listTrash } from "./trash";
import { nearestProjectRoot, projectRoots, sameWorkspace } from "./workspaces";

/**
 * 界面一次拉取的全量视图。用户级来源总是包含；项目级来源只有传入 projectCwds 时才会展开。
 * 每个来源只列自己目录里的技能，不做跨来源去重或优先级判定。
 */
export async function snapshot(options: ScopeOptions = {}): Promise<Snapshot> {
  await syncMirrors();
  const user = userRoots();
  const userScans = await scanRoots(user);
  const projectWarnings: Diagnostic[] = [];
  const scoped = await projectRoots(options.projectCwds, projectWarnings);
  const stateResult = await readManagerState();
  const { state } = stateResult;
  const result: Snapshot = {
    roots: [],
    writeDestinations: await repositoryDestinations(),
    projects: [],
    summary: { total: 0, issues: 0 },
    trash: await listTrash(),
    warnings: [
      ...(stateResult.warning ? [stateResult.warning] : []),
      ...projectWarnings,
      ...loadRootPathConfig().warnings,
    ],
  };
  for (const root of [...scoped, ...user]) {
    const { exists, entries, truncated } =
      root.scope === "project" ? (await scanRoots([root])).get(root.key)! : userScans.get(root.key)!;
    // 即使项目 .agents/skills 尚不存在，也要把可写根返回给创建表单；只读项目根仍按实际存在性展示。
    if (root.scope === "project" && !exists && root.kind !== "project-agents") continue;
    if (truncated) {
      result.warnings.push({
        code: "warning.scan.truncated",
        params: { path: root.path },
        error: `技能扫描达到遍历上限，部分技能未显示: ${root.path}`,
      });
    }
    // 自定义目录被删掉或改名时，来源仍保留在列表里，用户才有机会在这里改回去。
    if ((root.defaultPath || root.custom) && !exists) {
      result.warnings.push({
        code: "warning.rootPath.missing",
        params: { path: root.path },
        error: `自定义技能目录不存在: ${root.path}`,
      });
    }
    const skills: SkillView[] = entries.map((entry) => ({
      name: entry.name,
      declaredName: entry.declaredName,
      kind: entry.kind,
      description: entry.description,
      modelInvocable: entry.modelInvocable,
      userInvocable: entry.userInvocable,
      invocationPolicyValid: entry.invocationPolicyValid,
      hasFrontmatter: entry.hasFrontmatter,
      loadable: entry.loadable,
      diagnostics: entry.diagnostics,
      path: entry.docPath,
      categoryId: state.categoryMembers[root.key]?.[entry.name] || null,
      linked: entry.linked === true,
    }));
    result.summary.total += skills.length;
    result.summary.issues += skills.reduce((count, skill) => count + skill.diagnostics.length, 0);
    const view: RootView = {
      key: root.key,
      ...(root.kind ? { kind: root.kind } : {}),
      ...(root.localeKey ? { localeKey: root.localeKey } : {}),
      path: root.path,
      ...(root.defaultPath ? { defaultPath: root.defaultPath, overridden: true } : {}),
      ...(root.scope !== "project" && !root.custom && root.kind !== "mirror" && !root.builtin && OVERRIDABLE_ROOT_KEYS.has(root.key) ? { pathEditable: true } : {}),
      label: root.label,
      mutable: root.mutable,
      native: root.native,
      rank: root.rank,
      scope: root.scope || "user",
      ...(root.custom ? { custom: true } : {}),
      ...(root.group ? { group: root.group } : {}),
      ...(root.builtin ? { builtin: true } : {}),
      ...(root.projectRoot
        ? { projectRoot: root.projectRoot, projectName: root.projectName, workspaceCwds: root.workspaceCwds }
        : {}),
      exists,
      truncated: truncated === true,
      skills,
      categories: state.categories[root.key] || [],
      categoryOrder: state.categoryOrder[root.key] || {},
    };
    result.roots.push(view);
  }
  const seenProjects = new Set<string | undefined>();
  for (const root of result.roots) {
    if (root.scope !== "project" || seenProjects.has(root.projectRoot)) continue;
    seenProjects.add(root.projectRoot);
    result.projects.push({ root: root.projectRoot, name: root.projectName, workspaceCwds: root.workspaceCwds });
  }
  return result;
}

/**
 * 展开某个已登记工作区：只扫描该项目。路径必须在登记列表内，否则与写入口一样拒绝。
 */
export async function workspaceSkills(workspace: unknown, registered: unknown) {
  const unregistered: OperationError = { ok: false, error: "请选择已登记的工作区", code: "error.workspace.unregistered" };
  if (typeof workspace !== "string" || !workspace.trim() || !isAbsolute(workspace.trim())) return unregistered;
  const requested = workspace.trim();
  const list = Array.isArray(registered)
    ? registered.filter((item): item is string => typeof item === "string" && isAbsolute(item))
    : [];
  if (!list.some((item) => sameWorkspace(item, requested))) return unregistered;
  const found = await nearestProjectRoot(requested);
  if (!found || !found.root) {
    return {
      ok: false,
      error: `工作区目录不可用: ${requested}`,
      code: "error.workspace.unavailable",
      params: { path: requested, ...(found?.code ? { code: found.code } : {}) },
    } as OperationError;
  }
  const view = await snapshot({ projectCwds: [found.cwd] });
  const identity = pathIdentity(found.root);
  const roots = view.roots.filter(
    (root) => root.scope === "project" && root.projectRoot && pathIdentity(root.projectRoot) === identity,
  );
  return {
    project: { root: found.root, name: basename(found.root) || found.root, workspaceCwds: [found.cwd] },
    roots,
    warnings: view.warnings,
  };
}
