import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase-server';
import { serviceClient } from '@/lib/supabase-service';
import { ExchangeRateUnavailableError, getPhpExchangeRate } from '@/lib/exchange';

type DepositMethod = 'gcash' | 'solana_usdt' | 'solana_usdc';

const ALLOWED_METHODS: readonly DepositMethod[] = ['gcash', 'solana_usdt', 'solana_usdc'];
const MIN_AMOUNT_PHP = 10;
const MAX_AMOUNT_PHP = 100000;
const MAX_PENDING_PER_USER = 2;
const EXPIRES_IN_MS = 10 * 60 * 1000; // 10분
const SOLANA_BASE58_REGEX = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const MAX_GCASH_RETRIES = 5;
const MAX_SOLANA_RETRIES = 10;
const MAX_SOLANA_OFFSET_STEPS = 100; // +0.0000 ~ +0.0099

function isUniqueViolation(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return error.code === '23505' || Boolean(error.message?.toLowerCase().includes('duplicate key'));
}

export async function POST(req: Request) {
  try {
    // 1. 로그인 사용자 검증 (Authorization Bearer 또는 쿠키 세션)
    const authHeader = req.headers.get('Authorization');
    const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;

    const supabase = await createClient(token);
    const { data: authData, error: authError } = token
      ? await supabase.auth.getUser(token)
      : await supabase.auth.getUser();

    const user = authData?.user;
    if (authError || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // 2. 요청 본문 파싱 및 검증
    let body: Record<string, unknown>;
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
    }

    const rawAmount = Number(body?.amount);
    if (!Number.isFinite(rawAmount) || rawAmount < MIN_AMOUNT_PHP || rawAmount > MAX_AMOUNT_PHP) {
      return NextResponse.json(
        { error: `Amount must be between ${MIN_AMOUNT_PHP} and ${MAX_AMOUNT_PHP} PHP.` },
        { status: 400 }
      );
    }
    const amountPhp = Math.round(rawAmount * 100) / 100;

    const rawMethod = body?.method;
    if (typeof rawMethod !== 'string' || !ALLOWED_METHODS.includes(rawMethod as DepositMethod)) {
      return NextResponse.json({ error: 'Invalid payment method' }, { status: 400 });
    }
    const method = rawMethod as DepositMethod;

    let fromWallet: string | null = null;
    if (method === 'solana_usdt' || method === 'solana_usdc') {
      const candidate = typeof body?.fromWallet === 'string' ? body.fromWallet.trim() : '';
      if (!SOLANA_BASE58_REGEX.test(candidate)) {
        return NextResponse.json(
          { error: 'Invalid Solana wallet address format (base58, 32-44 chars).' },
          { status: 400 }
        );
      }
      fromWallet = candidate;
    }

    const nowIso = new Date().toISOString();

    // 3. 만료된 pending 요청 정리 (유니크 슬롯 회수)
    const { error: expireError } = await serviceClient
      .from('deposit_requests')
      .update({ status: 'expired' })
      .eq('status', 'pending')
      .lte('expires_at', nowIso);

    if (expireError) {
      console.error('[Charge API] Failed to expire stale requests:', expireError.message);
    }

    // 4. 사용자당 동시 pending 요청 최대 2건 제한
    const { count: pendingCount, error: countError } = await serviceClient
      .from('deposit_requests')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', user.id)
      .eq('status', 'pending')
      .gt('expires_at', nowIso);

    if (countError) {
      console.error('[Charge API] Failed to count pending requests:', countError.message);
      return NextResponse.json({ error: 'Failed to check pending requests' }, { status: 500 });
    }

    if ((pendingCount ?? 0) >= MAX_PENDING_PER_USER) {
      return NextResponse.json(
        { error: `You can have at most ${MAX_PENDING_PER_USER} active pending deposit requests.` },
        { status: 429 }
      );
    }

    const expiresAt = new Date(Date.now() + EXPIRES_IN_MS).toISOString();

    // 5. 결제 수단별 unique_amount 생성 및 충돌 재시도 INSERT (serviceClient 전용)
    if (method === 'gcash') {
      for (let attempt = 0; attempt < MAX_GCASH_RETRIES; attempt++) {
        const { data: activeRequests, error: dbError } = await serviceClient
          .from('deposit_requests')
          .select('unique_amount')
          .eq('method', 'gcash')
          .eq('status', 'pending')
          .gt('expires_at', new Date().toISOString());

        if (dbError) {
          console.error('[Charge API] Failed to load active GCash amounts:', dbError.message);
          return NextResponse.json({ error: 'Failed to allocate deposit amount' }, { status: 500 });
        }

        const activeUniqueAmounts = new Set((activeRequests ?? []).map((r) => Number(r.unique_amount)));
        const decimals = Array.from({ length: 99 }, (_, i) => (i + 1) / 100);
        for (let i = decimals.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          const tmp = decimals[i]!;
          decimals[i] = decimals[j]!;
          decimals[j] = tmp;
        }

        let uniqueAmount: number | null = null;
        for (const dec of decimals) {
          const candidate = Number((amountPhp + dec).toFixed(2));
          if (!activeUniqueAmounts.has(candidate)) {
            uniqueAmount = candidate;
            break;
          }
        }

        if (uniqueAmount === null) {
          return NextResponse.json(
            { error: 'All unique decimal slots are occupied. Please try again in a few minutes.' },
            { status: 409 }
          );
        }

        const { data: requestData, error: insertError } = await serviceClient
          .from('deposit_requests')
          .insert({
            user_id: user.id,
            amount: amountPhp,
            unique_amount: uniqueAmount,
            method,
            from_wallet: null,
            status: 'pending',
            expires_at: expiresAt,
          })
          .select()
          .single();

        if (!insertError && requestData) {
          return NextResponse.json({
            success: true,
            data: requestData,
            requiredAmount: uniqueAmount,
            exchangeRate: null,
            method,
            expiresAt,
          });
        }

        if (isUniqueViolation(insertError)) {
          continue;
        }

        console.error('[Charge API] GCash insert failed:', insertError?.message);
        return NextResponse.json({ error: 'Failed to create deposit request' }, { status: 500 });
      }

      return NextResponse.json(
        { error: 'Failed to reserve a unique GCash amount. Please try again.' },
        { status: 409 }
      );
    }

    // Solana USDT / USDC: 입력 금액은 PHP 기준, 환율 모듈 장애 시 503 반환
    const tokenSymbol = method === 'solana_usdt' ? 'usdt' : 'usdc';
    let phpRate: number;
    try {
      phpRate = await getPhpExchangeRate(tokenSymbol);
    } catch (rateError) {
      if (rateError instanceof ExchangeRateUnavailableError) {
        return NextResponse.json(
          { error: 'Exchange rate service is temporarily unavailable. Please try again later.' },
          { status: 503 }
        );
      }
      throw rateError;
    }

    const baseDollar = Number((amountPhp / phpRate).toFixed(4));
    if (!Number.isFinite(baseDollar) || baseDollar <= 0) {
      return NextResponse.json({ error: 'Calculated token amount is too small.' }, { status: 400 });
    }

    for (let attempt = 0; attempt < MAX_SOLANA_RETRIES; attempt++) {
      const { data: activeSolana, error: activeError } = await serviceClient
        .from('deposit_requests')
        .select('unique_amount')
        .eq('method', method)
        .eq('from_wallet', fromWallet!)
        .eq('status', 'pending')
        .gt('expires_at', new Date().toISOString());

      if (activeError) {
        console.error('[Charge API] Failed to load active Solana amounts:', activeError.message);
        return NextResponse.json({ error: 'Failed to allocate deposit amount' }, { status: 500 });
      }

      const usedAmounts = new Set((activeSolana ?? []).map((r) => Number(r.unique_amount).toFixed(4)));
      let uniqueDollar: number | null = null;
      for (let step = attempt; step < attempt + MAX_SOLANA_OFFSET_STEPS; step++) {
        const candidate = Number((baseDollar + step * 0.0001).toFixed(4));
        const key = candidate.toFixed(4);
        if (!usedAmounts.has(key)) {
          uniqueDollar = candidate;
          break;
        }
      }

      if (uniqueDollar === null) {
        return NextResponse.json(
          { error: 'Unable to allocate a unique token amount. Please try again later.' },
          { status: 409 }
        );
      }

      const { data: requestData, error: insertError } = await serviceClient
        .from('deposit_requests')
        .insert({
          user_id: user.id,
          amount: amountPhp,
          unique_amount: uniqueDollar,
          method,
          from_wallet: fromWallet,
          status: 'pending',
          expires_at: expiresAt,
        })
        .select()
        .single();

      if (!insertError && requestData) {
        return NextResponse.json({
          success: true,
          data: requestData,
          requiredAmount: uniqueDollar,
          exchangeRate: phpRate,
          method,
          expiresAt,
        });
      }

      if (isUniqueViolation(insertError)) {
        continue;
      }

      console.error('[Charge API] Solana insert failed:', insertError?.message);
      return NextResponse.json({ error: 'Failed to create deposit request' }, { status: 500 });
    }

    return NextResponse.json(
      { error: 'Failed to reserve a unique Solana amount. Please try again.' },
      { status: 409 }
    );
  } catch (error) {
    console.error('[Charge API] Charge request error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
