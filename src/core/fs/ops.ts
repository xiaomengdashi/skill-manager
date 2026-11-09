import type { CodedError, DiscoveredEntry, OperationError, RenameOptions } from "../../shared/types";
import { entryPath } from "../skills/scan";
import { lstatOrNull } from "./path";
import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import { basename, dirname, join } from "node:path";

export const TRANSIENT_RENAME_CODES = new Set(["EACCES", "EBUSY", "EPERM"]);

/** 同目录临时文件加 rename，避免写入中断时截断原 SKILL.md。 */
/** Windows 上杀毒软件或索引器可能短暂占用目录；只重试明确可恢复的 rename 错误。 */
export async function renameWithRetry(source: string, destination: string, options: RenameOptions = {}) {
  const rename =
    typeof options.rename === "function" ? options.rename : fs.rename;
  const maxAttempts =
    Number.isInteger(options.maxAttempts) && options.maxAttempts! > 0
      ? options.maxAttempts!
      : 6;
  const delayMs =
    Number.isFinite(options.delayMs) && options.delayMs! >= 0
      ? options.delayMs!
      : 40;
  for (let attempt = 1; ; attempt++) {
    try {
      return await rename(source, destination);
    } catch (caught) { const error = caught as CodedError;
      if (
        !TRANSIENT_RENAME_CODES.has(error && error.code || "") ||
        attempt >= maxAttempts
      )
        throw error;
      await new Promise((resolvePromise) =>
        setTimeout(resolvePromise, delayMs * attempt),
      );
    }
  }
}

export async function removeMovedPath(path: string) {
  const st = await lstatOrNull(path);
  if (!st) return;
  if (st.isDirectory() && !st.isSymbolicLink())
    await fs.rm(path, { recursive: true, force: false });
  else await fs.unlink(path);
}

/** rename 跨盘返回 EXDEV 时：先完整复制，再在源盘原子隐藏源条目，最后清理隐藏副本。 */
export async function movePathWithFallback(source: string, destination: string, options: RenameOptions = {}) {
  try {
    await renameWithRetry(source, destination, options);
    return { copied: false, cleanupError: null };
  } catch (caught) { const error = caught as CodedError;
    if (!error || error.code !== "EXDEV") throw error;
  }

  const quarantine = join(
    dirname(source),
    `.${basename(source)}.dssm-move-${randomUUID()}`,
  );
  try {
    await fs.cp(source, destination, {
      recursive: true,
      dereference: false,
      errorOnExist: true,
      force: false,
      verbatimSymlinks: true,
    });
    // 源与 quarantine 位于同一目录；成功后原技能名立即消失，避免递归删除留下半份可见条目。
    await renameWithRetry(source, quarantine, options);
  } catch (caught) { const error = caught as CodedError;
    await removeMovedPath(destination).catch(() => undefined);
    throw error;
  }

  let cleanupError = null;
  try {
    await removeMovedPath(quarantine);
  } catch (caught) { const error = caught as CodedError;
    cleanupError = error;
  }
  return { copied: true, cleanupError, quarantine };
}

export async function writeFileAtomically(path: string, content: string) {
  const temp = join(
    dirname(path),
    `.${basename(path)}.dssm-${randomUUID()}.tmp`,
  );
  try {
    await fs.writeFile(temp, content, "utf8");
    await fs.rename(temp, path);
  } catch (caught) { const error = caught as CodedError;
    await fs.rm(temp, { force: true }).catch(() => undefined);
    throw error;
  }
}

// ── 条目定位 / 扫描 ─────────────────────────────────────────────────────────

export function linkedWriteError(path: string): OperationError {
  return {
    ok: false,
    error: `目录链接不能删除或覆盖: ${path}`,
    code: "error.skill.linked",
    params: { path },
  };
}

export async function readlinkOrNull(path: string) {
  try {
    return await fs.readlink(path);
  } catch {
    return null;
  }
}

/** 目录软链接，或 Windows 上 readlink 能解开的 junction。文件链接和普通目录不是。 */
export async function isDirectoryLink(path: string) {
  const st = await lstatOrNull(path);
  if (!st) return false;
  if (st.isSymbolicLink()) {
    try {
      return (await fs.stat(path)).isDirectory();
    } catch {
      return false;
    }
  }
  if (process.platform !== "win32" || !st.isDirectory()) return false;
  return (await readlinkOrNull(path)) !== null;
}

/**
 * 可写根的顶层目录链接。只接受指向目录、且 SKILL.md 本身是普通文件的 bundle。
 * 不是目录链接时返回 null，调用方继续按真实目录处理。
 */
export async function linkedDirectoryBundle(directory: string, name: string): Promise<DiscoveredEntry | null> {
  const bundlePath = entryPath(directory, name);
  if (bundlePath === null || !(await isDirectoryLink(bundlePath))) return null;
  const docPath = join(bundlePath, "SKILL.md");
  const docStat = await lstatOrNull(docPath);
  if (!docStat?.isFile() || docStat.isSymbolicLink()) return null;
  return {
    kind: "bundle",
    docPath,
    entryPath: bundlePath,
    realDocPath: await fs.realpath(docPath),
    realEntryPath: await fs.realpath(bundlePath),
    linked: true,
  };
}
