"use client";

import { useState } from "react";
import { Loader2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/components/auth-provider";
import { GoogleSignInCancelled, SCHOOL_DOMAIN } from "@/lib/google-signin";
import { ApiError } from "@/lib/api-client";

const REVIEW_ENABLED = process.env.NEXT_PUBLIC_REVIEW_MODE === "true";

function messageOf(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error && err.message) return err.message;
  return "登入失敗，請稍後再試";
}

/** 進入 App 前的登入畫面：只接受學校 Google 帳號 */
export function LoginScreen() {
  const { signInWithGoogle, signInWithReviewCode } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showReview, setShowReview] = useState(false);
  const [reviewCode, setReviewCode] = useState("");

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (err) {
      if (!(err instanceof GoogleSignInCancelled)) setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="min-h-screen flex items-center justify-center px-6">
      <div className="w-full max-w-[360px] flex flex-col items-center gap-6">
        <ShieldCheck size={44} className="text-muted-foreground" />
        <div className="text-center space-y-1.5">
          <h1 className="font-serif text-2xl text-foreground">南科實中</h1>
          <p className="text-xs text-muted-foreground font-light">
            請使用 @{SCHOOL_DOMAIN} 學校帳號登入
          </p>
        </div>

        <Button className="w-full rounded-sm h-11" disabled={busy} onClick={() => run(signInWithGoogle)}>
          {busy && !showReview ? <Loader2 size={16} className="mr-2 animate-spin" /> : null}
          使用學校 Google 帳號登入
        </Button>

        {error && <p className="text-sm text-red-500 text-center">{error}</p>}

        {REVIEW_ENABLED && (
          <div className="w-full pt-2 border-t border-dashed border-border">
            {!showReview ? (
              <button
                className="w-full text-[11px] text-muted-foreground/60 py-2"
                onClick={() => setShowReview(true)}
              >
                應用程式商店審核人員入口
              </button>
            ) : (
              <div className="space-y-2 pt-3">
                <Input
                  type="password"
                  value={reviewCode}
                  onChange={(e) => setReviewCode(e.target.value)}
                  placeholder="審核碼"
                  autoComplete="off"
                  className="rounded-sm"
                />
                <Button
                  variant="outline"
                  className="w-full rounded-sm"
                  disabled={busy || !reviewCode}
                  onClick={() => run(() => signInWithReviewCode(reviewCode))}
                >
                  進入唯讀體驗模式
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
