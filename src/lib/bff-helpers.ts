import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase-server';
import { serviceClient } from '@/lib/supabase-service';
import { decryptPii, maskPhone, maskGcash } from '@/lib/pii-crypto';

export interface PartyProfile {
  id: string;
  full_name: string | null;
  tier: string | null;
  trust_score: number | null;
  is_id_verified: boolean | null;
  verification_status: string | null;
  gcash_number?: string | null;
  gcash_number_masked?: string | null;
  gcash_qr_url?: string | null;
  phone?: string | null;
  phone_masked?: string | null;
  solana_wallet?: string | null;
}

const BASIC_PROFILE_SELECT =
  'id, full_name, tier:trust_tier, trust_score, is_id_verified:is_verified, verification_status';
const PAYMENT_PROFILE_SELECT = `${BASIC_PROFILE_SELECT}, gcash_number, gcash_qr_url, phone, solana_wallet`;

/**
 * 요청의 Bearer 토큰 또는 쿠키 세션을 검증하고 로그인 사용자를 반환합니다.
 */
export async function withAuth(req: Request) {
  const authHeader = req.headers.get('Authorization');
  const token = authHeader?.startsWith('Bearer ') ? authHeader.substring(7) : null;
  const supabase = await createClient(token);

  let user;
  if (token) {
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data.user) {
      return {
        response: NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 }),
        supabase: null,
        user: null,
      };
    }
    user = data.user;
  } else {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) {
      return {
        response: NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 }),
        supabase: null,
        user: null,
      };
    }
    user = data.user;
  }

  return { response: null, supabase, user };
}

/**
 * DB profiles.is_admin === true 여부만 확인합니다. (ADMIN_EMAIL 환경변수 사용 금지)
 * 관리자가 아닌 경우 403 응답을 반환하고, 관리자면 null 을 반환합니다.
 */
export async function requireAdmin(userId: string): Promise<NextResponse | null> {
  try {
    const { data, error } = await serviceClient
      .from('profiles')
      .select('is_admin')
      .eq('id', userId)
      .single();

    if (error || data?.is_admin !== true) {
      return NextResponse.json({ error: '관리자 권한이 필요합니다.' }, { status: 403 });
    }
    return null;
  } catch (e) {
    console.error('[requireAdmin] 관리자 권한 확인 실패:', e);
    return NextResponse.json({ error: '관리자 권한 확인 중 오류가 발생했습니다.' }, { status: 500 });
  }
}

/**
 * 관리자 여부를 boolean 으로 반환합니다. (조건 분기용)
 */
export async function isAdminUser(userId: string): Promise<boolean> {
  try {
    const { data, error } = await serviceClient
      .from('profiles')
      .select('is_admin')
      .eq('id', userId)
      .single();
    return !error && data?.is_admin === true;
  } catch (e) {
    console.error('[isAdminUser] 조회 실패:', e);
    return false;
  }
}

/**
 * 서비스 키(serviceClient)로 특정 사용자에게 알림을 생성합니다.
 */
export async function createNotification(
  userId: string,
  title: string,
  message: string,
  type = 'system'
): Promise<boolean> {
  try {
    if (!userId || !title || !message) return false;
    const { error } = await serviceClient
      .from('notifications')
      .insert([{ user_id: userId, title, message, type }]);

    if (error) {
      console.error('[createNotification] 알림 저장 실패:', error);
      return false;
    }
    return true;
  } catch (e) {
    console.error('[createNotification] 예외 발생:', e);
    return false;
  }
}

/**
 * 서비스 키로 거래 상대방의 요약 프로필을 조회합니다.
 * includePaymentInfo 가 true 인 경우(실제 대출 참여자 등)에만 결제 및 연락처 정보를 포함합니다.
 */
