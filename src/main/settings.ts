import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { Settings } from "../shared/ipc";

const LANGUAGES: Settings["language"][] = ["system", "zh", "en"];
const THEMES: Settings["theme"][] = ["system", "light", "dark"];
const DEFAULTS: Settings = { language: "system", theme: "system" };

function normalize(value: unknown): Settings {
  const input = (value && typeof value === "object" ? value : {}) as Partial<Settings>;
  return {
    language: LANGUAGES.includes(input.language as Settings["language"]) ? (input.language as Settings["language"]) : DEFAULTS.language,
    theme: THEMES.includes(input.theme as Settings["theme"]) ? (input.theme as Settings["theme"]) : DEFAULTS.theme,
  };
}

/** 界面偏好（语言、主题）。文件损坏时回落默认值，下一次保存会覆盖它。 */
export function createSettings(file: string) {
  let current: Settings = { ...DEFAULTS };
  return {
    async load() {
      try {
        current = normalize(JSON.parse(await readFile(file, "utf8")));
      } catch {
        current = { ...DEFAULTS };
      }
      return current;
    },
    get: () => current,
    async set(patch: Partial<Settings>) {
      current = normalize({ ...current, ...patch });
      await mkdir(dirname(file), { recursive: true });
      const staging = `${file}.tmp`;
      await writeFile(staging, `${JSON.stringify(current, null, 2)}\n`, "utf8");
      await rename(staging, file);
      return current;
    },
  };
}

export type SettingsStore = ReturnType<typeof createSettings>;
