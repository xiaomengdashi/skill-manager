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
