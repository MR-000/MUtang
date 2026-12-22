import { NextResponse } from 'next/server';
import {
  withAuth,
  isAdminUser,
  isSafeStoragePath,
  errorResponse,
  createNotification,
} from '@/lib/bff-helpers';
import { serviceClient } from '@/lib/supabase-service';

const SIGNED_URL_TTL_SECONDS = 600; // 10분

function extractPaymentProofPath(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const markers = [
    '/storage/v1/object/public/payment-proofs/',
    '/storage/v1/object/sign/payment-proofs/',
    '/storage/v1/object/authenticated/payment-proofs/',
  ];
  for (const marker of markers) {
    const idx = trimmed.indexOf(marker);
    if (idx !== -1) {
      const path = decodeURIComponent(trimmed.slice(idx + marker.length).split('?')[0] || '');
      return isSafeStoragePath(path) ? path : null;
    }
  }
  if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://') && isSafeStoragePath(trimmed)) {
    return trimmed;
  }
  return null;
}

export async function GET(req: Request) {
  const { response, user } = await withAuth(req);
  if (response || !user) return response;

  try {
    const { searchParams } = new URL(req.url);
    const loanId = searchParams.get('loan_id');

    let targetLoanIds: string[] = [];

    if (loanId) {
      const { data: loan, error: loanErr } = await serviceClient
        .from('loans')
        .select('id, lender_id, borrower_id')
        .eq('id', loanId)
        .maybeSingle();

      if (loanErr) return errorResponse(loanErr);
      if (!loan) return NextResponse.json({ error: '대출 계약을 찾을 수 없습니다.' }, { status: 404 });

      const isParticipant = user.id === loan.lender_id || user.id === loan.borrower_id;
      const isAdmin = isParticipant ? false : await isAdminUser(user.id);
      if (!isParticipant && !isAdmin) {
        return NextResponse.json({ error: '상환 증빙을 조회할 권한이 없습니다.' }, { status: 403 });
      }
      targetLoanIds = [loanId];
    } else {
      const { data: myLoans, error: myLoansErr } = await serviceClient
        .from('loans')
        .select('id')
        .or(`lender_id.eq.${user.id},borrower_id.eq.${user.id}`);
      if (myLoansErr) return errorResponse(myLoansErr);
      targetLoanIds = (myLoans || []).map((l: any) => l.id);
      if (targetLoanIds.length === 0) return NextResponse.json([]);
    }

    const { data, error } = await serviceClient
      .from('payment_proofs')
      .select(
        'id, loan_id, submitter_id, screenshot_url, gcash_reference, amount_claimed, status, submitted_at, confirmed_at, auto_confirm_deadline, confirmed_by, payment_method, wallet_address, created_at, deposited_at'
      )
      .in('loan_id', targetLoanIds)
      .order('created_at', { ascending: false });

    if (error) return errorResponse(error);

    const enriched = await Promise.all(
      (data || []).map(async (row: any) => {
        const storagePath = extractPaymentProofPath(row.screenshot_url);
        let signedUrl: string | null = null;
        if (storagePath) {
          const { data: signed } = await serviceClient.storage
            .from('payment-proofs')
            .createSignedUrl(storagePath, SIGNED_URL_TTL_SECONDS);
          signedUrl = signed?.signedUrl ?? null;
        }
        return {
          ...row,
          signed_url: signedUrl,
        };
      })
    );

    return NextResponse.json(enriched);
  } catch (e) {
    return errorResponse(e);
  }
}

