"use client";

/**
 * 全站共用的自訂對話框，取代瀏覽器原生的 alert() / confirm()：
 *   const { askConfirm, showNotice } = useDialogs();
 *   if (!(await askConfirm({ title: "登出", description: "…", confirmText: "登出" }))) return;
 *   void showNotice({ title: "同步失敗", description: "請檢查網路連線後再試" });
 * 同時有多個請求時會排隊，一個一個顯示。
 */
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";

export interface ConfirmOptions {
  title: string;
  description?: string;
  confirmText?: string;
  cancelText?: string;
  /** 危險操作（刪除、清除資料）：確認按鈕用警示色 */
  destructive?: boolean;
}

export interface NoticeOptions {
  title: string;
  description?: string;
  buttonText?: string;
}

interface DialogApi {
  askConfirm(options: ConfirmOptions): Promise<boolean>;
  showNotice(options: NoticeOptions): Promise<void>;
}

type Request =
  | { kind: "confirm"; options: ConfirmOptions; resolve: (value: boolean) => void }
  | { kind: "notice"; options: NoticeOptions; resolve: () => void };

const DialogContext = createContext<DialogApi | null>(null);

export function DialogProvider({ children }: { children: ReactNode }) {
  const [active, setActive] = useState<Request | null>(null);
  const activeRef = useRef<Request | null>(null);
  const queueRef = useRef<Request[]>([]);

  const show = useCallback((request: Request) => {
    if (activeRef.current) {
      queueRef.current.push(request);
      return;
    }
    activeRef.current = request;
    setActive(request);
  }, []);

  /**
   * 結束「指定的這一個」對話框，並顯示佇列裡的下一個。
   * 一定要指定是哪一個：按下按鈕時，按鈕本身和 Radix 的「關閉」事件都會來結算一次，
   * 第二次結算如果不檢查對象，就會把剛換上來的下一個對話框也一起關掉。
   */
  const settle = useCallback((value: boolean, request: Request) => {
    const current = activeRef.current;
    if (!current || current !== request) return;
    if (current.kind === "confirm") current.resolve(value);
    else current.resolve();

    const next = queueRef.current.shift() ?? null;
    activeRef.current = next;
    setActive(next);
  }, []);

  const api = useMemo<DialogApi>(
    () => ({
      askConfirm: (options) => new Promise<boolean>((resolve) => show({ kind: "confirm", options, resolve })),
      showNotice: (options) => new Promise<void>((resolve) => show({ kind: "notice", options, resolve })),
    }),
    [show]
  );

  // 關閉動畫期間 active 已經是 null，保留最後一次的內容，避免對話框先變空白再消失
  const lastRef = useRef<Request | null>(null);
  if (active) lastRef.current = active;
  const view = active ?? lastRef.current;
  const options = view?.options;

  return (
    <DialogContext.Provider value={api}>
      {children}
      <AlertDialog
        open={active !== null}
        // 點外面、按 ESC 視為「取消」
        onOpenChange={(open) => {
          if (!open && active) settle(false, active);
        }}
      >
        <AlertDialogContent
          className="w-[92vw] max-w-[360px] gap-4 rounded-sm p-5 outline-none focus:outline-none"
          // 打開時不要把焦點（和焦點框）自動放到「取消」按鈕上
          onOpenAutoFocus={(event) => event.preventDefault()}
        >
          <AlertDialogHeader className="space-y-1.5 text-left">
            <AlertDialogTitle className="font-serif text-lg font-medium">{options?.title}</AlertDialogTitle>
            {options?.description && (
              <AlertDialogDescription className="text-xs leading-relaxed whitespace-pre-line">
                {options.description}
              </AlertDialogDescription>
            )}
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-row gap-2 sm:space-x-0">
            {view?.kind === "confirm" && (
              <AlertDialogCancel
                className="mt-0 flex-1 rounded-sm text-xs"
                onClick={() => active && settle(false, active)}
              >
                {view.options.cancelText ?? "取消"}
              </AlertDialogCancel>
            )}
            <AlertDialogAction
              className={cn(
                "flex-1 rounded-sm text-xs",
                view?.kind === "confirm" &&
                  view.options.destructive &&
                  "bg-destructive text-destructive-foreground hover:bg-destructive/90"
              )}
              onClick={() => active && settle(true, active)}
            >
              {view?.kind === "confirm"
                ? (view.options.confirmText ?? "確定")
                : (view?.options as NoticeOptions | undefined)?.buttonText ?? "知道了"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </DialogContext.Provider>
  );
}

export function useDialogs(): DialogApi {
  const api = useContext(DialogContext);
  if (!api) throw new Error("useDialogs 必須在 DialogProvider 內使用");
  return api;
}
