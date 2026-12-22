import { NextResponse } from 'next/server';
import { withAuth, errorResponse } from '@/lib/bff-helpers';
import { encryptPii, decryptPii, maskPhone, maskGcash, maskIdNumber } from '@/lib/pii-crypto';

const PROTECTED_COLUMNS = [
  'is_admin',
  'credit',
  'trust_score',
  'trust_tier',
  'tier',
  'is_verified',
  'is_id_verified',
  'rejected_reason',
] as const;

const KYC_IMAGE_FIELDS = [
  'id_front_url',
  'id_back_url',
  'id_front_url_2',
  'id_back_url_2',
  'selfie_url',
] as const;

const ALLOWED_UPDATE_FIELDS = [
  'full_name',
  'phone',
  'email',
  'gcash_number',
  'gcash_qr_url',
  'solana_wallet',
  'id_number',
  'id_front_url',
  'id_back_url',
  'id_front_url_2',
  'id_back_url_2',
  'selfie_url',
  'id_expiry_date',
] as const;

export async function GET(req: Request) {
  const { response, supabase, user } = await withAuth(req);
  if (response || !supabase || !user) return response;

  try {
    const { data, error } = await supabase
      .from('profiles')
      .select(
        'id, full_name, phone, email, tier:trust_tier, trust_score, is_id_verified:is_verified, verification_status, rejected_reason, credit, gcash_number, gcash_qr_url, solana_wallet, id_number, id_expiry:id_expiry_date, id_front_url, id_back_url, id_front_url_2, id_back_url_2, selfie_url, is_admin'
      )
      .eq('id', user.id)
      .single();

    // 실제 DB 에러 발생 시 가짜 기본값을 내려주지 않고 500 에러를 반환합니다.
    if (error && error.code !== 'PGRST116') {
      return errorResponse(error, 500);
    }

    if (!data) {
      return NextResponse.json({
        id: user.id,
        full_name: user.user_metadata?.full_name || user.email?.split('@')[0] || '',
        phone: null,
        email: user.email ?? null,
        tier: 'Iron',
        trust_score: 200,
        is_id_verified: false,
        verification_status: 'unverified',
        rejected_reason: null,
        credit: 0,
        gcash_number: null,
        gcash_number_masked: null,
        gcash_qr_url: null,
        solana_wallet: null,
        id_number: null,
        id_number_masked: null,
        phone_masked: null,
        id_expiry: null,
        is_admin: false,
      });
    }

    const decryptedPhone = decryptPii(data.phone);
    const decryptedGcash = decryptPii(data.gcash_number);
    const decryptedIdNumber = decryptPii(data.id_number);

    return NextResponse.json({
      ...data,
      phone: decryptedPhone,
      phone_masked: maskPhone(decryptedPhone),
      gcash_number: decryptedGcash,
      gcash_number_masked: maskGcash(decryptedGcash),
      id_number: decryptedIdNumber,
      id_number_masked: maskIdNumber(decryptedIdNumber),
      is_admin: data.is_admin === true,
      email: data.email || user.email || null,
    });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function PATCH(req: Request) {
  const { response, supabase, user } = await withAuth(req);
  if (response || !supabase || !user) return response;

  try {
    const body = await req.json();
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: '잘못된 요청 형식입니다.' }, { status: 400 });
    }

    // 보호 컬럼 직접 수정 시도 차단
    for (const col of PROTECTED_COLUMNS) {
      if (col in body && body[col] !== undefined) {
        return NextResponse.json(
          { error: `수정할 수 없는 보호 항목이 포함되어 있습니다: ${col}` },
          { status: 403 }
        );
      }
    }

    // verification_status 는 allowed 에서 제외하고, 'pending' 외 값 전송 시 차단
    if (body.verification_status !== undefined && body.verification_status !== 'pending') {
      return NextResponse.json(
        { error: '본인인증 상태는 직접 변경할 수 없습니다.' },
        { status: 403 }
      );
    }

    const updates: Record<string, unknown> = {};
    for (const key of ALLOWED_UPDATE_FIELDS) {
      if (body[key] !== undefined) {
        updates[key] = body[key];
      }
    }

    // 민감 개인정보 항목 AES-256-GCM 암호화 저장
    if ('phone' in updates) {
      updates.phone = encryptPii(typeof updates.phone === 'string' ? updates.phone : null);
    }
    if ('gcash_number' in updates) {
      updates.gcash_number = encryptPii(
        typeof updates.gcash_number === 'string' ? updates.gcash_number : null
      );
    }
    if ('id_number' in updates) {
      updates.id_number = encryptPii(typeof updates.id_number === 'string' ? updates.id_number : null);
    }

    // 레거시 필드명 id_expiry -> 실제 DB 컬럼명 id_expiry_date 로 매핑
    if (body.id_expiry !== undefined && body.id_expiry_date === undefined) {
      updates.id_expiry_date = body.id_expiry || null;
    }

    // KYC 이미지가 제출되는 경우에만 서버에서 자동으로 심사 대기(pending) 처리
    const hasKycImages = KYC_IMAGE_FIELDS.some((field) => field in updates && Boolean(updates[field]));
    if (hasKycImages) {
      updates.verification_status = 'pending';
    }

    if (Object.keys(updates).length === 0) {
      return NextResponse.json({ error: '수정할 항목이 없습니다.' }, { status: 400 });
    }

    updates.updated_at = new Date().toISOString();

    const { error } = await supabase
      .from('profiles')
      .update(updates)
      .eq('id', user.id);

    if (error) return errorResponse(error);
    return NextResponse.json({ success: true });
  } catch (e) {
    return errorResponse(e);
  }
}
