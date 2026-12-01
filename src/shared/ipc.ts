import type {
  Diagnostic,
  ImportResult,
  Repository,
  RepositoryDestination,
  RepositorySkill,
  RootView,
  Snapshot,
  SkillCategory,
  WorkspaceRow,
} from "./types";
import type { PluginActionOutcome, PluginApp, PluginEntry, PluginMarketplace } from "./plugins";

// ── 通用约定 ────────────────────────────────────────────────────────────────

/** 成功返回数据，失败返回编码：渲染端按 code + params 查词典翻译，error 只作回退文案。 */
export interface Failure extends Diagnostic {
  ok: false;
}
export type Result<T> = { ok: true; data: T } | Failure;

/** 带 workspace 表示操作项目级技能（必须是已登记的工作区）；省略表示用户级。 */
export interface WorkspaceScope {
  workspace?: string;
}

// ── 入参 ────────────────────────────────────────────────────────────────────

export interface SkillTarget extends WorkspaceScope {
  root?: string;
  name: string;
}
export interface CreateSkillInput extends WorkspaceScope {
  root?: string;
  name: string;
  description: string;
  body: string;
}
export interface ImportSkillInput extends WorkspaceScope {
  root?: string;
  /** 本地文件或文件夹的绝对路径：.zip、技能文件夹或单个 SKILL.md。 */
  source: string;
  conflict?: "skip" | "overwrite";
  /** 只做预检，不写盘。 */
  dryRun?: boolean;
}
export interface CategoryInput extends WorkspaceScope {
  root: string;
}
export interface CustomSourceInput {
  path: string;
  label: string;
  group?: string;
}
export interface RepositoryRef {
  id: string;
}
export interface RepositorySkillRef extends WorkspaceScope {
  id: string;
  path: string;
  root?: "agents";
}
export interface RepositoryAddInput {
  url: string;
  ref?: string;
  subdirectory?: string;
}
export interface UpdateRequest extends RepositorySkillRef {
  /** 预览返回的令牌，更新时回传，确保用户确认的就是将要应用的内容。 */
  token?: string;
  overwrite?: boolean;
}

// ── 出参 ────────────────────────────────────────────────────────────────────

export interface SkillDetail {
  root: string;
  name: string;
  declaredName: string;
  description: string;
  path: string;
  kind: string;
  body: string;
  document: string;
  frontmatter: Record<string, string> | null;
  diagnostics: Diagnostic[];
  loadable: boolean;
  sourceReadOnly: boolean;
}
export interface WorkspaceSkills {
  project: { root: string; name: string; workspaceCwds: string[] };
  roots: RootView[];
  warnings: Diagnostic[];
}
export interface CreatedSkill {
  name: string;
  path: string;
}
export interface RootPathResult {
  ok: true;
  root: { key: string; path: string; defaultPath?: string };
}
export interface ScannedCustomSource {
  path: string;
  label: string;
  group: string;
  depth: number;
  skillCount: number;
  conflict: boolean;
  registered: boolean;
}
export interface CustomSourceScan {
  ok: true;
  root: string;
  candidates: ScannedCustomSource[];
}
export interface RepositoryInstallation {
  installedRoot: "agents";
  installedWorkspace?: string;
  tracked: boolean;
  updateAvailable: boolean;
  canRollback: boolean;
  canUninstall: boolean;
  status: string;
}
export interface RepositorySkillView extends Omit<RepositorySkill, "body"> {
  installations: RepositoryInstallation[];
  updateAvailable: boolean;
  canRollback: boolean;
  tracked: boolean;
  installedRoot: "agents" | null;
  installedWorkspace: string | null;
  canUninstall: boolean;
  /** available | installed | update | conflict | invalid */
  status: string;
}
export interface RepositoryView extends Omit<Repository, "skills"> {
  skills: RepositorySkillView[];
}
export interface RepositoryListing {
  installRoots: RepositoryDestination[];
  catalogInstalls: string[];
  catalogCopies: { id: string; name: string; installedRoot: "agents"; installedWorkspace?: string; canUninstall: boolean }[];
  catalogWarnings: { id: string; code: string; error: string }[];
  repositories: RepositoryView[];
}
export interface UpdatePreview {
  token: string;
  commit: string | null;
  localModified: boolean;
  changes: { path: string; kind: "added" | "removed" | "modified" }[];
  rollback: boolean;
}
export interface ClawHubItem {
  ownerHandle: string;
  slug: string;
  displayName: string;
  summary: string;
  stats?: { downloads?: number; installs?: number; stars?: number };
}
export interface ClawHubPage {
  items: ClawHubItem[];
  nextCursor: string | null;
}
export interface ClawHubSearchItem extends ClawHubItem {
  source: "clawhub";
  id?: string;
  downloads?: number;
}
export interface SkillsShSkill {
  id: string;
  source: string;
  skillId: string;
  name: string;
  installs?: number;
}
export interface CatalogDetail {
  name: string;
  description: string;
  body: string;
  origin: string;
}
export type CatalogRef =
  | { catalog: "clawhub"; owner: string; slug: string }
  | { catalog: "skillsh"; source: string; skillId: string };
