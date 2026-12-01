import { promises as fs } from "node:fs";
import { basename, dirname, isAbsolute, relative, resolve, sep } from "node:path";

/** 判断 child 是否与 parent 相同或位于其内部。跨盘符时 relative 会返回绝对路径。 */
export function isSameOrDescendant(parent: string, child: string) {
  const rel = relative(resolve(parent), resolve(child));
  return (
    rel === "" ||
    (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(`..${sep}`))
  );
}

/** 解析真实路径；中间若有目录链接，按落地目录比较重叠。 */
export async function resolvedPath(path: string) {
  try {
    return await fs.realpath(path);
  } catch {
    return resolve(path);
  }
}

/** 即使末级路径尚不存在，也解析最近既存祖先中的链接，供权限域重叠判断。 */
export async function comparisonPath(path: string) {
  let current = resolve(path);
  const missing = [];
  for (;;) {
    try {
      return resolve(await fs.realpath(current), ...missing);
    } catch {
      const parent = dirname(current);
      if (parent === current) return resolve(path);
      missing.unshift(basename(current));
      current = parent;
    }
  }
}

/** 两个路径重叠时，覆盖导入可能删除自身来源，必须拒绝。 */
export async function pathsOverlap(a: string, b: string) {
  const left = await resolvedPath(a);
  const right = await resolvedPath(b);
  return isSameOrDescendant(left, right) || isSameOrDescendant(right, left);
}

/** 预解析技能根后的根内校验，供逐条目扫描复用同一次 realpath，减少重复 IO。 */
export async function isInsideResolvedRoot(rootReal: string, path: string) {
  return isSameOrDescendant(rootReal, await resolvedPath(path));
}

export function pathIdentity(path: string) {
  const canonical = resolve(path);
  return process.platform === "win32" ? canonical.toLowerCase() : canonical;
}

export async function lstatOrNull(path: string) {
  try {
    return await fs.lstat(path);
  } catch {
    return null;
  }
}

const PROTECTED_SUBTREES_POSIX = [
  "/System",
  "/Library",
  "/Applications",
  "/usr",
  "/bin",
  "/sbin",
  "/etc",
  "/private/etc",
  "/dev",
  "/proc",
  "/sys",
  "/cores",
];

const PROTECTED_EXACT_POSIX = new Set(
  [
    "/Users",
    "/home",
    "/Volumes",
    "/opt",
    "/var",
    "/private",
    "/private/var",
    "/tmp",
    "/private/tmp",
  ].map((p) => (process.platform === "darwin" ? p.toLowerCase() : p)),
);

function normalizeForPlatform(path: string) {
  const canonical = resolve(path);
  return process.platform === "win32" || process.platform === "darwin"
    ? canonical.toLowerCase()
    : canonical;
}

/**
 * 判断规范化后的绝对路径是否指向文件系统根目录、用户主目录本身，或操作系统受保护目录。
 * 避免把系统目录、根目录或主目录误设为自定义技能来源、覆盖目录或项目工作区。
 */
export function isProtectedSystemPath(resolvedCandidate: string, resolvedHome?: string): boolean {
  const canonical = resolve(resolvedCandidate);
  if (dirname(canonical) === canonical) return true;

  const norm = normalizeForPlatform(canonical);
  if (resolvedHome && norm === normalizeForPlatform(resolvedHome)) return true;

  if (process.platform === "win32") {
    const winSubtrees = [
      process.env.SystemRoot || "C:\\Windows",
      process.env.ProgramFiles || "C:\\Program Files",
      process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)",
      process.env.ProgramData || "C:\\ProgramData",
    ];
    for (const root of winSubtrees) {
      if (isSameOrDescendant(normalizeForPlatform(root), norm)) return true;
    }
    const systemDrive = (process.env.SystemDrive || "C:").replace(/\\?$/, "\\");
    if (norm === normalizeForPlatform(resolve(systemDrive, "Users"))) return true;
    return false;
  }

  if (PROTECTED_EXACT_POSIX.has(norm)) return true;
  for (const subtree of PROTECTED_SUBTREES_POSIX) {
    if (isSameOrDescendant(normalizeForPlatform(subtree), norm)) return true;
  }
  return false;
}
