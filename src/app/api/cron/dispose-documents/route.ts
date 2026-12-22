import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { serviceClient } from '@/lib/supabase-service';

const RETENTION_YEARS = 5;
const BATCH_LIMIT = 100;
const TARGET_BUCKETS = ['loan-documents', 'payment-proofs', 'id-verification', 'user-ids'] as const;

function safeEqual(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function verifyCronAuth(req: Request): NextResponse | null {
  const webhookKey = process.env.WEBHOOK_API_KEY;
  const cronSecret = process.env.CRON_SECRET;

  if (!webhookKey && !cronSecret) {
    return NextResponse.json({ error: 'Disposal cron auth not configured' }, { status: 500 });
  }

  const apiKey = req.headers.get('x-api-key');
  if (webhookKey && apiKey && safeEqual(apiKey, webhookKey)) {
    return null;
  }

  const authHeader = req.headers.get('authorization');
  if (cronSecret && authHeader?.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token && safeEqual(token, cronSecret)) {
      return null;
    }
  }

  return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
}

function normalizeObjectPath(bucket: string, rawPath: string | null | undefined): string {
  if (!rawPath || typeof rawPath !== 'string') return '';
  let trimmed = rawPath.trim();
  if (!trimmed) return '';

  const markers = [
    `/storage/v1/object/public/${bucket}/`,
    `/storage/v1/object/sign/${bucket}/`,
    `/storage/v1/object/authenticated/${bucket}/`,
  ];
  for (const marker of markers) {
    const idx = trimmed.indexOf(marker);
    if (idx !== -1) {
      trimmed = trimmed.slice(idx + marker.length).split('?')[0] || '';
      break;
    }
  }

  // 외부 URL 이 그대로 남아 있고 버킷 마커가 없는 경우 삭제 대상 경로로 취급하지 않음
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return '';
  }

  try {
    trimmed = decodeURIComponent(trimmed);
  } catch {
    // 디코딩 실패 시 원본 문자열 사용
  }

  return trimmed.replace(/^\/+/, '');
}

async function insertDisposalLog(entry: {
  bucket_id: string;
  file_path: string;
  source_table: string | null;
  source_id: string | null;
  created_at_original: string | null;
  retention_until: string | null;
  status: string;
  error_message?: string | null;
}) {
  const { error } = await serviceClient.from('document_disposal_logs').insert({
    bucket_id: entry.bucket_id,
    file_path: entry.file_path,
    source_table: entry.source_table,
    source_id: entry.source_id,
    created_at_original: entry.created_at_original,
    retention_until: entry.retention_until,
    status: entry.status,
    error_message: entry.error_message ?? null,
  });

  if (error) {
    console.error('[dispose-documents] 로그 저장 실패:', error.message);
  }
}

/**
 * 거래 내용 증명서 및 증빙 이미지 5년 보관 후 자동 폐기 핸들러.
 * 상환 상태와 무관하게 등록(생성)일 기준 5년이 경과한 항목만 폐기합니다.
 * profile-assets 버킷은 프로필 사진 용도이므로 대상에서 제외합니다.
 */
