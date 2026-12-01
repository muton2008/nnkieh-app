/**
 * Google ID token 驗證（僅限學校網域）
 *
 * 重點：網域限制一定要在「伺服器端」檢查 token 內的 hd 與 email，
 * 前端傳的 hostedDomain 參數只是讓選帳號畫面比較好用，不能當作安全依據。
 */
import { createRemoteJWKSet, jwtVerify } from "jose";

const GOOGLE_JWKS = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));
const GOOGLE_ISSUERS = ["https://accounts.google.com", "accounts.google.com"];

export const ALLOWED_DOMAIN = (process.env.GOOGLE_ALLOWED_DOMAIN || "ms.nnkieh.tn.edu.tw")
  .trim()
  .toLowerCase();

/** 允許的 OAuth Client ID（Web / Android / iOS 各一個，以逗號分隔） */
function getAudiences(): string[] {
  return (process.env.GOOGLE_CLIENT_IDS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export class GoogleAuthError extends Error {
  constructor(message: string, public readonly status: number = 401) {
    super(message);
    this.name = "GoogleAuthError";
  }
}

export interface GoogleIdentity {
  /** Google 帳號永久不變的識別碼（用它而不是 email 當身分） */
  sub: string;
  email: string;
  name: string;
}

export async function verifyGoogleIdToken(idToken: string): Promise<GoogleIdentity> {
  const audiences = getAudiences();
  if (audiences.length === 0) {
    console.error("[Google Auth] GOOGLE_CLIENT_IDS 未設定");
    throw new GoogleAuthError("伺服器環境配置錯誤", 500);
  }

  let payload;
  try {
    ({ payload } = await jwtVerify(idToken, GOOGLE_JWKS, {
      issuer: GOOGLE_ISSUERS,
      audience: audiences,
      algorithms: ["RS256"],
    }));
  } catch {
    throw new GoogleAuthError("Google 憑證無效或已過期，請重新登入");
  }

  const sub = typeof payload.sub === "string" ? payload.sub : "";
  const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
  const hd = typeof payload.hd === "string" ? payload.hd.trim().toLowerCase() : "";
  const name = typeof payload.name === "string" ? payload.name.trim().slice(0, 30) : email.split("@")[0];

  if (!sub || !email || payload.email_verified !== true) {
    throw new GoogleAuthError("Google 帳號資料不完整或信箱未驗證", 403);
  }

  // 兩個條件都要成立：Workspace 網域 (hd) 與信箱結尾
  if (hd !== ALLOWED_DOMAIN || !email.endsWith(`@${ALLOWED_DOMAIN}`)) {
    throw new GoogleAuthError(`僅限 @${ALLOWED_DOMAIN} 帳號登入`, 403);
  }

  return { sub, email, name };
}
