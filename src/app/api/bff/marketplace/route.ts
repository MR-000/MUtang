import { NextResponse } from 'next/server';
import { withAuth, errorResponse, getPartyProfile, getPartyProfiles } from '@/lib/bff-helpers';
import { serviceClient } from '@/lib/supabase-service';
import {
  validateContractInput,
  sanitizeRequiredDocuments,
  CONTRACT_ERROR_MESSAGES,
  MAX_ANNUAL_RATE,
} from '@/lib/loan-contract';

const MARKETPLACE_SELECT = [
  'id',
  'lender_id',
  'borrower_id',
  'amount',
  'interest_rate',
  'status',
  'type',
  'created_at',
  'description',
  'due_date',
  'overdue_policy',
  'term_days',
  'installment_count',
  'processing_fee',
  'penalty_interest_rate',
  'late_fee',
  'prepayment_terms',
  'default_terms',
  'collection_terms',
  'required_documents',
].join(', ');

function deriveTermDaysFromDueDate(dueDate: unknown): number {
  if (typeof dueDate !== 'string' || !dueDate.trim()) return 30;
  const parsed = new Date(dueDate);
  if (Number.isNaN(parsed.getTime())) return 30;
  const diffDays = Math.ceil((parsed.getTime() - Date.now()) / 86_400_000);
  return Math.max(1, Math.min(3650, diffDays));
}

function validateMarketplaceTerms(data: Record<string, any>) {
  const principal = Number(data.amount);
  const annualRate = Number(data.interest_rate ?? 0);
  const termDays =
    data.term_days !== undefined && data.term_days !== null
      ? Number(data.term_days)
      : deriveTermDaysFromDueDate(data.due_date);
  const installmentCount =
    data.installment_count !== undefined && data.installment_count !== null
      ? Number(data.installment_count)
      : 1;
  const processingFee =
    data.processing_fee !== undefined && data.processing_fee !== null ? Number(data.processing_fee) : 0;
  const penaltyRate =
    data.penalty_interest_rate !== undefined && data.penalty_interest_rate !== null
      ? Number(data.penalty_interest_rate)
      : 0;
  const lateFee = data.late_fee !== undefined && data.late_fee !== null ? Number(data.late_fee) : 0;

  if (!Number.isFinite(annualRate) || annualRate < 0 || annualRate > MAX_ANNUAL_RATE) {
    return {
      error: CONTRACT_ERROR_MESSAGES.INTEREST_RATE_EXCEEDS_LIMIT,
      code: 'INTEREST_RATE_EXCEEDS_LIMIT',
    };
  }

  const code = validateContractInput({
    principal,
    annualRate,
    termDays,
    installmentCount,
    processingFee,
    penaltyRate,
    lateFee,
  });

  if (code) {
    return {
      error: CONTRACT_ERROR_MESSAGES[code] || {
        ko: '계약 조건이 올바르지 않습니다.',
        en: 'Invalid contract terms.',
      },
      code,
    };
  }

  return {
    error: null,
    values: {
      amount: Math.round(principal * 100) / 100,
      interest_rate: annualRate,
      term_days: termDays,
      installment_count: installmentCount,
      processing_fee: Math.round(processingFee * 100) / 100,
      penalty_interest_rate: penaltyRate,
      late_fee: Math.round(lateFee * 100) / 100,
      prepayment_terms:
        typeof data.prepayment_terms === 'string' ? data.prepayment_terms.trim().slice(0, 1000) : null,
      default_terms:
        typeof data.default_terms === 'string' ? data.default_terms.trim().slice(0, 1000) : null,
      collection_terms:
        typeof data.collection_terms === 'string' ? data.collection_terms.trim().slice(0, 1000) : null,
      required_documents: sanitizeRequiredDocuments(data.required_documents),
    },
  };
}

