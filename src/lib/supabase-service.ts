import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let cachedClient: SupabaseClient | null = null;

/**
 * 서비스 롤 권한 Supabase 클라이언트를 반환합니다.
 * 필수 환경변수가 누락된 경우 가짜 기본값(placeholder) 없이 즉시 예외를 발생시킵니다.
 */
export function getServiceClient(): SupabaseClient {
  if (cachedClient) return cachedClient;

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error(
      '필수 환경변수가 설정되지 않았습니다: NEXT_PUBLIC_SUPABASE_URL 및 SUPABASE_SERVICE_ROLE_KEY 를 확인해 주세요.'
    );
  }

  cachedClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });

  return cachedClient;
}

/**
 * 기존 import { serviceClient } 사용처와 호환되면서,
 * 최초 접근 시 환경변수 검증 후 클라이언트를 생성하는 지연 Proxy 객체입니다.
 */
export const serviceClient: SupabaseClient = new Proxy({} as SupabaseClient, {
  get(_target, prop) {
    const client = getServiceClient();
    const value = Reflect.get(client, prop, client);
    return typeof value === 'function' ? value.bind(client) : value;
  },
});
