/**
 * 班級邀請碼：7 個英數字，顯示成 xxx-xxxx（大小寫有分，所以不轉換大小寫）。
 */

/** 把使用者輸入（或貼上）的內容整理成 xxx-xxxx：只留英數字、最多 7 碼，超過 3 碼自動補上 "-" */
export function formatInviteCode(raw: string): string {
  const clean = raw.replace(/[^a-zA-Z0-9]/g, "").slice(0, 7);
  return clean.length > 3 ? `${clean.slice(0, 3)}-${clean.slice(3)}` : clean;
}

/** 是否為完整的邀請碼格式 xxx-xxxx */
export function isCompleteInviteCode(code: string): boolean {
  return /^[a-zA-Z0-9]{3}-[a-zA-Z0-9]{4}$/.test(code);
}
