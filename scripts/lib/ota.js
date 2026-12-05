/**
 * 即時更新（OTA）發布用的共用函式：打包 zip、計算檢查碼、簽章、金鑰處理。
 * 簽章格式必須和 lib/update-manifest.ts 的 signedPayload() 完全一致（有測試守著）。
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const DEFAULT_BASE_URL = 'https://github.com/muton2008/nnkieh-app/releases/download/ota';

function signedPayload(m) {
  return ['ota-v1', m.version, m.url, m.checksum, m.minNativeVersion, m.createdAt].join('\n');
}

function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

/** 把靜態匯出資料夾壓成 zip（index.html 在 zip 的最上層，這是外掛的要求） */
function createBundleZip(outDir, zipPath) {
  if (!fs.existsSync(path.join(outDir, 'index.html'))) {
    throw new Error(`${outDir} 裡找不到 index.html，請先完成靜態匯出`);
  }
  const AdmZip = require('adm-zip');
  const zip = new AdmZip();
  zip.addLocalFolder(outDir);
  fs.mkdirSync(path.dirname(zipPath), { recursive: true });
  zip.writeZip(zipPath);
}

function generateKeyPair() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const { kty, crv, x, y } = publicKey.export({ format: 'jwk' });
  return {
    privatePem: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    publicJwk: { kty, crv, x, y },
  };
}

function publicJwkFromPrivatePem(pem) {
  const { kty, crv, x, y } = crypto.createPublicKey(crypto.createPrivateKey(pem)).export({ format: 'jwk' });
  return { kty, crv, x, y };
}

/** 簽章：IEEE P1363 格式，才能直接給瀏覽器的 WebCrypto 驗證 */
function signManifest(fields, privatePem) {
  const signature = crypto
    .sign('sha256', Buffer.from(signedPayload(fields)), {
      key: crypto.createPrivateKey(privatePem),
      dsaEncoding: 'ieee-p1363',
    })
    .toString('base64');
  return { ...fields, signature };
}

function readGradleVersionName(gradlePath) {
  const match = fs.readFileSync(gradlePath, 'utf-8').match(/versionName\s+"([^"]+)"/);
  if (!match) throw new Error(`在 ${gradlePath} 找不到 versionName`);
  return match[1];
}

/** 從 lib/update-public-key.ts 讀出目前寫死在 App 裡的公鑰（沒設定回傳 null） */
function readPublicKeyFromSource(tsPath) {
  const source = fs.readFileSync(tsPath, 'utf-8');
  const match = source.match(/OTA_PUBLIC_KEY:\s*JsonWebKey\s*\|\s*null\s*=\s*(null|\{[\s\S]*?\});/);
  if (!match || match[1] === 'null') return null;
  return JSON.parse(match[1]);
}

function writePublicKeySource(tsPath, jwk) {
  const source = fs.readFileSync(tsPath, 'utf-8');
  const next = source.replace(
    /OTA_PUBLIC_KEY:\s*JsonWebKey\s*\|\s*null\s*=\s*(null|\{[\s\S]*?\});/,
    `OTA_PUBLIC_KEY: JsonWebKey | null = ${JSON.stringify(jwk, null, 2)};`
  );
  if (next === source && !source.includes(JSON.stringify(jwk, null, 2))) {
    throw new Error('lib/update-public-key.ts 的格式不符，無法自動寫入公鑰');
  }
  fs.writeFileSync(tsPath, next);
}

module.exports = {
  DEFAULT_BASE_URL,
  signedPayload,
  sha256File,
  createBundleZip,
  generateKeyPair,
  publicJwkFromPrivatePem,
  signManifest,
  readGradleVersionName,
  readPublicKeyFromSource,
  writePublicKeySource,
};
