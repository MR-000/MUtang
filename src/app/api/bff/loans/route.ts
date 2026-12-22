import { NextResponse } from 'next/server';
import {
  withAuth,
  requireAdmin,
  errorResponse,
  createNotification,
  getPartyProfiles,
  isInsufficientCreditMessage,
} from '@/lib/bff-helpers';
import { serviceClient } from '@/lib/supabase-service';
import {
  computeContract,
  validateContractInput,
  sanitizeRequiredDocuments,
  CONTRACT_ERROR_MESSAGES,
  DOC_DEFINITIONS,
  type DocType,
} from '@/lib/loan-contract';

const LOAN_SELECT = [
  'id',
  'lender_id',
  'borrower_id',
  'amount',
  'repay_amount',
  'status',
  'description',
  'due_date',
  'created_at',
  'signature_data',
  'verification_evidence',
  'paid_at',
  'payment_method',
  'payment_reference',
  'principal_amount',
  'processing_fee',
  'net_proceeds',
  'interest_rate',
  'total_interest',
  'term_days',
  'installment_count',
  'installment_amount',
  'repayment_schedule',
  'penalty_interest_rate',
  'late_fee',
  'prepayment_terms',
  'default_terms',
  'collection_terms',
  'required_documents',
  'fee_credit',
  'fee_refunded',
  'terms_accepted_at',
].join(', ');

function parseJsonObject(input: unknown): Record<string, any> {
  if (!input) return {};
  if (typeof input === 'object' && !Array.isArray(input)) {
    return { ...(input as Record<string, any>) };
  }
  if (typeof input === 'string') {
    try {
      const parsed = JSON.parse(input);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return { ...parsed };
      }
    } catch {
      return {};
    }
  }
  return {};
}

function isSystemGeneratedDoc(docType: DocType): boolean {
  return DOC_DEFINITIONS.find((d) => d.type === docType)?.systemGenerated === true;
}

function extractCallerSignature(rawInput: unknown, callerSlot: 'lender' | 'borrower'): string | null {
  if (!rawInput) return null;
  if (typeof rawInput === 'object' && !Array.isArray(rawInput)) {
    const val = (rawInput as Record<string, unknown>)[callerSlot];
    return typeof val === 'string' && val.trim().length > 0 ? val : null;
  }
  if (typeof rawInput === 'string') {
    try {
      const parsed = JSON.parse(rawInput);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const val = (parsed as Record<string, unknown>)[callerSlot];
        return typeof val === 'string' && val.trim().length > 0 ? val : null;
      }
    } catch {
      // JSON 이 아닌 단일 서명 문자열(dataURL 등)인 경우 본인 슬롯에 귀속
      return rawInput.trim().length > 0 ? rawInput : null;
    }
  }
  return null;
}

function deriveTermDays(dueDate: unknown): number {
  if (typeof dueDate !== 'string' || !dueDate.trim()) return 30;
  const parsed = new Date(dueDate);
  if (Number.isNaN(parsed.getTime())) return 30;
  const diffDays = Math.ceil((parsed.getTime() - Date.now()) / 86_400_000);
  return Math.max(1, Math.min(3650, diffDays));
}

