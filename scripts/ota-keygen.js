/**
 * 產生即時更新（OTA）的簽章金鑰：
 *   - 私鑰寫到 .ota-private-key.pem（已加入 .gitignore，絕對不要提交，而且要自己備份）
 *   - 公鑰寫進 lib/update-public-key.ts（要提交，並且要重新打包 APK 才會生效）
 *
 * 用法：npm run ota:keygen        （已經有私鑰時會拒絕，避免不小心弄丟舊的）
 *       npm run ota:keygen -- --force
 */
const fs = require('fs');
const path = require('path');
const { generateKeyPair, writePublicKeySource } = require('./lib/ota');

const ROOT = path.resolve(__dirname, '..');
const PRIVATE_KEY_PATH = path.join(ROOT, '.ota-private-key.pem');
const PUBLIC_KEY_SOURCE = path.join(ROOT, 'lib', 'update-public-key.ts');

if (fs.existsSync(PRIVATE_KEY_PATH) && !process.argv.includes('--force')) {
  console.error('\n❌ 已經有 .ota-private-key.pem 了。');
  console.error('   換金鑰之後，已安裝的舊 App 全部都收不到更新（它們只認舊公鑰），只能重新安裝 APK。');
  console.error('   真的要換請加 --force。\n');
  process.exit(1);
}

const { privatePem, publicJwk } = generateKeyPair();
fs.writeFileSync(PRIVATE_KEY_PATH, privatePem, { mode: 0o600 });
writePublicKeySource(PUBLIC_KEY_SOURCE, publicJwk);

console.log('\n✅ 金鑰已產生');
console.log('   私鑰：.ota-private-key.pem   ← 不要提交；請另外備份到安全的地方（弄丟就無法再發布更新）');
console.log('   公鑰：lib/update-public-key.ts ← 請提交\n');
console.log('接下來：');
console.log('   1. git add lib/update-public-key.ts && git commit');
console.log('   2. npm run cap:build，重新用 Android Studio 打包並安裝 APK（公鑰要寫進 App 裡才會生效）');
console.log('   3. 之後的更新用 npm run ota:release 發布\n');
