import { promises as fs } from "node:fs";
import type { Channel, ChannelInput } from "../shared/ipc";
import type { Diagnostic, OperationError, RootView, SkillRoot } from "../shared/types";
import { loadCatalogPackage, readCatalogSkill } from "./catalogs/skill";
import { listClawHub, searchClawHub } from "./catalogs/clawhub";
import { searchSkillsSh } from "./catalogs/skills-sh";
import { assignSkillCategory, createCategory, deleteCategory, moveSkillInCategory, renameCategory } from "./categories";
import { configureCore, type CoreConfig } from "./context";
import { createSkill } from "./library/create";
import { importArchiveFile } from "./library/entries";
import { importSkill } from "./library/import";
import { createLog } from "./log";
import {
  addPluginMarketplace,
  installPlugin,
  listInstalledPlugins,
  listPluginCatalog,
  listPluginMarketplaces,
  refreshPluginMarketplaces,
  removePluginMarketplace,
  setPluginEnabled,
  uninstallPlugin,
  updatePlugin,
} from "./plugins";
import { createRepositoryManager } from "./repositories/manager";
import { installationSourceKey } from "./repositories/updates";
import { skillDetail } from "./skills/detail";
import { snapshot, workspaceSkills } from "./snapshot";
import { userRoots } from "./sources/agents";
import { addCustomSources, removeCustomSource, scanCustomSourceCandidates, setRootPath, updateCustomSource } from "./sources/config";
import { listWorkspaces, projectRoots, resolveWorkspaceTarget } from "./workspaces";
import { addWorkspace, registeredWorkspaces, removeWorkspace } from "./workspaces/registry";

export { configureCore, coreConfig } from "./context";
export type { CoreConfig } from "./context";

/** 由 core 处理的通道（应用级的 app.* / settings.* 由主进程自己处理）。 */
export type CoreChannel = Exclude<Channel, `app.${string}` | `settings.${string}`>;
export type CoreHandlers = { [K in CoreChannel]: (input: ChannelInput<K>) => Promise<unknown> };

const isFailure = (value: unknown): value is OperationError =>
  !!value && typeof value === "object" && (value as { ok?: unknown }).ok === false;

/**
 * 创建 core。一个进程同一时刻只有一份有效配置：主进程启动时创建一次，测试在每个用例里传入临时目录。
 * 返回的 handlers 与 shared/ipc.ts 的契约表一一对应，主进程只需把它们注册到 IPC 上。
 */
