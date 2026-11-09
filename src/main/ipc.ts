import { stat } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { app, BrowserWindow, dialog, ipcMain, nativeTheme, shell, type IpcMainInvokeEvent } from "electron";
import { coreConfig, type Core } from "../core";
import type { AppInfo, Channel, ChannelInput, ChannelOutput, Failure, Result, Settings } from "../shared/ipc";
import type { CodedError } from "../shared/types";
import type { SettingsStore } from "./settings";

type AppChannel = Extract<Channel, `app.${string}` | `settings.${string}`>;
type AppHandlers = { [K in AppChannel]: (input: ChannelInput<K>) => Promise<ChannelOutput<K>> | ChannelOutput<K> };

interface Options {
  core: Core;
  settings: SettingsStore;
  /** 当前主窗口，用于把文件选择框挂到它上面。 */
  getWindow: () => BrowserWindow | null;
  /** 渲染进程本地页面的来源：开发时是 dev server，打包后是 file://。 */
  isTrustedUrl: (url: string) => boolean;
  /** 设置变化后通知主进程（重建菜单等）。 */
  onSettingsChanged: (settings: Settings) => void;
}

const coded = (message: string, code: string, params?: Record<string, unknown>) =>
  Object.assign(new Error(message), { code, ...(params ? { params } : {}) });

/** core 约定：业务失败返回 { ok: false, code, params, error }，成功直接返回数据。统一包成信封交给渲染端。 */
function toFailure(value: Record<string, unknown>): Failure {
  return {
    ok: false,
    ...(typeof value.code === "string" ? { code: value.code } : {}),
    ...(value.params && typeof value.params === "object" && !Array.isArray(value.params) ? { params: value.params as Record<string, unknown> } : {}),
    ...(typeof value.error === "string" ? { error: value.error } : {}),
  };
}

async function envelope(channel: string, core: Core, task: () => Promise<unknown> | unknown): Promise<Result<unknown>> {
  try {
    const value = await task();
    if (value && typeof value === "object" && (value as { ok?: unknown }).ok === false) return toFailure(value as Record<string, unknown>);
    return { ok: true, data: value };
  } catch (caught) {
    const error = caught as CodedError;
    if (error && typeof error.code === "string" && error.code.startsWith("error.")) {
      return toFailure({ code: error.code, params: error.params, error: error.message });
    }
    // 系统异常（ENOENT 等）：写日志，只把消息交给界面，不带堆栈。
    await core.log("ipc.error", { channel, message: String(error?.message ?? error) });
    return { ok: false, code: "error.internal", error: String(error?.message ?? error) };
  }
}

export function registerIpc({ core, settings, getWindow, isTrustedUrl, onSettingsChanged }: Options) {
  const guard = (event: IpcMainInvokeEvent) => {
    const url = event.senderFrame?.url ?? "";
    if (!isTrustedUrl(url)) throw coded("拒绝来自非本地页面的调用", "error.proto.forbidden");
  };

  const handlers: AppHandlers = {
    "app.info": (): AppInfo => ({
      name: app.getName(),
      version: app.getVersion(),
      platform: process.platform as AppInfo["platform"],
      homeDir: coreConfig().homeDir,
      dataDir: coreConfig().dataDir,
    }),
    "app.pick": async ({ mode, title }) => {
      const window = getWindow();
      const options: Electron.OpenDialogOptions = {
        ...(title ? { title } : {}),
        properties: mode === "folder" ? ["openDirectory", "createDirectory"] : ["openFile"],
        ...(mode === "file" ? { filters: [{ name: "Skill", extensions: ["zip", "md"] }] } : {}),
      };
      const result = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options);
      return result.canceled || !result.filePaths[0] ? null : result.filePaths[0];
    },
    "app.reveal": async ({ path }) => {
      if (typeof path !== "string" || !isAbsolute(path)) throw coded("路径必须是绝对路径", "error.proto.invalidParams", { path: String(path) });
      const info = await stat(path).catch(() => null);
      if (!info) throw coded(`路径不存在: ${path}`, "error.source.notFound", { path });
      if (info.isDirectory()) await shell.openPath(path);
      else shell.showItemInFolder(path);
      return null;
    },
    "app.openExternal": async ({ url }) => {
      let parsed: URL;
      try {
        parsed = new URL(String(url));
      } catch {
        throw coded("链接无效", "error.proto.invalidParams", { url: String(url) });
      }
      if (parsed.protocol !== "https:") throw coded("只允许打开 https 链接", "error.proto.forbidden", { url: String(url) });
      await shell.openExternal(parsed.toString());
      return null;
    },
    "settings.get": () => settings.get(),
    "settings.set": async (patch) => {
      const next = await settings.set(patch);
      nativeTheme.themeSource = next.theme;
      onSettingsChanged(next);
      return next;
    },
  };

  for (const [channel, handler] of Object.entries(core.handlers)) {
    ipcMain.handle(channel, (event, input) => {
      guard(event);
      return envelope(channel, core, () => (handler as (value: unknown) => Promise<unknown>)(input));
    });
  }
  for (const [channel, handler] of Object.entries(handlers)) {
    ipcMain.handle(channel, (event, input) => {
      guard(event);
      return envelope(channel, core, () => (handler as (value: unknown) => unknown)(input));
    });
  }
}
