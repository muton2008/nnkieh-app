/**
 * 即時更新（OTA）：只在原生 App 內執行，只替換網頁部分（打包進 APK 的 out 資料夾）。
 *
 * 流程：讀 GitHub Release 上的 version.json → 驗證格式與簽章 → 比對版本與 APK 相容性
 *       → 下載 zip（外掛會再驗 SHA-256）→ 排程在「下次切到背景或重開 App」時套用。
 * 套用後的新版本若沒有在時限內呼叫 notifyAppReady()，外掛會自動退回上一個正常版本。
 *
 * 任何一步失敗都只會回報結果、不會丟出例外，不會影響 App 正常使用。
 */
import { Capacitor } from "@capacitor/core";
import { APP_VERSION } from "@/lib/version";
import { OTA_PUBLIC_KEY } from "@/lib/update-public-key";
import {
  compareVersions,
  parseManifest,
  verifyManifestSignature,
  type OtaManifest,
} from "@/lib/update-manifest";

/** 更新檔放在這個 GitHub Release（tag 固定為 ota，每次發布用 --clobber 覆蓋 version.json） */
export const OTA_BASE_URL = (
  process.env.NEXT_PUBLIC_OTA_BASE_URL || "https://github.com/muton2008/nnkieh-app/releases/download/ota"
).replace(/\/$/, "");

export const OTA_MANIFEST_URL = `${OTA_BASE_URL}/version.json`;
const ALLOWED_URL_PREFIX = `${OTA_BASE_URL}/`;

/** 同一個版本最多嘗試下載幾次，避免壞掉的版本被退回後又重複下載的無限循環 */
export const MAX_ATTEMPTS_PER_VERSION = 3;
export const CHECK_INTERVAL_MS = 3 * 60 * 60 * 1000;

export type UpdateCheckResult =
  | { status: "unsupported" }
  | { status: "up-to-date"; current: string; latest: string }
  /** 發現可用的新版本（還沒下載）。manifest 只在記憶體內傳遞，不會存進紀錄 */
  | { status: "available"; current: string; version: string; manifest?: OtaManifest }
  | { status: "needs-new-apk"; required: string; installed: string }
  | { status: "rejected"; reason: string }
  | { status: "downloaded"; version: string }
  | { status: "error"; message: string };

export interface KeyValueStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

/** 套用方式：now = 立刻重新啟動並套用；next = 下次切到背景或重開 App 時套用 */
export type InstallMode = "now" | "next";
export type InstallStage = "downloading" | "applying";

export interface UpdaterDeps {
  isNative(): boolean;
  currentVersion: string;
  getNativeVersion(): Promise<string>;
  fetchManifest(url: string): Promise<unknown>;
  verify(manifest: OtaManifest): Promise<boolean>;
  download(options: { url: string; version: string; checksum: string }): Promise<{ id: string }>;
  /** 套用已下載的版本：now → set()（立刻重新載入）；next → next()（下次背景或重開時） */
  activate(id: string, mode: InstallMode): Promise<void>;
  /** 監聽下載進度（百分比），回傳取消監聽的函式 */
  watchProgress(onProgress: (percent: number) => void): Promise<() => void>;
  store: KeyValueStore;
}

export const localKeyValueStore: KeyValueStore = {
  get: (key) => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set: (key, value) => {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* 儲存失敗就略過 */
    }
  },
};

type Updater = typeof import("@capgo/capacitor-updater").CapacitorUpdater;

/**
 * 重要：Capacitor 外掛是 Proxy，對「任何」屬性（包含 then）都會回傳一個函式。
 * 如果把外掛物件從 async 函式 return 出去，或直接 await 它，JavaScript 會把它當成 Promise，
 * 去呼叫它的 then() → 丟出 "CapacitorUpdater.then() is not implemented"，而且那個 Promise 永遠不會完成。
 * 所以外掛只能「當成參數傳進回呼函式」，絕對不能被 return 或 await。
 * （tests/app-updater-plugin.test.ts 用會卡死的假外掛守著這一點。）
 */
async function withUpdater<T>(use: (updater: Updater) => Promise<T>): Promise<T> {
  const { CapacitorUpdater } = await import("@capgo/capacitor-updater");
  return use(CapacitorUpdater);
}

