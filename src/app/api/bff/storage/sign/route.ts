import { NextResponse } from 'next/server';
import { withAuth, isAdminUser, isSafeStoragePath, errorResponse } from '@/lib/bff-helpers';
import { serviceClient } from '@/lib/supabase-service';

const ALLOWED_BUCKETS = ['payment-proofs', 'id-verification', 'user-ids', 'loan-documents'] as const;
type AllowedBucket = (typeof ALLOWED_BUCKETS)[number];

const SIGNED_URL_TTL_SECONDS = 600; // 10분

function normalizeObjectPath(bucket: string, rawPath: string): string {
  let trimmed = rawPath.trim();
  // 전체 Supabase 스토리지 URL 이 넘어온 경우 버킷 뒤의 상대 경로 추출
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
  return decodeURIComponent(trimmed);
}

export async function POST(req: Request) {
  const { response, user } = await withAuth(req);
  if (response || !user) return response;

  try {
    const body = await req.json();
    const bucket = body?.bucket;
    const rawPath = body?.path;

    if (!bucket || !(ALLOWED_BUCKETS as readonly string[]).includes(bucket)) {
      return NextResponse.json({ error: '허용되지 않는 스토리지 버킷입니다.' }, { status: 400 });
    }
    if (!rawPath || typeof rawPath !== 'string') {
      return NextResponse.json({ error: '파일 경로가 필요합니다.' }, { status: 400 });
    }

    const objectPath = normalizeObjectPath(bucket, rawPath);
    if (!isSafeStoragePath(objectPath)) {
      return NextResponse.json({ error: '올바르지 않은 파일 경로입니다.' }, { status: 400 });
    }

    const isAdmin = await isAdminUser(user.id);
    let authorized = isAdmin;

    if (!authorized) {
      const firstSegment = objectPath.split('/')[0] || '';
      const typedBucket = bucket as AllowedBucket;

      if (typedBucket === 'user-ids') {
        authorized = firstSegment === user.id;
      } else if (typedBucket === 'loan-documents') {
        if (firstSegment) {
          const { data: loan } = await serviceClient
            .from('loans')
            .select('lender_id, borrower_id')
            .eq('id', firstSegment)
            .maybeSingle();
          authorized = Boolean(loan && (loan.lender_id === user.id || loan.borrower_id === user.id));
        }
      } else if (typedBucket === 'id-verification') {
        if (firstSegment === user.id) {
          authorized = true;
        } else {
          // 본인 프로필에 연결된 파일이거나, 본인이 참여한 대출의 검증 증빙 사진인 경우 허용
          const { data: myProfile } = await serviceClient
            .from('profiles')
            .select('id_front_url, id_back_url, id_front_url_2, id_back_url_2, selfie_url')
            .eq('id', user.id)
            .maybeSingle();

          const ownValues = Object.values(myProfile || {}).filter((v): v is string => typeof v === 'string');
          if (ownValues.some((v) => v.includes(objectPath))) {
            authorized = true;
          } else {
            const { data: myLoans } = await serviceClient
              .from('loans')
              .select('verification_evidence')
              .or(`lender_id.eq.${user.id},borrower_id.eq.${user.id}`);
            authorized = Boolean(
              (myLoans || []).some((l: any) => JSON.stringify(l.verification_evidence || '').includes(objectPath))
            );
          }
        }
      } else if (typedBucket === 'payment-proofs') {
        if (firstSegment === user.id) {
          authorized = true;
        } else {
          // loan_id 폴더 경로이거나 payment_proofs 레코드의 소유자/대출 참여자인지 확인
          const { data: loan } = firstSegment
            ? await serviceClient
                .from('loans')
                .select('lender_id, borrower_id')
                .eq('id', firstSegment)
                .maybeSingle()
            : { data: null };

          if (loan && (loan.lender_id === user.id || loan.borrower_id === user.id)) {
            authorized = true;
          } else {
            const { data: proof } = await serviceClient
              .from('payment_proofs')
              .select('submitter_id, loan_id')
              .ilike('screenshot_url', `%${objectPath}%`)
              .limit(1)
              .maybeSingle();

            if (proof) {
              if (proof.submitter_id === user.id) {
                authorized = true;
              } else if (proof.loan_id) {
                const { data: parentLoan } = await serviceClient
                  .from('loans')
                  .select('lender_id, borrower_id')
                  .eq('id', proof.loan_id)
                  .maybeSingle();
                authorized = Boolean(
                  parentLoan && (parentLoan.lender_id === user.id || parentLoan.borrower_id === user.id)
                );
              }
            }
          }
        }
      }
    }

    if (!authorized) {
      return NextResponse.json({ error: '해당 파일에 접근할 권한이 없습니다.' }, { status: 403 });
    }

    const { data, error } = await serviceClient.storage
      .from(bucket)
      .createSignedUrl(objectPath, SIGNED_URL_TTL_SECONDS);

    if (error || !data?.signedUrl) {
      return errorResponse(error || new Error('서명 URL 발급 실패'), 404);
    }

    return NextResponse.json({ url: data.signedUrl, expires_in: SIGNED_URL_TTL_SECONDS });
  } catch (e) {
    return errorResponse(e);
  }
}
