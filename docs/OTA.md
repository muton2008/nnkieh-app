# 即時更新（OTA）

App 啟動後會自動檢查 GitHub Release 上有沒有新的網頁版本。發現新版本會跳出「發現新版本」視窗詢問，按「立即更新」就會下載（顯示進度）並自動重新啟動，不用重新安裝 APK。

只能更新**網頁部分**（打包進 APK 的 `out/` 資料夾）。要不要重新安裝 APK，看改動有沒有碰到原生外殼：

| 改了什麼 | 怎麼更新 |
| --- | --- |
| 畫面、版面、文字、邏輯、修 bug、用 App 已有的外掛做新功能 | 即時更新 |
| 伺服器 API、資料庫、Edge Function | 部署伺服器就好，不用更新 App |
| 新增帶原生程式碼的外掛、改 `capacitor.config.ts`、權限、圖示、升級 Capacitor | 重新打包並安裝 APK |

## 運作方式

```
npm run ota:release  →  release-ota/bundle-<版本>.zip + version.json（已簽章）
        ↓ 上傳到 GitHub Release（tag 固定為 ota）
App 每次啟動一定檢查；從背景回到前景時至少間隔 3 小時才再檢查
        ↓ 讀 version.json → 驗證簽章 → 比對版本與 APK 相容性
        ↓ 發現新版本 → 跳出「發現新版本」視窗（只檢查，還沒有下載）
   「稍後」：同一個版本 12 小時內不再自動跳出（設定頁手動檢查仍會跳出）
   「立即更新」：下載 zip（顯示進度，外掛驗 SHA-256）→ 自動重新啟動並套用
        ↓ 新版本載入後呼叫 notifyAppReady()；15 秒內沒呼叫就自動退回上一個正常版本
```

按「立即更新」時，App 在下載前會再驗證一次清單與簽章，不信任畫面傳進來的資料。

安全設計：`version.json` 用你的私鑰（ECDSA P-256）簽章，App 內只有公鑰，驗證不過就不下載。
所以就算 GitHub 帳號被盜，沒有私鑰也無法推送惡意更新。

> 從「自動下載」的舊版本（沒有詢問視窗）更新到有詢問視窗的版本時，那一次仍然是舊流程：自動下載，在下次切到背景或重開 App 時套用。**詢問視窗要等到那一次更新完成，之後的更新才會出現。**

## 一次性設定（第一次）

1. 產生金鑰：`npm run ota:keygen`
   - 私鑰 `.ota-private-key.pem` **不會被提交，請自己備份**（弄丟就無法再發布更新，只能重裝 APK）。
   - 公鑰會寫進 `lib/update-public-key.ts`，請提交。
2. 打包 APK：`npm run cap:build`，再 `npm run cap:android`，用 Android Studio 裝到手機。
   - 這一次一定要重新打包安裝，因為 APK 要包含更新外掛和公鑰。
   - `cap:build` 之後 `git status` 會看到 `android/capacitor.settings.gradle`、`android/app/capacitor.build.gradle` 被修改，這是外掛被註冊進原生專案，正常的，請提交。
3. 在 GitHub 建立 tag 為 `ota` 的 Release（第一次發布時會一起建立，見下面）。

## 每次發布更新

1. 調高 `package.json` 的 `version`（必須比使用者目前的版本新）。
2. 在 `lib/changelog.ts` 加上這個版本的更新說明（使用者更新後會自動跳出「版本更新」視窗）。
3. 執行 `npm run ota:release`。
   - 它用和 APK 相同的 `.env` 建置，**所以 `.env` 要和打包 APK 時一致**（尤其 `NEXT_PUBLIC_API_BASE_URL`、`NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID`）。
   - 不會更動 Android 的 `versionCode` / `versionName`。
   - 預設「需要的 APK 版本」是 `android/app/build.gradle` 目前的 `versionName`，要指定時加 `-- --min-native 0.3.1-beta`。
4. 上傳 `release-ota/` 裡的兩個檔案到 GitHub Release（tag：`ota`）：
   - 第一次：`gh release create ota --title "OTA" --notes "即時更新用，請勿刪除" release-ota/bundle-<版本>.zip release-ota/version.json`
   - 之後：`gh release upload ota release-ota/bundle-<版本>.zip release-ota/version.json --clobber`
   - 沒有 GitHub CLI：到 Releases 頁面編輯 `ota` 那個 release，把兩個檔案拖進去（`version.json` 要替換舊的）。

