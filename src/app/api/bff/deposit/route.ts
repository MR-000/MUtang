import { NextResponse } from 'next/server';
import {
  withAuth,
  requireAdmin,
  isAdminUser,
  errorResponse,
  createNotification,
} from '@/lib/bff-helpers';
import { serviceClient } from '@/lib/supabase-service';

export async function GET(req: Request) {
  const { response, user } = await withAuth(req);
  if (response || !user) return response;

  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    const adminView = searchParams.get('admin') === 'true';

    if (adminView) {
      const forbidden = await requireAdmin(user.id);
      if (forbidden) return forbidden;

      const { data, error } = await serviceClient
        .from('deposit_requests')
        .select(
          'id, user_id, amount, unique_amount, method, from_wallet, status, reference_no, created_at, expires_at, proof_image_url'
        )
        .order('created_at', { ascending: false });

      if (error) return errorResponse(error);
      return NextResponse.json(data || []);
    }

    if (id) {
      const { data, error } = await serviceClient
        .from('deposit_requests')
        .select(
          'id, user_id, amount, unique_amount, method, from_wallet, status, reference_no, expires_at, proof_image_url, created_at'
        )
        .eq('id', id)
        .maybeSingle();

      if (error) return errorResponse(error);
      if (!data) return NextResponse.json({ error: '충전 요청을 찾을 수 없습니다.' }, { status: 404 });

      if (data.user_id !== user.id) {
        const isAdmin = await isAdminUser(user.id);
        if (!isAdmin) {
          return NextResponse.json({ error: '접근 권한이 없습니다.' }, { status: 403 });
        }
      }

      return NextResponse.json(data);
    }

    const { data, error } = await serviceClient
      .from('deposit_requests')
      .select('id, amount, unique_amount, method, from_wallet, status, reference_no, expires_at, proof_image_url')
      .eq('user_id', user.id)
      .eq('status', 'pending')
      .gt('expires_at', new Date().toISOString())
      .order('created_at', { ascending: false })
      .limit(1);

    if (error) return errorResponse(error);
    return NextResponse.json(data || []);
  } catch (e) {
    return errorResponse(e);
  }
}

export async function POST(req: Request) {
  const { response, user } = await withAuth(req);
  if (response || !user) return response;

  try {
    const body = await req.json();
    const { action, ...data } = body || {};

    if (!data.id || typeof data.id !== 'string') {
      return NextResponse.json({ error: '충전 요청 ID가 필요합니다.' }, { status: 400 });
    }

    switch (action) {
      case 'update_proof': {
        if (!data.proof_image_url || typeof data.proof_image_url !== 'string') {
          return NextResponse.json({ error: '증빙 이미지 경로가 필요합니다.' }, { status: 400 });
        }

        const { data: existing, error: fetchErr } = await serviceClient
          .from('deposit_requests')
          .select('id, user_id, status')
          .eq('id', data.id)
          .maybeSingle();

        if (fetchErr) return errorResponse(fetchErr);
        if (!existing) return NextResponse.json({ error: '충전 요청을 찾을 수 없습니다.' }, { status: 404 });
        if (existing.user_id !== user.id) {
          return NextResponse.json({ error: '본인 충전 요청만 수정할 수 있습니다.' }, { status: 403 });
        }
        if (existing.status !== 'pending') {
          return NextResponse.json({ error: '대기 중인 충전 요청만 증빙을 등록할 수 있습니다.' }, { status: 400 });
        }

        const { error } = await serviceClient
          .from('deposit_requests')
          .update({ proof_image_url: data.proof_image_url })
          .eq('id', data.id)
          .eq('user_id', user.id);

        if (error) return errorResponse(error);
        return NextResponse.json({ success: true });
      }

      case 'expire': {
        const { data: existing, error: fetchErr } = await serviceClient
          .from('deposit_requests')
          .select('id, user_id, status')
          .eq('id', data.id)
          .maybeSingle();

        if (fetchErr) return errorResponse(fetchErr);
        if (!existing) return NextResponse.json({ error: '충전 요청을 찾을 수 없습니다.' }, { status: 404 });
        if (existing.user_id !== user.id) {
          return NextResponse.json({ error: '본인 충전 요청만 만료 처리할 수 있습니다.' }, { status: 403 });
        }
        if (existing.status !== 'pending') {
          return NextResponse.json({ success: true, status: existing.status });
        }

        const { error } = await serviceClient
          .from('deposit_requests')
          .update({ status: 'expired' })
          .eq('id', data.id)
          .eq('user_id', user.id)
          .eq('status', 'pending');

        if (error) return errorResponse(error);
        return NextResponse.json({ success: true });
      }

      case 'complete': {
        const forbidden = await requireAdmin(user.id);
        if (forbidden) return forbidden;

        const { data: rpcData, error: rpcErr } = await serviceClient.rpc('admin_process_deposit', {
          p_request_id: data.id,
        });

        if (rpcErr) return errorResponse(rpcErr);

        const result = rpcData as {
          success?: boolean;
          user_id?: string;
          credited_amount?: number;
          error?: string;
        } | null;

        if (!result || result.success !== true) {
          return NextResponse.json(
            { error: result?.error || '이미 처리되었거나 존재하지 않는 충전 요청입니다.' },
            { status: 400 }
          );
        }

        if (result.user_id) {
          await createNotification(
            result.user_id,
            '크레딧 충전 완료',
            `요청하신 ₱${Number(result.credited_amount ?? 0).toLocaleString()} 크레딧이 정상 충전되었습니다.`,
            'deposit'
          );
        }

        return NextResponse.json({
          success: true,
          user_id: result.user_id,
          credited_amount: result.credited_amount,
        });
      }

      case 'reject': {
        const forbidden = await requireAdmin(user.id);
        if (forbidden) return forbidden;

        const { data: existing, error: fetchErr } = await serviceClient
          .from('deposit_requests')
          .select('id, user_id, status')
          .eq('id', data.id)
          .maybeSingle();

        if (fetchErr) return errorResponse(fetchErr);
        if (!existing) return NextResponse.json({ error: '충전 요청을 찾을 수 없습니다.' }, { status: 404 });
        if (existing.status === 'completed') {
          return NextResponse.json({ error: '이미 충전 완료된 요청은 반려할 수 없습니다.' }, { status: 400 });
        }

        const { error } = await serviceClient
          .from('deposit_requests')
          .update({ status: 'rejected' })
          .eq('id', data.id);

        if (error) return errorResponse(error);
        return NextResponse.json({ success: true });
      }

      default:
        return NextResponse.json({ error: '지원하지 않는 충전 요청 작업입니다.' }, { status: 400 });
    }
  } catch (e) {
    return errorResponse(e);
  }
}
