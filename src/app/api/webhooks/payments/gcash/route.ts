import { NextResponse } from 'next/server';
import { serviceClient } from '@/lib/supabase-service';
import { parseGcashMessage } from '@/lib/gcash-parser';
import crypto from 'crypto';

// 상수시간 비교 (길이가 달라도 안전)
function safeEqual(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

type WebhookLogStatus = 'success' | 'duplicate' | 'unmatched' | 'parse_failed' | 'error' | 'unauthorized';

interface WebhookLogEntry {
  source: string;
  package_name: string | null;
  device_id: string | null;
  raw_message: string;
  parsed_amount: number | null;
  parsed_ref_no: string | null;
  is_hash_ref: boolean;
  status: WebhookLogStatus;
  reason: string;
}

async function writeWebhookLog(entry: WebhookLogEntry): Promise<void> {
  try {
    const { error } = await serviceClient.from('gcash_webhook_logs').insert(entry);
    if (error) {
      console.error('[GCash Webhook] Failed to insert audit log:', error.message);
    }
  } catch (logError) {
    console.error('[GCash Webhook] Audit log exception:', logError);
  }
}

function verifyWebhookAuth(req: Request): NextResponse | null {
  const apiKey = req.headers.get('x-api-key');
  const expectedKey = process.env.WEBHOOK_API_KEY;
  if (!expectedKey) {
    return NextResponse.json({ error: 'Webhook not configured' }, { status: 500 });
  }
  if (!apiKey || !safeEqual(apiKey, expectedKey)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  return null;
}

function classifyRpcFailure(errorMessage: string): WebhookLogStatus {
  const lower = errorMessage.toLowerCase();
  if (lower.includes('already processed') || lower.includes('duplicate')) {
    return 'duplicate';
  }
  if (lower.includes('no active matching') || lower.includes('expired')) {
    return 'unmatched';
  }
  return 'error';
}

export async function POST(req: Request) {
  let rawMessage = '';
  let source = 'webhook';
  let packageName: string | null = null;
  let deviceId: string | null = null;

  try {
    const authError = verifyWebhookAuth(req);
    if (authError) {
      if (authError.status === 401) {
        await writeWebhookLog({
          source: 'webhook',
          package_name: null,
          device_id: null,
          raw_message: '[redacted: unauthorized request]',
          parsed_amount: null,
          parsed_ref_no: null,
          is_hash_ref: false,
          status: 'unauthorized',
          reason: 'Invalid x-api-key header',
        });
      }
      return authError;
    }

    const body = await req.json();
    rawMessage = typeof body?.message === 'string' ? body.message : '';
    source = typeof body?.source === 'string' && body.source.trim() ? body.source.trim().slice(0, 40) : 'webhook';
    packageName = typeof body?.packageName === 'string' && body.packageName.trim() ? body.packageName.trim().slice(0, 120) : null;
    deviceId = typeof body?.deviceId === 'string' && body.deviceId.trim() ? body.deviceId.trim().slice(0, 120) : null;

    if (!rawMessage.trim()) {
      await writeWebhookLog({
        source,
        package_name: packageName,
        device_id: deviceId,
        raw_message: rawMessage,
        parsed_amount: null,
        parsed_ref_no: null,
        is_hash_ref: false,
        status: 'parse_failed',
        reason: 'Empty message content',
      });
      return NextResponse.json({ status: 'parse_failed', message: 'No message content' }, { status: 200 });
    }

    const parsed = parseGcashMessage(rawMessage);

    if (!parsed.isIncoming || parsed.amount === null) {
      const reason = parsed.isIncoming
        ? 'Could not extract valid PHP amount from message'
        : 'Message is not an incoming GCash deposit notification';

      await writeWebhookLog({
        source,
        package_name: packageName,
        device_id: deviceId,
        raw_message: parsed.normalizedMessage,
        parsed_amount: parsed.amount,
        parsed_ref_no: parsed.effectiveRefNo,
        is_hash_ref: parsed.isHashRef,
        status: 'parse_failed',
        reason,
      });

      return NextResponse.json(
        {
          status: 'parse_failed',
          message: reason,
          refNo: parsed.effectiveRefNo,
          isHashRef: parsed.isHashRef,
        },
        { status: 200 }
      );
    }

    const gcashSecret = process.env.GCASH_WEBHOOK_SECRET?.trim();
    if (!gcashSecret) {
      console.error('[GCash Webhook] GCASH_WEBHOOK_SECRET is not configured.');
      await writeWebhookLog({
        source,
        package_name: packageName,
        device_id: deviceId,
        raw_message: parsed.normalizedMessage,
        parsed_amount: parsed.amount,
        parsed_ref_no: parsed.effectiveRefNo,
        is_hash_ref: parsed.isHashRef,
        status: 'error',
        reason: 'GCASH_WEBHOOK_SECRET is not configured',
      });
      return NextResponse.json({ status: 'error', error: 'Webhook not configured' }, { status: 500 });
    }

    const { data, error } = await serviceClient.rpc('complete_gcash_deposit', {
      p_received_amount: parsed.amount,
      p_ref_no: parsed.effectiveRefNo,
      p_secret: gcashSecret,
    });

    if (error) {
      console.error('[GCash Webhook] DB RPC error:', error.message);
      await writeWebhookLog({
        source,
        package_name: packageName,
        device_id: deviceId,
        raw_message: parsed.normalizedMessage,
        parsed_amount: parsed.amount,
        parsed_ref_no: parsed.effectiveRefNo,
        is_hash_ref: parsed.isHashRef,
        status: 'error',
        reason: error.message,
      });
      return NextResponse.json({ status: 'error', error: 'Deposit processing error' }, { status: 500 });
    }

    const rpcResult = (data ?? {}) as { success?: boolean; error?: string; user_id?: string; credited_amount?: number };

    if (!rpcResult.success) {
      const reason = rpcResult.error || 'Deposit matching failed';
      const status = classifyRpcFailure(reason);

      await writeWebhookLog({
        source,
        package_name: packageName,
        device_id: deviceId,
        raw_message: parsed.normalizedMessage,
        parsed_amount: parsed.amount,
        parsed_ref_no: parsed.effectiveRefNo,
        is_hash_ref: parsed.isHashRef,
        status,
        reason,
      });

      return NextResponse.json(
        {
          status,
          message: reason,
          amount: parsed.amount,
          refNo: parsed.effectiveRefNo,
          isHashRef: parsed.isHashRef,
        },
        { status: 200 }
      );
    }

    await writeWebhookLog({
      source,
      package_name: packageName,
      device_id: deviceId,
      raw_message: parsed.normalizedMessage,
      parsed_amount: parsed.amount,
      parsed_ref_no: parsed.effectiveRefNo,
      is_hash_ref: parsed.isHashRef,
      status: 'success',
      reason: `Matched and credited ${rpcResult.credited_amount ?? 0}`,
    });

    return NextResponse.json(
      {
        status: 'success',
        message: 'Payment webhook processed',
        amount: parsed.amount,
        refNo: parsed.effectiveRefNo,
        isHashRef: parsed.isHashRef,
        creditedAmount: rpcResult.credited_amount ?? null,
      },
      { status: 200 }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Internal Server Error';
    console.error('[GCash Webhook] Webhook processing failed:', error);

    await writeWebhookLog({
      source,
      package_name: packageName,
      device_id: deviceId,
      raw_message: rawMessage || '[unreadable payload]',
      parsed_amount: null,
      parsed_ref_no: null,
      is_hash_ref: false,
      status: 'error',
      reason: message,
    });

    return NextResponse.json({ status: 'error', error: 'Internal Server Error' }, { status: 500 });
  }
}
