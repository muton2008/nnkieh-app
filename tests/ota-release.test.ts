// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { verifyManifestSignature, parseManifest } from "@/lib/update-manifest";
import { OTA_BASE_URL } from "@/lib/app-updater";

const require = createRequire(import.meta.url);
const ota = require("../scripts/lib/ota.js");
const AdmZip = require("adm-zip");

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "ota-test-"));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

function fakeOut() {
  const out = path.join(dir, "out");
  fs.mkdirSync(path.join(out, "_next", "static", "chunks"), { recursive: true });
  fs.writeFileSync(path.join(out, "index.html"), "<html></html>");
  fs.writeFileSync(path.join(out, "_next", "static", "chunks", "app.js"), "console.log(1)");
  fs.writeFileSync(path.join(out, "404.html"), "404");
  return out;
}

describe("更新包 zip", () => {
  it("index.html 在最上層，路徑一律用 /（外掛的要求）", () => {
    const zipPath = path.join(dir, "bundle.zip");
    ota.createBundleZip(fakeOut(), zipPath);

    const names: string[] = new AdmZip(zipPath).getEntries().map((e: { entryName: string }) => e.entryName);
    expect(names).toContain("index.html");
    expect(names).toContain("_next/static/chunks/app.js");
    expect(names.some((n) => n.includes("\\"))).toBe(false);
    expect(names.some((n) => n.startsWith("out/"))).toBe(false);
  });

  it("沒有 index.html 就拒絕打包", () => {
    fs.mkdirSync(path.join(dir, "empty"));
    expect(() => ota.createBundleZip(path.join(dir, "empty"), path.join(dir, "x.zip"))).toThrow(/index\.html/);
  });

  it("檢查碼就是 zip 內容的 SHA-256 小寫十六進位", () => {
    const zipPath = path.join(dir, "bundle.zip");
    ota.createBundleZip(fakeOut(), zipPath);
    const expected = createHash("sha256").update(fs.readFileSync(zipPath)).digest("hex");
    expect(ota.sha256File(zipPath)).toBe(expected);
    expect(expected).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("完整發布流程：打包 → 簽章 → App 端驗證", () => {
  it("發布出來的 version.json 能通過 App 的格式與簽章驗證", async () => {
    const pair = ota.generateKeyPair();
    const zipPath = path.join(dir, "bundle-0.3.2-beta.zip");
    ota.createBundleZip(fakeOut(), zipPath);

    const manifest = ota.signManifest(
      {
        version: "0.3.2-beta",
        url: `${ota.DEFAULT_BASE_URL}/bundle-0.3.2-beta.zip`,
        checksum: ota.sha256File(zipPath),
        minNativeVersion: "0.3.1-beta",
        createdAt: new Date().toISOString(),
      },
      pair.privatePem
    );

    const parsed = parseManifest(JSON.parse(JSON.stringify(manifest)), `${OTA_BASE_URL}/`);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(await verifyManifestSignature(parsed.manifest, pair.publicJwk)).toBe(true);
  });

  it("腳本的預設下載位置和 App 內的預設位置一致", () => {
    expect(ota.DEFAULT_BASE_URL).toBe(OTA_BASE_URL);
  });
});

describe("金鑰處理", () => {
  it("由私鑰推出的公鑰和產生時一致", () => {
    const pair = ota.generateKeyPair();
    expect(ota.publicJwkFromPrivatePem(pair.privatePem)).toEqual(pair.publicJwk);
  });

  it("公鑰寫入 lib/update-public-key.ts 後可以讀回來，檔案仍是合法的 TypeScript 宣告", () => {
    const file = path.join(dir, "update-public-key.ts");
    fs.copyFileSync(path.join(__dirname, "../lib/update-public-key.ts"), file);
    expect(ota.readPublicKeyFromSource(file)).toBeNull();

    const { publicJwk } = ota.generateKeyPair();
    ota.writePublicKeySource(file, publicJwk);

    expect(ota.readPublicKeyFromSource(file)).toEqual(publicJwk);
    expect(fs.readFileSync(file, "utf-8")).toContain("export const OTA_PUBLIC_KEY: JsonWebKey | null = {");

    const second = ota.generateKeyPair().publicJwk;
    ota.writePublicKeySource(file, second);
    expect(ota.readPublicKeyFromSource(file)).toEqual(second);
  });

  it("讀得出 Android 的 versionName", () => {
    const gradle = path.join(dir, "build.gradle");
    fs.writeFileSync(gradle, 'defaultConfig {\n versionCode 34\n versionName "0.3.1-beta" //x\n}');
    expect(ota.readGradleVersionName(gradle)).toBe("0.3.1-beta");
  });
});
