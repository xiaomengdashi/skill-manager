import type { Failure } from "../../../shared/ipc";
import codesEn from "./codes.en.json";
import codesZh from "./codes.zh.json";
import { ui } from "./ui";

export type Lang = "zh" | "en";
export type Params = Record<string, string | number | null | undefined>;

// 错误码、诊断与来源名称（从旧词典提取）+ 界面自己的文案。
const dictionaries: Record<Lang, Record<string, string>> = {
  zh: { ...codesZh, ...ui.zh },
  en: { ...codesEn, ...ui.en },
};

export function hasKey(lang: Lang, key: string) {
  return key in dictionaries[lang] || key in dictionaries.zh;
}

export function translate(lang: Lang, key: string, params?: Params): string {
  const singular = lang === "en" && params?.count === 1 ? dictionaries.en[`${key}.one`] : undefined;
  const template = singular ?? dictionaries[lang][key] ?? dictionaries.zh[key] ?? key;
  return template.replace(/\{(\w+)\}/g, (_, name: string) => String(params?.[name] ?? ""));
}

export function resolveLanguage(setting: "system" | "zh" | "en"): Lang {
  if (setting !== "system") return setting;
  return navigator.language.toLowerCase().startsWith("zh") ? "zh" : "en";
}

/** 把失败信封翻成一句人话：有错误码就查词典，没有就回退到原始消息。 */
export function explain(lang: Lang, failure: Pick<Failure, "code" | "params" | "error">): string {
  const params = { ...(failure.params as Params | undefined), error: failure.error };
  if (failure.code && hasKey(lang, failure.code)) return translate(lang, failure.code, params);
  return failure.error || translate(lang, "error.unknown");
}

/** 技能目录里的相对时间（"3 天前"）。 */
export function formatDate(lang: Lang, iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(lang === "zh" ? "zh-CN" : "en-US", { dateStyle: "medium", timeStyle: "short" }).format(date);
}
