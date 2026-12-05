"use client";

import { useEffect } from "react";
import { Capacitor } from "@capacitor/core";
import { App } from "@capacitor/app";
import { checkForUpdate, markAppReady, CHECK_INTERVAL_MS } from "@/lib/app-updater";
import { shouldCheck } from "@/lib/update-manifest";

const LAST_CHECK_KEY = "ota_last_check";

/**
 * 即時更新的管理者（沒有畫面）。只在原生 App 內運作，網頁版什麼都不做。
 * - 一啟動就回報「這個版本載入成功」，否則新版本會被外掛自動退回
 * - 啟動幾秒後、以及每次回到前景時檢查更新（至少間隔 3 小時）
 */
export function UpdateManager() {
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    void markAppReady();

    const run = () => {
      let last: number | null = null;
      try {
        const raw = localStorage.getItem(LAST_CHECK_KEY);
        last = raw === null ? null : Number(raw);
      } catch {
        /* 讀不到就當作沒檢查過 */
      }
      const now = Date.now();
      if (!shouldCheck(now, last, CHECK_INTERVAL_MS)) return;

      try {
        localStorage.setItem(LAST_CHECK_KEY, String(now));
      } catch {
        /* 略過 */
      }
      void checkForUpdate().then((result) => {
        if (result.status !== "up-to-date" && result.status !== "unsupported") {
          console.log("[OTA]", result);
        }
      });
    };

    const timer = setTimeout(run, 4000);
    const listener = App.addListener("appStateChange", ({ isActive }) => {
      if (isActive) run();
    });

    return () => {
      clearTimeout(timer);
      void listener.then((handle) => handle.remove());
    };
  }, []);

  return null;
}
