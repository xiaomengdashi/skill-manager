import { readFileSync } from "node:fs";
import { promises as fs } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import type { OperationError } from "../../shared/types";
import { comparisonPath, isProtectedSystemPath, isSameOrDescendant } from "../fs/path";
import { homePath, managerHomePath, managerStatePath } from "../paths";
import { invalidManagerStateWrite, normalizeWorkspaces, readManagerState, validManagerStateDocument, writeManagerState } from "../store";
import { sameWorkspace } from "./index";

/**
 * 已登记的工作区（绝对路径）。同步读取：仓库安装等流程需要同步拿到列表，状态文件很小。
 * 文件缺失或损坏时返回空列表，此时项目级写入一律被拒绝。
 */
export function registeredWorkspaces(): string[] {
  try {
    const raw: unknown = JSON.parse(readFileSync(managerStatePath(), "utf8"));
    return validManagerStateDocument(raw) ? normalizeWorkspaces(raw.workspaces) : [];
  } catch {
    return [];
  }
}

function invalidPath(path: unknown): OperationError {
  return { ok: false, code: "error.workspace.invalid", error: "工作区必须是已存在的绝对路径目录", params: { path: String(path ?? "") } };
}

export async function addWorkspace(input: unknown): Promise<{ workspaces: string[] } | OperationError> {
  if (typeof input !== "string" || !input.trim() || !isAbsolute(input.trim())) return invalidPath(input);
  const path = resolve(input.trim());
  const info = await fs.stat(path).catch(() => null);
  if (!info || !info.isDirectory()) return invalidPath(path);
  const [candidate, homeReal, managerHome] = await Promise.all([
    comparisonPath(path),
    comparisonPath(homePath()),
    comparisonPath(managerHomePath()),
  ]);
  if (
    isProtectedSystemPath(candidate, homeReal) ||
    isSameOrDescendant(managerHome, candidate) ||
    isSameOrDescendant(candidate, managerHome)
  ) {
    return {
      ok: false,
      code: "error.workspace.protected",
      error: `不能把系统目录、用户主目录或管理器数据目录添加为工作区: ${path}`,
      params: { path },
    };
  }
  const ready = await readManagerState();
  if (!ready.writable) return invalidManagerStateWrite();
  const known = ready.state.workspaces;
  if (!known.some((item) => sameWorkspace(item, path))) {
    ready.state.workspaces = [...known, path];
    await writeManagerState(ready.state);
  }
  return { workspaces: ready.state.workspaces };
}

export async function removeWorkspace(input: unknown): Promise<{ workspaces: string[] } | OperationError> {
  if (typeof input !== "string" || !input.trim()) return invalidPath(input);
  const ready = await readManagerState();
  if (!ready.writable) return invalidManagerStateWrite();
  const next = ready.state.workspaces.filter((item) => !sameWorkspace(item, input.trim()));
  if (next.length !== ready.state.workspaces.length) {
    ready.state.workspaces = next;
    await writeManagerState(ready.state);
  }
  return { workspaces: next };
}
