// @vitest-environment node
import { describe, it, expect, vi } from "vitest";
import { createRequire } from "node:module";
import {
  checkForUpdate,
  dismissVersion,
  DISMISS_MS,
  installUpdate,
  isDismissed,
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
  const stop = vi.fn();
  let progress: ((percent: number) => void) | null = null;
  const deps: UpdaterDeps = {
    isNative: () => true,
    currentVersion: "0.3.1-beta",
    getNativeVersion: async () => "0.3.1-beta",
    fetchManifest: vi.fn(async () => manifest),
    verify: (m) => verifyManifestSignature(m, pair.publicJwk),
    download: vi.fn(async () => {
      progress?.(40);
      progress?.(100);
      return { id: "bundle-1" };
    }),
    activate: vi.fn(async () => {}),
    watchProgress: vi.fn(async (cb) => {
      progress = cb;
      return stop;
    }),
    store: { get: (k) => memory.get(k) ?? null, set: (k, v) => void memory.set(k, v) },
    ...overrides,
  };
  return { deps, stop };
}

describe("checkForUpdate（只檢查，不下載）", () => {
  it("網頁版（非原生）不做任何事", async () => {
    const { deps } = makeDeps(makeManifest(), { isNative: () => false });
    expect(await checkForUpdate(deps)).toEqual({ status: "unsupported" });
    expect(deps.fetchManifest).not.toHaveBeenCalled();
  });

  it("有新版本且相容：回報 available（附清單），完全不下載、不套用", async () => {
    const manifest = makeManifest();
    const { deps } = makeDeps(manifest);
    expect(await checkForUpdate(deps)).toEqual({
      status: "available",
      current: "0.3.1-beta",
      version: "0.3.2-beta",
      manifest,
    });
    expect(deps.download).not.toHaveBeenCalled();
    expect(deps.activate).not.toHaveBeenCalled();
  });

  it("預發布版本升級到正式版也算新版本", async () => {
    const { deps } = makeDeps(makeManifest({ version: "0.3.1", url: `${OTA_BASE_URL}/bundle-0.3.1.zip` }));
    expect((await checkForUpdate(deps)).status).toBe("available");
  });

  it.each([["相同版本", "0.3.1-beta"], ["較舊版本", "0.3.0-beta"]])("%s 不提示", async (_n, version) => {
    const { deps } = makeDeps(makeManifest({ version, url: `${OTA_BASE_URL}/bundle-${version}.zip` }));
    expect(await checkForUpdate(deps)).toEqual({ status: "up-to-date", current: "0.3.1-beta", latest: version });
  });

  it("APK 太舊（缺少新版需要的原生功能）：不提示，並說明需要的 APK 版本", async () => {
    const { deps } = makeDeps(makeManifest({ minNativeVersion: "0.4.0-beta" }));
    expect(await checkForUpdate(deps)).toEqual({
      status: "needs-new-apk",
      required: "0.4.0-beta",
      installed: "0.3.1-beta",
    });
  });

  it("簽完章後被竄改的清單會被拒絕", async () => {
    const { deps } = makeDeps({ ...makeManifest(), checksum: "d".repeat(64) });
    expect(await checkForUpdate(deps)).toEqual({ status: "rejected", reason: "簽章驗證失敗" });
  });

  it("別人用自己的私鑰簽的清單會被拒絕", async () => {
    const attacker = ota.generateKeyPair();
    const { deps } = makeDeps(makeManifest({}, attacker.privatePem));
    expect((await checkForUpdate(deps)).status).toBe("rejected");
  });

  it("下載網址不在允許的位置：拒絕（即使簽章正確）", async () => {
    const { deps } = makeDeps(makeManifest({ url: "https://evil.example.com/b.zip" }));
    expect((await checkForUpdate(deps)).status).toBe("rejected");
  });

  it("還沒設定公鑰：拒絕所有更新", async () => {
    const { deps } = makeDeps(makeManifest(), { verify: async () => false });
    expect((await checkForUpdate(deps)).status).toBe("rejected");
  });

  it("網路失敗只回報錯誤，不丟例外", async () => {
    const { deps } = makeDeps(null, { fetchManifest: async () => { throw new Error("offline"); } });
    expect(await checkForUpdate(deps)).toEqual({ status: "error", message: "offline" });
  });

  it("同一個版本安裝失敗到上限後，不再提示（避免被退回後無限循環）", async () => {
    const manifest = makeManifest();
    const { deps } = makeDeps(manifest, { download: async () => { throw new Error("boom"); } });
    for (let i = 0; i < MAX_ATTEMPTS_PER_VERSION; i++) {
      expect((await installUpdate(manifest, "now", {}, deps)).status).toBe("error");
    }
    expect((await checkForUpdate(deps)).status).toBe("rejected");
  });

  it("出了更新的版本後，重試次數重新計算", async () => {
    const first = makeManifest();
    const { deps: failing } = makeDeps(first, { download: async () => { throw new Error("boom"); } });
    for (let i = 0; i < MAX_ATTEMPTS_PER_VERSION; i++) await installUpdate(first, "now", {}, failing);

    const next = makeManifest({ version: "0.3.3-beta", url: `${OTA_BASE_URL}/bundle-0.3.3-beta.zip` });
    const { deps } = makeDeps(next, { store: failing.store });
    expect((await checkForUpdate(deps)).status).toBe("available");
  });
});

