"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { isNative } from "@/lib/platform";
import { APP_VERSION } from "@/lib/version";
import {
  formatRelativeTime,
  readLastUpdateResult,
  summarizeUpdateResult,
  type StoredUpdateResult,
  type SummaryTone,
} from "@/lib/app-updater";
import { runUpdateCheck } from "@/lib/update-prompt";

const TONE_CLASS: Record<SummaryTone, string> = {
  ok: "text-emerald-600 dark:text-emerald-400",
  info: "text-foreground",
  warn: "text-amber-600",
  error: "text-red-500",
};

interface ViewProps {
  version: string;
  /** 只有原生 App 才有即時更新；網頁版只顯示版本 */
  native: boolean;
  last: StoredUpdateResult | null;
  busy: boolean;
  now: number;
  onCheck: () => void;
}

/** 純畫面：「版本與更新」區塊 */
export function VersionSectionView({ version, native, last, busy, now, onCheck }: ViewProps) {
  const summary = last ? summarizeUpdateResult(last.result) : null;

  return (
    <section className="rounded-sm border border-border bg-card p-4">
      <h2 className="mb-3 text-xs font-medium text-foreground">版本與更新</h2>

      <div className="flex items-center justify-between text-xs">
        <span className="text-muted-foreground">App 版本</span>
        <span className="font-mono text-foreground">v{version}</span>
      </div>

      {native && (
        <div className="mt-3 border-t border-dashed border-border pt-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-0.5">
              <p className="text-xs text-muted-foreground">即時更新</p>
              <p className={`text-xs ${summary ? TONE_CLASS[summary.tone] : "text-muted-foreground/70"}`}>
                {summary ? summary.headline : "尚未檢查"}
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              className="shrink-0 rounded-sm bg-transparent text-xs"
              disabled={busy}
              onClick={onCheck}
            >
              {busy ? "檢查中…" : "檢查更新"}
            </Button>
          </div>
          {summary?.detail && (
            <p className="mt-1.5 break-words text-[11px] font-light leading-relaxed text-muted-foreground/70">
              {summary.detail}
            </p>
          )}
          {last && (
            <p className="mt-1 text-[10px] font-light text-muted-foreground/50">
              上次檢查：{formatRelativeTime(now, last.at)}
            </p>
          )}
        </div>
      )}
    </section>
  );
}

export function VersionSection() {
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
      await runUpdateCheck({ manual: true });
      setLast(readLastUpdateResult());
    } finally {
      setBusy(false);
    }
  }, []);

  return (
    <VersionSectionView
      version={APP_VERSION}
      native={native}
      last={last}
      busy={busy}
      now={Date.now()}
      onCheck={() => void checkNow()}
    />
  );
}
