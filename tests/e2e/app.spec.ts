import { expect, test } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { createFixture, launch, type Fixture, type Launched } from "./helpers";

let fixture: Fixture;
let session: Launched;

test.beforeAll(async () => {
  fixture = await createFixture();
  session = await launch(fixture);
  await mkdir("test-results/screens", { recursive: true });
});

test.afterAll(async () => {
  await session?.close();
  await fixture?.cleanup();
});

const shot = (name: string) => session.page.screenshot({ path: `test-results/screens/${name}.png` });

test("启动后列出各 Agent 的技能，并默认选中第一条", async () => {
  const { page } = session;
  await expect(page.locator(".row").first()).toBeVisible();
  await expect(page.getByRole("option", { name: /code-review-helper/ }).first()).toBeVisible();
  await expect(page.locator(".detail-name")).toBeVisible();
  // 设置里的来源、公共 Agent 与 Claude Code 都应作为分组出现
  await expect(page.locator(".group-name", { hasText: /公共 Agent|Shared Agent/ })).toBeVisible();
  await expect(page.locator(".group-name", { hasText: "Claude Code" })).toBeVisible();
  // 每个来源显示的是它自己的 logo（图片已加载），不是占位字母
  const logos = await page.locator(".group-head .tile-logo img").evaluateAll((images) => (images as unknown as { complete: boolean; naturalWidth: number }[]).map((image) => image.complete && image.naturalWidth > 0));
  expect(logos.length).toBeGreaterThanOrEqual(4);
  expect(logos.every(Boolean)).toBe(true);
  await shot("01-library");
});

test("链接的技能默认不显示；在设置里打开后各来源各列一行，并带链接标记", async () => {
  const { page } = session;
  const codex = page.locator(".group", { hasText: "Codex" });
  const codexCount = page.locator(".nav-child").filter({ has: page.getByText("Codex", { exact: true }) }).locator(".nav-count");

  // 默认隐藏：Codex 里指向公共 Agent 的那条链接不出现，侧栏里的数量也不含它
  await expect(codex.getByRole("option", { name: /test-writer/ })).toBeVisible();
  await expect(codex.getByRole("option", { name: /code-review-helper/ })).toHaveCount(0);
  await expect(codexCount).toHaveText("2");

  // 设置里的「显示链接的技能」默认选中「隐藏」；打开之后它回来了，并带链接标记
  await page.getByRole("button", { name: /设置|Settings/ }).click();
  const setting = page.getByRole("tablist", { name: /显示链接的技能|Show linked skills/ });
  await expect(setting.getByRole("tab", { name: /^隐藏$|^Hide$/ })).toHaveAttribute("aria-selected", "true");
  await setting.getByRole("tab", { name: /^显示$|^Show$/ }).click();
  await page.locator(".nav-library .nav-button").click();
  await expect(codex.getByRole("option", { name: /code-review-helper/ })).toBeVisible();
  await expect(codex.locator(".row", { hasText: "code-review-helper" }).locator("svg").first()).toBeVisible();
  await expect(codexCount).toHaveText("3");
  // 只有链接的 OpenCode 也跟着出现在侧栏里；空的 Gemini 仍然不出现
  await expect(page.locator(".nav-child", { hasText: "OpenCode" })).toBeVisible();
  await expect(page.locator(".nav-child", { hasText: "Gemini" })).toHaveCount(0);

  // 切回默认，不影响后面的用例
  await page.getByRole("button", { name: /设置|Settings/ }).click();
  await setting.getByRole("tab", { name: /^隐藏$|^Hide$/ }).click();
  await page.locator(".nav-library .nav-button").click();
  await expect(codex.getByRole("option", { name: /code-review-helper/ })).toHaveCount(0);
  await expect(page.locator(".nav-child", { hasText: "OpenCode" })).toHaveCount(0);
});

