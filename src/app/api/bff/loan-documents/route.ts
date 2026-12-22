import { NextResponse } from 'next/server';
import {
  withAuth,
  isAdminUser,
  isSafeStoragePath,
  errorResponse,
  createNotification,
} from '@/lib/bff-helpers';
import { serviceClient } from '@/lib/supabase-service';
import {
  DOC_DEFINITIONS,
  isDocType,
  sanitizeRequiredDocuments,
  type DocType,
} from '@/lib/loan-contract';

const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] as const;
const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10MB
const SIGNED_URL_TTL_SECONDS = 600; // 10분

function docDefOf(docType: DocType) {
  return DOC_DEFINITIONS.find((d) => d.type === docType);
}

export async function GET(req: Request) {
  const { response, user } = await withAuth(req);
  if (response || !user) return response;

  try {
    const { searchParams } = new URL(req.url);
    const loanId = searchParams.get('loan_id');

    if (!loanId) {
      return NextResponse.json({ error: 'loan_id 파라미터가 필요합니다.' }, { status: 400 });
    }

    const { data: loan, error: loanErr } = await serviceClient
      .from('loans')
      .select('id, lender_id, borrower_id, required_documents')
      .eq('id', loanId)
      .maybeSingle();

    if (loanErr) return errorResponse(loanErr);
    if (!loan) return NextResponse.json({ error: '대출 계약을 찾을 수 없습니다.' }, { status: 404 });

    const isParticipant = user.id === loan.lender_id || user.id === loan.borrower_id;
    const isAdmin = isParticipant ? false : await isAdminUser(user.id);
    if (!isParticipant && !isAdmin) {
      return NextResponse.json({ error: '해당 대출의 서류를 열람할 권한이 없습니다.' }, { status: 403 });
    }

    const required = sanitizeRequiredDocuments(loan.required_documents);

    const { data: docs, error: docsErr } = await serviceClient
      .from('loan_documents')
      .select('id, doc_type, status, file_path, file_name, mime_type, file_size, review_note, reviewed_by, reviewed_at, created_at')
      .eq('loan_id', loanId)
      .order('created_at', { ascending: false });

    if (docsErr) return errorResponse(docsErr);

    const documents = await Promise.all(
      (docs || []).map(async (doc: any) => {
        let signedUrl: string | null = null;
        if (doc.file_path && isSafeStoragePath(doc.file_path)) {
          const { data: signed } = await serviceClient.storage
            .from('loan-documents')
            .createSignedUrl(doc.file_path, SIGNED_URL_TTL_SECONDS);
          signedUrl = signed?.signedUrl ?? null;
        }
        return {
          id: doc.id,
          doc_type: doc.doc_type,
          status: doc.status,
          file_name: doc.file_name,
          mime_type: doc.mime_type,
          file_size: doc.file_size,
          review_note: doc.review_note,
          reviewed_at: doc.reviewed_at,
          signed_url: signedUrl,
          created_at: doc.created_at,
        };
      })
    );

    const latestByType = new Map<string, string>();
    for (const d of documents) {
      if (!latestByType.has(d.doc_type)) {
        latestByType.set(d.doc_type, d.status);
      }
    }

    const missing: DocType[] = required.filter((docType) => {
      if (docDefOf(docType)?.systemGenerated) return false;
      return latestByType.get(docType) !== 'accepted';
    });

    return NextResponse.json({
      required,
      documents,
      missing,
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
      case 'register': {
        const { loan_id, doc_type, file_path, file_name, mime_type, file_size } = data;

        if (!loan_id || typeof loan_id !== 'string') {
          return NextResponse.json({ error: 'loan_id 가 필요합니다.' }, { status: 400 });
        }
        if (!isDocType(doc_type)) {
          return NextResponse.json({ error: '유효하지 않은 서류 종류입니다.' }, { status: 400 });
        }
        if (!mime_type || !(ALLOWED_MIME_TYPES as readonly string[]).includes(mime_type)) {
          return NextResponse.json({ error: 'JPG, PNG, WEBP, PDF 파일만 등록할 수 있습니다.' }, { status: 400 });
        }

        const numericSize = Number(file_size);
        if (!Number.isFinite(numericSize) || numericSize <= 0 || numericSize > MAX_FILE_SIZE_BYTES) {
          return NextResponse.json({ error: '파일 크기는 10MB 이하여야 합니다.' }, { status: 400 });
        }

        const expectedPrefix = `${loan_id}/${user.id}/`;
        if (
          !isSafeStoragePath(file_path) ||
          !file_path.startsWith(expectedPrefix) ||
          file_path.length <= expectedPrefix.length
        ) {
          return NextResponse.json({ error: '허용되지 않는 파일 경로입니다.' }, { status: 400 });
        }

        const { data: loan, error: loanErr } = await serviceClient
          .from('loans')
          .select('id, lender_id, borrower_id, required_documents')
          .eq('id', loan_id)
          .maybeSingle();

        if (loanErr) return errorResponse(loanErr);
        if (!loan) return NextResponse.json({ error: '대출 계약을 찾을 수 없습니다.' }, { status: 404 });

        if (user.id !== loan.borrower_id) {
          return NextResponse.json({ error: '채무자만 요구 서류를 등록할 수 있습니다.' }, { status: 403 });
        }

        const required = sanitizeRequiredDocuments(loan.required_documents);
        if (!required.includes(doc_type)) {
          return NextResponse.json({ error: '해당 계약에서 요구되지 않은 서류 종류입니다.' }, { status: 400 });
        }

        // 이미 승인된 서류는 재업로드 차단
        const { data: existingRows } = await serviceClient
          .from('loan_documents')
          .select('id, status')
          .eq('loan_id', loan_id)
          .eq('doc_type', doc_type)
          .order('created_at', { ascending: false })
          .limit(1);

        if (existingRows && existingRows[0]?.status === 'accepted') {
          return NextResponse.json({ error: '이미 승인된 서류는 재업로드할 수 없습니다.' }, { status: 400 });
        }

        // 스토리지에 실제 파일이 존재하는지 확인
        const folder = `${loan_id}/${user.id}`;
        const objectName = file_path.slice(expectedPrefix.length);
        if (objectName.includes('/')) {
          return NextResponse.json({ error: '파일 경로 형식이 올바르지 않습니다.' }, { status: 400 });
        }

        const { data: listed, error: listErr } = await serviceClient.storage
          .from('loan-documents')
          .list(folder, { search: objectName });

        if (listErr) return errorResponse(listErr);
        const foundObj = (listed || []).find((item) => item.name === objectName);
        if (!foundObj) {
          return NextResponse.json({ error: '업로드된 파일을 스토리지에서 찾을 수 없습니다.' }, { status: 400 });
        }

        const safeFileName =
          typeof file_name === 'string' && file_name.trim().length > 0
            ? file_name.trim().slice(0, 200)
            : objectName;

        const { data: inserted, error: insertErr } = await serviceClient
          .from('loan_documents')
          .insert([
            {
              loan_id,
              uploader_id: user.id,
              doc_type,
              file_path,
              file_name: safeFileName,
              mime_type,
              file_size: Math.round(numericSize),
              status: 'submitted',
            },
          ])
          .select('id, loan_id, doc_type, status, file_name, mime_type, file_size, created_at')
          .single();

        if (insertErr) return errorResponse(insertErr);

        const def = docDefOf(doc_type);
        if (loan.lender_id) {
          await createNotification(
            loan.lender_id,
            '대출 요구 서류 제출 알림',
            `채무자가 "${def?.ko || doc_type}" 서류를 제출했습니다. 검토 후 승인 또는 반려해 주세요.`,
            'loan'
          );
        }

        return NextResponse.json(inserted);
      }

      case 'review': {
        const { document_id, status, review_note } = data;
        if (!document_id || typeof document_id !== 'string') {
          return NextResponse.json({ error: 'document_id 가 필요합니다.' }, { status: 400 });
        }
        if (status !== 'accepted' && status !== 'rejected') {
          return NextResponse.json({ error: '검토 상태는 accepted 또는 rejected 여야 합니다.' }, { status: 400 });
        }

        const { data: doc, error: docErr } = await serviceClient
          .from('loan_documents')
          .select('id, loan_id, uploader_id, doc_type')
          .eq('id', document_id)
          .maybeSingle();

        if (docErr) return errorResponse(docErr);
        if (!doc) return NextResponse.json({ error: '서류 항목을 찾을 수 없습니다.' }, { status: 404 });

        const { data: loan, error: loanErr } = await serviceClient
          .from('loans')
          .select('id, lender_id, borrower_id')
          .eq('id', doc.loan_id)
          .maybeSingle();

        if (loanErr) return errorResponse(loanErr);
        if (!loan || user.id !== loan.lender_id) {
          return NextResponse.json({ error: '채권자만 제출 서류를 검토할 수 있습니다.' }, { status: 403 });
        }

        const safeNote =
          typeof review_note === 'string' && review_note.trim().length > 0
            ? review_note.trim().slice(0, 500)
            : null;

        const { data: updated, error: updateErr } = await serviceClient
          .from('loan_documents')
          .update({
            status,
            review_note: safeNote,
            reviewed_by: user.id,
            reviewed_at: new Date().toISOString(),
          })
          .eq('id', document_id)
          .select('id, loan_id, doc_type, status, review_note, reviewed_at')
          .single();

        if (updateErr) return errorResponse(updateErr);

        const def = docDefOf(doc.doc_type as DocType);
        const targetBorrower = loan.borrower_id || doc.uploader_id;
        if (targetBorrower) {
          await createNotification(
            targetBorrower,
            status === 'accepted' ? '대출 서류 승인 완료' : '대출 서류 반려 안내',
            status === 'accepted'
              ? `제출하신 "${def?.ko || doc.doc_type}" 서류가 승인되었습니다.`
              : `제출하신 "${def?.ko || doc.doc_type}" 서류가 반려되었습니다.${safeNote ? ` 사유: ${safeNote}` : ''}`,
            'loan'
          );
        }

        return NextResponse.json(updated);
      }

      default:
        return NextResponse.json({ error: '지원하지 않는 서류 작업입니다.' }, { status: 400 });
    }
  } catch (e) {
    return errorResponse(e);
  }
}
