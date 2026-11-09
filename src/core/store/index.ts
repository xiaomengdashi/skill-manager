import { promises as fs } from "node:fs";
import { isAbsolute } from "node:path";
import type { CodedError, ManagerState, StateResult } from "../../shared/types";
import { codedError } from "../errors";
import { validStateSkillName } from "../fs/names";
import { writeFileAtomically } from "../fs/ops";
import { managerHomePath, managerStatePath } from "../paths";
import { PROJECT_ROOT_KEY_RE } from "../sources/agents";
import { rootByKey } from "../sources/roots";

// ── 管理器自己的状态：分类与已登记的工作区。技能文件本身不在这里，也从不被它改写。 ──

export const CATEGORY_NAME_MAX = 24;
const MAX_WORKSPACES = 200;

export function defaultManagerState(): ManagerState {
  return {
    version: 1,
    categories: Object.create(null),
    categoryMembers: Object.create(null),
    categoryOrder: Object.create(null),
    workspaces: [],
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export function validManagerStateDocument(value: unknown): value is ManagerState {
  if (!isRecord(value) || value.version !== 1) return false;
  if (value.workspaces !== undefined && !Array.isArray(value.workspaces)) return false;
  for (const field of ["categories", "categoryMembers", "categoryOrder"] as const) {
    if (value[field] !== undefined && !isRecord(value[field])) return false;
  }
  return true;
}

export function normalizeWorkspaces(value: unknown) {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item === "string" && item.trim() && isAbsolute(item.trim())) seen.add(item.trim());
    if (seen.size >= MAX_WORKSPACES) break;
  }
  return [...seen];
}

export function normalizeManagerState(value: Partial<ManagerState> | undefined): ManagerState {
  const normalized = defaultManagerState();
  if (!isRecord(value)) return normalized;
  normalized.categories = normalizeCategories(value.categories);
  normalized.categoryMembers = normalizeCategoryMembers(value.categoryMembers, normalized.categories);
  normalized.categoryOrder = normalizeCategoryOrder(value.categoryOrder, normalized.categories);
  normalized.workspaces = normalizeWorkspaces(value.workspaces);
  return normalized;
}

export function categoryRootKey(key: string) {
  if (rootByKey(key) || PROJECT_ROOT_KEY_RE.test(key)) return key;
  return null;
}

export function normalizeCategories(value: ManagerState["categories"] | undefined) {
  const categories: ManagerState["categories"] = Object.create(null);
  if (!isRecord(value)) return categories;
  for (const [key, list] of Object.entries(value)) {
    if (!categoryRootKey(key) || !Array.isArray(list)) continue;
    const seen = new Set<string>();
    categories[key] = [];
    for (const item of list) {
      if (!isRecord(item)) continue;
      const id = typeof item.id === "string" ? item.id : "";
      const name = typeof item.name === "string" ? item.name.trim() : "";
      if (!/^[a-z0-9]{8,32}$/.test(id) || !name || name.length > CATEGORY_NAME_MAX || seen.has(id)) continue;
      seen.add(id);
      categories[key].push({ id, name });
    }
  }
  return categories;
}

export function normalizeCategoryMembers(value: ManagerState["categoryMembers"] | undefined, categories: ManagerState["categories"]) {
  const members: ManagerState["categoryMembers"] = Object.create(null);
  if (!isRecord(value)) return members;
  for (const [key, record] of Object.entries(value)) {
    if (!categoryRootKey(key) || !isRecord(record)) continue;
    const ids = new Set((categories[key] || []).map((item) => item.id));
    members[key] = Object.create(null);
    for (const [name, id] of Object.entries(record)) {
      if (validStateSkillName(name) && typeof id === "string" && ids.has(id)) members[key][name] = id;
    }
  }
  return members;
}

export function normalizeCategoryOrder(value: ManagerState["categoryOrder"] | undefined, categories: ManagerState["categories"]) {
  const order: ManagerState["categoryOrder"] = Object.create(null);
  if (!isRecord(value)) return order;
  for (const [key, groups] of Object.entries(value)) {
    if (!categoryRootKey(key) || !isRecord(groups)) continue;
    const validIds = new Set(["", ...(categories[key] || []).map((item) => item.id)]);
    order[key] = Object.create(null);
    for (const [id, names] of Object.entries(groups)) {
      if (!validIds.has(id) || !Array.isArray(names)) continue;
      order[key][id] = [...new Set(names.filter(validStateSkillName))];
    }
  }
  return order;
}

/** 读取状态。文件不存在是正常的空状态；文件存在但不可用则锁定写入，避免覆盖用户的数据。 */
export async function readManagerState(): Promise<StateResult> {
  try {
    const raw = await fs.readFile(managerStatePath(), "utf8");
    const parsed: unknown = JSON.parse(raw);
    if (!validManagerStateDocument(parsed)) throw codedError("invalid manager state schema", "error.state.invalid");
    return { state: normalizeManagerState(parsed), warning: null, writable: true };
  } catch (caught) {
    const error = caught as CodedError;
    if (error && error.code === "ENOENT") return { state: defaultManagerState(), warning: null, writable: true };
    return {
      state: defaultManagerState(),
      writable: false,
      warning: {
        code: "warning.state.invalid",
        params: { path: managerStatePath() },
        error: `管理器状态文件不可读，已锁定状态写入以免覆盖: ${managerStatePath()}`,
      },
    };
  }
}

export async function writeManagerState(value: ManagerState) {
  await fs.mkdir(managerHomePath(), { recursive: true });
  await writeFileAtomically(managerStatePath(), `${JSON.stringify(normalizeManagerState(value), null, 2)}\n`);
}

export function invalidManagerStateWrite() {
  return {
    ok: false as const,
    code: "error.state.invalid",
    params: { path: managerStatePath() },
    error: `管理器状态文件不可读，已拒绝覆盖: ${managerStatePath()}`,
  };
}
