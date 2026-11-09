import type { AppApi } from "../shared/ipc";

declare global {
  interface Window {
    /** 由 preload 通过 contextBridge 注入，是渲染进程访问主进程的唯一入口。 */
    api: AppApi;
  }
}

export {};
