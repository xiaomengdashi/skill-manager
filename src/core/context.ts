import { isAbsolute } from "node:path";

/**
 * core 运行所需的外部输入。主进程启动时配置一次，测试在每个用例里传入临时目录。
 * 一个进程同一时刻只有一份有效配置；重新配置会通知各模块丢弃缓存。
 */
export interface CoreConfig {
  /** 用户主目录（~）。各 Agent 的用户级技能目录都相对它解析。 */
  homeDir: string;
  /** 管理器自己的数据目录（Electron 的 userData）。 */
  dataDir: string;
  /** 安装 Agent 应用的目录，用来找它们随包附带的内置技能；默认 macOS 的 /Applications。测试里指向沙盒。 */
  appsDir?: string;
}

let current: CoreConfig | null = null;
const listeners = new Set<() => void>();

export function configureCore(config: CoreConfig) {
  if (!isAbsolute(config.homeDir) || !isAbsolute(config.dataDir)) {
    throw new Error("homeDir 与 dataDir 必须是绝对路径");
  }
  current = { homeDir: config.homeDir, dataDir: config.dataDir, ...(config.appsDir ? { appsDir: config.appsDir } : {}) };
  for (const listener of listeners) listener();
}

export function coreConfig(): CoreConfig {
  if (!current) throw new Error("core 尚未配置：请先调用 createCore() 或 configureCore()");
  return current;
}

/** 配置变化时回调，供带缓存的模块失效。返回取消订阅函数。 */
export function onCoreConfigured(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
