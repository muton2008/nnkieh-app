// @vitest-environment node
/**
 * 防呆：app/api 底下每一支 route 都必須驗證登入（requireUser），
 * 只有登入入口本身可以例外。新增 API 忘了加驗證時，這個測試會失敗。
 */
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const API_DIR = join(__dirname, "../app/api");
const PUBLIC_ROUTES = new Set(["auth/google/route.ts", "auth/review/route.ts"]);

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

describe("API 驗證守門", () => {
  const routes = walk(API_DIR).filter((f) => /route\.ts$/.test(f));

  it("找得到 route 檔案", () => {
    expect(routes.length).toBeGreaterThan(10);
  });

  it.each(routes.map((f) => relative(API_DIR, f).split("\\").join("/")))("%s 需要登入", (rel) => {
    if (PUBLIC_ROUTES.has(rel)) return;
    const source = readFileSync(join(API_DIR, rel), "utf8");
    expect(source).toMatch(/requireUser\(/);
  });

  it("沒有 route 從 request 的 body / query 讀取 device_id", () => {
    for (const f of routes) {
      expect(readFileSync(f, "utf8")).not.toMatch(/device_id/);
    }
  });
});
