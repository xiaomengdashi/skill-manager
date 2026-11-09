import { create } from "zustand";
import type { AppInfo, RepositoryListing, Settings, WorkspaceSkills } from "../../shared/ipc";
import type { RootView, Snapshot, WorkspaceRow } from "../../shared/types";
import { ApiError, call } from "./api";
import { explain, resolveLanguage, translate, type Lang, type Params } from "./i18n";

export type DiscoverTab = "clawhub" | "skillssh" | "repos";
export type Route =
  | { page: "library" }
  | { page: "project"; workspace: string }
  | { page: "discover"; tab: DiscoverTab }
  | { page: "trash" }
  | { page: "settings" };

export interface Selection {
  root: string;
  name: string;
}
export interface Filters {
  query: string;
  /** "all" 或某个来源的 key */
  source: string;
  /** 只看有诊断问题的技能 */
  problems: boolean;
}
export interface Toast {
  id: number;
  kind: "error" | "success" | "info";
  text: string;
}
export type DialogState = { type: "create"; workspace?: string } | { type: "import"; workspace?: string; source?: string };

interface RunOptions {
  /** 成功后重新拉取全部数据，默认 true。 */
  refresh?: boolean;
}

interface Store {
  ready: boolean;
  info: AppInfo | null;
  settings: Settings;
  lang: Lang;
  snapshot: Snapshot | null;
  workspaces: WorkspaceRow[];
  projectViews: Record<string, WorkspaceSkills>;
  repos: RepositoryListing | null;
  /** 每次数据刷新后自增，详情面板据此重新读取。 */
  version: number;
  route: Route;
  selection: Selection | null;
  filters: Filters;
  collapsed: Record<string, boolean>;
  /** 是否显示 Agent 自带的内置技能；仅界面偏好，记在 localStorage。 */
  showBuiltin: boolean;
  /** 是否隐藏软链接指向别处的技能。默认隐藏；仅界面偏好，记在 localStorage。 */
  hideLinked: boolean;
  /** 侧栏里「技能库」下的 Agent 二级目录是否展开。 */
  libraryOpen: boolean;
  toasts: Toast[];
  dialog: DialogState | null;

  init: () => Promise<void>;
  refresh: () => Promise<void>;
  loadProject: (workspace: string) => Promise<void>;
  loadRepos: () => Promise<void>;
  go: (route: Route) => void;
  select: (selection: Selection | null) => void;
  setFilters: (patch: Partial<Filters>) => void;
  toggleCollapsed: (key: string) => void;
  setShowBuiltin: (value: boolean) => void;
  setHideLinked: (value: boolean) => void;
  toggleLibraryOpen: () => void;
  /** 打开技能库并只看某个来源（"all" 表示全部）。 */
  openSource: (source: string) => void;
  toast: (kind: Toast["kind"], text: string) => void;
  dismissToast: (id: number) => void;
  openDialog: (dialog: DialogState) => void;
  closeDialog: () => void;
  setSettings: (patch: Partial<Settings>) => Promise<void>;
  /** 执行一个会改动数据的动作：失败弹出翻译后的错误，成功可带提示并刷新。 */
  run: <T>(task: () => Promise<T>, success?: string | ((value: T) => string), options?: RunOptions) => Promise<T | undefined>;
  t: (key: string, params?: Params) => string;
}

let toastSeq = 0;
const EMPTY_FILTERS: Filters = { query: "", source: "all", problems: false };

