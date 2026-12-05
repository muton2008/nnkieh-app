/**
 * 即時更新（OTA）的更新清單：格式驗證、版本比較、簽章驗證。
 * 這個檔案是純函式，不依賴 Capacitor，所以可以直接用單元測試驗證。
 *
 * 簽章用 ECDSA P-256 + SHA-256。私鑰只放在你自己的電腦（.ota-private-key.pem），
 * App 內只有公鑰（lib/update-public-key.ts）。就算有人拿到你的 GitHub 帳號，
 * 沒有私鑰也做不出能通過驗證的更新。
 */

export interface OtaManifest {
  version: string;
  url: string;
  /** 更新包 zip 的 SHA-256（小寫十六進位） */
  checksum: string;
  /** 這個更新包至少需要的 APK 版本（versionName） */
  minNativeVersion: string;
  createdAt: string;
  /** 對 signedPayload() 的 ECDSA 簽章（base64，IEEE P1363 格式） */
  signature: string;
}

const VERSION_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const SHA256_RE = /^[0-9a-f]{64}$/;
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

export function isValidVersion(value: unknown): value is string {
  return typeof value === "string" && value.length <= 40 && VERSION_RE.test(value);
}

function splitVersion(version: string): { core: number[]; pre: string[] } {
  const dash = version.indexOf("-");
  const core = (dash < 0 ? version : version.slice(0, dash)).split(".").map(Number);
  const pre = dash < 0 ? [] : version.slice(dash + 1).split(".");
  return { core, pre };
}

/** 依 semver 規則比較：a 較新回傳 1、相同 0、較舊 -1（0.3.1 比 0.3.1-beta 新） */
export function compareVersions(a: string, b: string): number {
  const x = splitVersion(a);
  const y = splitVersion(b);

  for (let i = 0; i < 3; i++) {
    if (x.core[i] !== y.core[i]) return x.core[i] < y.core[i] ? -1 : 1;
  }
  if (x.pre.length === 0 && y.pre.length === 0) return 0;
  if (x.pre.length === 0) return 1;
  if (y.pre.length === 0) return -1;

  const length = Math.max(x.pre.length, y.pre.length);
  for (let i = 0; i < length; i++) {
    const p = x.pre[i];
    const q = y.pre[i];
    if (p === undefined) return -1;
    if (q === undefined) return 1;

    const pNum = /^\d+$/.test(p);
    const qNum = /^\d+$/.test(q);
    if (pNum && qNum) {
      const diff = Number(p) - Number(q);
      if (diff !== 0) return diff < 0 ? -1 : 1;
    } else if (pNum) {
      return -1;
    } else if (qNum) {
      return 1;
    } else if (p !== q) {
      return p < q ? -1 : 1;
    }
  }
  return 0;
}

/** 被簽章的內容。scripts/lib/ota.js 有一份相同的格式，兩邊的一致性有測試守著。 */
export function signedPayload(m: Pick<OtaManifest, "version" | "url" | "checksum" | "minNativeVersion" | "createdAt">): string {
  return ["ota-v1", m.version, m.url, m.checksum, m.minNativeVersion, m.createdAt].join("\n");
}

type ParseResult = { ok: true; manifest: OtaManifest } | { ok: false; reason: string };

/** 驗證從網路抓回來的清單格式（不信任內容）；url 必須在允許的前綴底下 */
export function parseManifest(raw: unknown, allowedUrlPrefix: string): ParseResult {
  if (!raw || typeof raw !== "object") return { ok: false, reason: "清單格式錯誤" };
  const m = raw as Record<string, unknown>;

  if (!isValidVersion(m.version)) return { ok: false, reason: "version 格式錯誤" };
  if (!isValidVersion(m.minNativeVersion)) return { ok: false, reason: "minNativeVersion 格式錯誤" };
  if (typeof m.checksum !== "string" || !SHA256_RE.test(m.checksum)) return { ok: false, reason: "checksum 格式錯誤" };
  if (typeof m.createdAt !== "string" || m.createdAt.length > 40) return { ok: false, reason: "createdAt 格式錯誤" };
  if (typeof m.signature !== "string" || m.signature.length > 200 || !BASE64_RE.test(m.signature)) {
    return { ok: false, reason: "signature 格式錯誤" };
  }

  if (typeof m.url !== "string" || m.url.length > 300) return { ok: false, reason: "url 格式錯誤" };
  let parsed: URL;
  try {
    parsed = new URL(m.url);
  } catch {
    return { ok: false, reason: "url 格式錯誤" };
  }
  if (parsed.protocol !== "https:" || !m.url.startsWith(allowedUrlPrefix) || !parsed.pathname.endsWith(".zip")) {
    return { ok: false, reason: "url 不在允許的位置" };
  }

  return {
    ok: true,
    manifest: {
      version: m.version,
      url: m.url,
      checksum: m.checksum,
      minNativeVersion: m.minNativeVersion,
      createdAt: m.createdAt,
      signature: m.signature,
    },
  };
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** 用公鑰驗證簽章。任何錯誤（沒有公鑰、環境不支援 WebCrypto、格式錯）一律當作驗證失敗。 */
export async function verifyManifestSignature(manifest: OtaManifest, publicKey: JsonWebKey | null): Promise<boolean> {
  if (!publicKey) return false;
  try {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) return false;
    const key = await subtle.importKey("jwk", publicKey, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    return await subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      key,
      base64ToBytes(manifest.signature),
      new TextEncoder().encode(signedPayload(manifest))
    );
  } catch {
    return false;
  }
}

/** 是否該檢查更新（避免每次回到前景都連線） */
export function shouldCheck(nowMs: number, lastCheckMs: number | null, intervalMs: number): boolean {
  if (lastCheckMs === null || !Number.isFinite(lastCheckMs)) return true;
  return nowMs - lastCheckMs >= intervalMs || nowMs < lastCheckMs;
}
