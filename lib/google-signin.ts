/**
 * 用戶端 Google 登入（Web / PWA / Android / iOS 共用同一個入口）
 *
 * Google 不允許在內嵌 WebView 裡跑 OAuth（disallowed_useragent），
 * 所以原生 App 必須走原生帳號選擇器；@capgo/capacitor-social-login 在 Web 端用 GIS，
 * 在 Android / iOS 用原生 SDK，三邊最後都回傳 ID token，交給伺服器驗證。
 */
import { SocialLogin } from "@capgo/capacitor-social-login";

export const SCHOOL_DOMAIN = "ms.nnkieh.tn.edu.tw";

export class GoogleSignInCancelled extends Error {
  constructor() {
    super("已取消登入");
    this.name = "GoogleSignInCancelled";
  }
}

let initPromise: Promise<void> | null = null;

function ensureInitialized(): Promise<void> {
  if (initPromise) return initPromise;

  const webClientId = process.env.NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID;
  if (!webClientId) {
    return Promise.reject(new Error("尚未設定 Google 登入（NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID）"));
  }

  initPromise = SocialLogin.initialize({
    google: {
      webClientId,
      iOSClientId: process.env.NEXT_PUBLIC_GOOGLE_IOS_CLIENT_ID || undefined,
      mode: "online",
      hostedDomain: SCHOOL_DOMAIN, // 只是讓選帳號畫面過濾，真正的限制在伺服器端
    },
  }).catch((err) => {
    initPromise = null; // 失敗允許重試
    throw err;
  });
  return initPromise;
}

/** 開啟 Google 帳號選擇器並回傳 ID token */
export async function getGoogleIdToken(): Promise<string> {
  await ensureInitialized();
  try {
    const { result } = await SocialLogin.login({ provider: "google", options: {} });
    if (result.responseType !== "online" || !result.idToken) {
      throw new Error("Google 未回傳 ID token");
    }
    return result.idToken;
  } catch (err) {
    if ((err as { code?: string })?.code === "USER_CANCELLED") throw new GoogleSignInCancelled();
    throw err;
  }
}
