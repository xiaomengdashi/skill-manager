import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { configureCore } from "../../src/core/context";

/** 每个 Agent 的用户级目录相对 home 的位置，与 src/core/sources/agents.ts 的来源表一致。 */
const AGENT_HOMES: Record<string, string[]> = {
  CODEX: [".codex"],
  CLAUDE: [".claude"],
  GEMINI: [".gemini"],
  OPENCODE: [".config", "opencode"],
  CURSOR: [".cursor"],
  COPILOT: [".copilot"],
  WINDSURF: [".codeium", "windsurf"],
  WINDSURF_USER: [".windsurf"],
  TRAE: [".trae"],
  TRAE_CN: [".trae-cn"],
  OPENCLAW: [".openclaw"],
  CLAWDBOT: [".clawdbot"],
  ROO: [".roo"],
  CODEBUDDY: [".codebuddy"],
  WORKBUDDY: [".workbuddy"],
  QODER: [".qoder"],
  QODER_CN: [".qoder-cn"],
  LINGMA: [".lingma"],
  ANTIGRAVITY: [".gemini", "config"],
};

export interface Sandbox {
  root: string;
  home: string;
  data: string;
  /** 各 Agent 的「主目录」（其下的 skills 才是技能目录），键沿用旧测试里的环境变量名。 */
  env: Record<string, string>;
  cleanup: () => Promise<void>;
}

/** 创建隔离的 home 与数据目录并配置 core；所有测试都在临时目录里跑，不碰真实用户目录。 */
export async function createSandbox(root?: string): Promise<Sandbox> {
  const base = root ?? (await mkdtemp(join(await realpath(tmpdir()), "asm-")));
  const home = join(base, "user");
  const data = join(base, "manager");
  await mkdir(home, { recursive: true });
  configureCore({ homeDir: home, dataDir: data, appsDir: join(base, "Applications") });
  const env: Record<string, string> = { HOME: home, USERPROFILE: home, ASM_HOME: data, ASM_AGENTS_HOME: join(home, ".agents") };
  for (const [key, segments] of Object.entries(AGENT_HOMES)) env[`ASM_${key}_HOME`] = join(home, ...segments);
  return { root: base, home, data, env, cleanup: () => rm(base, { recursive: true, force: true }) };
}

export const skillText = (name: string, description = "测试技能") => `---\nname: ${name}\ndescription: ${description}\n---\n正文\n`;

/** 在 root 下写一个 bundle 形态的技能（<root>/<name>/SKILL.md），返回 SKILL.md 路径。 */
export async function writeSkill(root: string, name: string, text = skillText(name)) {
  const dir = join(root, name);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "SKILL.md"), text);
  return join(dir, "SKILL.md");
}
