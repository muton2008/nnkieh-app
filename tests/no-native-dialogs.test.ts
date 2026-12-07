// @vitest-environment node
/**
 * 防呆：畫面程式裡不可以使用瀏覽器原生的 alert() / confirm() / prompt()，
 * 一律改用自訂對話框（components/dialog-provider.tsx 的 useDialogs）。
 */
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = join(__dirname, "..");
const NATIVE_DIALOG = /(?<![\w.$])(?:window\.)?(?:alert|confirm|prompt)\s*\(/;

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return name === "ui" || name === "api" ? [] : walk(full);
    return /\.tsx?$/.test(name) ? [full] : [];
  });
}

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");
}

describe("不使用原生對話框", () => {
  const files = [...walk(join(ROOT, "components")), ...walk(join(ROOT, "app"))];

  it("找得到要檢查的檔案", () => {
    expect(files.length).toBeGreaterThan(10);
  });

  it.each(files.map((f) => relative(ROOT, f).split("\\").join("/")))("%s", (rel) => {
    expect(stripComments(readFileSync(join(ROOT, rel), "utf8"))).not.toMatch(NATIVE_DIALOG);
  });
});
