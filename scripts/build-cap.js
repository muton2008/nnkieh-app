/**
 * Capacitor 靜態匯出建置腳本
 *
 * 做三件事：
 * 1. 暫時移走 app/api（server-only routes）與 app/manifest.ts
 * 2. 用 output:'export' 執行 next build → 產出 out/
 * 3. 還原被移走的檔案
 *
 * 用法：node scripts/build-cap.js
 *       node scripts/build-cap.js --ota   （做即時更新包時使用：不更動 Android 的 versionCode / versionName）
 */

const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const API_DIR = path.join(ROOT, 'app', 'api');
const API_BACKUP = path.join(ROOT, 'app', '_api_backup');
const MANIFEST_FILE = path.join(ROOT, 'app', 'manifest.ts');
const MANIFEST_BACKUP = path.join(ROOT, 'app', '_manifest_backup.ts');
const LIB_FIREBASE_ADMIN = path.join(ROOT, 'lib', 'firebase-admin.ts');
const LIB_FIREBASE_ADMIN_BACKUP = path.join(ROOT, 'lib', '_firebase-admin_backup.ts');
const TSCONFIG_PATH = path.join(ROOT, 'tsconfig.json');
const ANDROID_BUILD_GRADLE = path.join(ROOT, 'android', 'app', 'build.gradle');

// 建置期間需要額外排除的備份路徑（避免 TS 編譯已移走的檔案）
const BACKUP_EXCLUDES = ['app/_api_backup', 'app/_manifest_backup.ts', 'lib/_firebase-admin_backup.ts'];

/** 自動同步 android/app/build.gradle 的 versionCode (+1) 與 versionName (= package.json version) */
function bumpAndroidVersion() {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf-8'));
  const versionName = pkg.version;

  let gradle = fs.readFileSync(ANDROID_BUILD_GRADLE, 'utf-8');

  // versionCode +1
  const codeMatch = gradle.match(/versionCode\s+(\d+)/);
  if (codeMatch) {
    const oldCode = parseInt(codeMatch[1], 10);
    const newCode = oldCode + 1;
    gradle = gradle.replace(/versionCode\s+\d+/, `versionCode ${newCode}`);
    console.log(`  ✓ versionCode ${oldCode} → ${newCode}`);
  }

  // versionName = package.json version
  const nameMatch = gradle.match(/versionName\s+"[^"]+"/);
  if (nameMatch) {
    const oldName = nameMatch[0];
    gradle = gradle.replace(/versionName\s+"[^"]+"/, `versionName "${versionName}"`);
    console.log(`  ✓ versionName → "${versionName}"`);
  }

  fs.writeFileSync(ANDROID_BUILD_GRADLE, gradle);
}

function moveIfExists(src, dest) {
  if (fs.existsSync(src)) {
    fs.renameSync(src, dest);
    console.log(`  ✓ 移動 ${path.relative(ROOT, src)} → ${path.relative(ROOT, dest)}`);
    return true;
  }
  return false;
}

function restore(backup, original) {
  if (fs.existsSync(backup)) {
    fs.renameSync(backup, original);
    console.log(`  ✓ 還原 ${path.relative(ROOT, original)}`);
  }
}

/** 暫時在 tsconfig.json exclude 中加入備份路徑 */
let originalTsconfig = null;
function patchTsconfig() {
  originalTsconfig = fs.readFileSync(TSCONFIG_PATH, 'utf-8');
  const config = JSON.parse(originalTsconfig);
  config.exclude = [...(config.exclude || []), ...BACKUP_EXCLUDES];
  fs.writeFileSync(TSCONFIG_PATH, JSON.stringify(config, null, 2) + '\n');
  console.log('  ✓ 暫時更新 tsconfig.json exclude');
}

function restoreTsconfig() {
  if (originalTsconfig !== null) {
    fs.writeFileSync(TSCONFIG_PATH, originalTsconfig);
    console.log('  ✓ 還原 tsconfig.json');
  }
}

// ── Main ──
const OTA_ONLY = process.argv.includes('--ota');
let success = false;

try {
  console.log('\n🔧 Capacitor 建置：準備靜態匯出...\n');

  // Step 0: 同步 Android 版本號（即時更新包不動原生版本號，否則會和已安裝的 APK 對不上）
  if (OTA_ONLY) {
    console.log('🔢 Step 0: 即時更新模式，略過 Android 版本號同步');
  } else {
    console.log('🔢 Step 0: 同步 Android 版本號');
    bumpAndroidVersion();
  }

  // Step 1: 移走 server-only 檔案
  console.log('📦 Step 1: 暫時移除 server-only 檔案');
  moveIfExists(API_DIR, API_BACKUP);
  moveIfExists(MANIFEST_FILE, MANIFEST_BACKUP);
  moveIfExists(LIB_FIREBASE_ADMIN, LIB_FIREBASE_ADMIN_BACKUP);
  patchTsconfig();

  // Step 2: 建置靜態匯出
  console.log('\n🏗️  Step 2: 執行 next build (output: export)\n');
  execSync('npx cross-env BUILD_TARGET=capacitor next build', {
    cwd: ROOT,
    stdio: 'inherit',
    env: { ...process.env, BUILD_TARGET: 'capacitor' },
  });

  success = true;
  console.log('\n✅ 靜態匯出完成！檔案在 out/ 資料夾\n');

} catch (err) {
  console.error('\n❌ 建置失敗:', err.message);
  process.exitCode = 1;

} finally {
  // Step 3: 還原檔案（無論成功或失敗都要還原）
  console.log('🔄 Step 3: 還原 server-only 檔案');
  restore(API_BACKUP, API_DIR);
  restore(MANIFEST_BACKUP, MANIFEST_FILE);
  restore(LIB_FIREBASE_ADMIN_BACKUP, LIB_FIREBASE_ADMIN);
  restoreTsconfig();

  if (success) {
    console.log('\n🎉 全部完成！接下來可以執行：');
    console.log('   npx cap sync');
    console.log('   npx cap open android  (或 ios)\n');
  }
}
