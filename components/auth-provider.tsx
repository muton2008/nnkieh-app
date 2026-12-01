"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { AuthUser } from "@/lib/types/calendar";
import {
  AUTH_EXPIRED_EVENT,
  clearSession,
  getStoredSession,
  saveSession,
  signOutLocal,
} from "@/lib/auth-client";
import { fetchMe, loginWithGoogle, loginWithReviewCode } from "@/lib/api-client";
import { getGoogleIdToken } from "@/lib/google-signin";
import { isStaff, isApprover } from "@/lib/permissions";

type AuthStatus = "loading" | "anonymous" | "authenticated";

interface AuthContextValue {
  status: AuthStatus;
  user: AuthUser | null;
  /** 是否為職員（組員以上，可送出行事曆變更）。只用來決定要不要顯示按鈕，真正的權限由伺服器檢查。 */
  isStaff: boolean;
  /** 是否能審核別人的變更（副會長/部長以上）。同樣只影響畫面。 */
  isApprover: boolean;
  signInWithGoogle: () => Promise<void>;
  signInWithReviewCode: (code: string) => Promise<void>;
  signOut: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [user, setUser] = useState<AuthUser | null>(null);

  // 啟動時：先用本機的登入狀態（離線也能進），再向伺服器確認並更新角色
  useEffect(() => {
    const stored = getStoredSession();
    if (!stored) {
      setStatus("anonymous");
      return;
    }
    setUser(stored.user);
    setStatus("authenticated");

    let cancelled = false;
    fetchMe()
      .then((res) => {
        if (cancelled || !res.success || !res.token || !res.user) return;
        saveSession({ token: res.token, user: res.user });
        setUser(res.user);
      })
      .catch(() => {
        // 401 會由 api-client 發出 AUTH_EXPIRED_EVENT；其他錯誤（離線等）維持目前狀態
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Session 被伺服器判定失效 → 回到登入頁
  useEffect(() => {
    const onExpired = () => {
      setUser(null);
      setStatus("anonymous");
    };
    window.addEventListener(AUTH_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(AUTH_EXPIRED_EVENT, onExpired);
  }, []);

  const applyLogin = useCallback((res: { success: boolean; message?: string; token?: string; user?: AuthUser }) => {
    if (!res.success || !res.token || !res.user) throw new Error(res.message || "登入失敗");
    saveSession({ token: res.token, user: res.user });
    setUser(res.user);
    setStatus("authenticated");
  }, []);

  const signInWithGoogle = useCallback(async () => {
    const idToken = await getGoogleIdToken();
    applyLogin(await loginWithGoogle(idToken));
  }, [applyLogin]);

  const signInWithReviewCode = useCallback(
    async (code: string) => {
      applyLogin(await loginWithReviewCode(code));
    },
    [applyLogin]
  );

  const signOut = useCallback(() => {
    signOutLocal();
    clearSession();
    setUser(null);
    setStatus("anonymous");
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      isStaff: user ? isStaff(user.role) : false,
      isApprover: user ? isApprover(user.role) : false,
      signInWithGoogle,
      signInWithReviewCode,
      signOut,
    }),
    [status, user, signInWithGoogle, signInWithReviewCode, signOut]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth 必須在 AuthProvider 內使用");
  return ctx;
}

/** 已登入頁面專用：保證有 user */
export function useCurrentUser(): AuthUser {
  const { user } = useAuth();
  if (!user) throw new Error("尚未登入");
  return user;
}
