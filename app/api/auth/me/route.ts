export const runtime = "nodejs";

import { NextResponse } from "next/server";
import { requireUser, signSessionToken, routeError } from "@/lib/auth-server";

/** GET /api/auth/me：確認 Session 仍有效、取得最新角色，並換發新 token（滑動過期） */
export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    return NextResponse.json({ success: true, user, token: signSessionToken(user.id) });
  } catch (error) {
    return routeError(error, "Auth Me");
  }
}
