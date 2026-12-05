"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Check } from "lucide-react";
import { usePillToast } from "@/lib/pill-toast";

/**
 * 頂端膠囊提示（放在 layout 一次就好）。
 * - 避開瀏海 / 狀態列：位置用 safe-area-inset-top 往下推
 * - 窄螢幕：最寬不超過螢幕，文字太長會自動截斷成「…」
 * - 不攔截觸控（pointer-events-none），不會擋到底下的按鈕
 * - 顏色用主題的 foreground / background，深色模式會自動反轉
 * - 系統設定「減少動態效果」時只淡入淡出
 */
export function PillToaster() {
  const toast = usePillToast();
  const reduceMotion = useReducedMotion();

  return (
    <div
      role="status"
      aria-live="polite"
      className="pill-toast-safe-top pointer-events-none fixed inset-x-0 z-[200] flex justify-center px-4"
    >
      <AnimatePresence mode="wait">
        {toast && (
          <motion.div
            key={toast.id}
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
            transition={{ duration: 0.22, ease: [0.2, 0.8, 0.2, 1] }}
            className="flex h-8 max-w-full items-center gap-2 rounded-full bg-foreground pl-[11px] pr-3.5 text-[13px] text-background shadow-[0_6px_20px_rgba(0,0,0,0.14)]"
          >
            <Check
              size={14}
              strokeWidth={1.8}
              aria-hidden="true"
              className="shrink-0 text-emerald-400 dark:text-emerald-600"
            />
            <span className="min-w-0 truncate">
              {toast.message}
              {toast.highlight && (
                <>
                  {" "}
                  <b className="font-medium">{toast.highlight}</b>
                </>
              )}
            </span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
