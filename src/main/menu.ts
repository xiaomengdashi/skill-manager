import { Menu, type MenuItemConstructorOptions } from "electron";
import type { AppCommand } from "../shared/ipc";

type Language = "zh" | "en";

const TEXT: Record<Language, Record<string, string>> = {
  zh: {
    file: "文件", newSkill: "新建技能", importSkill: "导入技能…", addWorkspace: "添加工作区…", settings: "设置…",
    view: "视图", refresh: "刷新", search: "搜索",
  },
  en: {
    file: "File", newSkill: "New Skill", importSkill: "Import Skill…", addWorkspace: "Add Workspace…", settings: "Settings…",
    view: "View", refresh: "Refresh", search: "Search",
  },
};

export function buildMenu(language: Language, send: (command: AppCommand) => void, devTools: boolean) {
  const t = TEXT[language];
  const mac = process.platform === "darwin";
  const template: MenuItemConstructorOptions[] = [
    ...(mac ? [{ role: "appMenu" } satisfies MenuItemConstructorOptions] : []),
    {
      label: t.file,
      submenu: [
        { label: t.newSkill, accelerator: "CmdOrCtrl+N", click: () => send("new-skill") },
        { label: t.importSkill, accelerator: "CmdOrCtrl+O", click: () => send("import-skill") },
        { label: t.addWorkspace, accelerator: "CmdOrCtrl+Shift+O", click: () => send("add-workspace") },
        { type: "separator" },
        { label: t.settings, accelerator: "CmdOrCtrl+,", click: () => send("open-settings") },
        { type: "separator" },
        mac ? { role: "close" } : { role: "quit" },
      ],
    },
    { role: "editMenu" },
    {
      label: t.view,
      submenu: [
        { label: t.refresh, accelerator: "CmdOrCtrl+R", click: () => send("refresh") },
        { label: t.search, accelerator: "CmdOrCtrl+K", click: () => send("focus-search") },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
        ...(devTools ? ([{ type: "separator" }, { role: "toggleDevTools" }] satisfies MenuItemConstructorOptions[]) : []),
      ],
    },
    { role: "windowMenu" },
  ];
  return Menu.buildFromTemplate(template);
}
