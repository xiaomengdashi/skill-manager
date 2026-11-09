import { join } from "node:path";
import { coreConfig } from "./context";

/** 用户主目录。 */
export function homePath() {
  return coreConfig().homeDir;
}

/** Agent 应用的安装目录。 */
export function appsPath() {
  return coreConfig().appsDir ?? "/Applications";
}

/** 公共 Agent 目录（~/.agents），其下的 skills 是唯一可写的用户级来源。 */
export function agentsHome() {
  return join(homePath(), ".agents");
}

/** 管理器数据目录：状态、来源配置、仓库记录、回收站、备份、日志都在这里。 */
export function managerHomePath() {
  return coreConfig().dataDir;
}

export function managerStatePath() {
  return join(managerHomePath(), "state.json");
}

export function trashRootPath() {
  return join(managerHomePath(), "trash");
}

export function logPath() {
  return join(managerHomePath(), "agent-skills-manager.log");
}
