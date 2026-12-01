import type { CalendarEventInput, EventCategory } from "@/lib/types/calendar";

export const SCHOOL_CATEGORIES: readonly EventCategory[] = ["考試", "升學", "活動", "放假", "社團", "其他"];
export const TARGET_AUDIENCES = ["全校", "高一", "高二", "高三"] as const;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type ParseResult = { ok: true; value: CalendarEventInput } | { ok: false; message: string };

function isRealDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** 驗證並整理使用者送來的事件內容（不信任前端） */
export function parseEventInput(raw: unknown): ParseResult {
  if (!raw || typeof raw !== "object") return { ok: false, message: "缺少事件內容" };
  const e = raw as Record<string, unknown>;

  const title = typeof e.title === "string" ? e.title.trim() : "";
  if (!title || title.length > 100) return { ok: false, message: "標題需為 1 到 100 字" };

  const description = typeof e.description === "string" ? e.description.trim() : "";
  if (description.length > 500) return { ok: false, message: "說明不可超過 500 字" };

  const date = typeof e.date === "string" ? e.date : "";
  if (!isRealDate(date)) return { ok: false, message: "開始日期格式錯誤" };

  const endRaw = typeof e.end_date === "string" && e.end_date ? e.end_date : date;
  if (!isRealDate(endRaw)) return { ok: false, message: "結束日期格式錯誤" };
  if (endRaw < date) return { ok: false, message: "結束日期不可早於開始日期" };

  const startTime = typeof e.start_time === "string" && e.start_time ? e.start_time : "00:00";
  const endTime = typeof e.end_time === "string" && e.end_time ? e.end_time : "23:59";
  if (!TIME_RE.test(startTime) || !TIME_RE.test(endTime)) return { ok: false, message: "時間格式錯誤" };
  if (date === endRaw && endTime < startTime) return { ok: false, message: "結束時間不可早於開始時間" };

  const category = e.category as EventCategory;
  if (!SCHOOL_CATEGORIES.includes(category)) return { ok: false, message: "不支援的分類" };

  const audience = (typeof e.target_audience === "string" ? e.target_audience : "全校") as CalendarEventInput["target_audience"];
  if (!TARGET_AUDIENCES.includes(audience as (typeof TARGET_AUDIENCES)[number])) {
    return { ok: false, message: "不支援的對象" };
  }

  return {
    ok: true,
    value: {
      date,
      end_date: endRaw,
      start_time: startTime,
      end_time: endTime,
      title,
      description: description || null,
      category,
      target_audience: audience,
    },
  };
}

/** 資料庫函式丟出的錯誤代碼 → HTTP 狀態與訊息 */
const RPC_ERRORS: Record<string, { status: number; message: string }> = {
  event_missing: { status: 404, message: "找不到該事件，可能已被刪除" },
  event_required: { status: 400, message: "缺少事件 ID" },
  invalid_action: { status: 400, message: "不支援的操作" },
  invalid_decision: { status: 400, message: "不支援的審核動作" },
  too_many_pending: { status: 429, message: "待審核的變更太多了，請等審核完再送出" },
  not_found: { status: 404, message: "找不到這筆申請" },
  not_pending: { status: 409, message: "這筆申請已經被處理過了" },
  self_review: { status: 403, message: "不能審核自己的變更" },
  not_author: { status: 403, message: "只有申請人可以撤回" },
  not_approver: { status: 403, message: "沒有審核權限（需要副會長/部長以上）" },
  not_submitter: { status: 403, message: "只有職員可以編輯公開行事曆" },
  not_super_admin: { status: 403, message: "只有會長可以進行職位移交" },
  target_missing: { status: 404, message: "找不到該成員" },
  target_not_staff: { status: 400, message: "請先將對方設為職員，再移交會長" },
  target_never_logged_in: { status: 400, message: "對方還沒有登入過，請確認信箱正確並請對方先登入一次" },
};

export function mapRpcError(error: { message?: string } | null): { status: number; message: string } | null {
  const text = error?.message ?? "";
  for (const [code, mapped] of Object.entries(RPC_ERRORS)) {
    if (text.includes(code)) return mapped;
  }
  return null;
}
