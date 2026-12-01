export const runtime = "nodejs";

import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requireUser, routeError } from "@/lib/auth-server";
import { STAFF_MANAGER_ROLES } from "@/lib/permissions";
import { mapRpcError } from "@/lib/calendar-changes";

/**
 * POST /api/admin/handover（僅會長）
 * body: { new_super_admin_email }
 * 在資料庫同一個交易內：舊會長降為管理員、新會長升級。
 * 對方必須已是職員且登入過（避免交給打錯的信箱）。
 */
export async function POST(request: Request) {
  try {
    const user = await requireUser(request, { roles: STAFF_MANAGER_ROLES, writable: true });
    const body = await request.json().catch(() => null);
    const email = typeof body?.new_super_admin_email === "string" ? body.new_super_admin_email.trim().toLowerCase() : "";
    if (!email) {
      return NextResponse.json({ success: false, message: "請輸入新會長的學校信箱" }, { status: 400 });
    }

    const db = await createClient();
    const { data: target } = await db.from("app_users").select("id, name").eq("email", email).maybeSingle();
    if (!target) {
      return NextResponse.json({ success: false, message: "找不到這個帳號" }, { status: 404 });
    }
    if (target.id === user.id) {
      return NextResponse.json({ success: false, message: "你已經是會長了" }, { status: 400 });
    }

    const { error } = await db.rpc("handover_super_admin", { p_old: user.id, p_new: target.id });
    if (error) {
      const mapped = mapRpcError(error);
      if (mapped) return NextResponse.json({ success: false, message: mapped.message }, { status: mapped.status });
      throw error;
    }

    return NextResponse.json({
      success: true,
      message: `職位已移交給 ${target.name || email}`,
      newSuperAdmin: target.name || email,
    });
  } catch (error) {
    return routeError(error, "Handover");
  }
}