function defaultDeps(): UpdaterDeps {
  return {
    isNative: () => Capacitor.isNativePlatform(),
    currentVersion: APP_VERSION,
    getNativeVersion: () => withUpdater(async (updater) => (await updater.current()).native),
    fetchManifest: async (url) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10_000);
      try {
        const res = await fetch(url, { cache: "no-store", signal: controller.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        // 先當文字再解析：GitHub 可能回 application/octet-stream，原生 HTTP 不一定會自動轉成 JSON
        return JSON.parse(await res.text());
      } finally {
        clearTimeout(timer);
      }
    },
    verify: (manifest) => verifyManifestSignature(manifest, OTA_PUBLIC_KEY),
    download: (options) =>
      withUpdater(async (updater) => {
        const bundle = await updater.download(options);
        return { id: bundle.id };
      }),
    activate: (id, mode) =>
      withUpdater(async (updater) => {
        if (mode === "now") await updater.set({ id });
        else await updater.next({ id });
      }),
    watchProgress: (onProgress) =>
      withUpdater(async (updater) => {
        const handle = await updater.addListener("updaterEvent", (event) => {
          if (event.type === "download") onProgress(event.data.percent);
        });
        // 回傳「函式」而不是外掛或 handle 物件本身（見 withUpdater 的說明）
        return () => {
          void handle.remove();
        };
      }),
    store: localKeyValueStore,
  };
}

const ATTEMPT_KEY = "ota_attempts";

