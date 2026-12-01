import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requireUser, routeError } from "@/lib/auth-server";
import type { SyncUserProfileResponse } from "@/lib/types/api";

const DIVISIONS = ["no disturb", "junior", "high", "all"];

/** POST: 同步「我自己」的設定。只接受明確列出的欄位，身分一律來自 token。 */
export async function POST(req: Request) {
  try {
    const user = await requireUser(req, { writable: true });
    const body = await req.json().catch(() => null);

    const row: Record<string, unknown> = { user_id: user.id };

    if (body?.division !== undefined) {
      if (!DIVISIONS.includes(body.division)) {
        return NextResponse.json({ success: false, message: "division 不合法" }, { status: 400 });
      }
      row.division = body.division;
    }
    if (body?.notify_all !== undefined) {
      if (typeof body.notify_all !== "boolean") {
        return NextResponse.json({ success: false, message: "notify_all 不合法" }, { status: 400 });
      }
      row.notify_all = body.notify_all;
    }
    if (body?.notify_categories !== undefined) {
      const cats = body.notify_categories;
      if (!Array.isArray(cats) || cats.length > 10 || !cats.every((c: unknown) => Number.isInteger(c) && (c as number) >= 0 && (c as number) <= 6)) {
        return NextResponse.json({ success: false, message: "notify_categories 不合法" }, { status: 400 });
      }
      row.notify_categories = cats;
    }
    if (body?.fcm_token !== undefined) {
      if (typeof body.fcm_token !== "string" || body.fcm_token.length > 4096) {
        return NextResponse.json({ success: false, message: "fcm_token 不合法" }, { status: 400 });
      }
      row.fcm_token = body.fcm_token;
    }

    const supabase = await createClient();
    const { data, error } = await supabase
      .from("user_profiles")
      .upsert(row, { onConflict: "user_id" })
      .select("updated_at")
      .single();

    if (error) throw error;

    return NextResponse.json({ success: true, updated_at: data?.updated_at } as SyncUserProfileResponse);
  } catch (error) {
    return routeError(error, "User Profile Sync");
  }
}
