export const runtime = "nodejs";

import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requireUser, routeError } from "@/lib/auth-server";
import { APPROVER_ROLES, SUBMITTER_ROLES, canPublishDirectly } from "@/lib/permissions";
import { parseEventInput, mapRpcError, UUID_RE } from "@/lib/calendar-changes";
import { sendToTokens } from "@/lib/firebase-admin";
import type { AuthUser, CalendarChangeRequest, CalendarEventInput, ChangeAction } from "@/lib/types/calendar";

type Db = Awaited<ReturnType<typeof createClient>>;

const ACTION_LABEL: Record<ChangeAction, string> = {
  create: "新增事件",
  update: "修改事件",
  delete: "刪除事件",
};

/** 把 author / reviewer 的名稱補到申請列表 */
async function withNames(db: Db, rows: Array<Record<string, unknown>>): Promise<CalendarChangeRequest[]> {
  const ids = Array.from(
    new Set(rows.flatMap((r) => [r.author_id, r.reviewer_id]).filter((v): v is string => typeof v === "string"))
  );
  const names = new Map<string, string>();
  if (ids.length > 0) {
    const { data } = await db.from("app_users").select("id, name, email").in("id", ids);
    for (const u of data ?? []) names.set(u.id, u.name || u.email);
  }
  return rows.map((r) => ({
    id: r.id as string,
    action: r.action as ChangeAction,
    event_id: (r.event_id as string | null) ?? null,
    payload: r.payload as CalendarEventInput,
    status: r.status as CalendarChangeRequest["status"],
    author_id: r.author_id as string,
    author_name: names.get(r.author_id as string) ?? "",
    reviewer_name: r.reviewer_id ? names.get(r.reviewer_id as string) ?? "" : null,
    reject_reason: (r.reject_reason as string | null) ?? null,
    created_at: r.created_at as string,
    reviewed_at: (r.reviewed_at as string | null) ?? null,
  }));
}

/** 通知可審核的職員（盡力而為，失敗不影響送出結果） */
async function notifyApprovers(db: Db, author: AuthUser, action: ChangeAction, title: string) {
  try {
    const { data: staff } = await db
      .from("app_users")
      .select("id")
      .in("role", [...APPROVER_ROLES])
      .neq("id", author.id)
      .eq("is_demo", false);
    const ids = (staff ?? []).map((s) => s.id);
    if (ids.length === 0) return;

    const { data: profiles } = await db
      .from("user_profiles")
      .select("fcm_token")
      .in("user_id", ids)
      .not("fcm_token", "is", null);
    const tokens = (profiles ?? []).map((p) => p.fcm_token as string).filter(Boolean);
    if (tokens.length === 0) return;

    const base = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ?? "";
    await sendToTokens(
      tokens,
      "行事曆有變更待審核",
      `${author.name || author.email} 提出「${ACTION_LABEL[action]}」：${title}`.slice(0, 120),
      { type: "calendar_review", link: `${base}/?type=calendar_review` }
    );
  } catch (err) {
    console.error("[Calendar Changes] 通知審核者失敗:", err);
  }
}

/**
 * GET /api/calendar/changes?scope=mine | pending
 * mine：我送出的申請（含狀態，僅職員）；pending：等待我審核的申請（不含自己送的，僅副會長/部長以上）
 */
export async function GET(request: Request) {
  try {
    const scope = new URL(request.url).searchParams.get("scope");
    const db = await createClient();

    if (scope === "pending") {
      const user = await requireUser(request, { roles: APPROVER_ROLES });
      const { data, error } = await db
        .from("calendar_change_requests")
        .select("*")
        .eq("status", "pending")
        .neq("author_id", user.id)
        .order("created_at", { ascending: true })
        .limit(100);
      if (error) throw error;
      return NextResponse.json({ success: true, changes: await withNames(db, data ?? []) });
    }

    if (scope === "mine") {
      const user = await requireUser(request, { roles: SUBMITTER_ROLES });
      const { data, error } = await db
        .from("calendar_change_requests")
        .select("*")
        .eq("author_id", user.id)
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      return NextResponse.json({ success: true, changes: await withNames(db, data ?? []) });
    }

    return NextResponse.json({ success: false, changes: [], message: "scope 必須是 mine 或 pending" }, { status: 400 });
  } catch (error) {
    return routeError(error, "Calendar Changes GET");
  }
}

/**
 * POST /api/calendar/changes
 * body: { action: "create" | "update" | "delete", event_id?, event? }
 * 職員直接發布；一般使用者進入待審核，核准後才會出現在全校行事曆。
 */
export async function POST(request: Request) {
  try {
    const user = await requireUser(request, { roles: SUBMITTER_ROLES, writable: true });
    const body = await request.json().catch(() => null);

    const action = body?.action as ChangeAction;
    if (!["create", "update", "delete"].includes(action)) {
      return NextResponse.json({ success: false, message: "不支援的操作" }, { status: 400 });
    }

    const rawEventId: string = typeof body?.event_id === "string" ? body.event_id : "";
    if (action !== "create" && !UUID_RE.test(rawEventId)) {
      return NextResponse.json({ success: false, message: "無效的 event_id" }, { status: 400 });
    }
    const eventId: string | null = action === "create" ? null : rawEventId;

    const db = await createClient();
    let payload: CalendarEventInput;

    if (action === "delete") {
      // 刪除申請存下被刪事件的快照，審核者才看得到「要刪的是什麼」
      const { data } = await db
        .from("school_calendar_events")
        .select("date, end_date, start_time, end_time, title, description, category, target_audience")
        .eq("id", eventId)
        .eq("is_deleted", false)
        .maybeSingle();
      if (!data) {
        return NextResponse.json({ success: false, message: "找不到該事件，可能已被刪除" }, { status: 404 });
      }
      payload = data as CalendarEventInput;
    } else {
      const parsed = parseEventInput(body?.event);
      if (!parsed.ok) return NextResponse.json({ success: false, message: parsed.message }, { status: 400 });
      payload = parsed.value;
    }

    const { data, error } = await db.rpc("submit_calendar_change", {
      p_author: user.id,
      p_action: action,
      p_event_id: eventId,
      p_payload: payload,
      p_direct: canPublishDirectly(user.role),
    });

    if (error) {
      const mapped = mapRpcError(error);
      if (mapped) return NextResponse.json({ success: false, message: mapped.message }, { status: mapped.status });
      throw error;
    }

    const result = data as { change_id: string; status: "approved" | "pending" };
    if (result.status === "pending") {
      await notifyApprovers(db, user, action, payload.title);
    }

    return NextResponse.json({
      success: true,
      status: result.status === "approved" ? "published" : "pending",
      change_id: result.change_id,
      message: result.status === "approved" ? "已發布" : "已送出，等待另一位管理員核准後才會顯示給所有人",
    });
  } catch (error) {
    return routeError(error, "Calendar Changes POST");
  }
}