export async function GET(req: Request) {
  const { response, user } = await withAuth(req);
  if (response || !user) return response;

  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    const myPosts = searchParams.get('myposts') === 'true';

    if (id) {
      const { data, error } = await serviceClient
        .from('matching_requests')
        .select(MARKETPLACE_SELECT)
        .eq('id', id)
        .maybeSingle();

      if (error) return errorResponse(error);
      if (!data) return NextResponse.json({ error: '공고를 찾을 수 없습니다.' }, { status: 404 });

      const post = data as any;
      const posterId = post.borrower_id || post.lender_id;
      const posterProfile = await getPartyProfile(posterId, false);
      return NextResponse.json({ ...post, poster_profile: posterProfile });
    }

    if (myPosts) {
      const { data, error } = await serviceClient
        .from('matching_requests')
        .select(MARKETPLACE_SELECT)
        .or(`borrower_id.eq.${user.id},lender_id.eq.${user.id}`)
        .order('created_at', { ascending: false });

      if (error) return errorResponse(error);
      const rows = (data || []) as any[];
      const profileMap = await getPartyProfiles(
        rows.map((r) => r.borrower_id || r.lender_id),
        false
      );
      return NextResponse.json(
        rows.map((r) => ({
          ...r,
          poster_profile: profileMap.get(r.borrower_id || r.lender_id) || null,
        }))
      );
    }

    const todayStr = new Date().toISOString().split('T')[0];

    const [borrowerRes, lenderRes] = await Promise.all([
      serviceClient
        .from('matching_requests')
        .select(MARKETPLACE_SELECT)
        .eq('status', 'pending')
        .is('lender_id', null)
        .or(`due_date.gte.${todayStr},due_date.is.null`)
        .order('created_at', { ascending: false }),
      serviceClient
        .from('matching_requests')
        .select(MARKETPLACE_SELECT)
        .eq('status', 'pending')
        .is('borrower_id', null)
        .or(`due_date.gte.${todayStr},due_date.is.null`)
        .order('created_at', { ascending: false }),
    ]);

    if (borrowerRes.error) return errorResponse(borrowerRes.error);
    if (lenderRes.error) return errorResponse(lenderRes.error);

    const bRows = (borrowerRes.data || []) as any[];
    const lRows = (lenderRes.data || []) as any[];

    const profileMap = await getPartyProfiles(
      [...bRows.map((r) => r.borrower_id), ...lRows.map((r) => r.lender_id)],
      false
    );

    return NextResponse.json({
      borrowerPosts: bRows.map((r) => ({ ...r, poster_profile: profileMap.get(r.borrower_id) || null })),
      lenderPosts: lRows.map((r) => ({ ...r, poster_profile: profileMap.get(r.lender_id) || null })),
    });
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

    switch (action) {
      case 'create': {
        const isBorrowerPost = Boolean(data.borrower_id) && !data.lender_id;
        const isLenderPost = Boolean(data.lender_id) && !data.borrower_id;

        if (!isBorrowerPost && !isLenderPost) {
          return NextResponse.json({ error: '공고 등록자 역할(차주 또는 채권자)이 올바르지 않습니다.' }, { status: 400 });
        }

        if ((isBorrowerPost && data.borrower_id !== user.id) || (isLenderPost && data.lender_id !== user.id)) {
          return NextResponse.json({ error: '본인 명의로만 공고를 등록할 수 있습니다.' }, { status: 403 });
        }

        const validated = validateMarketplaceTerms(data);
        if (validated.error || !validated.values) {
          return NextResponse.json(
            {
              error: validated.error?.ko || '계약 조건이 올바르지 않습니다.',
              error_en: validated.error?.en,
              code: validated.code,
            },
            { status: 400 }
          );
        }

        const { data: post, error } = await serviceClient
          .from('matching_requests')
          .insert([
            {
              amount: validated.values.amount,
              interest_rate: validated.values.interest_rate,
              description: typeof data.description === 'string' ? data.description.trim().slice(0, 1000) : null,
              due_date: typeof data.due_date === 'string' && data.due_date ? data.due_date : null,
              overdue_policy:
                typeof data.overdue_policy === 'string' ? data.overdue_policy.trim().slice(0, 500) : null,
              status: 'pending',
              type: typeof data.type === 'string' && data.type ? data.type : 'loan',
              borrower_id: isBorrowerPost ? user.id : null,
              lender_id: isLenderPost ? user.id : null,
              term_days: validated.values.term_days,
              installment_count: validated.values.installment_count,
              processing_fee: validated.values.processing_fee,
              penalty_interest_rate: validated.values.penalty_interest_rate,
              late_fee: validated.values.late_fee,
              prepayment_terms: validated.values.prepayment_terms,
              default_terms: validated.values.default_terms,
              collection_terms: validated.values.collection_terms,
              required_documents: validated.values.required_documents,
            },
          ])
          .select(MARKETPLACE_SELECT)
          .single();

        if (error) return errorResponse(error);
        return NextResponse.json(post);
      }

      case 'update': {
        if (!data.id || typeof data.id !== 'string') {
          return NextResponse.json({ error: '공고 ID가 필요합니다.' }, { status: 400 });
        }

        const { data: existing, error: fetchErr } = await serviceClient
          .from('matching_requests')
          .select('id, borrower_id, lender_id, status')
          .eq('id', data.id)
          .maybeSingle();

        if (fetchErr) return errorResponse(fetchErr);
        if (!existing) return NextResponse.json({ error: '공고를 찾을 수 없습니다.' }, { status: 404 });

        if (existing.borrower_id !== user.id && existing.lender_id !== user.id) {
          return NextResponse.json({ error: '본인 공고만 수정할 수 있습니다.' }, { status: 403 });
        }
        if (existing.status !== 'pending') {
          return NextResponse.json({ error: '진행 중(pending)인 공고만 수정할 수 있습니다.' }, { status: 400 });
        }

        const validated = validateMarketplaceTerms(data);
        if (validated.error || !validated.values) {
          return NextResponse.json(
            {
              error: validated.error?.ko || '계약 조건이 올바르지 않습니다.',
              error_en: validated.error?.en,
              code: validated.code,
            },
            { status: 400 }
          );
        }

        const { error } = await serviceClient
          .from('matching_requests')
          .update({
            amount: validated.values.amount,
            interest_rate: validated.values.interest_rate,
            description: typeof data.description === 'string' ? data.description.trim().slice(0, 1000) : null,
            due_date: typeof data.due_date === 'string' && data.due_date ? data.due_date : null,
            overdue_policy:
              typeof data.overdue_policy === 'string' ? data.overdue_policy.trim().slice(0, 500) : null,
            type: typeof data.type === 'string' && data.type ? data.type : 'loan',
            term_days: validated.values.term_days,
            installment_count: validated.values.installment_count,
            processing_fee: validated.values.processing_fee,
            penalty_interest_rate: validated.values.penalty_interest_rate,
            late_fee: validated.values.late_fee,
            prepayment_terms: validated.values.prepayment_terms,
            default_terms: validated.values.default_terms,
            collection_terms: validated.values.collection_terms,
            required_documents: validated.values.required_documents,
          })
          .eq('id', data.id);

        if (error) return errorResponse(error);
        return NextResponse.json({ success: true });
      }

      case 'complete': {
        if (!data.id || typeof data.id !== 'string') {
          return NextResponse.json({ error: '공고 ID가 필요합니다.' }, { status: 400 });
        }

        const { data: existing, error: fetchErr } = await serviceClient
          .from('matching_requests')
          .select('id, borrower_id, lender_id, status')
          .eq('id', data.id)
          .maybeSingle();

        if (fetchErr) return errorResponse(fetchErr);
        if (!existing) return NextResponse.json({ error: '공고를 찾을 수 없습니다.' }, { status: 404 });

        if (existing.status !== 'pending') {
          return NextResponse.json({ error: '이미 체결되었거나 종료된 공고입니다.' }, { status: 400 });
        }

        // 본인 공고를 본인이 수락(완료)하는 것을 방지하고 상대방 참여자만 허용
        const posterId = existing.borrower_id || existing.lender_id;
        if (posterId === user.id) {
          return NextResponse.json({ error: '본인이 등록한 공고는 직접 체결할 수 없습니다.' }, { status: 403 });
        }

        const { data: updated, error: updateErr } = await serviceClient
          .from('matching_requests')
          .update({ status: 'completed' })
          .eq('id', data.id)
          .eq('status', 'pending')
          .select('id')
          .maybeSingle();

        if (updateErr) return errorResponse(updateErr);
        if (!updated) {
          return NextResponse.json({ error: '이미 다른 사용자가 체결한 공고입니다.' }, { status: 409 });
        }

        return NextResponse.json({ success: true });
      }

      case 'delete': {
        if (!data.id || typeof data.id !== 'string') {
          return NextResponse.json({ error: '공고 ID가 필요합니다.' }, { status: 400 });
        }

        const { data: existing, error: fetchErr } = await serviceClient
          .from('matching_requests')
          .select('id, borrower_id, lender_id, status')
          .eq('id', data.id)
          .maybeSingle();

        if (fetchErr) return errorResponse(fetchErr);
        if (!existing) return NextResponse.json({ error: '공고를 찾을 수 없습니다.' }, { status: 404 });

        if (existing.borrower_id !== user.id && existing.lender_id !== user.id) {
          return NextResponse.json({ error: '본인 공고만 삭제할 수 있습니다.' }, { status: 403 });
        }
        if (existing.status !== 'pending') {
          return NextResponse.json({ error: '이미 체결된 공고는 삭제할 수 없습니다.' }, { status: 400 });
        }

        const { error } = await serviceClient.from('matching_requests').delete().eq('id', data.id);
        if (error) return errorResponse(error);
        return NextResponse.json({ success: true });
      }

      default:
        return NextResponse.json({ error: '지원하지 않는 마켓플레이스 작업입니다.' }, { status: 400 });
    }
  } catch (e) {
    return errorResponse(e);
  }
}