export const useStore = create<Store>((set, get) => ({
  ready: false,
  info: null,
  settings: { language: "system", theme: "system" },
  lang: "zh",
  snapshot: null,
  workspaces: [],
  projectViews: {},
  repos: null,
  version: 0,
  route: { page: "library" },
  selection: null,
  filters: EMPTY_FILTERS,
  collapsed: {},
  showBuiltin: localStorage.getItem("asm.showBuiltin") === "1",
  hideLinked: localStorage.getItem("asm.hideLinked") !== "0",
  libraryOpen: localStorage.getItem("asm.libraryOpen") !== "0",
  toasts: [],
  dialog: null,

  t: (key, params) => translate(get().lang, key, params),

  async init() {
    const [info, settings] = await Promise.all([call("app.info"), call("settings.get")]);
    set({ info, settings, lang: resolveLanguage(settings.language) });
    await get().refresh();
    set({ ready: true });
  },

  async refresh() {
    const { route } = get();
    const jobs: Promise<unknown>[] = [
      call("snapshot.get").then((snapshot) => set({ snapshot })),
      call("workspaces.list").then(({ items }) => set({ workspaces: items })),
    ];
    if (route.page === "project") jobs.push(get().loadProject(route.workspace));
    if (route.page === "discover" || get().repos) jobs.push(get().loadRepos());
    const results = await Promise.allSettled(jobs);
    const failed = results.find((item): item is PromiseRejectedResult => item.status === "rejected");
    if (failed) get().toast("error", describe(get().lang, failed.reason));
    set((state) => ({ version: state.version + 1 }));
  },

  async loadProject(workspace) {
    const view = await call("workspaces.skills", { workspace });
    set((state) => ({ projectViews: { ...state.projectViews, [workspace]: view } }));
  },

  async loadRepos() {
    set({ repos: await call("repositories.list") });
  },

  go(route) {
    // 项目页没有 Agent 二级目录，进入时把来源筛选归位，避免带着上一页的选择。
    set({ route, selection: null, filters: { ...get().filters, query: "", ...(route.page === "project" ? { source: "all" } : {}) } });
    if (route.page === "project") void get().loadProject(route.workspace).catch((error) => get().toast("error", describe(get().lang, error)));
    if (route.page === "discover") void get().loadRepos().catch((error) => get().toast("error", describe(get().lang, error)));
  },

  select: (selection) => set({ selection }),
  setFilters: (patch) => set((state) => ({ filters: { ...state.filters, ...patch } })),
  toggleCollapsed: (key) => set((state) => ({ collapsed: { ...state.collapsed, [key]: !state.collapsed[key] } })),

  toggleLibraryOpen() {
    const next = !get().libraryOpen;
    localStorage.setItem("asm.libraryOpen", next ? "1" : "0");
    set({ libraryOpen: next });
  },

  openSource(source) {
    set({ route: { page: "library" }, selection: null, filters: { ...get().filters, query: "", source } });
  },

  setShowBuiltin(value) {
    localStorage.setItem("asm.showBuiltin", value ? "1" : "0");
    set({ showBuiltin: value });
  },

  setHideLinked(value) {
    localStorage.setItem("asm.hideLinked", value ? "1" : "0");
    set({ hideLinked: value });
  },

  toast(kind, text) {
    const id = ++toastSeq;
    set((state) => ({ toasts: [...state.toasts.slice(-3), { id, kind, text }] }));
    setTimeout(() => get().dismissToast(id), kind === "error" ? 9000 : 4000);
  },
  dismissToast: (id) => set((state) => ({ toasts: state.toasts.filter((item) => item.id !== id) })),

  openDialog: (dialog) => set({ dialog }),
  closeDialog: () => set({ dialog: null }),

  async setSettings(patch) {
    try {
      const settings = await call("settings.set", patch);
      set({ settings, lang: resolveLanguage(settings.language) });
    } catch (error) {
      get().toast("error", describe(get().lang, error));
    }
  },

  async run(task, success, options = {}) {
    try {
      const value = await task();
      if (success) get().toast("success", typeof success === "function" ? success(value) : success);
      if (options.refresh !== false) await get().refresh();
      return value;
    } catch (error) {
      get().toast("error", describe(get().lang, error));
      return undefined;
    }
  },
}));

export function describe(lang: Lang, error: unknown): string {
  if (error instanceof ApiError) return explain(lang, error.failure);
  return error instanceof Error ? error.message : String(error);
}

/** 组件里取翻译函数：语言变化时重新渲染。 */
export function useT() {
  const lang = useStore((state) => state.lang);
  return (key: string, params?: Params) => translate(lang, key, params);
}

/**
 * 全局视图里值得展示的来源：目录存在、用户自己登记/改写过，或是公共 Agent。
 * 镜像来源（Agent 的内置/插件技能）是管理器自己建的目录，里面没有技能时没有可看的东西，不占位置。
 */
export function visibleRoots(roots: RootView[]) {
  return roots.filter((root) => (root.kind === "mirror" ? root.skills.length > 0 : root.exists || root.custom || root.overridden || root.key === "agents" || root.kind === "project-agents"));
}
