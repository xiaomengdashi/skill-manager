/** 全局与项目来源共用的目录契约；项目字段只在项目来源存在。 */
export interface SkillRoot {
    key: string;
    path: string;
    label: string;
    rank: number;
    mutable: boolean;
    native: boolean;
    scope?: string;
    kind?: string;
    localeKey?: string;
    projectRoot?: string;
    projectName?: string;
    workspaceCwds?: string[];
    ok?: true;
    /** 被 roots.json 改写前的默认目录；只有用户级外部来源会出现。 */
    defaultPath?: string;
    /** 用户在界面登记的自定义来源；只读扫描，不写入、不创建目录。 */
    custom?: boolean;
    /** 自定义来源的归属分组，通常是扫描到的产品总目录名，用于同源来源归拢显示。 */
    group?: string;
    /** Agent 自带的内置技能；界面默认折叠隐藏，用户可在设置里打开。 */
    builtin?: boolean;
}
export type RootInput = SkillRoot | string | null | undefined;
export interface Diagnostic {
    code?: string;
    params?: Record<string, unknown>;
    error?: string;
    level?: string;
}
export interface OperationError extends Diagnostic {
    ok: false;
    error: string;
}
export interface CodedError extends Error {
    code?: string;
    params?: Record<string, unknown>;
    statusCode?: number;
    httpStatus?: number;
}
export type Log = (event: string, detail: unknown) => void | Promise<void>;
export interface DiscoveredEntry {
    name?: string;
    kind: string;
    docPath: string;
    entryPath: string;
    realDocPath: string;
    realEntryPath: string;
    linked: boolean;
}
export interface SkillEntry extends DiscoveredEntry {
    name: string;
    declaredName: string;
    description: string;
    modelInvocable: boolean;
    userInvocable: boolean;
    invocationPolicyValid: boolean;
    hasFrontmatter: boolean;
    loadable: boolean;
    diagnostics: Diagnostic[];
}
export interface ParsedSkill {
    fields: {
        key: string;
        raw: string;
    }[];
    map: Record<string, string>;
    body: string;
    hasFrontmatter: boolean;
}
export interface Scan {
    exists: boolean;
    entries: SkillEntry[];
    truncated?: boolean;
}
export interface SkillCategory {
    id: string;
    name: string;
}
/** 管理器自己的状态：只记分类与已登记的工作区，技能文件本身从不被改写。 */
export interface ManagerState {
    version: 1;
    /** 每个来源自己的列表分类。 */
    categories: Record<string, SkillCategory[]>;
    categoryMembers: Record<string, Record<string, string>>;
    /** 每个来源、分类（空字符串代表未分类）里的手动排序。 */
    categoryOrder: Record<string, Record<string, string[]>>;
    /** 已登记的工作区（绝对路径），项目技能按它们展开。 */
    workspaces: string[];
}
export interface StateResult {
    state: ManagerState;
    writable: boolean;
    warning: Diagnostic | null;
}
export interface SkillView extends Omit<SkillEntry, 'docPath' | 'entryPath' | 'realDocPath' | 'realEntryPath' | 'linked'> {
    path: string;
    installSource?: InstallSource | null;
    categoryId?: string | null;
    /** 顶层目录链接：详情可看，删除与覆盖不可用。 */
    linked?: boolean;
}
export interface RootView extends SkillRoot {
    exists: boolean;
    truncated: boolean;
    skills: SkillView[];
    categories: SkillCategory[];
    categoryOrder?: Record<string, string[]>;
    /** 该来源当前使用 roots.json 里的自定义目录。 */
    overridden?: boolean;
    /** 是否允许在界面里修改该来源的扫描目录（仅支持自定义 HOME 环境变量的少数 CLI 预设来源）。 */
    pathEditable?: boolean;
}
export interface FileDigest {
    path: string;
    hash: string;
}
export type Archive = Record<string, Uint8Array>;
export interface RepositorySource {
    owner: string;
    name: string;
    ref: string;
    subdirectory: string;
}
export interface RepositorySkill {
    path: string;
    name: string;
    description: string;
    body: string;
    valid: boolean;
    documentHash: string;
    files?: FileDigest[];
}
export interface Repository extends RepositorySource {
    id: string;
    skills: RepositorySkill[];
    commit: string | null;
    refreshedAt: string | null;
    error: Diagnostic | null;
}
export type RepositoryRoot = 'agents';
export interface RepositoryDestination {
    key: RepositoryRoot;
    path: string;
    label: string;
    localeKey?: string;
    available: boolean;
    error?: Diagnostic;
}
export interface InstallSource extends RepositorySource {
    root?: RepositoryRoot;
    workspace?: string;
    id: string;
    path: string;
    commit: string | null;
}
export interface InstallRecord {
    root: RepositoryRoot;
    /** 安装到已登记工作区时保存的项目根；缺省表示用户目录。更新、回滚、卸载都按它定位。 */
    workspace?: string;
    id: string;
    path: string;
    name: string;
    commit: string | null;
    complete: boolean;
    /** Retired ownership: retained only for explicit Trash restore. */
    trashId?: string;
    restoreFingerprint?: string;
    files: FileDigest[];
    source?: RepositorySource;
    backup?: {
        key: string;
        fingerprint: string;
        record: InstallRecord;
    };
}
export interface CatalogInstallRecord {
    id: string;
    name: string;
    root: RepositoryRoot;
    workspace?: string;
    /** 回收站中的副本不会把后来创建的同名技能认作原安装。 */
    trashId?: string;
    restoreFingerprint?: string;
    /** 文件落盘前记录精确摘要，确认失败后只恢复完全匹配的副本。 */
    complete?: boolean;
    files?: FileDigest[];
}
export interface RepositoryState {
    version: number;
    repositories: Repository[];
    installs: InstallRecord[];
    catalogInstalls?: CatalogInstallRecord[];
}
export interface RepositoryInput {
    url?: string;
    ref?: string;
    subdirectory?: string;
}
export interface SkillRequest {
    root?: RepositoryRoot;
    /** 已登记的工作区路径；每次操作都重新解析，并与记录里保存的项目根匹配。 */
    workspace?: string;
    id: string;
    path: string;
    rollback?: boolean;
    token?: string;
    overwrite?: boolean;
}
export type Serialize = <T>(task: () => T | Promise<T>, recover?: boolean) => Promise<T>;
export interface RepositoryDependencies {
    registeredWorkspaces?: () => string[] | undefined;
    /** 测试用来观察是否真的扫描了登记工作区；生产调用不传。 */
    onWorkspaceIndexBuild?: () => void;
    read: () => Promise<RepositoryState>;
    write: (state: RepositoryState) => Promise<void>;
    repository: (state: RepositoryState, id: string) => Repository;
    download: (repo: Repository) => Promise<Archive>;
    serialize: Serialize;
    parseRepositoryInput: (input?: RepositoryInput) => RepositorySource;
}
export interface ScopeOptions {
    projectCwds?: string[];
    cwd?: string;
    signal?: AbortSignal;
}
export interface RenameOptions {
    rename?: (source: string, destination: string) => Promise<void>;
    maxAttempts?: number;
    delayMs?: number;
}
export interface MutationOptions extends ScopeOptions {
    /** 已登记的工作区路径列表（来自工作区登记表）；缺省表示不允许写项目。 */
    registeredWorkspaces?: string[];
    repositoryEntryOnly?: boolean;
    repositoryTrash?: { id: string; repository: { id: string; path: string } };
    /** 内部目录副本回收凭据，不从 HTTP 请求体读取。 */
    catalogTrash?: { id: string; ids: string[] };
    repositoryRestore?: boolean;
    root?: RootInput;
    renameOptions?: RenameOptions;
    conflict?: string;
    dryRun?: boolean;
    /** 内部安装事务在文件复制前持久化意图，不接受请求体回调。 */
    beforeImport?: (pending: ImportPending[], conflicts: ImportConflict[], failed: ImportFailure[]) => Promise<void>;
}
export interface UploadInput {
    name?: string;
    zip?: string;
    entries?: {
        path: string;
        data: string;
    }[];
}
export interface CreateInput {
    name?: string;
    description?: string;
    body?: string;
}
export interface ImportCandidate {
    source: string;
    kebab: string;
    rawName: string;
    isDir: boolean;
}
export interface ImportPending {
    name: string;
    source: string;
    isDir: boolean;
    dest: string;
}
export interface ImportConflict {
    name: string;
    source: string;
    isDir: boolean;
    paths: string[];
}
export interface ImportFailure extends Diagnostic {
    source: string;
    error: string;
}
export interface ImportResult extends Diagnostic {
    ok?: boolean;
    kind?: string;
    imported?: {
        name: string;
        overwritten: boolean;
        warnings: Diagnostic[];
    }[];
    skipped?: {
        name: string;
        source: string;
    }[];
    failed?: ImportFailure[];
    pending?: ImportPending[];
    conflicts?: ImportConflict[];
}