function readAttempts(store: KeyValueStore): { version: string; count: number } | null {
  try {
    const parsed = JSON.parse(store.get(ATTEMPT_KEY) ?? "null");
    return parsed && typeof parsed.version === "string" && Number.isInteger(parsed.count) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * 檢查有沒有新版本：只檢查與驗證，不下載。
 * 發現新版本時回傳 available，由畫面詢問使用者後，再呼叫 installUpdate()。
 */
export async function checkForUpdate(deps: UpdaterDeps = defaultDeps()): Promise<UpdateCheckResult> {
  if (!deps.isNative()) return { status: "unsupported" };

  try {
    const parsed = parseManifest(await deps.fetchManifest(OTA_MANIFEST_URL), ALLOWED_URL_PREFIX);
    if (!parsed.ok) return { status: "rejected", reason: parsed.reason };
    const manifest = parsed.manifest;

    if (!(await deps.verify(manifest))) return { status: "rejected", reason: "簽章驗證失敗" };

    if (compareVersions(manifest.version, deps.currentVersion) <= 0) {
      return { status: "up-to-date", current: deps.currentVersion, latest: manifest.version };
    }

    const installed = await deps.getNativeVersion();
    if (compareVersions(installed, manifest.minNativeVersion) < 0) {
      return { status: "needs-new-apk", required: manifest.minNativeVersion, installed };
    }

    if (attemptsFor(deps.store, manifest.version) >= MAX_ATTEMPTS_PER_VERSION) {
      return { status: "rejected", reason: "這個版本已多次嘗試安裝未成功，已停止重試" };
    }

    return { status: "available", current: deps.currentVersion, version: manifest.version, manifest };
  } catch (error) {
    return { status: "error", message: error instanceof Error ? error.message : String(error) };
  }
}

function attemptsFor(store: KeyValueStore, version: string): number {
  const previous = readAttempts(store);
  return previous?.version === version ? previous.count : 0;
}

export interface InstallOptions {
  onProgress?: (percent: number) => void;
  onStage?: (stage: InstallStage) => void;
}

export type InstallResult =
  | { status: "installed"; version: string; mode: InstallMode }
  | { status: "rejected"; reason: string }
  | { status: "error"; message: string };

/**
 * 下載並套用更新（使用者同意之後才會呼叫）。
 * 不信任呼叫端傳進來的清單：進來之後會再驗證一次格式與簽章，才會下載。
 */
export async function installUpdate(
  manifest: OtaManifest,
  mode: InstallMode,
  options: InstallOptions = {},
  deps: UpdaterDeps = defaultDeps()
): Promise<InstallResult> {
  if (!deps.isNative()) return { status: "rejected", reason: "網頁版不使用即時更新" };

  let stopWatching: (() => void) | null = null;
  try {
    const parsed = parseManifest(manifest, ALLOWED_URL_PREFIX);
    if (!parsed.ok) return { status: "rejected", reason: parsed.reason };
    if (!(await deps.verify(parsed.manifest))) return { status: "rejected", reason: "簽章驗證失敗" };

    const count = attemptsFor(deps.store, parsed.manifest.version);
    if (count >= MAX_ATTEMPTS_PER_VERSION) {
      return { status: "rejected", reason: "這個版本已多次嘗試安裝未成功，已停止重試" };
    }
    deps.store.set(ATTEMPT_KEY, JSON.stringify({ version: parsed.manifest.version, count: count + 1 }));

    options.onStage?.("downloading");
    if (options.onProgress) stopWatching = await deps.watchProgress(options.onProgress);
    const bundle = await deps.download({
      url: parsed.manifest.url,
      version: parsed.manifest.version,
      checksum: parsed.manifest.checksum,
    });
    stopWatching?.();
    stopWatching = null;

    options.onStage?.("applying");
    await deps.activate(bundle.id, mode);
    return { status: "installed", version: parsed.manifest.version, mode };
  } catch (error) {
    return { status: "error", message: error instanceof Error ? error.message : String(error) };
  } finally {
    stopWatching?.();
  }
}

// ── 「稍後再說」：同一個版本 12 小時內不再自動跳出詢問（手動檢查不受影響）──

const DISMISS_KEY = "ota_dismissed";
export const DISMISS_MS = 12 * 60 * 60 * 1000;

export function dismissVersion(version: string, store: KeyValueStore = localKeyValueStore, now: number = Date.now()): void {
  store.set(DISMISS_KEY, JSON.stringify({ version, at: now }));
}

export function isDismissed(version: string, store: KeyValueStore = localKeyValueStore, now: number = Date.now()): boolean {
  try {
    const parsed = JSON.parse(store.get(DISMISS_KEY) ?? "null");
    return !!parsed && parsed.version === version && Number.isFinite(parsed.at) && now >= parsed.at && now - parsed.at < DISMISS_MS;
  } catch {
    return false;
  }
}

/** 告訴外掛「目前這個版本載入成功」。沒呼叫的話，新版本會被視為失敗並自動退回。 */
export async function markAppReady(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await withUpdater(async (updater) => {
      await updater.notifyAppReady();
    });
    console.log("[OTA] 已回報目前版本載入成功");
  } catch (error) {
    console.warn("[OTA] notifyAppReady 失敗: " + (error instanceof Error ? error.message : String(error)));
  }
}

// ── 檢查結果的紀錄與顯示（設定頁的「即時更新」狀態用）──

const LAST_RESULT_KEY = "ota_last_result";

export interface StoredUpdateResult {
  at: number;
  result: UpdateCheckResult;
}

/** 以 JSON 字串輸出（Android 的 logcat 看不到物件內容，直接印物件只會顯示 [object Object]） */
export function logUpdateResult(result: UpdateCheckResult): void {
  console.log("[OTA] " + JSON.stringify(withoutManifest(result)));
}

/** 紀錄與日誌不需要整份清單（含簽章），只留版本等摘要 */
function withoutManifest(result: UpdateCheckResult): UpdateCheckResult {
  if (result.status !== "available") return result;
  return { status: "available", current: result.current, version: result.version };
}

export function recordUpdateResult(result: UpdateCheckResult, store: KeyValueStore = localKeyValueStore, now: number = Date.now()): void {
  store.set(LAST_RESULT_KEY, JSON.stringify({ at: now, result: withoutManifest(result) } satisfies StoredUpdateResult));
}

export function readLastUpdateResult(store: KeyValueStore = localKeyValueStore): StoredUpdateResult | null {
  try {
    const parsed = JSON.parse(store.get(LAST_RESULT_KEY) ?? "null");
    return parsed && Number.isFinite(parsed.at) && typeof parsed.result?.status === "string" ? parsed : null;
  } catch {
    return null;
  }
}

export function describeUpdateResult(result: UpdateCheckResult): string {
  switch (result.status) {
    case "unsupported":
      return "網頁版不使用即時更新";
    case "up-to-date":
      return `已是最新（目前 ${result.current}，雲端最新 ${result.latest}）`;
    case "available":
      return `發現新版本 ${result.version}（目前 ${result.current}）`;
    case "needs-new-apk":
      return `需要重新安裝 APK（更新要求 ${result.required}，你的是 ${result.installed}）`;
    case "rejected":
      return `更新被拒絕：${result.reason}`;
    case "downloaded":
      return `已下載 ${result.version}，關閉並重開 App 後套用`;
    case "error":
      return `檢查失敗：${result.message}`;
  }
}

export type SummaryTone = "ok" | "info" | "warn" | "error";

/** 設定頁用：一行標題 + 一行說明，比 describeUpdateResult 更適合排版 */
export function summarizeUpdateResult(result: UpdateCheckResult): { headline: string; detail?: string; tone: SummaryTone } {
  switch (result.status) {
    case "unsupported":
      return { headline: "網頁版不使用即時更新", tone: "info" };
    case "up-to-date":
      return { headline: "已是最新版本", detail: `目前 ${result.current}，雲端最新 ${result.latest}`, tone: "ok" };
    case "available":
      return { headline: `發現新版本 ${result.version}`, detail: "按「檢查更新」可以重新開啟更新視窗", tone: "info" };
    case "downloaded":
      return { headline: `已下載 ${result.version}`, detail: "關閉並重開 App 後套用", tone: "info" };
    case "needs-new-apk":
      return {
        headline: "需要重新安裝 App",
        detail: `這個更新要求 App 版本 ${result.required} 以上，你的是 ${result.installed}`,
        tone: "warn",
      };
    case "rejected":
      return { headline: "更新被拒絕", detail: result.reason, tone: "error" };
    case "error":
      return { headline: "檢查失敗", detail: result.message, tone: "error" };
  }
}

export function formatRelativeTime(nowMs: number, thenMs: number): string {
  const seconds = Math.max(0, Math.floor((nowMs - thenMs) / 1000));
  if (seconds < 60) return "剛剛";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} 分鐘前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} 小時前`;
  return `${Math.floor(hours / 24)} 天前`;
}
