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
  | { status: "needs-new-apk"; required: string; installed: string }
  | { status: "rejected"; reason: string }
  | { status: "downloaded"; version: string }
  | { status: "error"; message: string };

interface KeyValueStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

export interface UpdaterDeps {
  isNative(): boolean;
  currentVersion: string;
  getNativeVersion(): Promise<string>;
  fetchManifest(url: string): Promise<unknown>;
  verify(manifest: OtaManifest): Promise<boolean>;
  download(options: { url: string; version: string; checksum: string }): Promise<{ id: string }>;
  scheduleNext(id: string): Promise<void>;
  store: KeyValueStore;
}

const localStore: KeyValueStore = {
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
    scheduleNext: (id) =>
      withUpdater(async (updater) => {
        await updater.next({ id });
      }),
    store: localStore,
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

/** 檢查並下載更新（會在「下次切到背景或重開 App」時自動套用） */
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

    const previous = readAttempts(deps.store);
    const count = previous?.version === manifest.version ? previous.count : 0;
    if (count >= MAX_ATTEMPTS_PER_VERSION) {
      return { status: "rejected", reason: "這個版本已多次嘗試安裝未成功，已停止重試" };
    }
    deps.store.set(ATTEMPT_KEY, JSON.stringify({ version: manifest.version, count: count + 1 }));

    const bundle = await deps.download({ url: manifest.url, version: manifest.version, checksum: manifest.checksum });
    await deps.scheduleNext(bundle.id);
    return { status: "downloaded", version: manifest.version };
  } catch (error) {
    return { status: "error", message: error instanceof Error ? error.message : String(error) };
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
  console.log("[OTA] " + JSON.stringify(result));
}

export function recordUpdateResult(result: UpdateCheckResult, store: KeyValueStore = localStore, now: number = Date.now()): void {
  store.set(LAST_RESULT_KEY, JSON.stringify({ at: now, result } satisfies StoredUpdateResult));
}

export function readLastUpdateResult(store: KeyValueStore = localStore): StoredUpdateResult | null {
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

export function formatRelativeTime(nowMs: number, thenMs: number): string {
  const seconds = Math.max(0, Math.floor((nowMs - thenMs) / 1000));
  if (seconds < 60) return "剛剛";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} 分鐘前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} 小時前`;
  return `${Math.floor(hours / 24)} 天前`;
}
