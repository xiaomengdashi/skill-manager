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
  // 左上角的品牌标记是项目的 logo 图片，而且已经加载出来
  const brand = await page.locator("img.brand-mark").evaluate((image) => (image as unknown as { complete: boolean; naturalWidth: number }).complete && (image as unknown as { naturalWidth: number }).naturalWidth > 0);
  expect(brand).toBe(true);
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
  await page.getByRole("button", { name: /返回应用|Back to app/ }).click();
  await expect(codex.getByRole("option", { name: /code-review-helper/ })).toBeVisible();
  await expect(codex.locator(".row", { hasText: "code-review-helper" }).locator("svg").first()).toBeVisible();
  await expect(codexCount).toHaveText("3");
  // 只有链接的 OpenCode 也跟着出现在侧栏里；空的 Gemini 仍然不出现
  await expect(page.locator(".nav-child", { hasText: "OpenCode" })).toBeVisible();
  await expect(page.locator(".nav-child", { hasText: "Gemini" })).toHaveCount(0);

  // 切回默认，不影响后面的用例
  await page.getByRole("button", { name: /设置|Settings/ }).click();
  await setting.getByRole("tab", { name: /^隐藏$|^Hide$/ }).click();
  await page.getByRole("button", { name: /返回应用|Back to app/ }).click();
  await expect(codex.getByRole("option", { name: /code-review-helper/ })).toHaveCount(0);
  await expect(page.locator(".nav-child", { hasText: "OpenCode" })).toHaveCount(0);
});

