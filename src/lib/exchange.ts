import 'server-only';

// 서버 전용 환율 모듈 (브라우저에서 import 하면 빌드 에러가 납니다).
// 서버 메모리에 환율을 캐시하며, 조회 장애가 1시간 이상 이어지면
// 고정 폴백 값을 쓰지 않고 예외를 던집니다. (충전 신청 라우트에서 503 으로 처리)

export type RateToken = 'usdt' | 'usdc';

export class ExchangeRateUnavailableError extends Error {
  constructor(message = 'Exchange rate is currently unavailable') {
    super(message);
    this.name = 'ExchangeRateUnavailableError';
  }
}

interface CachedRate {
  rate: number;
  fetchedAt: number;
}

const FRESH_TTL_MS = 5 * 60 * 1000; // 5분간은 캐시 그대로 사용
const STALE_LIMIT_MS = 60 * 60 * 1000; // 1시간 넘은 오래된 값은 사용 금지

const cache = new Map<string, CachedRate>();

const TOKEN_IDS: Record<RateToken, string> = {
  usdt: 'tether',
  usdc: 'usd-coin',
};

export async function getPhpExchangeRate(token: RateToken): Promise<number> {
  const tokenId = TOKEN_IDS[token];
  const now = Date.now();
  const cached = cache.get(tokenId);

  if (cached && now - cached.fetchedAt < FRESH_TTL_MS) {
    return cached.rate;
  }

  try {
    const apiKey = process.env.COINGECKO_API_KEY;
    const host = apiKey ? 'https://demo-api.coingecko.com' : 'https://api.coingecko.com';
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (apiKey) headers['x-cg-demo-api-key'] = apiKey;

    const response = await fetch(`${host}/api/v3/simple/price?ids=tether,usd-coin&vs_currencies=php`, {
      method: 'GET',
      headers,
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) {
      throw new Error(`CoinGecko HTTP error: ${response.status}`);
    }

    const data = await response.json();
    let found = false;
    for (const t of Object.keys(TOKEN_IDS) as RateToken[]) {
      const rate = Number(data?.[TOKEN_IDS[t]]?.php);
      if (Number.isFinite(rate) && rate > 0) {
        cache.set(TOKEN_IDS[t], { rate, fetchedAt: now });
        if (t === token) found = true;
      }
    }
    if (!found) throw new Error('Invalid rate response format');
    return cache.get(tokenId)!.rate;
  } catch (error) {
    console.error(`[Exchange] CoinGecko fetch failed for ${token.toUpperCase()}:`, error);
    // 장애 중에도 1시간 이내의 마지막 정상 값은 허용
    if (cached && now - cached.fetchedAt < STALE_LIMIT_MS) {
      return cached.rate;
    }
    throw new ExchangeRateUnavailableError();
  }
}
