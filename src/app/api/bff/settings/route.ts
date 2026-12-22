import { NextResponse } from 'next/server';
import { withAuth, requireAdmin, isAdminUser, errorResponse } from '@/lib/bff-helpers';
import { serviceClient } from '@/lib/supabase-service';

export async function GET(req: Request) {
  const { response, user } = await withAuth(req);
  if (response || !user) return response;

  try {
    const { searchParams } = new URL(req.url);
    const key = searchParams.get('key');

    const isAdmin = await isAdminUser(user.id);

    // 일반 사용자는 공개 설정(credit_fee_rate)만 조회 가능
    if (!isAdmin) {
      if (key && key !== 'credit_fee_rate') {
        return NextResponse.json({ error: '조회 권한이 없는 설정 항목입니다.' }, { status: 403 });
      }
      const { data, error } = await serviceClient
        .from('system_settings')
        .select('key, value, description')
        .eq('key', 'credit_fee_rate')
        .maybeSingle();

      if (error) return errorResponse(error);
      return NextResponse.json(key ? data : data ? [data] : []);
    }

    if (key) {
      const { data, error } = await serviceClient
        .from('system_settings')
        .select('key, value, value_text, description, updated_at')
        .eq('key', key)
        .maybeSingle();

      if (error) return errorResponse(error);
      if (!data) return NextResponse.json({ error: '설정을 찾을 수 없습니다.' }, { status: 404 });
      return NextResponse.json(data);
    }

    const { data, error } = await serviceClient
      .from('system_settings')
      .select('key, value, value_text, description, updated_at');

    if (error) return errorResponse(error);
    return NextResponse.json(data || []);
  } catch (e) {
    return errorResponse(e);
  }
}

export async function POST(req: Request) {
  const { response, user } = await withAuth(req);
  if (response || !user) return response;

  const forbidden = await requireAdmin(user.id);
  if (forbidden) return forbidden;

  try {
    const body = await req.json();
    const { action, ...data } = body || {};

    switch (action) {
      case 'update': {
        if (!data.key || typeof data.key !== 'string') {
          return NextResponse.json({ error: '설정 키가 필요합니다.' }, { status: 400 });
        }
        if (data.value === undefined || data.value === null) {
          return NextResponse.json({ error: '설정 값이 필요합니다.' }, { status: 400 });
        }

        const stringValue = String(data.value).trim();

        if (data.key === 'credit_fee_rate') {
          const parsed = Number(stringValue);
          if (!Number.isFinite(parsed) || parsed < 0 || parsed > 0.5) {
            return NextResponse.json(
              { error: '수수료 비율은 0 ~ 0.5 (0% ~ 50%) 범위여야 합니다.' },
              { status: 400 }
            );
          }
        }

        const updates: Record<string, unknown> = {
          value: stringValue,
          updated_at: new Date().toISOString(),
        };
        if (typeof data.description === 'string') {
          updates.description = data.description.trim().slice(0, 300);
        }

        const { error } = await serviceClient
          .from('system_settings')
          .update(updates)
          .eq('key', data.key);

        if (error) return errorResponse(error);
        return NextResponse.json({ success: true });
      }

      default:
        return NextResponse.json({ error: '지원하지 않는 설정 작업입니다.' }, { status: 400 });
    }
  } catch (e) {
    return errorResponse(e);
  }
}
