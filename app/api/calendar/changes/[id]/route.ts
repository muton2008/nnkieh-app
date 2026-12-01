export const runtime = "nodejs";

import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requireUser, routeError } from "@/lib/auth-server";
import { APPROVER_ROLES, SUBMITTER_ROLES } from "@/lib/permissions";
import { mapRpcError, UUID_RE } from "@/lib/calendar-changes";

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * POST /api/calendar/changes/:id
 * body: { decision: "approve" | "reject" | "withdraw", reason? }
 * approve / reject：需為副會長/部長以上且不是申請人本人（資料庫函式會再檢查一次）；withdraw：只有申請人
 */
export async function POST(request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    if (!UUID_RE.test(id)) {
      return NextResponse.json({ success: false, message: "無效的申請 ID" }, { status: 400 });
    }

    const body = await request.json().catch(() => null);
    const decision = body?.decision as string;
    if (!["approve", "reject", "withdraw"].includes(decision)) {
      return NextResponse.json({ success: false, message: "不支援的審核動作" }, { status: 400 });
    }

    const user = await requireUser(request, {
      writable: true,
      roles: decision === "withdraw" ? SUBMITTER_ROLES : APPROVER_ROLES,
    });
    const reason = typeof body?.reason === "string" ? body.reason.slice(0, 200) : null;

    const db = await createClient();
    const { data, error } = await db.rpc("review_calendar_change", {
      p_id: id,
      p_reviewer: user.id,
      p_decision: decision,
      p_reason: reason,
    });

    if (error) {
      const mapped = mapRpcError(error);
      if (mapped) return NextResponse.json({ success: false, message: mapped.message }, { status: mapped.status });
      throw error;
    }

    const status = (data as { status: string }).status;
    return NextResponse.json({
      success: true,
      status,
      message: status === "stale" ? "原事件已不存在，這筆申請已自動退回" : undefined,
    });
  } catch (error) {
    return routeError(error, "Calendar Change Review");
  }
}
