// @vitest-environment node
import { describe, it, expect, beforeEach, vi } from "vitest";
import { createRequire } from "node:module";
import { OTA_BASE_URL, dismissVersion, readLastUpdateResult, type UpdaterDeps } from "@/lib/app-updater";
import { closeUpdatePrompt, getUpdatePrompt, runUpdateCheck } from "@/lib/update-prompt";
import { verifyManifestSignature } from "@/lib/update-manifest";

const require = createRequire(import.meta.url);
const ota = require("../scripts/lib/ota.js");
const pair = ota.generateKeyPair();

function manifestFor(version: string) {
  return ota.signManifest(
    {
      version,
      url: `${OTA_BASE_URL}/bundle-${version}.zip`,
      checksum: "a".repeat(64),
      minNativeVersion: "0.4.0-beta",
      createdAt: "2026-12-06T00:00:00.000Z",
    },
    pair.privatePem
  );
}

function makeDeps(manifest: unknown): UpdaterDeps {
  const memory = new Map<string, string>();
  return {
    isNative: () => true,
    currentVersion: "0.4.1-beta",
    getNativeVersion: async () => "0.4.1-beta",
    fetchManifest: async () => manifest,
    verify: (m) => verifyManifestSignature(m, pair.publicJwk),
    download: vi.fn(async () => ({ id: "b" })),
    activate: vi.fn(async () => {}),
    watchProgress: vi.fn(async () => () => {}),
    store: { get: (k) => memory.get(k) ?? null, set: (k, v) => void memory.set(k, v) },
  };
}

beforeEach(() => {
  closeUpdatePrompt();
  vi.spyOn(console, "log").mockImplementation(() => {});
});

describe("runUpdateCheck：檢查 → 詢問", () => {
  it("發現新版本：跳出詢問（附清單與目前版本），而且還沒有下載", async () => {
    const manifest = manifestFor("0.4.2-beta");
    const deps = makeDeps(manifest);

    const result = await runUpdateCheck({ manual: false }, deps);

    expect(result.status).toBe("available");
    expect(getUpdatePrompt()).toEqual({ manifest, current: "0.4.1-beta" });
    expect(deps.download).not.toHaveBeenCalled();
  });

  it("結果會被記錄（設定頁顯示用），但不含整份清單", async () => {
    const deps = makeDeps(manifestFor("0.4.2-beta"));
    await runUpdateCheck({ manual: false }, deps);
    expect(readLastUpdateResult(deps.store)?.result).toEqual({
      status: "available",
      current: "0.4.1-beta",
      version: "0.4.2-beta",
    });
  });

  it("使用者按過「稍後」：自動檢查不再跳出，手動檢查會跳出", async () => {
    const deps = makeDeps(manifestFor("0.4.2-beta"));
    dismissVersion("0.4.2-beta", deps.store);

    await runUpdateCheck({ manual: false }, deps);
    expect(getUpdatePrompt()).toBeNull();

    await runUpdateCheck({ manual: true }, deps);
    expect(getUpdatePrompt()?.manifest.version).toBe("0.4.2-beta");
  });

  it("「稍後」只對那個版本有效：更新的版本會再詢問", async () => {
    const deps = makeDeps(manifestFor("0.4.3-beta"));
    dismissVersion("0.4.2-beta", deps.store);
    await runUpdateCheck({ manual: false }, deps);
    expect(getUpdatePrompt()?.manifest.version).toBe("0.4.3-beta");
  });

  it.each([
    ["已是最新", manifestFor("0.4.1-beta")],
    ["清單壞掉", { nonsense: true }],
  ])("%s：不會跳出詢問", async (_name, manifest) => {
    const deps = makeDeps(manifest);
    await runUpdateCheck({ manual: true }, deps);
    expect(getUpdatePrompt()).toBeNull();
  });
});