export async function POST(req: Request) {
  const { response, user } = await withAuth(req);
  if (response || !user) return response;

  try {
    const body = await req.json();
    const action = body?.action || 'create';

    switch (action) {
      case 'create': {
        const {
          loan_id,
          screenshot_url,
          gcash_reference,
          amount_claimed,
          payment_method,
          wallet_address,
        } = body;

        if (!loan_id || typeof loan_id !== 'string') {
          return NextResponse.json({ error: '대출 ID가 필요합니다.' }, { status: 400 });
        }

        const safeRef = typeof gcash_reference === 'string' ? gcash_reference.trim() : '';
        if (!safeRef) {
          return NextResponse.json(
            { error: '거래 참조번호(GCash Ref No. 또는 TxID)는 필수입니다.' },
            { status: 400 }
          );
        }

        const numericAmount = Number(amount_claimed);
        if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
          return NextResponse.json({ error: '상환 금액은 0보다 커야 합니다.' }, { status: 400 });
        }

        const { data: loan, error: loanErr } = await serviceClient
          .from('loans')
          .select('id, lender_id, borrower_id, status')
          .eq('id', loan_id)
          .maybeSingle();

        if (loanErr) return errorResponse(loanErr);
        if (!loan) return NextResponse.json({ error: '대출 계약을 찾을 수 없습니다.' }, { status: 404 });

        if (user.id !== loan.borrower_id) {
          return NextResponse.json({ error: '채무자 본인만 상환 증빙을 제출할 수 있습니다.' }, { status: 403 });
        }

        if (loan.status !== 'active' && loan.status !== 'overdue' && loan.status !== 'pending') {
          return NextResponse.json(
            { error: '진행 중이거나 연체된 대출에 대해서만 상환 증빙을 제출할 수 있습니다.' },
            { status: 400 }
          );
        }

        const now = new Date();
        // DB 기본 정책과 동일하게 1시간 후 자동 승인 예정
        const autoConfirmDeadline = new Date(now.getTime() + 60 * 60 * 1000).toISOString();

        const { data: proof, error } = await serviceClient
          .from('payment_proofs')
          .insert([
            {
              loan_id,
              submitter_id: user.id,
              screenshot_url: typeof screenshot_url === 'string' ? screenshot_url : '',
              gcash_reference: safeRef,
              amount_claimed: Math.round(numericAmount * 100) / 100,
              deposited_at: now.toISOString(),
              submitted_at: now.toISOString(),
              status: 'submitted',
              auto_confirm_deadline: autoConfirmDeadline,
              payment_method: typeof payment_method === 'string' ? payment_method : 'gcash',
              wallet_address: typeof wallet_address === 'string' ? wallet_address.trim() || null : null,
            },
          ])
          .select('id, loan_id, status, gcash_reference, amount_claimed, auto_confirm_deadline, created_at')
          .single();

        if (error) {
          if (error.code === '23505') {
            return NextResponse.json(
              { error: '이미 등록된 참조번호(Ref No. / TxID)입니다. 정확한 고유 번호를 입력해 주세요.' },
              { status: 400 }
            );
          }
          return errorResponse(error);
        }

        if (loan.lender_id) {
          await createNotification(
            loan.lender_id,
            '상환 증빙 제출 알림',
            `채무자가 ₱${numericAmount.toLocaleString()} 상환 증빙을 제출했습니다. (참조번호: ${safeRef}) 확인 후 승인 또는 반려해 주세요.`,
            'payment'
          );
        }

        return NextResponse.json(proof);
      }

      case 'confirm': {
        const proofId = body?.proof_id || body?.id;
        if (!proofId || typeof proofId !== 'string') {
          return NextResponse.json({ error: '증빙 ID가 필요합니다.' }, { status: 400 });
        }

        const { data: proof, error: fetchErr } = await serviceClient
          .from('payment_proofs')
          .select('id, loan_id, submitter_id, status, amount_claimed, payment_method, gcash_reference')
          .eq('id', proofId)
          .maybeSingle();

        if (fetchErr) return errorResponse(fetchErr);
        if (!proof || !proof.loan_id) {
          return NextResponse.json({ error: '대출 상환 증빙을 찾을 수 없습니다.' }, { status: 404 });
        }

        const { data: loan, error: loanErr } = await serviceClient
          .from('loans')
          .select('id, lender_id, borrower_id, status')
          .eq('id', proof.loan_id)
          .maybeSingle();

        if (loanErr) return errorResponse(loanErr);
        if (!loan || user.id !== loan.lender_id) {
          return NextResponse.json({ error: '채권자만 상환 증빙을 승인할 수 있습니다.' }, { status: 403 });
        }
        if (proof.status !== 'submitted') {
          return NextResponse.json({ error: '이미 처리된 상환 증빙입니다.' }, { status: 400 });
        }

        const nowIso = new Date().toISOString();
        const { data: updatedProof, error: updateProofErr } = await serviceClient
          .from('payment_proofs')
          .update({
            status: 'confirmed',
            confirmed_at: nowIso,
            confirmed_by: user.id,
          })
          .eq('id', proofId)
          .eq('status', 'submitted')
          .select('id')
          .maybeSingle();

        if (updateProofErr) return errorResponse(updateProofErr);
        if (!updatedProof) {
          return NextResponse.json({ error: '이미 처리된 상환 증빙입니다.' }, { status: 409 });
        }

        const { error: loanUpdateErr } = await serviceClient
          .from('loans')
          .update({
            status: 'paid',
            paid_at: nowIso,
            payment_method: proof.payment_method || null,
            payment_reference: proof.gcash_reference || null,
          })
          .eq('id', loan.id);

        if (loanUpdateErr) return errorResponse(loanUpdateErr);

        const targetBorrower = loan.borrower_id || proof.submitter_id;
        if (targetBorrower) {
          await createNotification(
            targetBorrower,
            '상환 확인 및 완납 처리 완료',
            `제출하신 ₱${Number(proof.amount_claimed).toLocaleString()} 상환 증빙이 승인되어 대출이 완납(paid) 처리되었습니다.`,
            'payment'
          );
        }

        return NextResponse.json({ success: true, status: 'confirmed', loan_status: 'paid' });
      }

      case 'reject': {
        const proofId = body?.proof_id || body?.id;
        const reason = typeof body?.reason === 'string' ? body.reason.trim().slice(0, 300) : '';
        if (!proofId || typeof proofId !== 'string') {
          return NextResponse.json({ error: '증빙 ID가 필요합니다.' }, { status: 400 });
        }

        const { data: proof, error: fetchErr } = await serviceClient
          .from('payment_proofs')
          .select('id, loan_id, submitter_id, status, amount_claimed')
          .eq('id', proofId)
          .maybeSingle();

        if (fetchErr) return errorResponse(fetchErr);
        if (!proof || !proof.loan_id) {
          return NextResponse.json({ error: '대출 상환 증빙을 찾을 수 없습니다.' }, { status: 404 });
        }

        const { data: loan, error: loanErr } = await serviceClient
          .from('loans')
          .select('id, lender_id, borrower_id')
          .eq('id', proof.loan_id)
          .maybeSingle();

        if (loanErr) return errorResponse(loanErr);
        if (!loan || user.id !== loan.lender_id) {
          return NextResponse.json({ error: '채권자만 상환 증빙을 반려할 수 있습니다.' }, { status: 403 });
        }
        if (proof.status !== 'submitted') {
          return NextResponse.json({ error: '이미 처리된 상환 증빙입니다.' }, { status: 400 });
        }

        const { error: updateErr } = await serviceClient
          .from('payment_proofs')
          .update({
            status: 'rejected',
            confirmed_at: new Date().toISOString(),
            confirmed_by: user.id,
          })
          .eq('id', proofId)
          .eq('status', 'submitted');

        if (updateErr) return errorResponse(updateErr);

        const targetBorrower = loan.borrower_id || proof.submitter_id;
        if (targetBorrower) {
          await createNotification(
            targetBorrower,
            '상환 증빙 반려 안내',
            `제출하신 ₱${Number(proof.amount_claimed).toLocaleString()} 상환 증빙이 반려되었습니다.${reason ? ` 사유: ${reason}` : ' 내역을 확인 후 다시 제출해 주세요.'}`,
            'payment'
          );
        }

        return NextResponse.json({ success: true, status: 'rejected' });
      }

      default:
        return NextResponse.json({ error: '지원하지 않는 상환 증빙 작업입니다.' }, { status: 400 });
    }
  } catch (e) {
    return errorResponse(e);
  }
}