test("侧栏「技能库」下按 Agent 二级目录切换，只看所选 Agent", async () => {
  const { page } = session;
  const library = page.locator(".nav-library");
  const children = page.locator(".nav-children .nav-child");
  // 每个有内容的 Agent 都在「技能库」下面各占一项，带 logo
  expect(await children.count()).toBeGreaterThanOrEqual(4);
  for (const name of [/公共 Agent|Shared Agent/, "Claude Code", "Codex", "Cursor"]) await expect(children.filter({ hasText: name }).first()).toBeVisible();
  // 没有技能的 Agent 不进侧栏：Gemini 的目录是空的；OpenCode 的目录里只有链接，默认隐藏后也算空
  for (const name of [/Gemini/, /OpenCode/]) await expect(children.filter({ hasText: name })).toHaveCount(0);
  const logos = await page.locator(".nav-children .tile-logo img").evaluateAll((images) => (images as unknown as { complete: boolean; naturalWidth: number }[]).map((image) => image.complete && image.naturalWidth > 0));
  expect(logos.length).toBeGreaterThanOrEqual(4);
  expect(logos.every(Boolean)).toBe(true);
  await expect(library.locator(".nav-button")).toHaveAttribute("aria-current", "page");

  // 点 Codex：列表只剩 Codex 自己的技能（指向公共 Agent 的链接默认不显示），标题换成 Codex
  const codex = children.filter({ hasText: "Codex" }).first();
  await codex.getByRole("button").click();
  await expect(codex.locator(".nav-button")).toHaveAttribute("aria-current", "page");
  await expect(library.locator(".nav-button")).not.toHaveAttribute("aria-current", "page");
  await expect(page.locator(".page-title h1")).toHaveText("Codex");
  await expect(page.locator(".group")).toHaveCount(1);
  await expect(page.getByRole("option", { name: /test-writer/ })).toBeVisible();
  await expect(page.getByRole("option", { name: /shell-safety/ })).toBeVisible();
  await expect(page.getByRole("option", { name: /code-review-helper/ })).toHaveCount(0);
  await expect(page.getByRole("option", { name: /pdf-forms/ })).toHaveCount(0);
  await expect(page.locator(".detail-name")).toBeVisible();
  await shot("01b-agent");

  // 切到另一个 Agent
  await children.filter({ hasText: "Claude Code" }).first().getByRole("button").click();
  await expect(page.locator(".page-title h1")).toHaveText("Claude Code");
  await expect(page.getByRole("option", { name: /pdf-forms/ })).toBeVisible();
  await expect(page.getByRole("option", { name: /test-writer/ })).toHaveCount(0);

  // 收起 / 展开二级目录
  await library.getByRole("button", { name: /收起 Agent 列表|Collapse agents/ }).click();
  await expect(children).toHaveCount(0);
  await library.getByRole("button", { name: /展开 Agent 列表|Expand agents/ }).click();
  await expect(children.first()).toBeVisible();

  // 点「技能库」回到全部
  await library.locator(".nav-button").click();
  await expect(page.locator(".page-title h1")).toHaveText(/技能库|Library/);
  await expect(page.locator(".group").nth(3)).toBeVisible();
  await expect(page.getByRole("option", { name: /pdf-forms/ })).toBeVisible();
  await expect(page.getByRole("option", { name: /test-writer/ })).toBeVisible();
});

test("搜索按名称和简介过滤，清除后恢复", async () => {
  const { page } = session;
  await page.getByLabel(/搜索技能|Search skills/).fill("pdf");
  await expect(page.getByRole("option")).toHaveCount(1);
  await expect(page.getByRole("option", { name: /pdf-forms/ })).toBeVisible();
  await shot("02-search");
  await page.getByLabel(/搜索技能|Search skills/).fill("");
  await expect(page.getByRole("option").first()).toBeVisible();
});