async function handleDisposal(req: Request) {
  const authError = verifyCronAuth(req);
  if (authError) return authError;

  const nowIso = new Date().toISOString();
  let disposedLoanDocuments = 0;
  let disposedPaymentProofs = 0;
  let disposedOrphanFiles = 0;
  const errors: string[] = [];

  try {
    // 1) loan_documents (상환 여부 무관, retention_until <= now)
    const { data: expiredDocs, error: docsErr } = await serviceClient
      .from('loan_documents')
      .select('id, file_path, created_at, retention_until')
      .is('disposed_at', null)
      .lte('retention_until', nowIso)
      .order('retention_until', { ascending: true })
      .limit(BATCH_LIMIT);

    if (docsErr) {
      errors.push(`loan_documents query failed: ${docsErr.message}`);
    } else if (expiredDocs && expiredDocs.length > 0) {
      for (const doc of expiredDocs) {
        const path = normalizeObjectPath('loan-documents', doc.file_path);
        let removeError: string | null = null;

        if (path) {
          const { error: rmErr } = await serviceClient.storage
            .from('loan-documents')
            .remove([path]);
          if (rmErr) {
            removeError = rmErr.message;
          }
        }

        if (removeError) {
          errors.push(`loan-documents/${path}: ${removeError}`);
          await insertDisposalLog({
            bucket_id: 'loan-documents',
            file_path: path || String(doc.file_path || ''),
            source_table: 'loan_documents',
            source_id: doc.id,
            created_at_original: doc.created_at,
            retention_until: doc.retention_until,
            status: 'error',
            error_message: removeError,
          });
          continue;
        }

        const { error: updErr } = await serviceClient
          .from('loan_documents')
          .update({ disposed_at: nowIso })
          .eq('id', doc.id);

        if (updErr) {
          errors.push(`loan_documents update ${doc.id}: ${updErr.message}`);
        } else {
          disposedLoanDocuments += 1;
        }

        await insertDisposalLog({
          bucket_id: 'loan-documents',
          file_path: path || String(doc.file_path || ''),
          source_table: 'loan_documents',
          source_id: doc.id,
          created_at_original: doc.created_at,
          retention_until: doc.retention_until,
          status: path ? (updErr ? 'partial_error' : 'disposed') : 'skipped_no_path',
          error_message: updErr?.message ?? null,
        });
      }
    }

    // 2) payment_proofs (상환 여부 무관, retention_until <= now)
    const { data: expiredProofs, error: proofsErr } = await serviceClient
      .from('payment_proofs')
      .select('id, screenshot_url, created_at, submitted_at, retention_until')
      .is('disposed_at', null)
      .lte('retention_until', nowIso)
      .order('retention_until', { ascending: true })
      .limit(BATCH_LIMIT);

    if (proofsErr) {
      errors.push(`payment_proofs query failed: ${proofsErr.message}`);
    } else if (expiredProofs && expiredProofs.length > 0) {
      for (const proof of expiredProofs) {
        const path = normalizeObjectPath('payment-proofs', proof.screenshot_url);
        let removeError: string | null = null;

        if (path) {
          const { error: rmErr } = await serviceClient.storage
            .from('payment-proofs')
            .remove([path]);
          if (rmErr) {
            removeError = rmErr.message;
          }
        }

        if (removeError) {
          errors.push(`payment-proofs/${path}: ${removeError}`);
          await insertDisposalLog({
            bucket_id: 'payment-proofs',
            file_path: path || String(proof.screenshot_url || ''),
            source_table: 'payment_proofs',
            source_id: proof.id,
            created_at_original: proof.created_at || proof.submitted_at || null,
            retention_until: proof.retention_until,
            status: 'error',
            error_message: removeError,
          });
          continue;
        }

        const { error: updErr } = await serviceClient
          .from('payment_proofs')
          .update({ disposed_at: nowIso })
          .eq('id', proof.id);

        if (updErr) {
          errors.push(`payment_proofs update ${proof.id}: ${updErr.message}`);
        } else {
          disposedPaymentProofs += 1;
        }

        await insertDisposalLog({
          bucket_id: 'payment-proofs',
          file_path: path || String(proof.screenshot_url || ''),
          source_table: 'payment_proofs',
          source_id: proof.id,
          created_at_original: proof.created_at || proof.submitted_at || null,
          retention_until: proof.retention_until,
          status: path ? (updErr ? 'partial_error' : 'disposed') : 'skipped_no_path',
          error_message: updErr?.message ?? null,
        });
      }
    }

    // 3) 고아 및 신분증/셀카 등 5년 경과 스토리지 객체 일괄 폐기 (profile-assets 제외)
    const { data: expiredObjects, error: rpcErr } = await serviceClient.rpc(
      'list_expired_storage_objects',
      {
        p_buckets: [...TARGET_BUCKETS],
        p_retention_years: RETENTION_YEARS,
        p_limit: BATCH_LIMIT,
      }
    );

    if (rpcErr) {
      errors.push(`list_expired_storage_objects rpc failed: ${rpcErr.message}`);
    } else if (Array.isArray(expiredObjects) && expiredObjects.length > 0) {
      const byBucket = new Map<string, { name: string; created_at: string | null }[]>();
      for (const obj of expiredObjects) {
        if (!obj?.bucket_id || !obj?.name) continue;
        const list = byBucket.get(obj.bucket_id) ?? [];
        list.push({ name: obj.name, created_at: obj.created_at ?? null });
        byBucket.set(obj.bucket_id, list);
      }

      for (const [bucketId, items] of byBucket.entries()) {
        const paths = items.map((item) => item.name);
        const { error: rmErr } = await serviceClient.storage
          .from(bucketId)
          .remove(paths);

        if (rmErr) {
          errors.push(`${bucketId} batch remove failed: ${rmErr.message}`);
          for (const item of items) {
            await insertDisposalLog({
              bucket_id: bucketId,
              file_path: item.name,
              source_table: 'storage.objects',
              source_id: null,
              created_at_original: item.created_at,
              retention_until: null,
              status: 'error',
              error_message: rmErr.message,
            });
          }
        } else {
          disposedOrphanFiles += items.length;
          for (const item of items) {
            await insertDisposalLog({
              bucket_id: bucketId,
              file_path: item.name,
              source_table: 'storage.objects',
              source_id: null,
              created_at_original: item.created_at,
              retention_until: null,
              status: 'disposed',
            });
          }
        }
      }
    }

    return NextResponse.json(
      {
        ok: true,
        retentionYears: RETENTION_YEARS,
        targetBuckets: TARGET_BUCKETS,
        checkedAt: nowIso,
        disposedLoanDocuments,
        disposedPaymentProofs,
        disposedOrphanFiles,
        errors,
      },
      { status: 200 }
    );
  } catch (err) {
    console.error('[dispose-documents] 처리 중 오류:', err);
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : 'Internal Server Error',
      },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  return handleDisposal(req);
}

export async function GET(req: Request) {
  return handleDisposal(req);
}