test("侧栏「技能库」下按 Agent 二级目录切换，只看所选 Agent", async () => {
  const { page } = session;
  const library = page.locator(".nav-library");
  // 侧栏里「插件」下面也有一组二级目录，这里只看「技能库」那一组
  const children = page.getByRole("group", { name: /技能库|Library/ }).locator(".nav-child");
  // 每个有内容的 Agent 都在「技能库」下面各占一项，带 logo
  expect(await children.count()).toBeGreaterThanOrEqual(4);
  for (const name of [/公共 Agent|Shared Agent/, "Claude Code", "Codex", "Cursor"]) await expect(children.filter({ hasText: name }).first()).toBeVisible();
  // 没有技能的 Agent 不进侧栏：Gemini 的目录是空的；OpenCode 的目录里只有链接，默认隐藏后也算空
  for (const name of [/Gemini/, /OpenCode/]) await expect(children.filter({ hasText: name })).toHaveCount(0);
  const logos = await page.getByRole("group", { name: /技能库|Library/ }).locator(".tile-logo img").evaluateAll((images) => (images as unknown as { complete: boolean; naturalWidth: number }[]).map((image) => image.complete && image.naturalWidth > 0));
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

test("列表里的来源路径只是文字，点它不会打开 Finder；「⋯」菜单里的「在文件夹中显示」才会", async () => {
  const { app, page } = session;
  // 把打开文件夹的系统调用换成记录器，只看有没有被调用，不真的弹出 Finder
  await app.evaluate(({ shell }) => {
    const calls: string[] = [];
    (globalThis as unknown as { __revealed: string[] }).__revealed = calls;
    shell.openPath = async (path: string) => (calls.push(path), "");
    shell.showItemInFolder = (path: string) => void calls.push(path);
  });
  const revealed = () => app.evaluate(() => (globalThis as unknown as { __revealed: string[] }).__revealed.length);

  const group = page.locator(".group", { hasText: "Codex" });
  await group.locator(".group-path").click();
  await page.waitForTimeout(200);
  expect(await revealed()).toBe(0);

  await group.getByRole("button", { name: /更多操作|More actions/ }).first().click();
  await page.getByRole("menuitem", { name: /在文件夹中显示|Show in folder/ }).click();
  await expect.poll(revealed).toBe(1);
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

test("范围里没有有问题的技能时，「有问题」筛选不显示，也不会一直开着", async () => {
  const { page } = session;
  const chip = page.getByRole("button", { name: /有问题|Needs attention/ });
  const agent = (name: string | RegExp) => page.getByRole("group", { name: /技能库|Library/ }).locator(".nav-child").filter({ hasText: name }).first().getByRole("button");

  await page.locator(".nav-library .nav-button").click();
  await expect(chip).toBeVisible();
  await chip.click();
  await expect(chip).toHaveAttribute("aria-pressed", "true");

  // Codex 和 Claude Code 里没有诊断异常的技能：筛选不显示，列表也没被看不见的筛选吃掉
  await agent("Codex").click();
  await expect(chip).toHaveCount(0);
  await expect(page.getByRole("option", { name: /test-writer/ })).toBeVisible();
  await agent("Claude Code").click();
  await expect(chip).toHaveCount(0);
  await expect(page.getByRole("option", { name: /pdf-forms/ })).toBeVisible();

  // 回到有问题技能的范围：它又出现了，而且是关着的
  await agent(/公共 Agent|Shared Agent/).click();
  await expect(chip).toBeVisible();
  await expect(chip).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByRole("option", { name: /code-review-helper/ })).toBeVisible();
  await page.locator(".nav-library .nav-button").click();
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

  await page.getByRole("button", { name: /设置|Settings/ }).click();
  await page.locator(".sidebar-settings").getByRole("button", { name: /回收站|Trash/ }).click();
  await expect(page.locator(".trash-name", { hasText: "my-first-skill" })).toBeVisible();
  await shot("06-trash");
  await page.getByRole("button", { name: /^恢复$|^Restore$/ }).click();
  await expect(page.locator(".trash-name", { hasText: "my-first-skill" })).toHaveCount(0);
  await page.getByRole("button", { name: /返回应用|Back to app/ }).click();
});

test("项目工作区展示它自己的技能", async () => {
  const { page } = session;
  await page.getByRole("button", { name: /acme-api/ }).click();
  await expect(page.getByRole("option", { name: /openapi-sync/ })).toBeVisible();
  await shot("07-project");
});

test("盖在可拖动区域上的弹层声明了 no-drag，真实窗口里点得动", async () => {
  const { page } = session;
  // Playwright 的点击不经过系统的窗口拖动，测不出「点不动」；这里检查它的根因：计算样式
  const region = (selector: string) =>
    page.locator(selector).first().evaluate((element) => (globalThis as unknown as { getComputedStyle(node: unknown): { getPropertyValue(name: string): string } }).getComputedStyle(element).getPropertyValue("-webkit-app-region"));

  expect(await region(".sidebar")).toBe("drag");
  const row = page.locator(".nav-item", { hasText: "acme-api" });
  await row.hover();
  await row.getByRole("button", { name: /更多操作|More actions/ }).click();
  await expect(page.locator(".menu")).toBeVisible();
  expect(await region(".menu")).toBe("no-drag");
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: /^导入$|^Import$/ }).click();
  await expect(page.locator(".dialog")).toBeVisible();
  expect(await region(".dialog")).toBe("no-drag");
  expect(await region(".overlay")).toBe("no-drag");
  await page.keyboard.press("Escape");
  await expect(page.locator(".dialog")).toHaveCount(0);
});

test("侧栏里移除工作区：项目从侧栏消失，页面回到技能库", async () => {
  const { page } = session;
  const row = page.locator(".nav-item", { hasText: "acme-api" });
  await expect(row).toBeVisible();
  // 此时停在这个项目的页面上
  await row.getByRole("button", { name: /acme-api/ }).click();
  await expect(page.getByRole("option", { name: /openapi-sync/ })).toBeVisible();

  await row.hover();
  await row.getByRole("button", { name: /更多操作|More actions/ }).click();
  await page.getByRole("menuitem", { name: /移除工作区|Remove workspace/ }).click();

  await expect(page.locator(".nav-item", { hasText: "acme-api" })).toHaveCount(0);
  await expect(page.locator(".page-title h1")).toHaveText(/技能库|Library/);
  await expect(page.getByRole("option", { name: /openapi-sync/ })).toHaveCount(0);
});

test("设置页：独立侧栏导航、切换语言与外观、列出来源并返回", async () => {
  const { page } = session;
  await page.getByRole("button", { name: /设置|Settings/ }).click();
  // 进入设置后侧栏切换为设置专属导航，不再显示技能库和插件
  await expect(page.locator(".sidebar-settings")).toBeVisible();
  await expect(page.locator(".nav-library")).toHaveCount(0);
  await shot("08-settings");

  await page.getByRole("tab", { name: "English" }).click();
  await expect(page.getByRole("heading", { name: "General" })).toBeVisible();
  await page.getByRole("tab", { name: "中文" }).click();
  await expect(page.getByRole("heading", { name: "通用" })).toBeVisible();

  await page.locator(".sidebar-settings").getByRole("button", { name: /技能来源|Skill sources/ }).click();
  await expect(page.locator(".source-row").first()).toBeVisible();
  await shot("08b-settings-sources");

  await page.locator(".sidebar-settings").getByRole("button", { name: /存储与关于|Storage & about/ }).click();
  await expect(page.locator(".settings-path-bar")).toBeVisible();
  await shot("08c-settings-storage");

  await page.getByRole("button", { name: /返回应用|Back to app/ }).click();
  await expect(page.locator(".nav-library")).toBeVisible();
});

test("发现页的 ClawHub 标签：默认榜单能显示、能加载更多，不报错", async () => {
  const { app, page } = session;
  const items = Array.from({ length: 12 }, (_, index) => ({
    ownerHandle: "acme",
    slug: `skill-${index + 1}`,
    displayName: `Skill ${index + 1}`,
    summary: `第 ${index + 1} 个技能`,
    stats: { downloads: 100 - index, stars: index + 1 },
  }));
  // 把主进程里的 fetch 换成假的 ClawHub：记下请求、返回两页榜单，不真的联网
  await app.evaluate((_electron, list) => {
    const g = globalThis as unknown as { fetch: typeof fetch; __realFetch?: typeof fetch; __clawhubCalls?: string[] };
    g.__realFetch = g.fetch;
    g.__clawhubCalls = [];
    g.fetch = (async (input: string | URL | { url: string }) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
      g.__clawhubCalls!.push(url.pathname + url.search);
      const body = url.searchParams.get("cursor") ? { items: list.slice(10), nextCursor: null } : { items: list.slice(0, 10), nextCursor: "page-2" };
      return new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
    }) as typeof fetch;
  }, items);

  await page.getByRole("button", { name: /^发现$|^Discover$/ }).click();
  await expect(page.getByText("Skill 1", { exact: true })).toBeVisible();
  await expect(page.locator(".catalog-row")).toHaveCount(10);
  // 榜单出错时界面会弹红色提示；这里不该有
  await expect(page.locator(".callout-danger")).toHaveCount(0);

  await page.getByRole("button", { name: /加载更多|Load more/ }).click();
  await expect(page.locator(".catalog-row")).toHaveCount(12);
  await expect(page.locator(".callout-danger")).toHaveCount(0);

  const calls = await app.evaluate(() => (globalThis as unknown as { __clawhubCalls: string[] }).__clawhubCalls);
  expect(calls).toEqual(["/api/v1/skills?sort=downloads&limit=10", "/api/v1/skills?sort=downloads&limit=10&cursor=page-2"]);
  await app.evaluate(() => {
    const g = globalThis as unknown as { fetch: typeof fetch; __realFetch: typeof fetch };
    g.fetch = g.__realFetch;
  });
});

test("发现页：打开仓库标签并显示空状态", async () => {
  const { page } = session;
  await page.getByRole("button", { name: /^发现$|^Discover$/ }).click();
  await page.getByRole("tab", { name: /GitHub/ }).click();
  await expect(page.getByText(/还没有订阅仓库|No repositories yet/)).toBeVisible();
  await shot("09-discover");
});
