/**
 * 伺服器端驗證：每個 API 都用 requireUser() 取得「已驗證的使用者」。
 *
 * - Session 是我們自己簽的 JWT，只放使用者 id；角色每次都從資料庫查，
 *   所以被降權、移除職員後立刻生效，不用等 token 過期。
 * - 身分一律來自 token，絕不信任 request body / query 裡的任何 id。
 */
import jwt from "jsonwebtoken";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import type { AuthUser, UserRole } from "@/lib/types/calendar";

const SESSION_DAYS = 30;

export class AuthError extends Error {
  constructor(message: string, public readonly status: 401 | 403) {
    super(message);
    this.name = "AuthError";
  }
}

function getSecret(): string {
  const secret = process.env.JWT_SECRET?.trim();
  if (!secret) throw new Error("JWT_SECRET 未設定或為空");
  return secret;
}

export function signSessionToken(userId: string): string {
  return jwt.sign({ typ: "session" }, getSecret(), {
    algorithm: "HS256",
    subject: userId,
    expiresIn: `${SESSION_DAYS}d`,
  });
}

interface RequireUserOptions {
  /** 限定角色；不符合回 403 */
  roles?: readonly UserRole[];
  /** 需要寫入權限（Google Play 體驗帳號為唯讀） */
  writable?: boolean;
}

export async function requireUser(request: Request, options: RequireUserOptions = {}): Promise<AuthUser> {
  const header = request.headers.get("Authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) throw new AuthError("請先登入", 401);

  let userId: string;
  try {
    const payload = jwt.verify(token, getSecret(), { algorithms: ["HS256"] });
    if (typeof payload === "string" || payload.typ !== "session" || typeof payload.sub !== "string") {
      throw new Error("bad payload");
    }
    userId = payload.sub;
  } catch {
    throw new AuthError("登入已過期，請重新登入", 401);
  }

  const supabase = await createClient();
  const { data } = await supabase
    .from("app_users")
    .select("id, email, name, role, is_demo")
    .eq("id", userId)
    .maybeSingle();

  if (!data) throw new AuthError("登入已失效，請重新登入", 401);

  const user: AuthUser = {
    id: data.id,
    email: data.email,
    name: data.name,
    role: data.role as UserRole,
    is_demo: data.is_demo,
  };

  if (options.roles && !options.roles.includes(user.role)) throw new AuthError("權限不足", 403);
  if (options.writable && user.is_demo) throw new AuthError("體驗模式僅供瀏覽", 403);
  return user;
}

/** API 的統一錯誤出口：驗證錯誤照實回，其他一律回 500（不洩漏內部訊息） */
export function routeError(error: unknown, tag: string): NextResponse {
  if (error instanceof AuthError) {
    return NextResponse.json({ success: false, message: error.message }, { status: error.status });
  }
  console.error(`[${tag}]`, error);
  return NextResponse.json({ success: false, message: "伺服器錯誤" }, { status: 500 });
}
