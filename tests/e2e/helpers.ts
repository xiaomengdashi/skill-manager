import { _electron as electron, type ElectronApplication, type Page } from "@playwright/test";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "../..");

export interface Fixture {
  root: string;
  home: string;
  userData: string;
  project: string;
  cleanup: () => Promise<void>;
}

const skill = (name: string, description: string, body: string) => `---\nname: ${name}\ndescription: ${description}\n---\n\n${body}\n`;

async function put(dir: string, name: string, description: string, body: string) {
  await mkdir(join(dir, name), { recursive: true });
  await writeFile(join(dir, name, "SKILL.md"), skill(name, description, body));
}

/** 一份逼真的临时 HOME：多个 Agent、带问题的技能、软链接，以及一个已登记的项目。 */
export async function createFixture({ withEmptyAgents = true }: { withEmptyAgents?: boolean } = {}): Promise<Fixture> {
  const root = await mkdtemp(join(await realpath(tmpdir()), "asm-e2e-"));
  const home = join(root, "home");
  const userData = join(root, "userData");
  const project = join(root, "projects", "acme-api");
  const agents = join(home, ".agents", "skills");

  await put(
    agents,
    "code-review-helper",
    "Use when reviewing a pull request or a diff. Checks correctness first, then clarity, then style.",
    `# Code review helper

Review the change in this order, and stop at the first real problem you find.

## What to check

1. **Correctness.** Does the code do what the description says? Trace one input end to end.
2. **Failure modes.** What happens on empty input, a timeout, or a partial write?
3. **Clarity.** Could a new teammate follow it without asking you?

> Prefer one precise comment over five vague ones.

## Output format

| Section | Content |
| --- | --- |
| Summary | One sentence on the change |
| Blocking | Problems that must be fixed |
| Suggestions | Optional improvements |

\`\`\`bash
git diff --stat main...HEAD
\`\`\`
`,
  );
  await put(agents, "release-notes", "Draft user-facing release notes from a list of merged pull requests.", "Group changes by what the reader can now do, not by file.");
  await put(agents, "commit-message-writer", "Write a conventional commit message from the staged diff.", "Subject line under 72 characters, imperative mood.");
  await put(agents, "db-migration-checklist", "Walk through a safe database migration: backfill, deploy, cleanup.", "Never drop a column in the same release that stops writing it.");
  await mkdir(join(agents, "scratch-notes"), { recursive: true });
  await writeFile(join(agents, "scratch-notes", "SKILL.md"), "只是随手记的几行笔记，没有 frontmatter。\n");

  await put(join(home, ".claude", "skills"), "pdf-forms", "Fill and extract data from PDF forms.", "Use a form-aware library; never regenerate the document by hand.");
  await put(join(home, ".claude", "skills"), "frontend-design", "Guidance for distinctive, intentional visual design.", "Choose a point of view before choosing components.");
  await put(join(home, ".codex", "skills"), "test-writer", "Write focused tests for a function or module.", "One behaviour per test; name the behaviour, not the method.");
  await put(join(home, ".codex", "skills"), "shell-safety", "Review shell commands for destructive or irreversible effects.", "Quote every variable. Prefer dry runs.");
  await put(join(home, ".cursor", "skills"), "rules-migration", "Migrate legacy editor rules into skills.", "Move one rule at a time and keep the old file until verified.");
  await symlink(join(agents, "code-review-helper"), join(home, ".codex", "skills", "code-review-helper"), process.platform === "win32" ? "junction" : undefined);
  if (withEmptyAgents) {
    // 一个目录存在但是空的 Agent，和一个目录里只有链接的 Agent：默认都不该出现在侧栏里
    await mkdir(join(home, ".gemini", "skills"), { recursive: true });
    await mkdir(join(home, ".config", "opencode", "skills"), { recursive: true });
    await symlink(join(agents, "release-notes"), join(home, ".config", "opencode", "skills", "release-notes"), process.platform === "win32" ? "junction" : undefined);
  }

  await mkdir(join(project, ".git"), { recursive: true });
  await put(join(project, ".agents", "skills"), "openapi-sync", "Keep the OpenAPI document and the route handlers in sync.", "Regenerate the client after any change to a response schema.");

  await mkdir(userData, { recursive: true });
  await writeFile(join(userData, "state.json"), JSON.stringify({ version: 1, workspaces: [project] }));

  return { root, home, userData, project, cleanup: () => rm(root, { recursive: true, force: true }) };
}

export interface Launched {
  app: ElectronApplication;
  page: Page;
  close: () => Promise<void>;
}

export async function launch(fixture: Fixture): Promise<Launched> {
  // 设置 ASM_E2E_APP 为打包产物里的可执行文件路径，就能对「真正打出来的应用」跑同一套测试。
  const packaged = process.env.ASM_E2E_APP;
  const app = await electron.launch({
    ...(packaged ? { executablePath: resolve(ROOT, packaged) } : {}),
    args: [...(packaged ? [] : [ROOT]), `--user-data-dir=${fixture.userData}`],
    env: { ...process.env, HOME: fixture.home, USERPROFILE: fixture.home },
  });
  const page = await app.firstWindow();
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.waitForSelector(".sidebar");
  return { app, page, close: () => app.close() };
}
