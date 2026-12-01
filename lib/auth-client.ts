/**
 * 用戶端的登入狀態（存在 localStorage，關掉 App 後仍保持登入）。
 * 角色只是給畫面判斷用；真正的權限一律由伺服器每次重新檢查。
 */
import type { AuthUser } from "@/lib/types/calendar";

const SESSION_KEY = "auth_session";
const LAST_USER_KEY = "auth_last_user_id";

/** 換帳號時要清掉的「屬於前一位使用者」的本機資料 */
const USER_SCOPED_KEYS = [
  "user_profile",
  "invite_code",
  "private_notes",
  "private_calendar_events",
  "read_announcements",
  "topic_sync_info",
];

/** 登入狀態失效（401）時，api-client 會發出這個事件，讓畫面回到登入頁 */
export const AUTH_EXPIRED_EVENT = "auth:expired";

export interface StoredSession {
  token: string;
  user: AuthUser;
}

export function getStoredSession(): StoredSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredSession;
    return parsed?.token && parsed?.user?.id ? parsed : null;
  } catch {
    return null;
  }
}

export function getAuthToken(): string | null {
  return getStoredSession()?.token ?? null;
}

function clearCaches() {
  Object.keys(localStorage)
    .filter((k) => k.startsWith("cache_"))
    .forEach((k) => localStorage.removeItem(k));
}

/** 儲存登入結果；如果和上次登入的不是同一個人，清掉前一位的本機資料 */
export function saveSession(session: StoredSession): void {
  if (typeof window === "undefined") return;
  const last = localStorage.getItem(LAST_USER_KEY);
  if (last && last !== session.user.id) {
    USER_SCOPED_KEYS.forEach((k) => localStorage.removeItem(k));
    clearCaches();
  }
  localStorage.setItem(LAST_USER_KEY, session.user.id);
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

/** 只清除登入狀態（例如過期）；本機資料保留，重新登入同一人時不用重來 */
export function clearSession(): void {
  if (typeof window === "undefined") return;
  localStorage.removeItem(SESSION_KEY);
}

/** 主動登出：同時清掉雲端同步的設定與快取（私人備註與行程仍保留在本機） */
export function signOutLocal(): void {
  if (typeof window === "undefined") return;
  clearSession();
  clearCaches();
  localStorage.removeItem("user_profile");
}