export async function getPartyProfile(
  id: string | null | undefined,
  includePaymentInfo = false
): Promise<PartyProfile | null> {
  if (!id) return null;
  try {
    const { data, error } = await serviceClient
      .from('profiles')
      .select(includePaymentInfo ? PAYMENT_PROFILE_SELECT : BASIC_PROFILE_SELECT)
      .eq('id', id)
      .maybeSingle();

    if (error || !data) return null;
    const profile = data as unknown as PartyProfile;
    if (includePaymentInfo) {
      const plainPhone = decryptPii(profile.phone);
      const plainGcash = decryptPii(profile.gcash_number);
      return {
        ...profile,
        phone: plainPhone,
        phone_masked: maskPhone(plainPhone),
        gcash_number: plainGcash,
        gcash_number_masked: maskGcash(plainGcash),
      };
    }
    return profile;
  } catch (e) {
    console.error('[getPartyProfile] 조회 실패:', e);
    return null;
  }
}

/**
 * 여러 사용자의 요약 프로필을 한 번에 조회하여 Map 으로 반환합니다. (N+1 방지)
 */
export async function getPartyProfiles(
  ids: (string | null | undefined)[],
  includePaymentInfo = false
): Promise<Map<string, PartyProfile>> {
  const uniqueIds = Array.from(new Set(ids.filter((v): v is string => typeof v === 'string' && v.length > 0)));
  const map = new Map<string, PartyProfile>();
  if (uniqueIds.length === 0) return map;

  try {
    const { data, error } = await serviceClient
      .from('profiles')
      .select(includePaymentInfo ? PAYMENT_PROFILE_SELECT : BASIC_PROFILE_SELECT)
      .in('id', uniqueIds);

    if (error || !data) {
      if (error) console.error('[getPartyProfiles] 일괄 조회 실패:', error);
      return map;
    }

    for (const row of data as unknown as PartyProfile[]) {
      if (includePaymentInfo) {
        const plainPhone = decryptPii(row.phone);
        const plainGcash = decryptPii(row.gcash_number);
        map.set(row.id, {
          ...row,
          phone: plainPhone,
          phone_masked: maskPhone(plainPhone),
          gcash_number: plainGcash,
          gcash_number_masked: maskGcash(plainGcash),
        });
      } else {
        map.set(row.id, row);
      }
    }
    return map;
  } catch (e) {
    console.error('[getPartyProfiles] 예외 발생:', e);
    return map;
  }
}

/**
 * 사용자에게 그대로 전달해도 안전한 잔액/수수료 부족 메시지인지 판별합니다.
 */
export function isInsufficientCreditMessage(message: string): boolean {
  return (
    message.includes('크레딧이 부족') ||
    message.includes('보유 크레딧이 부족') ||
    message.includes('insufficient credit') ||
    message.includes('Insufficient credit')
  );
}

/**
 * DB 내부 에러 원문을 클라이언트에 노출하지 않고 로그에만 기록합니다.
 * 단, 수수료/크레딧 부족처럼 사용자가 행동해야 하는 명시적 메시지는 그대로 전달합니다.
 */
export function errorResponse(error: unknown, status = 500) {
  console.error('[BFF Error]', error);

  let rawMessage = '';
  if (error instanceof Error) {
    rawMessage = error.message;
  } else if (typeof error === 'object' && error !== null) {
    const obj = error as Record<string, unknown>;
    if (typeof obj.message === 'string') {
      rawMessage = obj.message;
    }
  }

  if (rawMessage && isInsufficientCreditMessage(rawMessage)) {
    return NextResponse.json({ error: rawMessage }, { status: status === 500 ? 402 : status });
  }

  let safeMessage = '요청을 처리하는 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.';
  if (status === 400) safeMessage = '잘못된 요청입니다.';
  else if (status === 401) safeMessage = '로그인이 필요합니다.';
  else if (status === 402) safeMessage = '크레딧이 부족합니다.';
  else if (status === 403) safeMessage = '접근 권한이 없습니다.';
  else if (status === 404) safeMessage = '대상을 찾을 수 없습니다.';
  else if (status === 409) safeMessage = '이미 처리되었거나 중복된 요청입니다.';

  return NextResponse.json({ error: safeMessage }, { status });
}

/**
 * 스토리지 경로가 상위 디렉터리 탐색(..) 등 위험한 문자를 포함하는지 확인합니다.
 */
export function isSafeStoragePath(path: string): boolean {
  if (!path || typeof path !== 'string') return false;
  if (path.startsWith('/') || path.includes('\\') || path.includes('..') || path.includes('\0')) {
    return false;
  }
  return path.trim() === path && path.length <= 512;
}
