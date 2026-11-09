import type { CodedError, Diagnostic, OperationError, RepositoryDestination, RootInput, SkillRoot } from "../../shared/types";
import { comparisonPath, isSameOrDescendant, lstatOrNull } from "../fs/path";
import { projectIdentity } from "../workspaces";
import { userRoots } from "./agents";
import { dirname, isAbsolute, join, resolve } from "node:path";

/** 只读来源的拒绝结果；action 为可翻译语义值（toggle/delete）。 */
export function readonlyError(action: string): OperationError {
  return {
    ok: false,
    code: "error.root.readonly",
    params: { action },
    error:
      action === "delete"
        ? "该技能来源不允许删除"
        : "该技能来源不允许启用或停用",
  };
}

export function rootDefinition(root: RootInput): SkillRoot | null {
  if (root && typeof root === "object" && typeof root.key === "string")
    return root;
  if (typeof root !== "string") return null;
  const resolved = resolve(root);
  return userRoots().find((item) => resolve(item.path) === resolved) || null;
}

export function rootByKey(key: string): SkillRoot | null | undefined {
  return userRoots().find((item) => item.key === key) || null;
}

/** 只允许 Shared Agent 或由登记工作区推导出的项目 Agent 根参与文件写入。 */
export function writableRootDefinition(root: RootInput) {
  const definition = rootDefinition(root);
  // Shared Agent 统一开放管理，但仍必须是当前配置的规范目录。
  if (definition?.key === "agents") {
    const canonical = rootByKey("agents");
    return canonical && resolve(definition.path) === resolve(canonical.path)
      ? canonical
      : null;
  }
  if (!definition || definition.mutable !== true) return null;
  if (
    definition.scope !== "project" ||
    definition.kind !== "project-agents" ||
    typeof definition.projectRoot !== "string" ||
    !isAbsolute(definition.projectRoot!) ||
    definition.key !==
      `project-agents:${projectIdentity(definition.projectRoot!)}` ||
    resolve(definition.path) !==
      resolve(join(definition.projectRoot!, ".agents", "skills"))
  )
    return null;
  return definition;
}

/** 用户级安装目标及 Shared Agent 普通写入均禁止祖先目录链接。 */
export async function checkedUserRootAncestors(definition: SkillRoot): Promise<SkillRoot | OperationError> {
  for (let path = resolve(definition.path); ; path = dirname(path)) {
    const st = await lstatOrNull(path);
    if (st && (!st.isDirectory() || st.isSymbolicLink()))
      return { ok: false, error: `技能目录不安全，拒绝写入: ${path}`, code: "error.root.unsafe", params: { path } };
    if (dirname(path) === path) break;
  }
  return definition;
}

export async function checkedWritableRootDefinition(root: RootInput): Promise<SkillRoot | OperationError | null | undefined> {
  const definition = writableRootDefinition(root);
  if (definition?.key === "agents") return checkedUserRootAncestors(definition);
  if (!definition || definition.scope !== "project") return definition;
  if (await overlapsUserSkillRoot(definition.path)) {
    return {
      ok: false,
      error: `项目技能目录与用户技能目录重叠，拒绝写入: ${definition.path}`,
      code: "error.root.unsafe",
      params: { path: definition.path },
    };
  }
  // 项目仓库内容不可信；拒绝通过 .agents 或 skills 链接把写入重定向到项目之外。
  for (const path of [join(definition.projectRoot!, ".agents"), definition.path]) {
    const st = await lstatOrNull(path);
    if (st && (!st.isDirectory() || st.isSymbolicLink())) {
      return {
        ok: false,
        error: `项目技能目录不安全，拒绝写入: ${path}`,
        code: "error.root.unsafe",
        params: { path },
      };
    }
  }
  return definition;
}

/** 仓库安装目标统一检查祖先路径。 */
export async function checkedRepositoryRootDefinition(root: RootInput): Promise<SkillRoot | OperationError | null | undefined> {
  const definition = await checkedWritableRootDefinition(root);
  if (!definition || definition.ok === false || definition.scope === "project" || definition.key === "agents") return definition;
  return checkedUserRootAncestors(definition);
}

/** 仓库可选的安装位置：公共 Agent 目录。 */
export async function repositoryDestinations(): Promise<RepositoryDestination[]> {
  const result: RepositoryDestination[] = [];
  for (const root of userRoots().filter(item => item.key === "agents")) {
    let error: Diagnostic | undefined;
    try {
      const checked = await checkedRepositoryRootDefinition(root);
      if (!checked || checked.ok === false) error = checked || { code: "error.root.unsafe", error: "技能安装位置不可用" };
    } catch (caught) { const exception = caught as CodedError; error = { code: "error.root.unsafe", error: exception.message, params: { path: root.path } }; }
    result.push({ key: root.key as RepositoryDestination['key'], path: resolve(root.path), label: root.label, localeKey: root.localeKey, available: !error, ...(error ? { error } : {}) });
  }
  return result;
}

export async function overlapsUserSkillRoot(path: string) {
  const candidate = await comparisonPath(path);
  for (const root of userRoots()) {
    const userPath = await comparisonPath(root.path);
    if (
      isSameOrDescendant(candidate, userPath) ||
      isSameOrDescendant(userPath, candidate)
    )
      return true;
  }
  return false;
}
