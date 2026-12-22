import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase-server';
import { isAdminUser } from '@/lib/bff-helpers';

/**
 * 비로그인 상태에서 관리자 이메일 존재 여부를 열거할 수 없도록 차단합니다.
 * 반드시 로그인된 세션이 있을 때만 DB profiles.is_admin 값을 반환합니다.
 */
export async function POST(req: Request) {
  try {
    const authHeader = req.headers.get('Authorization');
    const token = authHeader?.startsWith('Bearer ') ? authHeader.substring(7) : null;
    const supabase = await createClient(token);

    const { data, error } = token
      ? await supabase.auth.getUser(token)
      : await supabase.auth.getUser();

    if (error || !data?.user) {
      return NextResponse.json({ isAdmin: false });
    }

    const isAdmin = await isAdminUser(data.user.id);
    return NextResponse.json({ isAdmin });
  } catch (e) {
    console.error('[check-admin] 오류:', e);
    return NextResponse.json({ isAdmin: false });
  }
}

export async function GET(req: Request) {
  return POST(req);
}
