import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireUser, routeError } from '@/lib/auth-server';

/**
 * POST: 建立者退出班級 → 從資料庫刪除該課表
 * 只有 creator_user_id 等於目前登入者的班級可以刪除（身分來自 token，不看 body）。
 */
export async function POST(request: Request) {
  try {
    const user = await requireUser(request, { writable: true });
    const { invite_code } = await request.json();

    if (!invite_code || typeof invite_code !== 'string') {
      return NextResponse.json({ success: false, message: "參數不足" }, { status: 400 });
    }

    const supabase = await createClient();
    const { error } = await supabase
      .from('classes')
      .delete()
      .eq('invite_code', invite_code)
      .eq('creator_user_id', user.id);

    if (error) throw error;
    return NextResponse.json({ success: true, message: "班級已刪除" });
  } catch (error) {
    return routeError(error, 'Class Leave');
  }
}
