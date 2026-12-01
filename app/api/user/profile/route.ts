import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requireUser, routeError } from "@/lib/auth-server";
import type { GetUserProfileResponse } from "@/lib/types/api";

/** GET: 取得「我自己」的雲端設定（身分來自登入 token） */
export async function GET(req: Request) {
  try {
    const user = await requireUser(req);
    const supabase = await createClient();
    const { data: profile, error } = await supabase
      .from("user_profiles")
      .select("*")
      .eq("user_id", user.id)
      .maybeSingle();

    if (error) throw error;

    return NextResponse.json({ success: true, profile: profile || null } as GetUserProfileResponse);
  } catch (error) {
    return routeError(error, "User Profile GET");
  }
}
