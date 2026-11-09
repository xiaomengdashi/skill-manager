import { test } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { createFixture, launch } from "./helpers";

// 重新生成 README 用的截图（写进 assets/screenshots）。普通的 e2e 运行会跳过它：
//   pnpm screenshots
test.skip(!process.env["ASM_SCREENSHOTS"], "只在更新 README 截图时运行：pnpm screenshots");

const OUT = resolve(import.meta.dirname, "../../assets/screenshots");

test("README 截图：浅色与深色的技能库", async () => {
  // README 里的截图用干净的数据：不带空的 Agent，列表下面不会多出「Gemini 0」之类的空分组
  const fixture = await createFixture({ withEmptyAgents: false });
  const session = await launch(fixture);
  try {
    const { page } = session;
    await mkdir(OUT, { recursive: true });
    await page.locator(".row").first().waitFor();
    await page.locator(".detail-name").waitFor();
    // macOS 上侧栏是透明的、由窗口毛玻璃透出来；页面截图里没有毛玻璃，会变成一块白。
    // 去掉平台标记，让侧栏用它自己的纸色底（Windows 上就是这个样子）。
    await page.evaluate("document.documentElement.removeAttribute('data-platform')");
    // 界面跟随系统外观：用媒体查询模拟，不去动真实的系统设置
    // 切换外观后等一下，让按钮等控件的颜色过渡走完，免得截到半途的颜色
    for (const [scheme, file] of [["light", "library"], ["dark", "library-dark"]] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${OUT}/${file}.png` });
    }
  } finally {
    await session.close();
    await fixture.cleanup();
  }
});
