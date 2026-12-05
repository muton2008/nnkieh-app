/**
 * 小巧的「膠囊提示」：同一時間只顯示一則，新的會直接取代舊的，幾秒後自動消失。
 * 用法：showPillToast("已加入", "高二甲班")  →  顯示「已加入 高二甲班」（後面那段加粗）
 */
import { useSyncExternalStore } from "react";

export interface PillToast {
  id: number;
  message: string;
  /** 加粗顯示的重點文字（例如班級名稱） */
  highlight?: string;
}

const DEFAULT_DURATION_MS = 2800;

let current: PillToast | null = null;
let nextId = 1;
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => listener());
}

export function showPillToast(message: string, highlight?: string, durationMs = DEFAULT_DURATION_MS): void {
  if (timer) clearTimeout(timer);
  current = { id: nextId++, message, highlight };
  emit();
  timer = setTimeout(dismissPillToast, durationMs);
}

export function dismissPillToast(): void {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  if (current === null) return;
  current = null;
  emit();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getPillToast(): PillToast | null {
  return current;
}

export function usePillToast(): PillToast | null {
  return useSyncExternalStore(subscribe, getPillToast, () => null);
}
