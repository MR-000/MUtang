import { NextResponse } from 'next/server';
import { serviceClient } from '@/lib/supabase-service';
import crypto from 'crypto';

const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const USDT_MINT = 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB';
const TIMESTAMP_TOLERANCE_MS = 5 * 60 * 1000;

// 길이가 달라도 안전한 상수시간 문자열 비교
function safeEqual(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

// 타임스탬프(초/밀리초 숫자 또는 ISO 문자열)를 밀리초로 변환
function parseTimestampMs(raw: string): number | null {
  const trimmed = raw.trim();
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const n = Number(trimmed);
    return n < 1e12 ? n * 1000 : n;
  }
  const t = Date.parse(trimmed);
  return Number.isNaN(t) ? null : t;
}

function verifyHeliusSignature(req: Request, body: string): NextResponse | null {
  const signature = req.headers.get('x-webhook-signature');
  const webhookId = req.headers.get('x-webhook-id');
  const timestamp = req.headers.get('x-webhook-timestamp');
  const secret = process.env.HELIUS_WEBHOOK_SECRET;

  if (!secret) {
    return NextResponse.json({ error: 'Webhook not configured' }, { status: 500 });
  }
  if (!signature || !webhookId || !timestamp) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  // 재전송(리플레이) 공격 방지: 5분 허용창
  const tsMs = parseTimestampMs(timestamp);
  if (tsMs === null || Math.abs(Date.now() - tsMs) > TIMESTAMP_TOLERANCE_MS) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const expectedSignature = crypto
    .createHmac('sha256', secret)
    .update(`${webhookId}.${timestamp}.${body}`)
    .digest('hex');

  if (!safeEqual(signature, expectedSignature)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  return null;
}

export async function POST(req: Request) {
  try {
    // Fail-Closed: 수취 지갑이 설정되지 않았으면 어떤 요청도 처리하지 않음
    const treasuryWallet = process.env.SOLANA_TREASURY_WALLET?.trim();
    if (!treasuryWallet) {
      console.error('[Solana Deposit Webhook] SOLANA_TREASURY_WALLET is not configured.');
      return NextResponse.json({ error: 'Webhook not configured' }, { status: 500 });
    }

    const body = await req.text();

    const authError = verifyHeliusSignature(req, body);
    if (authError) return authError;

    // DB RPC(complete_solana_deposit)는 system_settings.solana_webhook_secret 과 비교하므로 전용 변수 우선 사용
    const solanaDbSecret = process.env.SOLANA_WEBHOOK_SECRET || process.env.HELIUS_WEBHOOK_SECRET || null;
    if (!solanaDbSecret) {
      console.error('[Solana Deposit Webhook] SOLANA_WEBHOOK_SECRET is not configured.');
      return NextResponse.json({ error: 'Webhook not configured' }, { status: 500 });
    }

    let transactions: any;
    try {
      transactions = JSON.parse(body);
    } catch {
      return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
    }

    if (!Array.isArray(transactions) || transactions.length === 0) {
      return NextResponse.json({ message: 'No data' }, { status: 200 });
    }

    const results: Array<{ txId: string; status: string; reason?: string }> = [];
    let hadSystemError = false;

    for (const tx of transactions) {
      if (!tx?.tokenTransfers || tx.tokenTransfers.length === 0) continue;

      for (const transfer of tx.tokenTransfers) {
        const mint = transfer?.mint;
        if (mint !== USDC_MINT && mint !== USDT_MINT) continue;

        // 우리 지갑으로 들어온 입금만 처리
        if (transfer.toUserAccount !== treasuryWallet) continue;

        const txId = typeof tx.signature === 'string' ? tx.signature.trim() : '';
        const fromWallet = typeof transfer.fromUserAccount === 'string' ? transfer.fromUserAccount.trim() : '';
        const method = mint === USDC_MINT ? 'solana_usdc' : 'solana_usdt';
        const tokenAmount = Number(transfer.tokenAmount ?? transfer.amount);

        if (!txId || !fromWallet || !Number.isFinite(tokenAmount) || tokenAmount <= 0) {
          console.warn('[Solana Deposit Webhook] Invalid transfer payload, skipped:', txId);
          results.push({ txId: String(txId), status: 'invalid_payload' });
          continue;
        }

        // 크레딧은 DB 가 신청서의 PHP 금액 기준으로 1:1 지급합니다.
        const { data, error } = await serviceClient.rpc('complete_solana_deposit', {
          p_from_wallet: fromWallet,
          p_amount: tokenAmount,
          p_tx_id: txId,
          p_method: method,
          p_secret: solanaDbSecret,
        });

        if (error) {
          console.error(`[Solana Deposit Webhook] DB RPC error for tx ${txId}:`, error.message);
          hadSystemError = true;
          results.push({ txId, status: 'error' });
          continue;
        }

        const rpcResult = (data ?? {}) as { success?: boolean; error?: string };
        if (!rpcResult.success) {
          const reason = rpcResult.error || 'Deposit matching failed';
          const lower = reason.toLowerCase();
          if (lower.includes('already processed')) {
            results.push({ txId, status: 'duplicate' });
          } else if (lower.includes('invalid webhook secret')) {
            console.error('[Solana Deposit Webhook] DB rejected webhook secret.');
            hadSystemError = true;
            results.push({ txId, status: 'error' });
          } else {
            // 매칭되는 신청서 없음 등: 재시도해도 소용없으므로 200 으로 응답
            console.warn(`[Solana Deposit Webhook] Not credited tx ${txId}: ${reason}`);
            results.push({ txId, status: 'unmatched', reason });
          }
          continue;
        }

        results.push({ txId, status: 'success' });
      }
    }

    if (hadSystemError) {
      // 일시적 시스템 오류는 5xx 로 응답해 Helius 가 재전송하도록 함 (DB 가 중복을 막아 줌)
      return NextResponse.json({ error: 'Processing error', results }, { status: 500 });
    }
    return NextResponse.json({ message: 'Webhook received successfully', results }, { status: 200 });
  } catch (error) {
    console.error('[Solana Deposit Webhook] Webhook processing failed:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
