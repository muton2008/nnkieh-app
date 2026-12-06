// @vitest-environment node
import { describe, it, expect, vi } from "vitest";
import { createRequire } from "node:module";
import {
  checkForUpdate,
  MAX_ATTEMPTS_PER_VERSION,
  OTA_BASE_URL,
  type UpdaterDeps,
} from "@/lib/app-updater";
import { verifyManifestSignature, type OtaManifest } from "@/lib/update-manifest";

const require = createRequire(import.meta.url);
const ota = require("../scripts/lib/ota.js");

const pair = ota.generateKeyPair();

function makeManifest(overrides: Record<string, string> = {}, privatePem: string = pair.privatePem): OtaManifest {
  return ota.signManifest(
    {
      version: "0.3.2-beta",
      url: `${OTA_BASE_URL}/bundle-0.3.2-beta.zip`,
      checksum: "c".repeat(64),
      minNativeVersion: "0.3.1-beta",
      createdAt: "2026-12-05T00:00:00.000Z",
      ...overrides,
    },
    privatePem
  );
}

function makeDeps(manifest: unknown, overrides: Partial<UpdaterDeps> = {}) {
  const memory = new Map<string, string>();
  const deps: UpdaterDeps = {
    isNative: () => true,
    currentVersion: "0.3.1-beta",
    getNativeVersion: async () => "0.3.1-beta",
    fetchManifest: vi.fn(async () => manifest),
    verify: (m) => verifyManifestSignature(m, pair.publicJwk),
    download: vi.fn(async () => ({ id: "bundle-1" })),
    scheduleNext: vi.fn(async () => {}),
    store: { get: (k) => memory.get(k) ?? null, set: (k, v) => void memory.set(k, v) },
    ...overrides,
  };
  return deps;
}

describe("checkForUpdate", () => {
  it("網頁版（非原生）不做任何事", async () => {
    const deps = makeDeps(makeManifest(), { isNative: () => false });
    expect(await checkForUpdate(deps)).toEqual({ status: "unsupported" });
    expect(deps.fetchManifest).not.toHaveBeenCalled();
  });

  it("有新版本且相容：下載、驗證檔案檢查碼，並排程套用", async () => {
    const deps = makeDeps(makeManifest());
    expect(await checkForUpdate(deps)).toEqual({ status: "downloaded", version: "0.3.2-beta" });
    expect(deps.download).toHaveBeenCalledWith({
      url: `${OTA_BASE_URL}/bundle-0.3.2-beta.zip`,
      version: "0.3.2-beta",
      checksum: "c".repeat(64),
    });
    expect(deps.scheduleNext).toHaveBeenCalledWith("bundle-1");
  });

  it("預發布版本升級到正式版也算新版本", async () => {
    const deps = makeDeps(makeManifest({ version: "0.3.1", url: `${OTA_BASE_URL}/bundle-0.3.1.zip` }));
    expect((await checkForUpdate(deps)).status).toBe("downloaded");
  });

  it.each([["相同版本", "0.3.1-beta"], ["較舊版本", "0.3.0-beta"]])("%s 不下載", async (_n, version) => {
    const deps = makeDeps(makeManifest({ version, url: `${OTA_BASE_URL}/bundle-${version}.zip` }));
    expect(await checkForUpdate(deps)).toEqual({ status: "up-to-date", current: "0.3.1-beta", latest: version });
    expect(deps.download).not.toHaveBeenCalled();
  });

  it("APK 太舊（缺少新版需要的原生功能）：不下載，並說明需要的 APK 版本", async () => {
    const deps = makeDeps(makeManifest({ minNativeVersion: "0.4.0-beta" }));
    expect(await checkForUpdate(deps)).toEqual({
      status: "needs-new-apk",
      required: "0.4.0-beta",
      installed: "0.3.1-beta",
    });
    expect(deps.download).not.toHaveBeenCalled();
  });

  it("簽完章後被竄改的清單會被拒絕，不會下載", async () => {
    const tampered = { ...makeManifest(), checksum: "d".repeat(64) };
    const deps = makeDeps(tampered);
    expect(await checkForUpdate(deps)).toEqual({ status: "rejected", reason: "簽章驗證失敗" });
    expect(deps.download).not.toHaveBeenCalled();
  });

  it("別人用自己的私鑰簽的清單會被拒絕", async () => {
    const attacker = ota.generateKeyPair();
    const deps = makeDeps(makeManifest({}, attacker.privatePem));
    expect((await checkForUpdate(deps)).status).toBe("rejected");
    expect(deps.download).not.toHaveBeenCalled();
  });

  it("下載網址不在允許的位置：不下載（即使簽章正確）", async () => {
    const deps = makeDeps(makeManifest({ url: "https://evil.example.com/b.zip" }));
    expect((await checkForUpdate(deps)).status).toBe("rejected");
    expect(deps.download).not.toHaveBeenCalled();
  });

  it("還沒設定公鑰：拒絕所有更新", async () => {
    const deps = makeDeps(makeManifest(), { verify: async () => false });
    expect((await checkForUpdate(deps)).status).toBe("rejected");
  });

  it("網路失敗只回報錯誤，不丟例外", async () => {
    const deps = makeDeps(null, { fetchManifest: async () => { throw new Error("offline"); } });
    expect(await checkForUpdate(deps)).toEqual({ status: "error", message: "offline" });
  });

  it("下載失敗只回報錯誤，不排程套用", async () => {
    const deps = makeDeps(makeManifest(), { download: async () => { throw new Error("checksum mismatch"); } });
    expect((await checkForUpdate(deps)).status).toBe("error");
    expect(deps.scheduleNext).not.toHaveBeenCalled();
  });

  it("同一個版本重複失敗到上限就停止重試（避免被退回後無限循環）", async () => {
    const deps = makeDeps(makeManifest());
    for (let i = 0; i < MAX_ATTEMPTS_PER_VERSION; i++) {
      expect((await checkForUpdate(deps)).status).toBe("downloaded");
    }
    expect((await checkForUpdate(deps)).status).toBe("rejected");
    expect(deps.download).toHaveBeenCalledTimes(MAX_ATTEMPTS_PER_VERSION);
  });

  it("出了更新的版本後，重試次數重新計算", async () => {
    const first = makeDeps(makeManifest());
    for (let i = 0; i < MAX_ATTEMPTS_PER_VERSION; i++) await checkForUpdate(first);

    const next = makeManifest({ version: "0.3.3-beta", url: `${OTA_BASE_URL}/bundle-0.3.3-beta.zip` });
    const deps = makeDeps(next, { store: first.store });
    expect((await checkForUpdate(deps)).status).toBe("downloaded");
  });
});