/** 回收站条目：删除时记下来源位置，恢复时按它放回原处。 */
export interface TrashItem {
    id: string;
    name: string;
    deletedAt: string;
    repository?: { id: string; path: string };
    catalog?: string[];
    root?: { key: string; scope: string; label: string; localeKey?: string; projectRoot?: string; projectName?: string; kind?: string };
    entries: string[];
}
export interface ProjectRef {
    root?: string;
    name?: string;
    workspaceCwds?: string[];
}
/** 界面一次拉取的全量视图：来源（含技能）、可写位置、项目、回收站与警告。 */
export interface Snapshot {
    roots: RootView[];
    /** 创建、导入、仓库安装共用的用户级写入位置，由后端校验过可写性。 */
    writeDestinations: RepositoryDestination[];
    projects: ProjectRef[];
    summary: { total: number; issues: number };
    trash: TrashItem[];
    warnings: Diagnostic[];
}

/** 工作区折叠行：子目录与仓库根解析到同一项目根时合并成一行。 */
export interface WorkspaceRow {
  name: string;
  path: string;
  projectRoot?: string;
  registeredPaths: string[];
  available: boolean;
  errorCode?: string;
  skillCount: number;
  /** 其中软链接指向别处的技能数；界面隐藏链接的技能时据此扣除。 */
  linkedCount: number;
}
