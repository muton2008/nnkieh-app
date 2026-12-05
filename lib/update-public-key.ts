/**
 * 即時更新（OTA）的簽章公鑰，由 `npm run ota:keygen` 產生並寫入。
 *
 * - 公鑰可以公開、可以提交。對應的私鑰 .ota-private-key.pem 絕對不能提交，而且要自己備份：
 *   私鑰弄丟的話，已經安裝的 App 就收不到更新了，只能重新安裝新的 APK。
 * - 值為 null 代表還沒設定：App 會拒絕所有即時更新（預設安全）。
 */
export const OTA_PUBLIC_KEY: JsonWebKey | null = {
  "kty": "EC",
  "crv": "P-256",
  "x": "Nz5IxiU8FwVNqG2pY8CWvdhhnXQ8Azp7ZyEBcCkVdJk",
  "y": "UaV50dDbjCGTL_OI_h8YZyrZGFrMQZoyDjkS_xjBRs4"
};