describe("installUpdate（使用者同意之後才下載）", () => {
  it("下載、回報進度與階段，成功後立刻套用（now）", async () => {
    const manifest = makeManifest();
    const { deps, stop } = makeDeps(manifest);
    const percents: number[] = [];
    const stages: string[] = [];

    const result = await installUpdate(
      manifest,
      "now",
      { onProgress: (p) => percents.push(p), onStage: (s) => stages.push(s) },
      deps
    );

    expect(result).toEqual({ status: "installed", version: "0.3.2-beta", mode: "now" });
    expect(deps.download).toHaveBeenCalledWith({
      url: `${OTA_BASE_URL}/bundle-0.3.2-beta.zip`,
      version: "0.3.2-beta",
      checksum: "c".repeat(64),
    });
    expect(percents).toEqual([40, 100]);
    expect(stages).toEqual(["downloading", "applying"]);
    expect(deps.activate).toHaveBeenCalledWith("bundle-1", "now");
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it("next 模式：排程在下次切到背景或重開時套用", async () => {
    const manifest = makeManifest();
    const { deps } = makeDeps(manifest);
    await installUpdate(manifest, "next", {}, deps);
    expect(deps.activate).toHaveBeenCalledWith("bundle-1", "next");
  });

  it("傳進來的清單被竄改：重新驗證失敗，不下載、不計入嘗試次數", async () => {
    const tampered = { ...makeManifest(), checksum: "d".repeat(64) };
    const { deps } = makeDeps(tampered);
    expect(await installUpdate(tampered, "now", {}, deps)).toEqual({ status: "rejected", reason: "簽章驗證失敗" });
    expect(deps.download).not.toHaveBeenCalled();
    expect(deps.store.get("ota_attempts")).toBeNull();
  });

  it("傳進來的下載網址不在允許位置：拒絕", async () => {
    const manifest = makeManifest({ url: "https://evil.example.com/b.zip" });
    const { deps } = makeDeps(manifest);
    expect((await installUpdate(manifest, "now", {}, deps)).status).toBe("rejected");
    expect(deps.download).not.toHaveBeenCalled();
  });

  it("下載失敗：回報錯誤、停止監聽進度、不套用", async () => {
    const manifest = makeManifest();
    const { deps, stop } = makeDeps(manifest, { download: async () => { throw new Error("checksum mismatch"); } });
    expect(await installUpdate(manifest, "now", { onProgress: () => {} }, deps)).toEqual({
      status: "error",
      message: "checksum mismatch",
    });
    expect(stop).toHaveBeenCalledTimes(1);
    expect(deps.activate).not.toHaveBeenCalled();
  });

  it("嘗試次數已達上限：拒絕", async () => {
    const manifest = makeManifest();
    const { deps } = makeDeps(manifest);
    deps.store.set("ota_attempts", JSON.stringify({ version: "0.3.2-beta", count: MAX_ATTEMPTS_PER_VERSION }));
    expect((await installUpdate(manifest, "now", {}, deps)).status).toBe("rejected");
    expect(deps.download).not.toHaveBeenCalled();
  });

  it("網頁版不能安裝", async () => {
    const manifest = makeManifest();
    const { deps } = makeDeps(manifest, { isNative: () => false });
    expect((await installUpdate(manifest, "now", {}, deps)).status).toBe("rejected");
  });
});

describe("「稍後」：同一個版本 12 小時內不再自動詢問", () => {
  const store = () => {
    const data = new Map<string, string>();
    return { get: (k: string) => data.get(k) ?? null, set: (k: string, v: string) => void data.set(k, v) };
  };
  const t0 = 1_800_000_000_000;

  it("期限內是已略過，超過就不是", () => {
    const s = store();
    dismissVersion("0.4.2-beta", s, t0);
    expect(isDismissed("0.4.2-beta", s, t0 + 1000)).toBe(true);
    expect(isDismissed("0.4.2-beta", s, t0 + DISMISS_MS - 1)).toBe(true);
    expect(isDismissed("0.4.2-beta", s, t0 + DISMISS_MS)).toBe(false);
  });

  it("只對那個版本有效，更新的版本還是會詢問", () => {
    const s = store();
    dismissVersion("0.4.2-beta", s, t0);
    expect(isDismissed("0.4.3-beta", s, t0 + 1000)).toBe(false);
  });

  it("紀錄壞掉、或手機時間被往回調時，不會把它當成已略過", () => {
    const s = store();
    expect(isDismissed("0.4.2-beta", s, t0)).toBe(false);
    s.set("ota_dismissed", "not json");
    expect(isDismissed("0.4.2-beta", s, t0)).toBe(false);
    dismissVersion("0.4.2-beta", s, t0);
    expect(isDismissed("0.4.2-beta", s, t0 - 5000)).toBe(false);
  });
});
