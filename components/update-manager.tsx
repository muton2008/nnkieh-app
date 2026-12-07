"use client";

import { useEffect } from "react";
import { Capacitor } from "@capacitor/core";
import { App } from "@capacitor/app";
import { markAppReady, CHECK_INTERVAL_MS } from "@/lib/app-updater";
import { runUpdateCheck } from "@/lib/update-prompt";
import { UpdatePromptDialog } from "@/components/update-prompt-dialog";
import { shouldCheck } from "@/lib/update-manifest";

const LAST_CHECK_KEY = "ota_last_check";

/**
 * 即時更新的管理者（沒有畫面）。只在原生 App 內運作，網頁版什麼都不做。
 * - 一啟動就回報「這個版本載入成功」，否則新版本會被外掛自動退回
 * - 每次啟動（完全重開 App）幾秒後一定檢查；之後從背景回到前景時，至少間隔 3 小時才再檢查
 */
export function UpdateManager() {
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    void markAppReady();

    const run = (force: boolean) => {
      let last: number | null = null;
      try {
        const raw = localStorage.getItem(LAST_CHECK_KEY);
        last = raw === null ? null : Number(raw);
      } catch {
        /* 讀不到就當作沒檢查過 */
      }
      const now = Date.now();
      if (!force && !shouldCheck(now, last, CHECK_INTERVAL_MS)) return;

      try {
        localStorage.setItem(LAST_CHECK_KEY, String(now));
      } catch {
        /* 略過 */
      }
      // 發現新版本時會跳出詢問視窗（按過「稍後」的版本 12 小時內不再自動跳出）
      void runUpdateCheck({ manual: false });
    };

    const timer = setTimeout(() => run(true), 4000);
    const listener = App.addListener("appStateChange", ({ isActive }) => {
      if (isActive) run(false);
    });

    return () => {
      clearTimeout(timer);
      void listener.then((handle) => handle.remove());
    };
  }, []);

  return <UpdatePromptDialog />;
}
