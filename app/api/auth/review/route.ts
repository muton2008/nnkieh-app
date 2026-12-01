export const runtime = "nodejs";

import { NextResponse } from "next/server";
import { createHash, timingSafeEqual } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import { signSessionToken, routeError } from "@/lib/auth-server";
import type { AuthUser } from "@/lib/types/calendar";

const DEMO_EMAIL = "play-review@ms.nnkieh.tn.edu.tw";

function sameSecret(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

/**
 * POST /api/auth/review   body: { code }
 * Google Play 審核員沒有學校帳號，改用審核碼登入「唯讀體驗帳號」。
 * 只有設定了 REVIEW_MODE=true 與 REVIEW_MODE_SECRET（至少 12 字元）時才開啟。
 */
export async function POST(request: Request) {
  try {
    const secret = process.env.REVIEW_MODE_SECRET?.trim() ?? "";
    if (process.env.REVIEW_MODE !== "true" || secret.length < 12) {
      return NextResponse.json({ success: false, message: "找不到此功能" }, { status: 404 });
    }

    const body = await request.json().catch(() => null);
    const code = typeof body?.code === "string" ? body.code : "";
    if (!code || !sameSecret(code, secret)) {
      return NextResponse.json({ success: false, message: "審核碼錯誤" }, { status: 401 });
    }

    const db = await createClient();
    const found = await db.from("app_users").select("id, email, name, role, is_demo").eq("email", DEMO_EMAIL).maybeSingle();

    let row = found.data;
    if (row && !row.is_demo) {
      return NextResponse.json({ success: false, message: "體驗帳號設定衝突" }, { status: 409 });
    }
    if (!row) {
      const created = await db
        .from("app_users")
        .insert({ email: DEMO_EMAIL, name: "體驗模式", role: "member", is_demo: true })
        .select("id, email, name, role, is_demo")
        .single();
      if (created.error) throw created.error;
      row = created.data;
    }

    const user: AuthUser = { id: row.id, email: row.email, name: row.name, role: "member", is_demo: true };
    return NextResponse.json({ success: true, token: signSessionToken(row.id), user });
  } catch (error) {
    return routeError(error, "Review Login");
  }
}
