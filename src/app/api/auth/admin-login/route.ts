import { NextResponse } from 'next/server';
import { createRouteHandlerClient } from '@/lib/supabase-server';
import { isAdminUser } from '@/lib/bff-helpers';

/**
 * 관리자 로그인 처리 및 쿠키 세션 동기화.
 * 로그인 성공 후 DB profiles.is_admin === true 여부를 반드시 검증합니다.
 */
export async function POST(req: Request) {
  try {
    const { identifier, password } = await req.json();

    if (!identifier || !password || typeof identifier !== 'string' || typeof password !== 'string') {
      return NextResponse.json({ error: '아이디와 비밀번호를 입력해 주세요.' }, { status: 400 });
    }

    const email = identifier.trim();
    const initialRes = NextResponse.json({ ok: true });
    const { supabase } = await createRouteHandlerClient(req, initialRes);

    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error || !data.session || !data.user) {
      return NextResponse.json({ error: '인증 정보가 올바르지 않습니다.' }, { status: 401 });
    }

    // DB 기반 관리자 권한 최종 검증
    const isAdmin = await isAdminUser(data.user.id);
    if (!isAdmin) {
      await supabase.auth.signOut();
      return NextResponse.json({ error: '관리자 권한이 없는 계정입니다.' }, { status: 403 });
    }

    // 쿠키가 동기화된 응답 본문으로 최종 반환
    const response = NextResponse.json({
      session: {
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
        expires_at: data.session.expires_at,
        user: data.session.user,
      },
    });

    initialRes.cookies.getAll().forEach((cookie) => {
      response.cookies.set(cookie);
    });

    return response;
  } catch (e) {
    console.error('[admin-login] 오류:', e);
    return NextResponse.json({ error: '로그인 처리 중 오류가 발생했습니다.' }, { status: 500 });
  }
}
