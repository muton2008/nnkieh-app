/**
 * 產生即時更新包：release-ota/bundle-<版本>.zip 與 release-ota/version.json（已簽章）。
 *
 * 用法：npm run ota:release
 *       npm run ota:release -- --min-native 0.3.1-beta   （指定這個更新至少需要的 APK 版本）
 *       npm run ota:release -- --skip-build              （已經建置好 out/ 時跳過建置）
 *
 * 版本號來自 package.json 的 version，請先調高它（必須比使用者目前的版本新）。
 * 注意：這支腳本不會動到 Android 的 versionCode / versionName。
 */
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const {
  DEFAULT_BASE_URL,
  sha256File,
  createBundleZip,
  publicJwkFromPrivatePem,
  signManifest,
  readGradleVersionName,
  readPublicKeyFromSource,
} = require('./lib/ota');

const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'out');
const RELEASE_DIR = path.join(ROOT, 'release-ota');
const PRIVATE_KEY_PATH = path.join(ROOT, '.ota-private-key.pem');
const PUBLIC_KEY_SOURCE = path.join(ROOT, 'lib', 'update-public-key.ts');
const GRADLE = path.join(ROOT, 'android', 'app', 'build.gradle');
const VERSION_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

function fail(message) {
  console.error(`\n❌ ${message}\n`);
  process.exit(1);
}

function argValue(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf-8')).version;
if (!VERSION_RE.test(version)) fail(`package.json 的 version「${version}」不是 x.y.z 或 x.y.z-標籤 的格式`);

const minNativeVersion = argValue('--min-native') || readGradleVersionName(GRADLE);
if (!VERSION_RE.test(minNativeVersion)) fail(`--min-native「${minNativeVersion}」格式錯誤`);

// 簽章金鑰：檔案優先，也可以用環境變數 OTA_PRIVATE_KEY（例如放在 CI 的 secret）
let privatePem = fs.existsSync(PRIVATE_KEY_PATH) ? fs.readFileSync(PRIVATE_KEY_PATH, 'utf-8') : null;
if (!privatePem && process.env.OTA_PRIVATE_KEY) privatePem = process.env.OTA_PRIVATE_KEY.replace(/\\n/g, '\n');
if (!privatePem) fail('找不到私鑰。請先執行 npm run ota:keygen（或設定環境變數 OTA_PRIVATE_KEY）。');

// 確認 App 內的公鑰和這把私鑰是一對，否則簽出來的更新所有使用者都會拒絕
const embedded = readPublicKeyFromSource(PUBLIC_KEY_SOURCE);
if (!embedded) fail('lib/update-public-key.ts 還沒有公鑰。請先執行 npm run ota:keygen，並重新打包安裝 APK。');
const derived = publicJwkFromPrivatePem(privatePem);
if (embedded.x !== derived.x || embedded.y !== derived.y) {
  fail('私鑰和 lib/update-public-key.ts 裡的公鑰不是一對，簽出來的更新會被所有 App 拒絕。');
}

// 提醒事項（不擋）
const changelog = fs.readFileSync(path.join(ROOT, 'lib', 'changelog.ts'), 'utf-8');
if (!changelog.includes(`version: "${version}"`)) {
  console.warn(`⚠️  lib/changelog.ts 還沒有 ${version} 的更新說明，使用者更新後的「版本更新」視窗會顯示舊的內容。`);
}
const envFiles = ['.env', '.env.production', '.env.local'].map((f) => path.join(ROOT, f)).filter(fs.existsSync);
if (!envFiles.some((f) => /^NEXT_PUBLIC_API_BASE_URL=.+/m.test(fs.readFileSync(f, 'utf-8')))) {
  console.warn('⚠️  .env 裡找不到 NEXT_PUBLIC_API_BASE_URL；更新包必須用和 APK 相同的環境變數建置，否則更新後 App 會連錯後端。');
}

if (!process.argv.includes('--skip-build')) {
  console.log('\n🏗️  建置靜態匯出（不會更動 Android 版本號）...\n');
  execSync('node scripts/build-cap.js --ota', { cwd: ROOT, stdio: 'inherit' });
}

const baseUrl = (process.env.OTA_BASE_URL || DEFAULT_BASE_URL).replace(/\/$/, '');
const zipName = `bundle-${version}.zip`;
const zipPath = path.join(RELEASE_DIR, zipName);

fs.rmSync(RELEASE_DIR, { recursive: true, force: true });
createBundleZip(OUT_DIR, zipPath);

const manifest = signManifest(
  {
    version,
    url: `${baseUrl}/${zipName}`,
    checksum: sha256File(zipPath),
    minNativeVersion,
    createdAt: new Date().toISOString(),
  },
  privatePem
);
fs.writeFileSync(path.join(RELEASE_DIR, 'version.json'), JSON.stringify(manifest, null, 2) + '\n');

const sizeMb = (fs.statSync(zipPath).size / 1024 / 1024).toFixed(2);
console.log(`\n✅ 更新包完成：release-ota/${zipName}（${sizeMb} MB），版本 ${version}，需要 APK >= ${minNativeVersion}\n`);
console.log('接下來把 release-ota/ 裡的兩個檔案上傳到 GitHub Release（tag 固定為 ota）：\n');
console.log('  有安裝 GitHub CLI：');
console.log(`    gh release create ota --title "OTA" --notes "即時更新用，請勿刪除" release-ota/${zipName} release-ota/version.json`);
console.log('  （第二次之後 ota 這個 release 已存在，改用：）');
console.log(`    gh release upload ota release-ota/${zipName} release-ota/version.json --clobber\n`);
console.log('  沒有 GitHub CLI：到 GitHub 的 Releases 頁面，編輯 tag 為 ota 的那個 release，');
console.log('  把這兩個檔案拖進去（version.json 要替換舊的）。\n');