export function createCore(config: CoreConfig & { fetch?: typeof fetch }) {
  configureCore(config);
  // 每次请求时才取全局 fetch：端到端测试可以在运行中的应用里把它换成假的，不用真的联网。
  const fetchImpl: typeof fetch = config.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const log = createLog();
  const repositories = createRepositoryManager({ fetchImpl, log, registeredWorkspaces });

  // 所有写操作串行执行，读操作不排队。
  let queue: Promise<unknown> = Promise.resolve();
  const enqueue = <T>(task: () => Promise<T> | T): Promise<T> => {
    const queued = queue.then(task, task);
    queue = queued.catch(() => undefined);
    return queued;
  };

  // 项目级操作的目标来源：带 workspace 必须是已登记的工作区。
  const workspaceTarget = async (workspace: unknown) =>
    workspace === undefined ? null : resolveWorkspaceTarget(workspace, registeredWorkspaces());
  const workspaceScope = async (workspace: unknown) => {
    const target = await workspaceTarget(workspace);
    if (!target) return null;
    if (isFailure(target)) return target;
    return { projectCwds: (target as { root: SkillRoot }).root.workspaceCwds ?? [] };
  };
  const scopeOf = (scope: { projectCwds: string[] } | null) => scope ?? { projectCwds: [] };
  const userRoot = (key: string) => userRoots().find((root) => root.key === key);
  // 目录可被用户改写，来源定义必须每次请求重新读取，不能缓存。
  const requestRoot = async (key: string, cwds?: string[]) =>
    cwds ? (await projectRoots(cwds)).find((root) => root.key === key) : userRoot(key);

  /** 把仓库/目录安装记录挂到技能上，界面据此显示来源徽标。 */
  async function withSources<T extends { roots: RootView[]; warnings: Diagnostic[] }>(view: T): Promise<T> {
    try {
      const sources = await repositories.sources();
      for (const root of view.roots) {
        const realRoot = await fs.realpath(root.path).catch(() => root.path);
        for (const skill of root.skills || []) skill.installSource = sources[installationSourceKey(realRoot, skill.name)] ?? null;
      }
    } catch (caught) {
      view.warnings.push({ code: "error.repo.state", error: (caught as Error).message });
    }
    return view;
  }

  // 带 workspace 的写操作先解析目标；解析失败直接把失败信封原样返回。
  const withTarget = async <T>(workspace: unknown, run: (target: { root: SkillRoot } | null) => Promise<T>) => {
    const target = await workspaceTarget(workspace);
    if (isFailure(target)) return target;
    return run(target as { root: SkillRoot } | null);
  };
  const scoped = async <T>(workspace: unknown, run: (scope: { projectCwds: string[] }) => Promise<T>) => {
    const scope = await workspaceScope(workspace);
    if (isFailure(scope)) return scope;
    return run(scopeOf(scope as { projectCwds: string[] } | null));
  };

  const handlers: CoreHandlers = {
    "snapshot.get": async () => withSources(await snapshot()),

    "workspaces.list": async () => ({ items: await listWorkspaces(registeredWorkspaces()) }),
    "workspaces.skills": async ({ workspace }) => {
      const view = await workspaceSkills(workspace, registeredWorkspaces());
      return "roots" in view ? withSources(view) : view;
    },
    "workspaces.add": ({ path }) => enqueue(() => addWorkspace(path)),
    "workspaces.remove": ({ path }) => enqueue(() => removeWorkspace(path)),

    "skills.detail": async ({ root, name, workspace }) =>
      scoped(workspace, (scope) =>
        skillDetail(String(root || "agents"), String(name || ""), workspace === undefined ? scope : { ...scope, workspaceBound: true }),
      ),
    "skills.create": ({ root, name, description, body, workspace }) =>
      enqueue(() =>
        withTarget(workspace, async (target) =>
          createSkill({ name, description, body }, log, { root: target ? target.root : await requestRoot(String(root || "agents")) }),
        ),
      ),
    "skills.import": ({ root, source, conflict, dryRun, workspace }) =>
      enqueue(() =>
        withTarget(workspace, async (target) => {
          const options = {
            conflict: conflict === "overwrite" ? ("overwrite" as const) : ("skip" as const),
            dryRun: dryRun === true,
            ...(target ? { root: target.root } : root === "agents" ? { root: await requestRoot("agents") } : {}),
          };
          const path = String(source || "");
          return /\.zip$/i.test(path) ? importArchiveFile(path, log, options) : importSkill(path, log, options);
        }),
      ),
    "skills.trash": ({ root, name, workspace }) =>
      enqueue(() =>
        withTarget(workspace, async (target) =>
          repositories.trashSkill(target ? target.root : await requestRoot(String(root || "agents")), String(name || "")),
        ),
      ),

    "trash.restore": ({ id, workspace }) =>
      enqueue(async () => {
        const scope = await workspaceScope(workspace);
        if (isFailure(scope)) return scope;
        return repositories.restoreTrash(String(id || ""), { ...(scope ?? {}), registeredWorkspaces: registeredWorkspaces() });
      }),
    "trash.purge": ({ id }) => enqueue(() => repositories.permanentlyDeleteTrash(String(id || ""))),

    "categories.create": ({ root, name, workspace }) =>
      enqueue(() => scoped(workspace, (scope) => createCategory(String(root || ""), String(name || ""), log, scope))),
    "categories.rename": ({ root, id, name, workspace }) =>
      enqueue(() => scoped(workspace, (scope) => renameCategory(String(root || ""), String(id || ""), String(name || ""), log, scope))),
    "categories.delete": ({ root, id, workspace }) =>
      enqueue(() => scoped(workspace, (scope) => deleteCategory(String(root || ""), String(id || ""), log, scope))),
    "categories.assign": ({ root, name, category, workspace }) =>
      enqueue(() => scoped(workspace, (scope) => assignSkillCategory(String(root || ""), String(name || ""), String(category || ""), log, scope))),
    "categories.move": ({ root, name, category, targetName, position, workspace }) =>
      enqueue(() =>
        scoped(workspace, (scope) =>
          moveSkillInCategory(String(root || ""), String(name || ""), String(category || ""), targetName ? String(targetName) : undefined, position === undefined ? "before" : String(position), log, scope),
        ),
      ),

    "sources.setPath": ({ key, path }) => enqueue(() => setRootPath(String(key || ""), path === undefined ? null : path)),
    "sources.addCustom": ({ sources }) => enqueue(() => addCustomSources(Array.isArray(sources) ? sources : [])),
    "sources.updateCustom": (input) => enqueue(() => updateCustomSource(String(input.id || ""), input)),
    "sources.removeCustom": ({ id }) => enqueue(() => removeCustomSource(String(id || ""))),
    "sources.scanCustom": ({ path }) => enqueue(() => scanCustomSourceCandidates(path)),

    "repositories.list": () => enqueue(() => repositories.list()),
    "repositories.add": (input) => enqueue(() => repositories.add(input)),
    "repositories.remove": (input) => enqueue(() => repositories.remove(input)),
    "repositories.refresh": (input) => repositories.refresh(input),
    "repositories.detail": (input) => enqueue(() => repositories.detail(input)),
    "repositories.install": (input) => enqueue(() => repositories.install(input, registeredWorkspaces())),
    "repositories.uninstall": (input) => enqueue(() => repositories.uninstall(input)),
    "repositories.preview": (input) => enqueue(() => repositories.preview(input)),
    "repositories.update": (input) => enqueue(() => repositories.update(input)),
    "repositories.rollback": (input) => enqueue(() => repositories.rollback(input)),

    "catalogs.clawhubList": (input) => listClawHub({ limit: input.limit, sort: input.sort, cursor: input.cursor }, fetchImpl),
    "catalogs.clawhubSearch": ({ q, limit }) => searchClawHub(q, { limit }, fetchImpl),
    "catalogs.skillsShSearch": ({ q }) => searchSkillsSh(q),
    "catalogs.detail": (input) => readCatalogSkill(input, fetchImpl),
    "catalogs.install": async (input) => {
      if (input.root !== undefined && input.root !== "agents") {
        throw Object.assign(new Error("技能安装位置无效"), { code: "error.repo.invalid" });
      }
      const target = await workspaceTarget(input.workspace);
      if (isFailure(target)) return target;
      const pack = await loadCatalogPackage(input, fetchImpl);
      const catalogId = input.catalog === "skillsh" ? `skillsh:${input.source}/${input.skillId}` : `clawhub:${input.owner}/${input.slug}`;
      return enqueue(() =>
        repositories.installCatalog(catalogId, pack, { root: input.root, ...(input.workspace === undefined ? {} : { workspace: input.workspace }) }),
      );
    },

    "plugins.listInstalled": ({ app }) => listInstalledPlugins(app),
    "plugins.listCatalog": ({ app }) => listPluginCatalog(app),
    "plugins.listMarketplaces": ({ app }) => listPluginMarketplaces(app),
    "plugins.install": ({ app, id }) => enqueue(() => installPlugin(app, id)),
    "plugins.uninstall": ({ app, id }) => enqueue(() => uninstallPlugin(app, id)),
    "plugins.setEnabled": ({ app, id, enabled }) => enqueue(() => setPluginEnabled(app, id, enabled)),
    "plugins.update": ({ app, id }) => enqueue(() => updatePlugin(app, id)),
    "plugins.marketplaceAdd": ({ app, source }) => enqueue(() => addPluginMarketplace(app, source)),
    "plugins.marketplaceRemove": ({ app, name }) => enqueue(() => removePluginMarketplace(app, name)),
    "plugins.marketplaceRefresh": ({ app }) => enqueue(() => refreshPluginMarketplaces(app)),
  };

  return { handlers, repositories, log };
}

export type Core = ReturnType<typeof createCore>;
