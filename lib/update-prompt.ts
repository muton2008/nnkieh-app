/**
 * 「發現新版本」詢問視窗的狀態，以及「檢查 → 詢問」的流程。
 * 自動檢查（啟動、回到前景）和設定頁的手動檢查共用同一個入口 runUpdateCheck()。
 */
import { useSyncExternalStore } from "react";
import {
  checkForUpdate,
  isDismissed,
  localKeyValueStore,
  logUpdateResult,
  recordUpdateResult,
  type UpdateCheckResult,
  type UpdaterDeps,
} from "@/lib/app-updater";
import type { OtaManifest } from "@/lib/update-manifest";

export interface UpdatePrompt {
  manifest: OtaManifest;
  /** 目前執行中的版本 */
  current: string;
}

let prompt: UpdatePrompt | null = null;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => listener());
}

export function showUpdatePrompt(next: UpdatePrompt): void {
  prompt = next;
  emit();
}

export function closeUpdatePrompt(): void {
  if (prompt === null) return;
  prompt = null;
  emit();
}

export function getUpdatePrompt(): UpdatePrompt | null {
  return prompt;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useUpdatePrompt(): UpdatePrompt | null {
  return useSyncExternalStore(subscribe, getUpdatePrompt, () => null);
}

/**
 * 檢查更新，記錄結果，發現新版本時跳出詢問視窗。
 * manual = true（設定頁按「檢查更新」）時，即使使用者之前按過「稍後」也會跳出。
 */
export async function runUpdateCheck(options: { manual: boolean }, deps?: UpdaterDeps): Promise<UpdateCheckResult> {
  const result = await checkForUpdate(deps);
  const store = deps?.store ?? localKeyValueStore;

  logUpdateResult(result);
  recordUpdateResult(result, store);

  if (result.status === "available" && result.manifest && (options.manual || !isDismissed(result.version, store))) {
    showUpdatePrompt({ manifest: result.manifest, current: result.current });
  }
  return result;
}
