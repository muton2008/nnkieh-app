export const runtime = "nodejs";

import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requireUser, routeError } from "@/lib/auth-server";
import { STAFF_LIST_ROLES, STAFF_MANAGER_ROLES, STAFF_ROLES } from "@/lib/permissions";
import { ALLOWED_DOMAIN } from "@/lib/google-auth";
import type { AdminRole, StaffMember } from "@/lib/types/calendar";

const SETTABLE_ROLES = ["member", "editor", "admin"] as const;

/** GET /api/admin/whitelist：職員名單（管理員以上可看） */
export async function GET(request: Request) {
  try {
    const user = await requireUser(request, { roles: STAFF_LIST_ROLES });
    const db = await createClient();
    const { data, error } = await db
      .from("app_users")
      .select("id, email, name, role, google_sub, created_at")
      .in("role", [...STAFF_ROLES])
      .eq("is_demo", false)
      .order("created_at", { ascending: true });
    if (error) throw error;

    const staff: StaffMember[] = (data ?? []).map((u) => ({
      id: u.id,
      email: u.email,
      name: u.name,
      role: u.role as AdminRole,
      signed_in: !!u.google_sub,
      created_at: u.created_at,
    }));
    return NextResponse.json({ success: true, staff, currentRole: user.role });
  } catch (error) {
    return routeError(error, "Staff GET");
  }
}

/**
 * POST /api/admin/whitelist（僅會長）
 * body: { action: "set_role", email, role: "member" | "editor" | "admin", name? }
 * 用學校信箱設定職員；對方還沒登入過也可以先登記，首次登入時自動綁定。role = member 代表移除職員身分。
 */
export async function POST(request: Request) {
  try {
    const user = await requireUser(request, { roles: STAFF_MANAGER_ROLES, writable: true });
    const body = await request.json().catch(() => null);

    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const role = body?.role as (typeof SETTABLE_ROLES)[number];
    const name = typeof body?.name === "string" ? body.name.trim().slice(0, 30) : "";

    if (body?.action !== "set_role" || !SETTABLE_ROLES.includes(role)) {
      return NextResponse.json({ success: false, message: "參數錯誤" }, { status: 400 });
    }
    if (!email.endsWith(`@${ALLOWED_DOMAIN}`) || email.length > 100 || !/^[a-z0-9._+-]+@/.test(email)) {
      return NextResponse.json({ success: false, message: `請輸入 @${ALLOWED_DOMAIN} 的學校信箱` }, { status: 400 });
    }

    const db = await createClient();
    const { data: target } = await db
      .from("app_users")
      .select("id, role, is_demo")
      .eq("email", email)
      .maybeSingle();

    if (target?.is_demo) {
      return NextResponse.json({ success: false, message: "無法修改此帳號" }, { status: 400 });
    }
    if (target?.id === user.id || target?.role === "super_admin") {
      return NextResponse.json({ success: false, message: "會長的職位請使用「職位移交」" }, { status: 400 });
    }

    if (target) {
      const { error } = await db
        .from("app_users")
        .update({ role, ...(name ? { name } : {}) })
        .eq("id", target.id);
      if (error) throw error;
    } else {
      if (role === "member") {
        return NextResponse.json({ success: false, message: "找不到這個帳號" }, { status: 404 });
      }
      const { error } = await db.from("app_users").insert({ email, name, role });
      if (error) throw error;
    }

    return NextResponse.json({ success: true, message: role === "member" ? "已移除職員身分" : "已更新" });
  } catch (error) {
    return routeError(error, "Staff POST");
  }
}
