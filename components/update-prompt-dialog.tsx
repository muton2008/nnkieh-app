"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { closeUpdatePrompt, useUpdatePrompt } from "@/lib/update-prompt";
import { dismissVersion, installUpdate, type InstallStage } from "@/lib/app-updater";

export type PromptStage = "idle" | InstallStage | "error";

interface ViewProps {
  open: boolean;
  current: string;
  latest: string;
  stage: PromptStage;
  /** 下載進度 0-100；未知時為 null */
  percent: number | null;
  error: string;
  onUpdate: () => void;
  onLater: () => void;
}

const TITLES: Record<PromptStage, string> = {
  idle: "發現新版本",
  downloading: "正在下載更新",
  applying: "更新完成",
  error: "更新失敗",
};

const DESCRIPTIONS: Record<PromptStage, string> = {
  idle: "有新版本可以更新，不需要重新安裝 App。",
  downloading: "請稍候，下載完成後會自動重新啟動。",
  applying: "正在重新啟動 App…",
  error: "這次沒有更新成功，目前的版本不受影響。",
};

/** 純畫面：所有狀態都由外面傳進來，方便測試與預覽 */
export function UpdatePromptView({ open, current, latest, stage, percent, error, onUpdate, onLater }: ViewProps) {
  const busy = stage === "downloading" || stage === "applying";

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !busy && onLater()}>
      <DialogContent
        className="w-[92vw] max-w-[360px] gap-4 rounded-sm p-5 outline-none focus:outline-none [&>button]:hidden"
        // 打開時不要把焦點（和焦點框）自動放到第一個按鈕上
        onOpenAutoFocus={(event) => event.preventDefault()}
        onInteractOutside={(event) => busy && event.preventDefault()}
        onEscapeKeyDown={(event) => busy && event.preventDefault()}
      >
        <DialogHeader className="space-y-1.5 text-left">
          <DialogTitle className="font-serif text-lg font-medium">{TITLES[stage]}</DialogTitle>
          <DialogDescription className="text-xs leading-relaxed">{DESCRIPTIONS[stage]}</DialogDescription>
        </DialogHeader>

        <div className="space-y-1.5 rounded-sm border border-border bg-muted/30 px-3 py-2.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">目前版本</span>
            <span className="font-mono text-muted-foreground">v{current}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">新版本</span>
            <span className="font-mono font-medium text-foreground">v{latest}</span>
          </div>
        </div>

        {stage === "downloading" && (
          <div className="space-y-1.5" aria-live="polite">
            <Progress value={percent ?? 0} className="h-1.5" />
            <p className="text-[11px] text-muted-foreground">
              {percent === null ? "下載中…" : `下載中 ${percent}%`}
            </p>
          </div>
        )}

        {stage === "applying" && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground" aria-live="polite">
            <Loader2 size={14} className="animate-spin" />
            <span>即將完成</span>
          </div>
        )}

        {stage === "error" && error && (
          <p role="alert" className="break-words text-xs text-red-500">
            {error}
          </p>
        )}

        {!busy && (
          <DialogFooter className="flex-row gap-2 sm:space-x-0">
            <Button variant="outline" className="flex-1 rounded-sm text-xs" onClick={onLater}>
              {stage === "error" ? "關閉" : "稍後"}
            </Button>
            <Button className="flex-1 rounded-sm text-xs" onClick={onUpdate}>
              {stage === "error" ? "重試" : "立即更新"}
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** 接資料：從 update-prompt 取得要顯示的新版本，並執行下載與套用 */
export function UpdatePromptDialog() {
  const prompt = useUpdatePrompt();
  const [stage, setStage] = useState<PromptStage>("idle");
  const [percent, setPercent] = useState<number | null>(null);
  const [error, setError] = useState("");

  // 每次出現新的詢問，都從頭開始
  useEffect(() => {
    if (prompt) {
      setStage("idle");
      setPercent(null);
      setError("");
    }
  }, [prompt]);

  const handleLater = () => {
    if (prompt) dismissVersion(prompt.manifest.version);
    closeUpdatePrompt();
  };

  const handleUpdate = async () => {
    if (!prompt) return;
    setStage("downloading");
    setPercent(null);
    setError("");

    const result = await installUpdate(prompt.manifest, "now", {
      onProgress: (value) => setPercent(Math.max(0, Math.min(100, Math.round(value)))),
      onStage: setStage,
    });

    if (result.status === "installed") {
      // set() 會立刻重新載入畫面；萬一沒有，停在「即將完成」讓使用者看得到狀態
      setStage("applying");
      return;
    }
    setStage("error");
    setError(result.status === "rejected" ? result.reason : result.message);
  };

  return (
    <UpdatePromptView
      open={prompt !== null}
      current={prompt?.current ?? ""}
      latest={prompt?.manifest.version ?? ""}
      stage={stage}
      percent={percent}
      error={error}
      onUpdate={() => void handleUpdate()}
      onLater={handleLater}
    />
  );
}
