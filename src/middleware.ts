import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { Ratelimit } from '@upstash/ratelimit';
import { Redis } from '@upstash/redis';

const hasRedisEnv = Boolean(
  process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN
);

// 엔드포인트별 차등 레이트 리미터 (슬라이딩 윈도우)
const redis = hasRedisEnv ? Redis.fromEnv() : null;

const limiters = redis
  ? {
      auth: new Ratelimit({
        redis,
        limiter: Ratelimit.slidingWindow(10, '60 s'),
        analytics: true,
        prefix: 'mutang_rl_auth',
      }),
      ocr: new Ratelimit({
        redis,
        limiter: Ratelimit.slidingWindow(10, '60 s'),
        analytics: true,
        prefix: 'mutang_rl_ocr',
      }),
      contact: new Ratelimit({
        redis,
        limiter: Ratelimit.slidingWindow(5, '60 s'),
        analytics: true,
        prefix: 'mutang_rl_contact',
      }),
      charge: new Ratelimit({
        redis,
        limiter: Ratelimit.slidingWindow(8, '60 s'),
        analytics: true,
        prefix: 'mutang_rl_charge',
      }),
      pdf: new Ratelimit({
        redis,
        limiter: Ratelimit.slidingWindow(15, '60 s'),
        analytics: true,
        prefix: 'mutang_rl_pdf',
      }),
      bffWrite: new Ratelimit({
        redis,
        limiter: Ratelimit.slidingWindow(60, '60 s'),
        analytics: true,
        prefix: 'mutang_rl_bff_write',
      }),
    }
  : null;

function getClientIp(request: NextRequest): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const firstIp = forwarded.split(',')[0]?.trim();
    if (firstIp) return firstIp;
  }
  return request.headers.get('x-real-ip')?.trim() || 'unknown';
}

function resolveRateLimiter(pathname: string, method: string): { key: string; limiter: Ratelimit } | null {
  if (!limiters) return null;

  if (pathname.startsWith('/api/auth/')) {
    return { key: 'auth', limiter: limiters.auth };
  }
  if (pathname.startsWith('/api/kyc/ocr')) {
    return { key: 'ocr', limiter: limiters.ocr };
  }
  if (pathname.startsWith('/api/contact')) {
    return { key: 'contact', limiter: limiters.contact };
  }
  if (pathname.startsWith('/api/payments/charge')) {
    return { key: 'charge', limiter: limiters.charge };
  }
  if (pathname.startsWith('/api/pdf')) {
    return { key: 'pdf', limiter: limiters.pdf };
  }
  if (pathname.startsWith('/api/bff/') && (method === 'POST' || method === 'PATCH')) {
    return { key: 'bff_write', limiter: limiters.bffWrite };
  }
  return null;
}

export async function middleware(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseAnonKey) {
    return supabaseResponse;
  }

  const pathname = request.nextUrl.pathname;
  const isWebhook = pathname.startsWith('/api/webhooks/');

  // 웹훅을 제외한 보호 대상 API 에 차등 레이트 리밋 적용 (Redis 장애 시 fail-open)
  if (!isWebhook) {
    const selected = resolveRateLimiter(pathname, request.method);
    if (selected) {
      const ip = getClientIp(request);
      try {
        const { success, limit, reset, remaining } = await selected.limiter.limit(`${selected.key}:${ip}`);

        if (!success) {
          return NextResponse.json(
            { error: '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.' },
            {
              status: 429,
              headers: {
                'X-RateLimit-Limit': limit.toString(),
                'X-RateLimit-Remaining': remaining.toString(),
                'X-RateLimit-Reset': reset.toString(),
              },
            }
          );
        }

        supabaseResponse.headers.set('X-RateLimit-Limit', limit.toString());
        supabaseResponse.headers.set('X-RateLimit-Remaining', remaining.toString());
        supabaseResponse.headers.set('X-RateLimit-Reset', reset.toString());
      } catch (rlErr) {
        console.error('[Middleware RateLimit Error - fail-open]', rlErr);
      }
    }
  }

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        supabaseResponse = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options)
        );
      },
    },
  });

  if (!isWebhook) {
    await supabase.auth.getUser();
  }

  return supabaseResponse;
}

export const config = {
  matcher: [
    '/api/auth/:path*',
    '/api/kyc/:path*',
    '/api/contact/:path*',
    '/api/payments/charge/:path*',
    '/api/pdf/:path*',
    '/api/bff/:path*',
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
