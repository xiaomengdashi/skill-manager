import { appendFile, mkdir, rename, rm, stat } from "node:fs/promises";
import { dirname } from "node:path";
import type { Log } from "../shared/types";
import { logPath } from "./paths";

const MAX_LOG_BYTES = 1 << 20;

/** JSONL 日志：串行追加，超过 1 MiB 轮转一次。日志失败永远不阻塞主流程。 */
export function createLog(): Log {
  let queue: Promise<void> = Promise.resolve();
  return async (event, detail) => {
    queue = queue.then(async () => {
      try {
        const file = logPath();
        await mkdir(dirname(file), { recursive: true });
        const current = await stat(file).catch(() => null);
        if (current && current.size >= MAX_LOG_BYTES) {
          await rm(`${file}.1`, { force: true });
          await rename(file, `${file}.1`);
        }
        await appendFile(file, `${JSON.stringify({ ts: new Date().toISOString(), event, detail })}\n`, "utf8");
      } catch {
        /* 日志失败不阻塞主流程 */
      }
    });
    await queue;
  };
}
