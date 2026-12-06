// @vitest-environment node
/**
 * 這個測試用「行為和真實 Capacitor 外掛一樣」的假外掛，走 lib/app-updater.ts 的預設路徑（不注入假的 deps）。
 *
 * 真實的 Capacitor 外掛是 Proxy：對任何屬性（包含 then）都會回傳函式。
 * 如果程式把外掛物件從 async 函式 return 出去或直接 await，JavaScript 會把它當成 Promise 去呼叫 then()，
 * 之後那個 Promise 永遠不會完成（手機上的現象：logcat 出現
 * "CapacitorUpdater.then() is not implemented on android"，更新檢查和回報載入成功都卡死）。
 * 單元測試用假的 deps 時碰不到這條路徑，所以這裡專門守著。
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ota = require("../scripts/lib/ota.js");

const g = globalThis as unknown as Record<string, unknown>;
const pair = ota.generateKeyPair();
const calls: string[] = [];
let nativeVersion = "0.4.0-beta";

g.__otaPair = pair;
g.__otaPlugin = new Proxy(
  {},
  {
    get(_target, prop) {
      if (prop === "then") {
        // 真實的 Capacitor：呼叫不存在的原生方法 then，而且不會呼叫 resolve / reject → 永遠卡住
        return () => {
          calls.push("then");
        };
      }
      if (prop === "notifyAppReady") return async () => (calls.push("notifyAppReady"), { bundle: {} });
      if (prop === "current") return async () => ({ bundle: {}, native: nativeVersion });
      if (prop === "download") {
        return async (options: { version: string; checksum: string }) => {
          calls.push(`download:${options.version}:${options.checksum}`);
          return { id: "bundle-1", version: options.version };
        };
      }
      if (prop === "next") return async (options: { id: string }) => (calls.push(`next:${options.id}`), {});
      return undefined;
    },
  }
);

vi.mock("@capacitor/core", () => ({ Capacitor: { isNativePlatform: () => true } }));
vi.mock("@capgo/capacitor-updater", () => ({ CapacitorUpdater: (globalThis as Record<string, unknown>).__otaPlugin }));
vi.mock("@/lib/update-public-key", () => ({
  OTA_PUBLIC_KEY: ((globalThis as Record<string, unknown>).__otaPair as { publicJwk: JsonWebKey }).publicJwk,
}));
vi.mock("@/lib/version", () => ({ APP_VERSION: "0.4.0-beta" }));

function withTimeout<T>(promise: Promise<T>, ms = 1500): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error("卡死：外掛被當成 Promise 了")), ms)),
  ]);
}

async function stubManifest(overrides: Record<string, string> = {}) {
  const { OTA_BASE_URL } = await import("@/lib/app-updater");
  const manifest = ota.signManifest(
    {
      version: "0.4.1-beta",
      url: `${OTA_BASE_URL}/bundle-0.4.1-beta.zip`,
      checksum: "e".repeat(64),
      minNativeVersion: "0.4.0-beta",
      createdAt: "2026-12-06T00:00:00.000Z",
      ...overrides,
    },
    pair.privatePem
  );
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(manifest), { status: 200 })));
}

beforeEach(() => {
  calls.length = 0;
  nativeVersion = "0.4.0-beta";
});

describe("使用真實外掛的行為（Proxy，對 then 會卡死）", () => {
  it("markAppReady 會完成，呼叫 notifyAppReady，而且不會呼叫 then", async () => {
    const { markAppReady } = await import("@/lib/app-updater");
    await withTimeout(markAppReady());
    expect(calls).toContain("notifyAppReady");
    expect(calls).not.toContain("then");
  });

  it("checkForUpdate 預設路徑：下載並排程套用，而且不會呼叫 then", async () => {
    await stubManifest();
    const { checkForUpdate } = await import("@/lib/app-updater");

    const result = await withTimeout(checkForUpdate());

    expect(result).toEqual({ status: "downloaded", version: "0.4.1-beta" });
    expect(calls).toEqual(["download:0.4.1-beta:" + "e".repeat(64), "next:bundle-1"]);
    expect(calls).not.toContain("then");
  });

  it("APK 太舊：透過外掛讀到原生版本後拒絕更新，也不會卡住", async () => {
    nativeVersion = "0.3.0-beta";
    await stubManifest();
    const { checkForUpdate } = await import("@/lib/app-updater");

    const result = await withTimeout(checkForUpdate());

    expect(result).toEqual({ status: "needs-new-apk", required: "0.4.0-beta", installed: "0.3.0-beta" });
    expect(calls).not.toContain("then");
  });
});
