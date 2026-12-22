import { NextResponse } from 'next/server';
import { serviceClient } from '@/lib/supabase-service';
import crypto from 'crypto';

// 상수시간 비교 (길이가 달라도 안전)
function safeEqual(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

const OFFLINE_THRESHOLD_MS = 10 * 60 * 1000;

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

export async function POST(req: Request) {
  try {
    const authError = verifyWebhookAuth(req);
    if (authError) return authError;

    const body = await req.json();
    const deviceId = typeof body?.deviceId === 'string' ? body.deviceId.trim().slice(0, 120) : '';

    if (!deviceId) {
      return NextResponse.json({ error: 'deviceId is required' }, { status: 400 });
    }

    const nowIso = new Date().toISOString();
    const deviceName = typeof body?.deviceName === 'string' ? body.deviceName.trim().slice(0, 120) : null;
    const appVersion = typeof body?.appVersion === 'string' ? body.appVersion.trim().slice(0, 40) : null;
    const batteryLevel = typeof body?.batteryLevel === 'number' && Number.isFinite(body.batteryLevel)
      ? Math.max(0, Math.min(100, Math.round(body.batteryLevel)))
      : null;
    const isCharging = typeof body?.isCharging === 'boolean' ? body.isCharging : null;
    const listenerEnabled = typeof body?.listenerEnabled === 'boolean' ? body.listenerEnabled : null;
    const pendingQueueCount = typeof body?.pendingQueueCount === 'number' && Number.isFinite(body.pendingQueueCount)
      ? Math.max(0, Math.round(body.pendingQueueCount))
      : 0;

    const { error } = await serviceClient
      .from('gcash_device_heartbeats')
      .upsert(
        {
          device_id: deviceId,
          device_name: deviceName,
          app_version: appVersion,
          battery_level: batteryLevel,
          is_charging: isCharging,
          listener_enabled: listenerEnabled,
          pending_queue_count: pendingQueueCount,
          last_seen_at: nowIso,
        },
        { onConflict: 'device_id' }
      );

    if (error) {
      console.error('[GCash Heartbeat] Failed to upsert heartbeat:', error.message);
      return NextResponse.json({ error: 'Failed to save heartbeat' }, { status: 500 });
    }

    return NextResponse.json({ ok: true, deviceId, lastSeenAt: nowIso }, { status: 200 });
  } catch (error) {
    console.error('[GCash Heartbeat] Heartbeat error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function GET(req: Request) {
  try {
    const authError = verifyWebhookAuth(req);
    if (authError) return authError;

    const { data, error } = await serviceClient
      .from('gcash_device_heartbeats')
      .select('device_id, device_name, app_version, battery_level, is_charging, listener_enabled, pending_queue_count, last_seen_at')
      .order('last_seen_at', { ascending: false });

    if (error) {
      console.error('[GCash Heartbeat] Failed to query heartbeats:', error.message);
      return NextResponse.json({ error: 'Failed to load device statuses' }, { status: 500 });
    }

    const nowMs = Date.now();
    const devices = (data ?? []).map((row) => {
      const lastSeenMs = row.last_seen_at ? new Date(row.last_seen_at).getTime() : 0;
      const ageMs = nowMs - lastSeenMs;
      const online = lastSeenMs > 0 && ageMs <= OFFLINE_THRESHOLD_MS;
      return {
        ...row,
        online,
        seconds_since_last_seen: lastSeenMs > 0 ? Math.max(0, Math.round(ageMs / 1000)) : null,
      };
    });

    return NextResponse.json(
      {
        ok: true,
        anyOnline: devices.some((d) => d.online),
        devices,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error('[GCash Heartbeat] Status check error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
