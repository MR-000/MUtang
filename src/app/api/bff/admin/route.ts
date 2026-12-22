import { NextResponse } from 'next/server';
import { withAuth, requireAdmin, errorResponse, createNotification } from '@/lib/bff-helpers';
import { serviceClient } from '@/lib/supabase-service';
import { maskPhone, maskIdNumber } from '@/lib/pii-crypto';

const VALID_TIERS = ['Iron', 'Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond'] as const;

export async function GET(req: Request) {
  const { response, user } = await withAuth(req);
  if (response || !user) return response;

  const forbidden = await requireAdmin(user.id);
  if (forbidden) return forbidden;

  try {
    const { searchParams } = new URL(req.url);
    const resource = searchParams.get('resource');

    switch (resource) {
      case 'profiles': {
        const { data, error } = await serviceClient
          .from('profiles')
          .select(
            'id, full_name, phone, email, tier:trust_tier, trust_tier, trust_score, is_id_verified:is_verified, is_verified, credit, verification_status, rejected_reason, id_number, id_expiry:id_expiry_date, id_front_url, id_back_url, id_front_url_2, id_back_url_2, selfie_url, is_admin, updated_at'
          )
          .order('updated_at', { ascending: false });

        if (error) return errorResponse(error);
        const maskedProfiles = (data || []).map((p: any) => ({
          ...p,
          phone: maskPhone(p.phone),
          id_number: maskIdNumber(p.id_number),
        }));
        return NextResponse.json(maskedProfiles);
      }

      case 'deposits': {
        const { data: deposits, error } = await serviceClient
          .from('deposit_requests')
          .select('id, user_id, amount, unique_amount, method, from_wallet, status, reference_no, created_at, expires_at, proof_image_url')
          .order('created_at', { ascending: false });

        if (error) return errorResponse(error);

        const userIds = Array.from(
          new Set((deposits || []).map((d: any) => d.user_id).filter(Boolean))
        );
        const profileMap = new Map<string, { full_name: string | null; phone: string | null; email: string | null }>();
        if (userIds.length > 0) {
          const { data: profs } = await serviceClient
            .from('profiles')
            .select('id, full_name, phone, email')
            .in('id', userIds);
          for (const p of profs || []) {
            profileMap.set(p.id, { full_name: p.full_name, phone: maskPhone(p.phone), email: p.email });
          }
        }

        const enriched = (deposits || []).map((d: any) => ({
          ...d,
          profile: profileMap.get(d.user_id) || null,
        }));
        return NextResponse.json(enriched);
      }

      case 'payment_proofs': {
        const { data, error } = await serviceClient
          .from('payment_proofs')
          .select(
            'id, loan_id, submitter_id, screenshot_url, gcash_reference, amount_claimed, deposited_at, submitted_at, confirmed_at, auto_confirm_deadline, payment_method, wallet_address, status, created_at'
          )
          .order('created_at', { ascending: false });

        if (error) return errorResponse(error);
        const maskedProfiles = (data || []).map((p: any) => ({
          ...p,
          phone: maskPhone(p.phone),
          id_number: maskIdNumber(p.id_number),
        }));
        return NextResponse.json(maskedProfiles);
      }

      case 'stats': {
        const [
          { count: totalUsers },
          { count: activeLoans },
          { count: overdueLoans },
          { count: pendingDeposits },
          { count: completedDeposits },
          { data: profiles },
        ] = await Promise.all([
          serviceClient.from('profiles').select('id', { count: 'exact', head: true }),
          serviceClient
            .from('loans')
            .select('id', { count: 'exact', head: true })
            .in('status', ['pending', 'active', 'waiting_receipt', 'waiting_transfer']),
          serviceClient.from('loans').select('id', { count: 'exact', head: true }).eq('status', 'overdue'),
          serviceClient.from('deposit_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
          serviceClient.from('deposit_requests').select('id', { count: 'exact', head: true }).eq('status', 'completed'),
          serviceClient.from('profiles').select('credit'),
        ]);

        const typedProfiles = (profiles ?? []) as { credit: number | null }[];
        const totalCredit = typedProfiles.reduce((sum, p) => {
          const val = parseFloat(p.credit?.toString() || '0');
          return sum + (isNaN(val) ? 0 : val);
        }, 0);

        return NextResponse.json({
          totalUsers: totalUsers ?? 0,
          activeLoans: activeLoans ?? 0,
          overdueLoans: overdueLoans ?? 0,
          pendingDeposits: pendingDeposits ?? 0,
          completedDeposits: completedDeposits ?? 0,
          totalCredit,
        });
      }

      default:
        return NextResponse.json({ error: '지원하지 않는 조회 항목입니다.' }, { status: 400 });
    }
  } catch (e) {
    return errorResponse(e);
  }
}

export async function POST(req: Request) {
  const { response, user } = await withAuth(req);
  if (response || !user) return response;

  const forbidden = await requireAdmin(user.id);
  if (forbidden) return forbidden;

  try {
    const body = await req.json();
    const { action, ...data } = body || {};

    switch (action) {
      case 'update_user': {
        if (!data.user_id || typeof data.user_id !== 'string') {
          return NextResponse.json({ error: '회원 ID가 필요합니다.' }, { status: 400 });
        }

        let newCreditBalance: number | undefined;
        const reason =
          typeof data.reason === 'string' && data.reason.trim().length > 0
            ? data.reason.trim().slice(0, 200)
            : '관리자 회원 정보 수정';

        // 크레딧은 직접 UPDATE 하지 않고 항상 admin_adjust_credit RPC 를 통해 원장 로그와 함께 조정
        if (data.credit_delta !== undefined) {
          const delta = Number(data.credit_delta);
          if (!Number.isFinite(delta) || Math.abs(delta) > 10_000_000) {
            return NextResponse.json({ error: '올바른 크레딧 조정 금액이 아닙니다.' }, { status: 400 });
          }
          if (delta !== 0) {
            const { data: rpcData, error: rpcErr } = await serviceClient.rpc('admin_adjust_credit', {
              p_user_id: data.user_id,
              p_amount: delta,
              p_reason: reason,
            });
            if (rpcErr) return errorResponse(rpcErr);
            const result = rpcData as { success?: boolean; balance?: number; error?: string } | null;
            if (!result || result.success !== true) {
              return NextResponse.json(
                { error: result?.error || '크레딧 조정에 실패했습니다.' },
                { status: 400 }
              );
            }
            newCreditBalance = result.balance;
          }
        } else if (data.credit !== undefined) {
          const targetCredit = Number(data.credit);
          if (!Number.isFinite(targetCredit) || targetCredit < 0) {
            return NextResponse.json({ error: '올바른 크레딧 값이 아닙니다.' }, { status: 400 });
          }
          const { data: currentProfile, error: fetchErr } = await serviceClient
            .from('profiles')
            .select('credit')
            .eq('id', data.user_id)
            .single();
          if (fetchErr) return errorResponse(fetchErr);

          const currentCredit = Number(currentProfile?.credit ?? 0);
          const delta = Math.round((targetCredit - currentCredit) * 100) / 100;
          if (delta !== 0) {
            const { data: rpcData, error: rpcErr } = await serviceClient.rpc('admin_adjust_credit', {
              p_user_id: data.user_id,
              p_amount: delta,
              p_reason: reason,
            });
            if (rpcErr) return errorResponse(rpcErr);
            const result = rpcData as { success?: boolean; balance?: number; error?: string } | null;
            if (!result || result.success !== true) {
              return NextResponse.json(
                { error: result?.error || '크레딧 조정에 실패했습니다.' },
                { status: 400 }
              );
            }
            newCreditBalance = result.balance;
          } else {
            newCreditBalance = currentCredit;
          }
        }

        const updates: Record<string, unknown> = {};
        if (data.trust_score !== undefined) {
          const score = Number(data.trust_score);
          if (!Number.isFinite(score) || score < 0 || score > 10000) {
            return NextResponse.json({ error: '신용점수 범위가 올바르지 않습니다.' }, { status: 400 });
          }
          updates.trust_score = Math.round(score);
        }

        const nextTier = data.trust_tier ?? data.tier;
        if (nextTier !== undefined) {
          if (!VALID_TIERS.includes(nextTier)) {
            return NextResponse.json({ error: '허용되지 않는 등급입니다.' }, { status: 400 });
          }
          updates.trust_tier = nextTier;
        }

        if (Object.keys(updates).length > 0) {
          updates.updated_at = new Date().toISOString();
          const { error } = await serviceClient
            .from('profiles')
            .update(updates)
            .eq('id', data.user_id);

          if (error) return errorResponse(error);
        }

        return NextResponse.json({ success: true, credit: newCreditBalance });
      }

      case 'verify_user': {
        if (!data.user_id || typeof data.user_id !== 'string') {
          return NextResponse.json({ error: '회원 ID가 필요합니다.' }, { status: 400 });
        }

        const verified = Boolean(data.is_verified ?? data.is_id_verified);
        const rejectedReason =
          !verified && typeof data.rejected_reason === 'string' && data.rejected_reason.trim().length > 0
            ? data.rejected_reason.trim().slice(0, 500)
            : null;

        const updates = verified
          ? {
              is_verified: true,
              verification_status: 'verified',
              rejected_reason: null,
              updated_at: new Date().toISOString(),
            }
          : {
              is_verified: false,
              verification_status: 'rejected',
              rejected_reason: rejectedReason,
              updated_at: new Date().toISOString(),
            };

        const { error } = await serviceClient
          .from('profiles')
          .update(updates)
          .eq('id', data.user_id);

        if (error) return errorResponse(error);

        await createNotification(
          data.user_id,
          verified ? 'ID 본인인증 승인' : 'ID 본인인증 반려',
          verified
            ? '신분증 검증이 완료되어 정식 본인인증 회원으로 전환되었습니다.'
            : rejectedReason
              ? `신분증 검증이 반려되었습니다. 사유: ${rejectedReason}`
              : '보안 검토 정책에 따라 신분증 검증이 반려되었습니다.',
          'system'
        );

        return NextResponse.json({
          success: true,
          is_verified: verified,
          is_id_verified: verified,
          verification_status: updates.verification_status,
        });
      }

      case 'process_deposit': {
        const requestId = data.request_id || data.deposit_id;
        if (!requestId || typeof requestId !== 'string') {
          return NextResponse.json({ error: '충전 요청 ID가 필요합니다.' }, { status: 400 });
        }

        const { data: rpcData, error: rpcErr } = await serviceClient.rpc('admin_process_deposit', {
          p_request_id: requestId,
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

      case 'notify': {
        const title = typeof data.title === 'string' ? data.title.trim().slice(0, 150) : '';
        const message = typeof data.message === 'string' ? data.message.trim().slice(0, 2000) : '';
        const type = typeof data.type === 'string' ? data.type.trim().slice(0, 40) : 'system';
        if (!title || !message) {
          return NextResponse.json({ error: '제목과 내용을 입력해 주세요.' }, { status: 400 });
        }

        if (data.user_id === 'all') {
          const { data: allUsers, error } = await serviceClient.from('profiles').select('id');
          if (error) return errorResponse(error);
          if (allUsers && allUsers.length > 0) {
            const rows = allUsers.map((u: { id: string }) => ({
              user_id: u.id,
              title,
              message,
              type,
            }));
            const { error: insertErr } = await serviceClient.from('notifications').insert(rows);
            if (insertErr) return errorResponse(insertErr);
          }
          return NextResponse.json({ success: true, count: allUsers?.length ?? 0 });
        }

        if (!data.user_id || typeof data.user_id !== 'string') {
          return NextResponse.json({ error: '대상 회원 ID가 필요합니다.' }, { status: 400 });
        }

        const ok = await createNotification(data.user_id, title, message, type);
        if (!ok) return NextResponse.json({ error: '알림 발송에 실패했습니다.' }, { status: 500 });
        return NextResponse.json({ success: true, count: 1 });
      }

      default:
        return NextResponse.json({ error: '지원하지 않는 관리자 작업입니다.' }, { status: 400 });
    }
  } catch (e) {
    return errorResponse(e);
  }
}
