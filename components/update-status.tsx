"use client";

import { useCallback, useEffect, useState } from "react";
import { isNative } from "@/lib/platform";
import {
  checkForUpdate,
  describeUpdateResult,
  formatRelativeTime,
  readLastUpdateResult,
  recordUpdateResult,
  logUpdateResult,
  type StoredUpdateResult,
} from "@/lib/app-updater";

/** 設定頁的「即時更新」狀態：顯示最近一次檢查的結果，並可以手動立即檢查（只在原生 App 內顯示） */
export function UpdateStatus() {
  const [native, setNative] = useState(false);
  const [last, setLast] = useState<StoredUpdateResult | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setNative(isNative());
    setLast(readLastUpdateResult());
  }, []);

  const checkNow = useCallback(async () => {
    setBusy(true);
    try {
      const result = await checkForUpdate();
      logUpdateResult(result);
      recordUpdateResult(result);
      setLast(readLastUpdateResult());
    } finally {
      setBusy(false);
    }
  }, []);

  if (!native) return null;

  return (
    <div className="space-y-0.5">
      <div className="flex justify-between">
        <span>即時更新</span>
        <button
          onClick={checkNow}
          disabled={busy}
          className="text-muted-foreground hover:text-foreground transition-colors disabled:opacity-50"
        >
          {busy ? "檢查中..." : "立即檢查"}
        </button>
      </div>
      <p className="text-muted-foreground/80 break-words">
        {last
          ? `${describeUpdateResult(last.result)}（${formatRelativeTime(Date.now(), last.at)}）`
          : "尚未檢查"}
      </p>
    </div>
  );
}
