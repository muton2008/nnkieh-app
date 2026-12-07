// @vitest-environment node
import { describe, it, expect } from "vitest";
import {
  describeUpdateResult,
  summarizeUpdateResult,
  formatRelativeTime,
  readLastUpdateResult,
  recordUpdateResult,
  type UpdateCheckResult,
} from "@/lib/app-updater";

function memoryStore(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return { get: (k: string) => data.get(k) ?? null, set: (k: string, v: string) => void data.set(k, v) };
}

describe("describeUpdateResult（設定頁顯示的文字）", () => {
  it.each<[UpdateCheckResult, string]>([
    [{ status: "unsupported" }, "網頁版不使用即時更新"],
    [{ status: "up-to-date", current: "0.4.0-beta", latest: "0.4.0-beta" }, "已是最新（目前 0.4.0-beta，雲端最新 0.4.0-beta）"],
    [{ status: "available", current: "0.4.0-beta", version: "0.4.1-beta" }, "發現新版本 0.4.1-beta（目前 0.4.0-beta）"],
    [{ status: "needs-new-apk", required: "0.5.0", installed: "0.4.0-beta" }, "需要重新安裝 APK（更新要求 0.5.0，你的是 0.4.0-beta）"],
    [{ status: "rejected", reason: "簽章驗證失敗" }, "更新被拒絕：簽章驗證失敗"],
    [{ status: "downloaded", version: "0.4.1-beta" }, "已下載 0.4.1-beta，關閉並重開 App 後套用"],
    [{ status: "error", message: "HTTP 404" }, "檢查失敗：HTTP 404"],
  ])("%j", (result, expected) => {
    expect(describeUpdateResult(result)).toBe(expected);
  });
});

describe("紀錄最近一次結果", () => {
  it("寫入後可以讀回來", () => {
    const store = memoryStore();
    recordUpdateResult({ status: "error", message: "HTTP 404" }, store, 1234);
    expect(readLastUpdateResult(store)).toEqual({ at: 1234, result: { status: "error", message: "HTTP 404" } });
  });

  it("沒有紀錄或紀錄壞掉時回傳 null", () => {
    expect(readLastUpdateResult(memoryStore())).toBeNull();
    expect(readLastUpdateResult(memoryStore({ ota_last_result: "not json" }))).toBeNull();
    expect(readLastUpdateResult(memoryStore({ ota_last_result: '{"at":"x"}' }))).toBeNull();
  });
});

describe("formatRelativeTime", () => {
  const now = 1_000_000_000_000;
  it.each([
    [0, "剛剛"],
    [59_000, "剛剛"],
    [60_000, "1 分鐘前"],
    [59 * 60_000, "59 分鐘前"],
    [3 * 3600_000, "3 小時前"],
    [47 * 3600_000, "47 小時前"],
    [3 * 86400_000, "3 天前"],
  ])("%i 毫秒前 → %s", (ago, expected) => {
    expect(formatRelativeTime(now, now - ago)).toBe(expected);
  });

  it("時間在未來（手機時間被調整）也不會出現負數", () => {
    expect(formatRelativeTime(now, now + 10_000)).toBe("剛剛");
  });
});

describe("summarizeUpdateResult（設定頁排版用：標題 + 說明）", () => {
  it.each<[UpdateCheckResult, string, string | undefined, string]>([
    [{ status: "up-to-date", current: "0.4.0", latest: "0.4.0" }, "已是最新版本", "目前 0.4.0，雲端最新 0.4.0", "ok"],
    [{ status: "available", current: "0.4.0", version: "0.4.1" }, "發現新版本 0.4.1", "按「檢查更新」可以重新開啟更新視窗", "info"],
    [{ status: "downloaded", version: "0.4.1" }, "已下載 0.4.1", "關閉並重開 App 後套用", "info"],
    [{ status: "needs-new-apk", required: "0.5.0", installed: "0.4.0" }, "需要重新安裝 App", "這個更新要求 App 版本 0.5.0 以上，你的是 0.4.0", "warn"],
    [{ status: "rejected", reason: "簽章驗證失敗" }, "更新被拒絕", "簽章驗證失敗", "error"],
    [{ status: "error", message: "HTTP 404" }, "檢查失敗", "HTTP 404", "error"],
    [{ status: "unsupported" }, "網頁版不使用即時更新", undefined, "info"],
  ])("%j", (result, headline, detail, tone) => {
    expect(summarizeUpdateResult(result)).toEqual({ headline, detail, tone });
  });

  it("紀錄時不會把整份清單（含簽章）存起來", () => {
    const store = memoryStore();
    recordUpdateResult(
      { status: "available", current: "0.4.0", version: "0.4.1", manifest: { signature: "SECRET" } as never },
      store,
      1
    );
    const raw = store.get("ota_last_result") ?? "";
    expect(raw).not.toContain("SECRET");
    expect(readLastUpdateResult(store)?.result).toEqual({ status: "available", current: "0.4.0", version: "0.4.1" });
  });
});
