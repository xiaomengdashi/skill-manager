import { homedir } from "node:os";
import { join } from "node:path";
import { app, BrowserWindow, Menu, nativeImage, nativeTheme, shell } from "electron";
import iconPath from "../../build/icon.png?asset";
import { createCore } from "../core";
import type { AppCommand, Settings } from "../shared/ipc";
import { registerIpc } from "./ipc";
import { buildMenu } from "./menu";
import { createSettings } from "./settings";

/** 开发时 electron-vite 注入 dev server 地址；打包后为空，直接加载本地文件。 */
const DEV_URL = process.env["ELECTRON_RENDERER_URL"];
const isMac = process.platform === "darwin";

/** 项目的 logo：Windows / Linux 的窗口图标，以及开发时 macOS 的 Dock 图标（打包后 macOS 的图标来自应用包本身）。 */
const appIcon = nativeImage.createFromPath(iconPath);

let mainWindow: BrowserWindow | null = null;

const isTrustedUrl = (url: string) => (DEV_URL ? url.startsWith(DEV_URL) : url.startsWith("file://"));

function openExternalSafely(url: string) {
  try {
    if (new URL(url).protocol === "https:") void shell.openExternal(url);
  } catch {
    /* 无效链接直接忽略 */
  }
}

function createWindow() {
  const window = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 980,
    minHeight: 620,
    show: false,
    title: "Agent Skills Manager",
    ...(appIcon.isEmpty() ? {} : { icon: appIcon }),
    backgroundColor: isMac ? "#00000000" : nativeTheme.shouldUseDarkColors ? "#171717" : "#f7f6f3",
    // macOS：隐藏标题栏、红绿灯内嵌，侧栏使用系统毛玻璃；Windows 保留系统标题栏。
    ...(isMac
      ? { titleBarStyle: "hiddenInset" as const, trafficLightPosition: { x: 18, y: 17 }, vibrancy: "sidebar" as const, visualEffectState: "followWindow" as const }
      : { autoHideMenuBar: true }),
    webPreferences: {
      preload: join(import.meta.dirname, "../preload/index.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
    },
  });
  window.once("ready-to-show", () => window.show());
  window.on("closed", () => {
    if (mainWindow === window) mainWindow = null;
  });
  // 页面里的任何外链都交给系统浏览器（仅 https），应用窗口本身不跳转。
  window.webContents.setWindowOpenHandler(({ url }) => {
    openExternalSafely(url);
    return { action: "deny" };
  });
  window.webContents.on("will-navigate", (event, url) => {
    if (isTrustedUrl(url)) return;
    event.preventDefault();
    openExternalSafely(url);
  });
  if (DEV_URL) void window.loadURL(DEV_URL);
  else void window.loadFile(join(import.meta.dirname, "../renderer/index.html"));
  mainWindow = window;
  return window;
}

function start() {
  void app.whenReady().then(async () => {
    const dataDir = app.getPath("userData");
    const core = createCore({ homeDir: homedir(), dataDir });
    const settings = createSettings(join(dataDir, "settings.json"));
    await settings.load();
    nativeTheme.themeSource = settings.get().theme;

    const send = (command: AppCommand) => mainWindow?.webContents.send("app:command", command);
    const languageOf = (value: Settings["language"]) => (value === "system" ? (app.getLocale().toLowerCase().startsWith("zh") ? "zh" : "en") : value);
    const applyMenu = (value: Settings) => Menu.setApplicationMenu(buildMenu(languageOf(value.language), send, !app.isPackaged));
    applyMenu(settings.get());

    // 开发时没有打包好的 .app，Dock 里会是 Electron 自带的图标，换成 logo。
    if (isMac && !app.isPackaged && !appIcon.isEmpty()) app.dock?.setIcon(appIcon);

    registerIpc({ core, settings, getWindow: () => mainWindow, isTrustedUrl, onSettingsChanged: applyMenu });
    createWindow();
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });
  app.on("second-instance", () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });
  app.on("window-all-closed", () => {
    if (!isMac) app.quit();
  });
}

// 一个用户同一时刻只允许一个实例，避免两个进程同时写同一份状态。
if (app.requestSingleInstanceLock()) start();
else app.quit();
