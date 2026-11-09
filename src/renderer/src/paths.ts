/** 把用户主目录缩写成 ~，让界面里的路径更短、更容易扫读。只用于显示，复制与操作仍用完整路径。 */
export function shortPath(path: string, home?: string) {
  if (!home) return path;
  const separator = path.includes("\\") ? "\\" : "/";
  if (path === home) return "~";
  return path.startsWith(home + separator) ? `~${path.slice(home.length)}` : path;
}
