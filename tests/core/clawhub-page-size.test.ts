import { expect, test } from "vitest";
import { listClawHub, searchClawHub } from "../../src/core/catalogs/clawhub";
import { CLAWHUB_LIST_PAGE_SIZE, CLAWHUB_SEARCH_MAX } from "../../src/shared/catalog";

const page = (items: unknown[] = []) => async () => new Response(JSON.stringify({ items, results: items, nextCursor: null }));

test("界面按分页常量请求榜单，核心一定接受；比它大一条就拒绝", async () => {
  const urls: string[] = [];
  const record = async (url: unknown) => {
    urls.push(String(url));
    return new Response(JSON.stringify({ items: [], nextCursor: null }));
  };
  await expect(listClawHub({ limit: CLAWHUB_LIST_PAGE_SIZE }, record as typeof fetch)).resolves.toEqual({ items: [], nextCursor: null });
  expect(urls[0]).toContain(`limit=${CLAWHUB_LIST_PAGE_SIZE}`);
  await expect(listClawHub({ limit: CLAWHUB_LIST_PAGE_SIZE + 1 }, page() as typeof fetch)).rejects.toMatchObject({ code: "error.catalog.query" });
  // 不传 limit 就用上限
  await listClawHub({}, record as typeof fetch);
  expect(urls[1]).toContain(`limit=${CLAWHUB_LIST_PAGE_SIZE}`);
});

test("搜索的上限是另一个常量", async () => {
  await expect(searchClawHub("browser", { limit: CLAWHUB_SEARCH_MAX }, page() as typeof fetch)).resolves.toEqual({ results: [] });
  await expect(searchClawHub("browser", { limit: CLAWHUB_SEARCH_MAX + 1 }, page() as typeof fetch)).rejects.toMatchObject({ code: "error.catalog.query" });
});
