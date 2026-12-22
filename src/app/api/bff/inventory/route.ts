import { NextResponse } from 'next/server';
import { withAuth, errorResponse } from '@/lib/bff-helpers';

export async function GET(req: Request) {
  const { response, supabase, user } = await withAuth(req);
  if (response || !supabase || !user) return response;

  try {
    const { searchParams } = new URL(req.url);
    const mode = searchParams.get('mode') || 'all';
    const barcode = searchParams.get('barcode');
    const excludeId = searchParams.get('exclude_id');

    if (barcode && mode !== 'check_sku') {
      const { data, error } = await supabase
        .from('inventory')
        .select('id, sku, name, price, stock, user_id')
        .eq('user_id', user.id)
        .eq('sku', barcode)
        .maybeSingle();

      if (error) return errorResponse(error);
      if (!data) return NextResponse.json({ error: '상품을 찾을 수 없습니다.' }, { status: 404 });
      return NextResponse.json(data);
    }

    if (mode === 'names') {
      const { data, error } = await supabase
        .from('inventory')
        .select('sku, name')
        .eq('user_id', user.id);

      if (error) return errorResponse(error);
      return NextResponse.json(data || []);
    }

    if (mode === 'check_sku') {
      const query = supabase
        .from('inventory')
        .select('id')
        .eq('user_id', user.id)
        .eq('sku', barcode || '');
      if (excludeId) query.neq('id', excludeId);
      const { data, error } = await query.maybeSingle();

      if (error) return errorResponse(error);
      return NextResponse.json({ exists: !!data, id: data?.id ?? null });
    }

    const { data, error } = await supabase
      .from('inventory')
      .select('id, sku, name, price, stock')
      .eq('user_id', user.id)
      .order('name', { ascending: true });

    if (error) return errorResponse(error);
    return NextResponse.json(data || []);
  } catch (e) {
    return errorResponse(e);
  }
}

export async function POST(req: Request) {
  const { response, supabase, user } = await withAuth(req);
  if (response || !supabase || !user) return response;

  try {
    const body = await req.json();
    const { action, ...data } = body || {};

    switch (action) {
      case 'register': {
        const price = Number(data.price);
        const stock = data.stock !== undefined ? Number(data.stock) : 0;
        if (!data.sku || !data.name) {
          return NextResponse.json({ error: '바코드(SKU)와 상품명이 필요합니다.' }, { status: 400 });
        }
        if (!Number.isFinite(price) || price < 0) {
          return NextResponse.json({ error: '가격은 0 이상이어야 합니다.' }, { status: 400 });
        }
        if (!Number.isInteger(stock) || stock < 0) {
          return NextResponse.json({ error: '재고 수량은 0 이상의 정수여야 합니다.' }, { status: 400 });
        }

        const { error } = await supabase
          .from('inventory')
          .insert([{ user_id: user.id, sku: String(data.sku).trim(), name: String(data.name).trim(), price, stock }]);

        if (error) return errorResponse(error);
        return NextResponse.json({ success: true });
      }

      case 'update_stock': {
        if (!data.sku || typeof data.sku !== 'string') {
          return NextResponse.json({ error: '바코드(SKU)가 필요합니다.' }, { status: 400 });
        }

        // 증감(delta / quantity_change) 방식을 우선 사용하여 동시 판매 시 재고 오차를 방지
        const hasDelta = data.delta !== undefined || data.quantity_change !== undefined;
        if (hasDelta) {
          const delta = Number(data.delta ?? data.quantity_change);
          if (!Number.isInteger(delta) || delta === 0) {
            return NextResponse.json({ error: '재고 증감 수량은 0이 아닌 정수여야 합니다.' }, { status: 400 });
          }

          // 낙관적 동시성 재시도 (최대 3회)
          for (let attempt = 0; attempt < 3; attempt++) {
            const { data: item, error: fetchErr } = await supabase
              .from('inventory')
              .select('id, stock')
              .eq('sku', data.sku)
              .eq('user_id', user.id)
              .maybeSingle();

            if (fetchErr) return errorResponse(fetchErr);
            if (!item) return NextResponse.json({ error: '상품을 찾을 수 없습니다.' }, { status: 404 });

            const currentStock = item.stock ?? 0;
            const nextStock = currentStock + delta;
            if (nextStock < 0) {
              return NextResponse.json({ error: '재고가 부족하여 차감할 수 없습니다.' }, { status: 400 });
            }

            const { data: updated, error: updErr } = await supabase
              .from('inventory')
              .update({ stock: nextStock })
              .eq('id', item.id)
              .eq('user_id', user.id)
              .eq('stock', currentStock)
              .select('stock')
              .maybeSingle();

            if (updErr) return errorResponse(updErr);
            if (updated) {
              return NextResponse.json({ success: true, stock: updated.stock });
            }
          }

          return NextResponse.json(
            { error: '동시 재고 변경이 감지되었습니다. 다시 시도해 주세요.' },
            { status: 409 }
          );
        }

        const absoluteStock = Number(data.stock);
        if (!Number.isInteger(absoluteStock) || absoluteStock < 0) {
          return NextResponse.json({ error: '재고 수량은 0 이상의 정수여야 합니다.' }, { status: 400 });
        }

        const { error } = await supabase
          .from('inventory')
          .update({ stock: absoluteStock })
          .eq('sku', data.sku)
          .eq('user_id', user.id);

        if (error) return errorResponse(error);
        return NextResponse.json({ success: true, stock: absoluteStock });
      }

      case 'update': {
        if (!data.id || typeof data.id !== 'string') {
          return NextResponse.json({ error: '상품 ID가 필요합니다.' }, { status: 400 });
        }
        const price = Number(data.price);
        const stock = Number(data.stock);
        if (!Number.isFinite(price) || price < 0) {
          return NextResponse.json({ error: '가격은 0 이상이어야 합니다.' }, { status: 400 });
        }
        if (!Number.isInteger(stock) || stock < 0) {
          return NextResponse.json({ error: '재고 수량은 0 이상의 정수여야 합니다.' }, { status: 400 });
        }

        const { error } = await supabase
          .from('inventory')
          .update({ sku: String(data.sku || '').trim(), name: String(data.name || '').trim(), price, stock })
          .eq('id', data.id)
          .eq('user_id', user.id);

        if (error) return errorResponse(error);
        return NextResponse.json({ success: true });
      }

      case 'log_transaction': {
        const qtyChange = Number(data.quantity_change);
        const price = Number(data.price);
        if (!Number.isInteger(qtyChange) || qtyChange === 0) {
          return NextResponse.json({ error: '수량 변동 값은 0이 아닌 정수여야 합니다.' }, { status: 400 });
        }
        if (!Number.isFinite(price) || price < 0) {
          return NextResponse.json({ error: '가격은 0 이상이어야 합니다.' }, { status: 400 });
        }

        const { error } = await supabase.from('inventory_logs').insert([
          {
            user_id: user.id,
            barcode: String(data.barcode || '').trim(),
            type: String(data.type || 'sale').trim(),
            quantity_change: qtyChange,
            price,
          },
        ]);

        if (error) return errorResponse(error);
        return NextResponse.json({ success: true });
      }

      default:
        return NextResponse.json({ error: '지원하지 않는 재고 작업입니다.' }, { status: 400 });
    }
  } catch (e) {
    return errorResponse(e);
  }
}
