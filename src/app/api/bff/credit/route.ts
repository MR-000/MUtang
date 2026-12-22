import { NextResponse } from 'next/server';
import { withAuth, requireAdmin, errorResponse, createNotification } from '@/lib/bff-helpers';
import { serviceClient } from '@/lib/supabase-service';

export async function GET(req: Request) {
  const { response, supabase, user } = await withAuth(req);
  if (response || !supabase || !user) return response;

  try {
    const [profileRes, logsRes] = await Promise.all([
      supabase.from('profiles').select('credit').eq('id', user.id).single(),
      supabase
        .from('credit_logs')
        .select('id, amount, balance_after, type, reference_id, description_ko, description_en, created_at')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(50),
    ]);

    if (profileRes.error && profileRes.error.code !== 'PGRST116') {
      return errorResponse(profileRes.error);
    }

    if (logsRes.error) {
      console.error('[credit GET] credit_logs 조회 실패:', logsRes.error);
    }

    return NextResponse.json({
      credit: profileRes.data?.credit ?? 0,
      logs: logsRes.data ?? [],
    });
  } catch (e) {
    return errorResponse(e);
  }
}

/**
 * 크레딧 차감/수정은 대출 DB 트리거와 관리자 전용 RPC 로만 수행합니다.
 * 클라이언트의 deduct/update 액션은 전부 차단합니다.
 */
export async function POST(req: Request) {
  const { response, user } = await withAuth(req);
  if (response || !user) return response;

  try {
    const body = await req.json();
    const { action, user_id, amount, reason } = body || {};

    if (action !== 'adjust') {
      return NextResponse.json(
        { error: '지원하지 않는 크레딧 작업입니다. 수수료는 대출 체결 시 자동 처리됩니다.' },
        { status: 403 }
      );
    }

    const forbidden = await requireAdmin(user.id);
    if (forbidden) return forbidden;

    if (!user_id || typeof user_id !== 'string') {
      return NextResponse.json({ error: '대상 회원 ID가 필요합니다.' }, { status: 400 });
    }

    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount === 0 || Math.abs(numericAmount) > 10_000_000) {
      return NextResponse.json(
        { error: '조정 금액은 0이 아닌 유효한 숫자여야 합니다 (최대 10,000,000).' },
        { status: 400 }
      );
    }

    const safeReason =
      typeof reason === 'string' && reason.trim().length > 0 ? reason.trim().slice(0, 200) : '관리자 크레딧 조정';

    const { data: rpcData, error: rpcError } = await serviceClient.rpc('admin_adjust_credit', {
      p_user_id: user_id,
      p_amount: numericAmount,
      p_reason: safeReason,
    });

    if (rpcError) return errorResponse(rpcError);

    const result = rpcData as { success?: boolean; balance?: number; error?: string } | null;
    if (!result || result.success !== true) {
      return NextResponse.json(
        { error: result?.error || '크레딧 조정에 실패했습니다. 잔액 또는 대상 회원을 확인해 주세요.' },
        { status: 400 }
      );
    }

    const actionText = numericAmount > 0 ? `₱${numericAmount.toLocaleString()} 가산` : `₱${Math.abs(numericAmount).toLocaleString()} 차감`;
    await createNotification(
      user_id,
      '관리자 크레딧 변동 알림',
      `관리자 조정(${safeReason})으로 크레딧이 ${actionText}되었습니다. 현재 잔액: ₱${Number(result.balance ?? 0).toLocaleString()}`,
      'deposit'
    );

    return NextResponse.json({ success: true, balance: result.balance });
  } catch (e) {
    return errorResponse(e);
  }
}
