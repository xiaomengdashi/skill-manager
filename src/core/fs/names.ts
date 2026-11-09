import { validDiscoveryName } from "../skills/discovery";

export const KEBAB_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const WINDOWS_DEVICE_NAME_RE =
  /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i;

export const MAX_ENTRY_NAME_LENGTH = 128;

// ── 命名规整 ────────────────────────────────────────────────────────────────

/** 尽量把英文变体规整为 kebab-case；包含非 ASCII 字符或无法生成合法名称时返回空串。 */
export function toKebab(s: string) {
  let t = String(s).trim();
  if (t === "" || /[^\x00-\x7F]/.test(t)) return "";
  t = t.replace(/([a-z0-9])([A-Z])/g, "$1-$2"); // camelCase 边界
  t = t.toLowerCase();
  t = t.replace(/[\s_.]+/g, "-");
  t = t.replace(/[^a-z0-9-]/g, "-");
  t = t.replace(/-+/g, "-").replace(/^-+|-+$/g, "");
  return t;
}

export function validStateSkillName(name: unknown): name is string {
  return validDiscoveryName(name);
}
