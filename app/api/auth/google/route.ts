export const runtime = "nodejs";

import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { verifyGoogleIdToken, GoogleAuthError, type GoogleIdentity } from "@/lib/google-auth";
import { signSessionToken, routeError } from "@/lib/auth-server";
import type { AuthUser, UserRole } from "@/lib/types/calendar";

type Db = Awaited<ReturnType<typeof createClient>>;
const COLUMNS = "id, email, name, role, is_demo, google_sub";
type Row = { id: string; email: string; name: string; role: UserRole; is_demo: boolean; google_sub: string | null };

class LoginRefused extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
  }
}

/** 找出（或建立）這個 Google 帳號對應的使用者；首次登入時綁定 google_sub */
async function resolveUser(db: Db, identity: GoogleIdentity): Promise<Row> {
  const bySub = await db.from("app_users").select(COLUMNS).eq("google_sub", identity.sub).maybeSingle();
  if (bySub.data) return bySub.data as Row;

  const byEmail = await db.from("app_users").select(COLUMNS).eq("email", identity.email).maybeSingle();
  const existing = byEmail.data as Row | null;

  if (existing) {
    // 這個信箱已綁定另一個 Google 帳號（例如學校把舊信箱重新發給新生）→ 不繼承權限
    if (existing.google_sub && existing.google_sub !== identity.sub) {
      throw new LoginRefused("此信箱已綁定其他 Google 帳號，請聯絡管理員", 403);
    }
    if (existing.is_demo) throw new LoginRefused("此帳號無法使用 Google 登入", 403);

    // 條件式綁定，避免兩個請求同時綁定
    const bound = await db
      .from("app_users")
      .update({ google_sub: identity.sub })
      .eq("id", existing.id)
      .is("google_sub", null)
      .select(COLUMNS)
      .maybeSingle();
    if (bound.data) return bound.data as Row;
    throw new LoginRefused("帳號綁定衝突，請重試", 409);
  }

  const created = await db
    .from("app_users")
    .insert({ google_sub: identity.sub, email: identity.email, name: identity.name, role: "member" })
    .select(COLUMNS)
    .single();

  if (created.error) {
    // 同時兩個請求建立同一個人：重新查一次
    if (created.error.code === "23505") {
      const again = await db.from("app_users").select(COLUMNS).eq("google_sub", identity.sub).maybeSingle();
      if (again.data) return again.data as Row;
    }
    throw created.error;
  }
  return created.data as Row;
}

/**
 * POST /api/auth/google   body: { id_token }
 * 驗證學校 Google 帳號 → 建立/對應使用者 → 回傳 Session token
 * （這個 API 是整個系統唯一不需要先登入的入口之一）
 */
export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    const idToken = typeof body?.id_token === "string" ? body.id_token.trim() : "";
    if (!idToken || idToken.length > 4096) {
      return NextResponse.json({ success: false, message: "缺少或無效的 id_token" }, { status: 400 });
    }

    const identity = await verifyGoogleIdToken(idToken);
    const db = await createClient();
    const row = await resolveUser(db, identity);

    // 名稱：職員由會長登記的名稱優先，沒有才用 Google 名稱
    await db
      .from("app_users")
      .update({ last_login_at: new Date().toISOString(), ...(row.name ? {} : { name: identity.name }) })
      .eq("id", row.id);

    const user: AuthUser = {
      id: row.id,
      email: row.email,
      name: row.name || identity.name,
      role: row.role,
    };
    return NextResponse.json({ success: true, token: signSessionToken(row.id), user });
  } catch (error) {
    if (error instanceof GoogleAuthError) {
      return NextResponse.json({ success: false, message: error.message }, { status: error.status });
    }
    if (error instanceof LoginRefused) {
      return NextResponse.json({ success: false, message: error.message }, { status: error.status });
    }
    return routeError(error, "Google Auth");
  }
}