export async function GET(req: Request) {
  const { response, user } = await withAuth(req);
  if (response || !user) return response;

  try {
    const { searchParams } = new URL(req.url);
    const adminView = searchParams.get('admin') === 'true';

    if (adminView) {
      const forbidden = await requireAdmin(user.id);
      if (forbidden) return forbidden;

      const { data, error } = await serviceClient
        .from('loans')
        .select(LOAN_SELECT)
        .order('created_at', { ascending: false });

      if (error) return errorResponse(error);
      const loans = (data || []) as any[];
      const profileMap = await getPartyProfiles(
        loans.flatMap((l) => [l.lender_id, l.borrower_id]),
        true
      );

      return NextResponse.json(
        loans.map((l) => ({
          ...l,
          lender: profileMap.get(l.lender_id) || null,
          borrower: profileMap.get(l.borrower_id) || null,
        }))
      );
    }

    // 일반 사용자: 본인이 참여한 대출만 조회
    const { data, error } = await serviceClient
      .from('loans')
      .select(LOAN_SELECT)
      .or(`lender_id.eq.${user.id},borrower_id.eq.${user.id}`)
      .order('created_at', { ascending: false });

    if (error) return errorResponse(error);
    const loans = (data || []) as any[];
    if (loans.length === 0) return NextResponse.json([]);

    const loanIds = loans.map((l) => l.id);
    const [profileMap, proofsRes, docsRes] = await Promise.all([
      getPartyProfiles(
        loans.flatMap((l) => [l.lender_id, l.borrower_id]),
        true
      ),
      serviceClient
        .from('payment_proofs')
        .select(
          'id, loan_id, submitter_id, screenshot_url, gcash_reference, amount_claimed, status, submitted_at, confirmed_at, auto_confirm_deadline, payment_method, wallet_address, created_at, deposited_at'
        )
        .in('loan_id', loanIds)
        .order('created_at', { ascending: false }),
      serviceClient
        .from('loan_documents')
        .select('id, loan_id, doc_type, status, created_at')
        .in('loan_id', loanIds)
        .order('created_at', { ascending: false }),
    ]);

    const proofsByLoan = new Map<string, any[]>();
    for (const p of (proofsRes.data || []) as any[]) {
      const list = proofsByLoan.get(p.loan_id) || [];
      list.push(p);
      proofsByLoan.set(p.loan_id, list);
    }

    const docsByLoan = new Map<string, any[]>();
    for (const d of (docsRes.data || []) as any[]) {
      const list = docsByLoan.get(d.loan_id) || [];
      list.push(d);
      docsByLoan.set(d.loan_id, list);
    }

    const enriched = loans.map((l) => {
      const required = sanitizeRequiredDocuments(l.required_documents);
      const uploadableRequired = required.filter((docType) => !isSystemGeneratedDoc(docType));
      const docs = docsByLoan.get(l.id) || [];

      const latestStatusByType = new Map<string, string>();
      for (const doc of docs) {
        if (!latestStatusByType.has(doc.doc_type)) {
          latestStatusByType.set(doc.doc_type, doc.status);
        }
      }

      let acceptedCount = 0;
      let submittedCount = 0;
      let rejectedCount = 0;
      const missing: DocType[] = [];

      for (const docType of uploadableRequired) {
        const st = latestStatusByType.get(docType);
        if (st === 'accepted') acceptedCount += 1;
        else {
          missing.push(docType);
          if (st === 'submitted') submittedCount += 1;
          else if (st === 'rejected') rejectedCount += 1;
        }
      }

      return {
        ...l,
        lender: profileMap.get(l.lender_id) || null,
        borrower: profileMap.get(l.borrower_id) || null,
        payment_proofs: proofsByLoan.get(l.id) || [],
        loan_documents_summary: {
          required_count: uploadableRequired.length,
          total_uploaded: docs.length,
          accepted_count: acceptedCount,
          submitted_count: submittedCount,
          rejected_count: rejectedCount,
          missing,
          all_accepted: missing.length === 0,
        },
        loan_documents_count: docs.length,
      };
    });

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
    const { action, ...data } = body || {};

    switch (action) {
      case 'create': {
        const lenderId = data.lender_id;
        const borrowerId = data.borrower_id;

        if (!lenderId || !borrowerId || typeof lenderId !== 'string' || typeof borrowerId !== 'string') {
          return NextResponse.json({ error: '채권자와 채무자 정보가 모두 필요합니다.' }, { status: 400 });
        }
        if (lenderId === borrowerId) {
          return NextResponse.json({ error: '채권자와 채무자는 서로 다른 회원이어야 합니다.' }, { status: 400 });
        }
        if (user.id !== lenderId && user.id !== borrowerId) {
          return NextResponse.json({ error: '대출 당사자만 계약을 생성할 수 있습니다.' }, { status: 403 });
        }

        const existingEvidence = parseJsonObject(data.verification_evidence);
        const principal = Number(data.principal ?? data.amount);
        const annualRate = Number(
          data.annual_rate ??
            data.interest_rate ??
            (existingEvidence.interest_rate !== undefined ? existingEvidence.interest_rate : 0)
        );
        const termDays =
          data.term_days !== undefined && data.term_days !== null
            ? Number(data.term_days)
            : deriveTermDays(data.due_date);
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

        const contractInput = {
          principal,
          annualRate,
          termDays,
          installmentCount,
          processingFee,
          penaltyRate,
          lateFee,
        };

        const validationError = validateContractInput(contractInput);
        if (validationError) {
          const msg = CONTRACT_ERROR_MESSAGES[validationError] || {
            ko: '대출 계약 조건이 올바르지 않습니다.',
            en: 'Invalid loan contract parameters.',
          };
          return NextResponse.json({ error: msg.ko, error_en: msg.en, code: validationError }, { status: 400 });
        }

        const computed = computeContract(contractInput);
        const requiredDocs = sanitizeRequiredDocuments(data.required_documents);

        const isCallerLender = user.id === lenderId;
        const callerSlot: 'lender' | 'borrower' = isCallerLender ? 'lender' : 'borrower';

        // 개시자 본인 서명 슬롯만 기록 (상대방 서명 위조 방지)
        const sigObj: Record<string, string | null> = { lender: null, borrower: null };
        sigObj[callerSlot] = extractCallerSignature(data.signature_data, callerSlot);

        const photosObj = parseJsonObject(existingEvidence.photos);
        const safeEvidence: Record<string, any> = {
          ...existingEvidence,
          interest_rate: computed.interestRate,
          photos: {
            lender: isCallerLender ? photosObj.lender ?? null : null,
            borrower: !isCallerLender ? photosObj.borrower ?? null : null,
          },
        };

        const { data: loan, error } = await serviceClient
          .from('loans')
          .insert([
            {
              lender_id: lenderId,
              borrower_id: borrowerId,
              amount: computed.principalAmount,
              repay_amount: computed.totalRepayment,
              principal_amount: computed.principalAmount,
              processing_fee: computed.processingFee,
              net_proceeds: computed.netProceeds,
              interest_rate: computed.interestRate,
              total_interest: computed.totalInterest,
              term_days: computed.termDays,
              installment_count: computed.installmentCount,
              installment_amount: computed.installmentAmount,
              repayment_schedule: computed.schedule,
              penalty_interest_rate: computed.penaltyInterestRate,
              late_fee: computed.lateFee,
              prepayment_terms:
                typeof data.prepayment_terms === 'string' ? data.prepayment_terms.trim().slice(0, 1000) : null,
              default_terms:
                typeof data.default_terms === 'string' ? data.default_terms.trim().slice(0, 1000) : null,
              collection_terms:
                typeof data.collection_terms === 'string' ? data.collection_terms.trim().slice(0, 1000) : null,
              required_documents: requiredDocs,
              description: typeof data.description === 'string' ? data.description.trim().slice(0, 1000) : null,
              due_date: computed.dueDate,
              status: 'pending_signature',
              signature_data: JSON.stringify(sigObj),
              verification_evidence: safeEvidence,
            },
          ])
          .select(LOAN_SELECT)
          .single();

        if (error) {
          // DB 수수료 트리거의 잔액 부족 예외는 402 와 함께 사용자에게 그대로 전달
          if (error.message && isInsufficientCreditMessage(error.message)) {
            return NextResponse.json({ error: error.message }, { status: 402 });
          }
          return errorResponse(error);
        }

        // 매칭 공고와 연결된 경우 해당 공고를 completed 로 전환
        if (data.matching_request_id && typeof data.matching_request_id === 'string') {
          const { data: reqRow } = await serviceClient
            .from('matching_requests')
            .select('id, lender_id, borrower_id, status')
            .eq('id', data.matching_request_id)
            .maybeSingle();

          if (
            reqRow &&
            reqRow.status === 'pending' &&
            (reqRow.lender_id === lenderId ||
              reqRow.lender_id === borrowerId ||
              reqRow.borrower_id === lenderId ||
              reqRow.borrower_id === borrowerId)
          ) {
            await serviceClient
              .from('matching_requests')
              .update({ status: 'completed' })
              .eq('id', data.matching_request_id);
          }
        }

        const counterpartyId = isCallerLender ? borrowerId : lenderId;
        await createNotification(
          counterpartyId,
          '새 대출 계약 서명 요청',
          `₱${computed.principalAmount.toLocaleString()} 규모의 대출 계약서가 도착했습니다. 내용을 확인하고 서명해 주세요.`,
          'loan'
        );

        return NextResponse.json(loan);
      }

      case 'update_status': {
        const loanId = data.loan_id;
        const targetStatus = data.status;
        if (!loanId || typeof loanId !== 'string' || !targetStatus || typeof targetStatus !== 'string') {
          return NextResponse.json({ error: '대출 ID와 변경할 상태가 필요합니다.' }, { status: 400 });
        }

        if (targetStatus === 'paid') {
          return NextResponse.json(
            { error: '상환 완료(paid) 상태는 상환 증빙 승인 시에만 자동 전환됩니다.' },
            { status: 400 }
          );
        }

        const { data: loan, error: fetchErr } = await serviceClient
          .from('loans')
          .select(
            'id, lender_id, borrower_id, status, signature_data, verification_evidence, required_documents, amount, terms_accepted_at'
          )
          .eq('id', loanId)
          .maybeSingle();

        if (fetchErr) return errorResponse(fetchErr);
        if (!loan) return NextResponse.json({ error: '대출 계약을 찾을 수 없습니다.' }, { status: 404 });

        const isLender = user.id === loan.lender_id;
        const isBorrower = user.id === loan.borrower_id;
        if (!isLender && !isBorrower) {
          return NextResponse.json({ error: '해당 대출의 당사자만 상태를 변경할 수 있습니다.' }, { status: 403 });
        }

        const currentStatus = loan.status;
        const callerSlot: 'lender' | 'borrower' = isLender ? 'lender' : 'borrower';
        const counterpartyId = isLender ? loan.borrower_id : loan.lender_id;

        const existingSigs = parseJsonObject(loan.signature_data);
        const mergedSigs: Record<string, any> = {
          lender: existingSigs.lender ?? null,
          borrower: existingSigs.borrower ?? null,
        };

        const incomingSig = extractCallerSignature(data.signature_data, callerSlot);
        if (incomingSig) {
          mergedSigs[callerSlot] = incomingSig;
        }

        const existingEvidence = parseJsonObject(loan.verification_evidence);
        const incomingEvidence = parseJsonObject(data.verification_evidence);
        const existingPhotos = parseJsonObject(existingEvidence.photos);
        const incomingPhotos = parseJsonObject(incomingEvidence.photos);

        const mergedEvidence: Record<string, any> = {
          ...existingEvidence,
          photos: {
            lender: isLender ? incomingPhotos.lender ?? existingPhotos.lender ?? null : existingPhotos.lender ?? null,
            borrower: isBorrower
              ? incomingPhotos.borrower ?? existingPhotos.borrower ?? null
              : existingPhotos.borrower ?? null,
          },
        };

        const updates: Record<string, any> = {};

        if (targetStatus === 'waiting_transfer') {
          if (currentStatus !== 'pending_signature') {
            return NextResponse.json(
              { error: '서명 대기(pending_signature) 상태에서만 서명을 완료할 수 있습니다.' },
              { status: 400 }
            );
          }
          if (existingSigs[callerSlot]) {
            return NextResponse.json(
              { error: '이미 서명한 당사자입니다. 상대방의 서명을 기다려 주세요.' },
              { status: 400 }
            );
          }
          if (!mergedSigs[callerSlot]) {
            return NextResponse.json({ error: '전자 서명 데이터가 필요합니다.' }, { status: 400 });
          }

          mergedEvidence.counterparty_signed_at = new Date().toISOString();
          updates.status = 'waiting_transfer';
          updates.signature_data = JSON.stringify(mergedSigs);
          updates.verification_evidence = mergedEvidence;
          if (!loan.terms_accepted_at) {
            updates.terms_accepted_at = new Date().toISOString();
          }
        } else if (targetStatus === 'waiting_receipt') {
          if (currentStatus !== 'waiting_transfer') {
            return NextResponse.json(
              { error: '송금 대기(waiting_transfer) 상태에서만 송금 완료 처리를 할 수 있습니다.' },
              { status: 400 }
            );
          }
          if (!isLender) {
            return NextResponse.json({ error: '채권자만 송금 완료를 확인할 수 있습니다.' }, { status: 403 });
          }

          // 시스템 자동 생성 4종을 제외한 요구 서류가 모두 승인(accepted)되었는지 검증
          const requiredDocs = sanitizeRequiredDocuments(loan.required_documents).filter(
            (docType) => !isSystemGeneratedDoc(docType)
          );

          if (requiredDocs.length > 0) {
            const { data: uploadedDocs, error: docErr } = await serviceClient
              .from('loan_documents')
              .select('doc_type, status, created_at')
              .eq('loan_id', loanId)
              .order('created_at', { ascending: false });

            if (docErr) return errorResponse(docErr);

            const latestStatus = new Map<string, string>();
            for (const row of uploadedDocs || []) {
              if (!latestStatus.has(row.doc_type)) {
                latestStatus.set(row.doc_type, row.status);
              }
            }

            const unapproved = requiredDocs.filter((docType) => latestStatus.get(docType) !== 'accepted');
            if (unapproved.length > 0) {
              return NextResponse.json(
                {
                  error: '모든 요구 서류가 승인된 후에만 송금 완료 처리를 할 수 있습니다.',
                  missing_documents: unapproved,
                },
                { status: 400 }
              );
            }
          }

          mergedEvidence.transferred_at = new Date().toISOString();
          updates.status = 'waiting_receipt';
          updates.verification_evidence = mergedEvidence;
        } else if (targetStatus === 'active') {
          if (currentStatus !== 'waiting_receipt') {
            return NextResponse.json(
              { error: '수령 대기(waiting_receipt) 상태에서만 수령 확인을 할 수 있습니다.' },
              { status: 400 }
            );
          }
          if (!isBorrower) {
            return NextResponse.json({ error: '채무자만 대출금 수령을 확인할 수 있습니다.' }, { status: 403 });
          }

          mergedEvidence.received_at = new Date().toISOString();
          updates.status = 'active';
          updates.verification_evidence = mergedEvidence;
          if (!loan.terms_accepted_at) {
            updates.terms_accepted_at = new Date().toISOString();
          }
        } else if (targetStatus === 'canceled') {
          if (currentStatus !== 'pending_signature' && currentStatus !== 'waiting_transfer') {
            return NextResponse.json(
              { error: '송금 시작 이후에는 계약을 취소할 수 없습니다.' },
              { status: 400 }
            );
          }
          mergedEvidence.canceled_at = new Date().toISOString();
          mergedEvidence.canceled_by = user.id;
          updates.status = 'canceled';
          updates.verification_evidence = mergedEvidence;
        } else {
          return NextResponse.json({ error: '허용되지 않는 상태 전환입니다.' }, { status: 400 });
        }

        const { error: updateErr } = await serviceClient.from('loans').update(updates).eq('id', loanId);
        if (updateErr) return errorResponse(updateErr);

        // 상태별 알림 발송
        if (counterpartyId) {
          if (targetStatus === 'waiting_transfer') {
            await createNotification(
              counterpartyId,
              '양측 서명 완료',
              `₱${Number(loan.amount).toLocaleString()} 대출 계약의 양측 서명이 완료되었습니다. 채권자의 송금 단계로 이동합니다.`,
              'loan'
            );
          } else if (targetStatus === 'waiting_receipt') {
            await createNotification(
              counterpartyId,
              '대출금 송금 완료 안내',
              `채권자가 ₱${Number(loan.amount).toLocaleString()} 송금을 완료했습니다. 입금 확인 후 수령 확인 버튼을 눌러 주세요.`,
              'loan'
            );
          } else if (targetStatus === 'active') {
            await createNotification(
              counterpartyId,
              '대출금 수령 확인 완료',
              `채무자가 ₱${Number(loan.amount).toLocaleString()} 수령을 확인하여 계약이 정식 진행(active) 중입니다.`,
              'loan'
            );
          } else if (targetStatus === 'canceled') {
            await createNotification(
              counterpartyId,
              '대출 계약 취소 안내',
              `₱${Number(loan.amount).toLocaleString()} 대출 계약이 취소되었습니다. 차감된 플랫폼 수수료는 자동 환불됩니다.`,
              'loan'
            );
          }
        }

        return NextResponse.json({ success: true, status: targetStatus });
      }

      case 'request_transfer': {
        const loanId = data.loan_id || data.id;
        if (!loanId || typeof loanId !== 'string') {
          return NextResponse.json({ error: '대출 ID가 필요합니다.' }, { status: 400 });
        }

        const { data: loan, error: fetchErr } = await serviceClient
          .from('loans')
          .select('id, lender_id, borrower_id, amount, status')
          .eq('id', loanId)
          .maybeSingle();

        if (fetchErr) return errorResponse(fetchErr);
        if (!loan) return NextResponse.json({ error: '대출 계약을 찾을 수 없습니다.' }, { status: 404 });
        if (user.id !== loan.borrower_id) {
          return NextResponse.json({ error: '채무자 본인만 송금 확인을 요청할 수 있습니다.' }, { status: 403 });
        }
        if (loan.status !== 'waiting_transfer') {
          return NextResponse.json({ error: '송금 대기 상태에서만 요청할 수 있습니다.' }, { status: 400 });
        }

        if (loan.lender_id) {
          await createNotification(
            loan.lender_id,
            '대출금 송금 요청',
            `채무자가 ₱${Number(loan.amount).toLocaleString()} 대출금의 송금 확인을 요청했습니다.`,
            'transfer_request'
          );
        }

        return NextResponse.json({ success: true });
      }

      default:
        return NextResponse.json({ error: '지원하지 않는 대출 작업입니다.' }, { status: 400 });
    }
  } catch (e) {
    return errorResponse(e);
  }
}
