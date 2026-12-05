// @vitest-environment node
import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";
import {
  compareVersions,
  isValidVersion,
  parseManifest,
  shouldCheck,
  signedPayload,
  verifyManifestSignature,
  type OtaManifest,
} from "@/lib/update-manifest";

const require = createRequire(import.meta.url);
const ota = require("../scripts/lib/ota.js");

const PREFIX = "https://github.com/muton2008/nnkieh-app/releases/download/ota/";
const CHECKSUM = "a".repeat(64);

function signedManifest(overrides: Partial<OtaManifest> = {}, privatePem?: string) {
  const pair = ota.generateKeyPair();
  const fields = {
    version: "0.3.2-beta",
    url: `${PREFIX}bundle-0.3.2-beta.zip`,
    checksum: CHECKSUM,
    minNativeVersion: "0.3.1-beta",
    createdAt: "2026-12-05T00:00:00.000Z",
    ...overrides,
  };
  const manifest: OtaManifest = ota.signManifest(fields, privatePem ?? pair.privatePem);
  return { manifest, publicJwk: pair.publicJwk as JsonWebKey, privatePem: pair.privatePem as string };
}

describe("compareVersions（semver 規則）", () => {
  it.each([
    ["0.3.2-beta", "0.3.1-beta", 1],
    ["0.3.1-beta", "0.3.2-beta", -1],
    ["0.3.1-beta", "0.3.1-beta", 0],
    ["0.10.0", "0.9.0", 1],
    ["1.0.0", "1.0.0-beta", 1],
    ["1.0.0-beta", "1.0.0", -1],
    ["1.0.0-alpha", "1.0.0-alpha.1", -1],
    ["1.0.0-beta.2", "1.0.0-beta.11", -1],
    ["1.0.0-alpha.1", "1.0.0-alpha.beta", -1],
    ["1.0.0-rc.1", "1.0.0-beta.9", 1],
  ])("%s vs %s → %i", (a, b, expected) => {
    expect(compareVersions(a, b)).toBe(expected);
  });
});

describe("isValidVersion", () => {
  it("只接受 x.y.z 或 x.y.z-標籤", () => {
    expect(isValidVersion("0.3.1-beta")).toBe(true);
    expect(isValidVersion("1.2.3")).toBe(true);
    for (const bad of ["1.2", "v1.2.3", "1.2.3-", "latest", "", "1.2.3 ", 123, null]) {
      expect(isValidVersion(bad)).toBe(false);
    }
  });
});

describe("parseManifest", () => {
  const valid = {
    version: "0.3.2-beta",
    url: `${PREFIX}bundle-0.3.2-beta.zip`,
    checksum: CHECKSUM,
    minNativeVersion: "0.3.1-beta",
    createdAt: "2026-12-05T00:00:00.000Z",
    signature: "QUJD",
  };

  it("接受格式正確的清單", () => {
    expect(parseManifest(valid, PREFIX).ok).toBe(true);
  });

  it.each([
    ["不是物件", null],
    ["version 錯誤", { ...valid, version: "latest" }],
    ["minNativeVersion 錯誤", { ...valid, minNativeVersion: "1" }],
    ["checksum 不是 sha256", { ...valid, checksum: "abc" }],
    ["checksum 含大寫", { ...valid, checksum: "A".repeat(64) }],
    ["signature 不是 base64", { ...valid, signature: "not base64!" }],
    ["url 不是 https", { ...valid, url: PREFIX.replace("https", "http") + "b.zip" }],
    ["url 在別的網站", { ...valid, url: "https://evil.example.com/ota/b.zip" }],
    ["url 長得像但前綴不同", { ...valid, url: "https://github.com/muton2008/nnkieh-app/releases/download/ota-evil/b.zip" }],
    ["url 不是 zip", { ...valid, url: `${PREFIX}bundle.js` }],
    ["缺欄位", { version: "0.3.2-beta" }],
  ])("拒絕：%s", (_name, input) => {
    expect(parseManifest(input, PREFIX).ok).toBe(false);
  });
});

describe("簽章驗證（Node 簽章 ↔ 瀏覽器 WebCrypto 驗證）", () => {
  it("正確的簽章通過", async () => {
    const { manifest, publicJwk } = signedManifest();
    expect(await verifyManifestSignature(manifest, publicJwk)).toBe(true);
  });

  it.each([
    ["version", { version: "9.9.9" }],
    ["url", { url: `${PREFIX}evil.zip` }],
    ["checksum", { checksum: "b".repeat(64) }],
    ["minNativeVersion", { minNativeVersion: "0.0.1" }],
    ["createdAt", { createdAt: "2030-01-01T00:00:00.000Z" }],
  ])("簽完後竄改 %s 會失敗", async (_field, change) => {
    const { manifest, publicJwk } = signedManifest();
    expect(await verifyManifestSignature({ ...manifest, ...change }, publicJwk)).toBe(false);
  });

  it("用別把私鑰簽的會失敗", async () => {
    const attacker = ota.generateKeyPair();
    const { manifest } = signedManifest({}, attacker.privatePem);
    const legit = ota.generateKeyPair();
    expect(await verifyManifestSignature(manifest, legit.publicJwk)).toBe(false);
  });

  it("沒有公鑰（尚未設定）一律失敗", async () => {
    const { manifest } = signedManifest();
    expect(await verifyManifestSignature(manifest, null)).toBe(false);
  });

  it("亂寫的簽章不會丟出例外，只是失敗", async () => {
    const { manifest, publicJwk } = signedManifest();
    expect(await verifyManifestSignature({ ...manifest, signature: "AAAA" }, publicJwk)).toBe(false);
  });

  it("兩邊的簽章內容格式一致", () => {
    const fields = {
      version: "1.2.3",
      url: `${PREFIX}b.zip`,
      checksum: CHECKSUM,
      minNativeVersion: "1.0.0",
      createdAt: "2026-01-01T00:00:00.000Z",
    };
    expect(signedPayload(fields)).toBe(ota.signedPayload(fields));
  });
});

describe("shouldCheck", () => {
  const HOUR = 3600_000;
  it("沒檢查過就檢查", () => expect(shouldCheck(1000, null, HOUR)).toBe(true));
  it("間隔不足不檢查", () => expect(shouldCheck(1000 + HOUR - 1, 1000, HOUR)).toBe(false));
  it("間隔夠了就檢查", () => expect(shouldCheck(1000 + HOUR, 1000, HOUR)).toBe(true));
  it("手機時間被往回調時也會檢查（避免永遠卡住）", () => expect(shouldCheck(500, 1000, HOUR)).toBe(true));
  it("紀錄壞掉就檢查", () => expect(shouldCheck(1000, Number.NaN, HOUR)).toBe(true));
});