export interface CatalogInstallInput extends WorkspaceScope {
  catalog: "clawhub" | "skillsh";
  owner?: string;
  slug?: string;
  source?: string;
  skillId?: string;
  root?: string;
}
export interface InstalledAt {
  name: string;
  root: string;
}

/** 界面偏好，由主进程保存在 userData/settings.json。 */
export interface Settings {
  language: "system" | "zh" | "en";
  theme: "system" | "light" | "dark";
}
export interface AppInfo {
  name: string;
  version: string;
  platform: "darwin" | "win32" | "linux";
  homeDir: string;
  dataDir: string;
}
export type PickMode = "file" | "folder";

/** 菜单触发、由主进程推给渲染端的命令。 */
export type AppCommand = "new-skill" | "import-skill" | "add-workspace" | "refresh" | "focus-search" | "open-settings";

// ── 契约表 ──────────────────────────────────────────────────────────────────

interface Call<I, O> {
  input: I;
  output: O;
}
type Ack = Record<string, unknown>;

export interface IpcContract {
  // 全局视图
  "snapshot.get": Call<void, Snapshot>;
  // 工作区
  "workspaces.list": Call<void, { items: WorkspaceRow[] }>;
  "workspaces.skills": Call<{ workspace: string }, WorkspaceSkills>;
  "workspaces.add": Call<{ path: string }, { workspaces: string[] }>;
  "workspaces.remove": Call<{ path: string }, { workspaces: string[] }>;
  // 技能
  "skills.detail": Call<SkillTarget, SkillDetail>;
  "skills.create": Call<CreateSkillInput, CreatedSkill>;
  "skills.import": Call<ImportSkillInput, ImportResult>;
  "skills.trash": Call<SkillTarget, Ack>;
  // 回收站
  "trash.restore": Call<{ id: string } & WorkspaceScope, Ack>;
  "trash.purge": Call<{ id: string }, Ack>;
  // 分类
  "categories.create": Call<CategoryInput & { name: string }, { root: string; category: SkillCategory }>;
  "categories.rename": Call<CategoryInput & { id: string; name: string }, Ack>;
  "categories.delete": Call<CategoryInput & { id: string }, Ack>;
  "categories.assign": Call<CategoryInput & { name: string; category: string }, Ack>;
  "categories.move": Call<CategoryInput & { name: string; category: string; targetName?: string; position?: "before" | "after" }, Ack>;
  // 来源
  "sources.setPath": Call<{ key: string; path: string | null }, RootPathResult>;
  "sources.addCustom": Call<{ sources: CustomSourceInput[] }, Ack>;
  "sources.updateCustom": Call<{ id: string; label?: string; group?: string | null }, Ack>;
  "sources.removeCustom": Call<{ id: string }, Ack>;
  "sources.scanCustom": Call<{ path: string }, CustomSourceScan>;
  // GitHub 仓库
  "repositories.list": Call<void, RepositoryListing>;
  "repositories.add": Call<RepositoryAddInput, Repository>;
  "repositories.remove": Call<RepositoryRef, Ack>;
  "repositories.refresh": Call<RepositoryRef, Repository>;
  "repositories.detail": Call<RepositorySkillRef, RepositorySkill & { commit: string | null }>;
  "repositories.install": Call<RepositorySkillRef, InstalledAt>;
  "repositories.uninstall": Call<RepositorySkillRef, Ack>;
  "repositories.preview": Call<RepositorySkillRef & { rollback?: boolean }, UpdatePreview>;
  "repositories.update": Call<UpdateRequest, { name: string; commit: string | null }>;
  "repositories.rollback": Call<UpdateRequest, { name: string; commit: string | null }>;
  // 公共目录
  "catalogs.clawhubList": Call<{ limit?: number; cursor?: string; sort?: string }, ClawHubPage>;
  "catalogs.clawhubSearch": Call<{ q: string; limit?: number }, { results: ClawHubSearchItem[] }>;
  "catalogs.skillsShSearch": Call<{ q: string }, { skills: SkillsShSkill[] }>;
  "catalogs.detail": Call<CatalogRef, CatalogDetail>;
  "catalogs.install": Call<CatalogInstallInput, InstalledAt>;
  // 插件管理（与 CC Switch 插件系统对齐）
  "plugins.listInstalled": Call<{ app: PluginApp }, PluginEntry[]>;
  "plugins.listCatalog": Call<{ app: PluginApp }, PluginEntry[]>;
  "plugins.listMarketplaces": Call<{ app: PluginApp }, PluginMarketplace[]>;
  "plugins.install": Call<{ app: PluginApp; id: string }, PluginActionOutcome>;
  "plugins.uninstall": Call<{ app: PluginApp; id: string }, PluginActionOutcome>;
  "plugins.setEnabled": Call<{ app: PluginApp; id: string; enabled: boolean }, PluginActionOutcome>;
  "plugins.update": Call<{ app: PluginApp; id: string }, PluginActionOutcome>;
  "plugins.marketplaceAdd": Call<{ app: PluginApp; source: string }, PluginActionOutcome>;
  "plugins.marketplaceRemove": Call<{ app: PluginApp; name: string }, PluginActionOutcome>;
  "plugins.marketplaceRefresh": Call<{ app: PluginApp }, PluginActionOutcome>;
  // 应用（由主进程直接处理，不经过 core）
  "app.info": Call<void, AppInfo>;
  "app.pick": Call<{ mode: PickMode; title?: string }, string | null>;
  "app.reveal": Call<{ path: string }, null>;
  "app.openExternal": Call<{ url: string }, null>;
  "settings.get": Call<void, Settings>;
  "settings.set": Call<Partial<Settings>, Settings>;
}

export type Channel = keyof IpcContract;
export type ChannelInput<C extends Channel> = IpcContract[C]["input"];
export type ChannelOutput<C extends Channel> = IpcContract[C]["output"];

/** preload 暴露给渲染端的唯一 API（window.api）。 */
export interface AppApi {
  invoke<C extends Channel>(channel: C, ...args: ChannelInput<C> extends void ? [] : [ChannelInput<C>]): Promise<Result<ChannelOutput<C>>>;
  /** 拖入的 File 对应的本地绝对路径（Electron 的 webUtils）。 */
  pathForFile(file: File): string;
  /** 订阅主进程推来的菜单命令；返回取消订阅函数。 */
  onCommand(handler: (command: AppCommand) => void): () => void;
  platform: "darwin" | "win32" | "linux";
}
