import { contextBridge, ipcRenderer, webUtils } from "electron";
import type { AppApi, AppCommand } from "../shared/ipc";

const COMMAND_EVENT = "app:command";

/** 渲染进程能碰到的全部原生能力：一个类型化的 invoke、拖入文件的路径、菜单命令订阅。 */
const api: AppApi = {
  invoke: ((channel: string, input?: unknown) => ipcRenderer.invoke(channel, input)) as AppApi["invoke"],
  pathForFile: (file) => webUtils.getPathForFile(file),
  onCommand(handler) {
    const listener = (_event: Electron.IpcRendererEvent, command: AppCommand) => handler(command);
    ipcRenderer.on(COMMAND_EVENT, listener);
    return () => {
      ipcRenderer.removeListener(COMMAND_EVENT, listener);
    };
  },
  platform: process.platform as AppApi["platform"],
};

contextBridge.exposeInMainWorld("api", api);