## 版本號怎麼對應

- 每個網頁版本都知道自己的版本（打包時的 `package.json` version）。清單的版本比自己新才會更新。
- `minNativeVersion`：這個更新包需要的最低 APK 版本（`versionName`）。APK 比它舊就**不會**更新（避免新網頁呼叫舊 APK 沒有的原生功能）。
  - 改了原生部分（例如新增外掛）→ 先發新 APK，之後的更新包再把 `--min-native` 指定成新 APK 的版本。
- 安裝新的 APK 後，外掛會自動丟掉舊的更新包，改用 APK 裡內建的版本。

## 驗證更新有沒有成功

1. 手機上用 APK（版本 A）。
2. 改一點看得到的東西、調高版本號、加 changelog，執行 `npm run ota:release` 並上傳。
3. 打開手機上的 App（要完全關掉再重開才會檢查），幾秒後會跳出「發現新版本」視窗。
4. 按「立即更新」，看到下載進度，完成後 App 會自動重新啟動。
5. 重新開啟後會跳出「版本更新」視窗（更新內容），設定頁「版本與更新」裡的版本號會是新的。

**不接電腦也能看結果：** 設定頁的「版本與更新」區塊會顯示最近一次檢查的結果（已是最新、發現新版本、被拒絕、失敗原因），右邊的「檢查更新」可以馬上檢查一次，不用重開 App。

**要看詳細訊息：**
- 無線偵錯或 USB 連上電腦後：`adb logcat -s Capacitor/Console | Select-String "OTA"`（要用 Android Studio 的 Run 裝的 debug 版）。
- 或 Chrome 開 `chrome://inspect`，檢查 App 的 WebView 主控台。

訊息都以 `[OTA]` 開頭，後面是 JSON，例如 `[OTA] {"status":"up-to-date","current":"0.4.0-beta","latest":"0.4.0-beta"}`。

> 更新包的版本號必須**高於手機上目前的版本**（手機版本 = 打包那個 APK 時的 `package.json` 版本，或最後一次更新後的版本）。版本相同或較舊，只會顯示「已是最新」。

## 出問題時

- **新版本壞了、啟動就當掉**：沒呼叫 `notifyAppReady()`，外掛會自動退回上一個正常版本。同一個版本最多嘗試 3 次，不會無限重試。
- **新版本能開但有 bug**：修好後發布更高的版本號。要回到舊內容，就用舊的程式碼、更高的版本號重新發布。
- **按「立即更新」失敗**：視窗會顯示原因，可以按「重試」；同一個版本最多嘗試 3 次，之後不再詢問，直到發布更新的版本。
- **想立刻停止所有更新**：刪除 `ota` release 裡的 `version.json`，App 會讀不到而什麼都不做。
- **App 說簽章驗證失敗**：多半是私鑰和 App 內的公鑰不是一對（換過金鑰卻沒重裝 APK）。`ota:release` 會在發布前先檢查這點。

## 限制與沒有驗證過的地方

- 只能更新網頁部分，原生部分一律要重新安裝 APK。
- 外掛預設會把使用統計（當機、JS 錯誤、啟動時間等）送到 Capgo 的伺服器，這個專案已在 `capacitor.config.ts` 用 `statsUrl: ""` 關閉；這是原生設定，要重新打包 APK 才會生效。
- 更新包放在公開的 GitHub Release，裡面只有網站前端本來就公開的程式碼，沒有金鑰；請替 GitHub 帳號開啟兩步驟驗證。
- 簽章驗證用瀏覽器的 WebCrypto，只在安全環境（https）可用。Android 的 App 內是 `https://localhost`，沒問題；**iOS 還沒有驗證過**，WebCrypto 不可用時會直接拒絕更新（安全的那一側）。
- 已在開發環境實際跑過：金鑰產生、靜態建置、打包、簽章、App 端驗證，以及 `cap sync` 能辨識外掛。**沒有在實機上測過下載與套用**，第一次請照上面的「驗證更新有沒有成功」走一遍。
