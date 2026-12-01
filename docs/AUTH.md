# 登入、權限與行事曆審核

> 這份文件取代 `SECURITY.md` / `ARCHITECTURE.md` 裡關於 device_id、雙人驗證、WebAuthn 的章節（那些已經移除）。

## 整體流程

1. 打開 App 先看到登入畫面，沒有登入就不會載入任何頁面，所有 API 也都拒絕沒有 token 的請求。
2. 用學校 Google 帳號登入 → App 把 Google 的 ID token 送到 `POST /api/auth/google`。
3. 伺服器驗證簽章、`aud`、過期時間，並要求 `hd` 與信箱結尾都是 `ms.nnkieh.tn.edu.tw`，通過才建立（或對應）使用者並簽發 30 天的 Session token。
4. 之後每個 API 都帶 `Authorization: Bearer <token>`；`requireUser()` 驗證 token 後**每次都重新查資料庫的角色**，所以降權、移除職員會立刻生效。
5. 身分只來自 token，API 不會讀取 body / query 裡的任何使用者 ID。

## 角色

| 角色 | 取得方式 | 送出行事曆變更 | 審核別人的變更 | 其他 |
| --- | --- | --- | --- | --- |
| member | 學校帳號登入就是 | 不行（只能看，可建立私人事件） | 不行 | 課表、公告等一般功能 |
| editor（組員） | 會長用信箱新增 | 可以 | **不行** | |
| admin（副會長/部長） | 會長用信箱新增 | 可以 | 可以（不能審核自己的） | 可看職員名單 |
| super_admin（會長） | 移交 | 可以 | 可以（不能審核自己的） | 新增/移除職員、移交會長 |

學校網域只代表「是這間學校的人」，不代表能編輯行事曆；能不能編輯由角色決定。
政策集中在 `lib/permissions.ts`。資料庫函式另外有一道底線（審核者必須是 admin / super_admin），改政策時要一起改 `supabase/auth-migration.sql`。

## 行事曆審核規則

- 只有職員能送出新增、修改、刪除，而且**每一次都要經過另一位副會長/部長以上核准**，沒有任何角色可以直接發布。
- 變更不會動到公開的行事曆，而是寫進 `calendar_change_requests`（待審核），核准後才套用到 `school_calendar_events`，這時全校才看得到。
- 審核者必須是副會長/部長以上，而且**不能是申請人本人**。這些規則在三個地方各擋一次：API、資料庫函式、資料表的 check constraint。
- 退回可以附原因，申請人看得到；申請人可以撤回自己還在待審核的申請。
- 同一個人最多 20 筆待審核，避免灌爆佇列。
- 原事件在審核前已被刪除時，核准會自動標記為「過期」並退回，不會出錯。
- 副會長/部長/會長自己的變更也要別人核准。**所以至少要有兩位副會長/部長以上**（例如會長加一位副會長），否則他們自己的變更沒有人能核准；組員的變更則一位就能核准。

## 部署

1. 在 Supabase SQL Editor 執行 `supabase/auth-migration.sql`（最底下填上第一位會長的信箱）。
2. 重新部署 Edge Function `announcements`（推播改用 `user_id`）。
3. 設定環境變數（見 `.env.example`）。
4. Google Cloud Console 建立 OAuth Client：Web（必要）、Android（填 SHA-1，上架請用 Play App Signing 的那組）、iOS（如果有）。
5. 原生 App：`npm install` 後執行 `npx cap sync`，並依 `@capgo/capacitor-social-login` 的文件完成 Android / iOS 設定。

## 舊資料

- `user_profiles`（推播設定）會清空，App 啟動後會把手機本機的設定重新同步，使用者不用重設。
- 舊的 `classes` 建立者是 device_id，無法對應到帳號。邀請碼仍可使用，但建立者要重新建立班級；需要手動轉移時：
  `update classes set creator_user_id = (select id from app_users where email = '...') where invite_code = '...';`
- 確認新版穩定後，可以清掉 `admin_users`、`auth_requests`、`webauthn_*` 資料表。

## 測試

- `tests/auth-migration.test.ts`：用 PGlite 實際執行 SQL，驗證審核規則（只有職員能送出、組員不能審核、不可自審、不可重複審核）。
- `tests/api-auth-guard.test.ts`：每支 API 都必須呼叫 `requireUser()`，新增 API 忘了驗證會直接失敗。
- `tests/permissions.test.ts`：權限判斷與事件欄位驗證。
