import { NextResponse } from 'next/server';
import { withAuth, errorResponse } from '@/lib/bff-helpers';

/**
 * 본인 알림 조회만 허용합니다. 타인에게 알림을 보내는 작업은
 * 각 서버 액션(대출, 서류, 상환, 문의, 관리자 API) 내부에서만 serviceClient 로 수행합니다.
 */
export async function GET(req: Request) {
  const { response, supabase, user } = await withAuth(req);
  if (response || !supabase || !user) return response;

  try {
    const { data, error } = await supabase
      .from('notifications')
      .select('id, user_id, title, message, type, is_read, created_at')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) return errorResponse(error);
    const items = data || [];
    const unreadCount = items.filter((n: any) => !n.is_read).length;
    return NextResponse.json({ notifications: items, unreadCount });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function PATCH(req: Request) {
  const { response, supabase, user } = await withAuth(req);
  if (response || !supabase || !user) return response;

  try {
    const body = await req.json();
    if (body?.all === true) {
      const { error } = await supabase
        .from('notifications')
        .update({ is_read: true })
        .eq('user_id', user.id)
        .eq('is_read', false);

      if (error) return errorResponse(error);
      return NextResponse.json({ success: true });
    }

    if (!body?.id || typeof body.id !== 'string') {
      return NextResponse.json({ error: '알림 ID가 필요합니다.' }, { status: 400 });
    }

    const { error } = await supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('id', body.id)
      .eq('user_id', user.id);

    if (error) return errorResponse(error);
    return NextResponse.json({ success: true });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function POST(req: Request) {
  const { response, supabase, user } = await withAuth(req);
  if (response || !supabase || !user) return response;

  try {
    const body = await req.json();
    const { action, id } = body || {};

    if (action === 'mark_read') {
      if (!id || typeof id !== 'string') {
        return NextResponse.json({ error: '알림 ID가 필요합니다.' }, { status: 400 });
      }
      const { error } = await supabase
        .from('notifications')
        .update({ is_read: true })
        .eq('id', id)
        .eq('user_id', user.id);
      if (error) return errorResponse(error);
      return NextResponse.json({ success: true });
    }

    if (action === 'mark_all_read') {
      const { error } = await supabase
        .from('notifications')
        .update({ is_read: true })
        .eq('user_id', user.id)
        .eq('is_read', false);
      if (error) return errorResponse(error);
      return NextResponse.json({ success: true });
    }

    // 타인 대상 임의 알림 전송 차단
    return NextResponse.json(
      { error: '클라이언트에서 직접 알림을 발송할 수 없습니다.' },
      { status: 403 }
    );
  } catch (e) {
    return errorResponse(e);
  }
}