test("「有问题」筛选只留下诊断异常的技能", async () => {
  const { page } = session;
  await page.getByRole("button", { name: /有问题|Needs attention/ }).click();
  await expect(page.getByRole("option", { name: /scratch-notes/ })).toBeVisible();
  await expect(page.getByRole("option", { name: /pdf-forms/ })).toHaveCount(0);
  await shot("03-problems");
  await page.getByRole("button", { name: /有问题|Needs attention/ }).click();
});

test("阅读区把 SKILL.md 渲染成文档", async () => {
  const { page } = session;
  await page.getByRole("option", { name: /code-review-helper/ }).first().click();
  await expect(page.locator(".prose h2", { hasText: /What to check/ })).toBeVisible();
  await expect(page.locator(".prose table")).toBeVisible();
  await expect(page.locator(".prose pre")).toContainText("git diff");
  // 「在文件夹中显示」在详情页只有一个按钮：紧挨着路径，和「复制路径」放在一起
  await expect(page.locator(".detail").getByRole("button", { name: /在文件夹中显示|Show in folder/ })).toHaveCount(1);
  await expect(page.locator(".pathline").getByRole("button", { name: /在文件夹中显示|Show in folder/ })).toBeVisible();
  await shot("04-reading");
  await page.getByRole("tab", { name: /源文件|Source/ }).click();
  await expect(page.locator(".source")).toContainText("name: code-review-helper");
  await page.getByRole("tab", { name: /阅读|Read/ }).click();
});

test("新建技能后出现在列表并被选中", async () => {
  const { page } = session;
  await page.getByRole("button", { name: /新建技能|New skill/ }).first().click();
  await page.getByLabel(/^名称$|^Name$/).fill("My First Skill");
  await page.getByLabel(/^简介$|^Description$/).fill("Use when testing the create flow.");
  await page.getByLabel(/正文|Instructions/).fill("Step one.\n\nStep two.");
  await shot("05-create");
  await page.getByRole("button", { name: /创建技能|Create skill/ }).click();
  await expect(page.getByRole("option", { name: /my-first-skill/ })).toBeVisible();
  await expect(page.locator(".detail-name")).toHaveText("my-first-skill");
});

test("移到回收站后可以在回收站里恢复", async () => {
  const { page } = session;
  await page.getByRole("option", { name: /my-first-skill/ }).hover();
  await page.getByRole("option", { name: /my-first-skill/ }).getByRole("button", { name: /更多操作|More actions/ }).click();
  await page.getByRole("menuitem", { name: /移到回收站|Move to Trash/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: /移到回收站|Move to Trash/ }).click();
  await expect(page.getByRole("option", { name: /my-first-skill/ })).toHaveCount(0);

  await page.getByRole("button", { name: /回收站|Trash/ }).click();
  await expect(page.locator(".trash-name", { hasText: "my-first-skill" })).toBeVisible();
  await shot("06-trash");
  await page.getByRole("button", { name: /^恢复$|^Restore$/ }).click();
  await expect(page.locator(".trash-name", { hasText: "my-first-skill" })).toHaveCount(0);
});

test("项目工作区展示它自己的技能", async () => {
  const { page } = session;
  await page.getByRole("button", { name: /acme-api/ }).click();
  await expect(page.getByRole("option", { name: /openapi-sync/ })).toBeVisible();
  await shot("07-project");
});

test("设置页：切换语言与外观、列出来源", async () => {
  const { page } = session;
  await page.getByRole("button", { name: /设置|Settings/ }).click();
  await expect(page.locator(".source-row").first()).toBeVisible();
  await shot("08-settings");
  await page.getByRole("tab", { name: "English" }).click();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  await page.getByRole("tab", { name: "中文" }).click();
  await expect(page.getByRole("heading", { name: "设置" })).toBeVisible();
});

test("发现页：打开仓库标签并显示空状态", async () => {
  const { page } = session;
  await page.getByRole("button", { name: /^发现$|^Discover$/ }).click();
  await page.getByRole("tab", { name: /GitHub/ }).click();
  await expect(page.getByText(/还没有订阅仓库|No repositories yet/)).toBeVisible();
  await shot("09-discover");
});
