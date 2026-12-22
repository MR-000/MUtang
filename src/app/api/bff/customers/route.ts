import { NextResponse } from 'next/server';
import { withAuth, errorResponse } from '@/lib/bff-helpers';
import { encryptPii, decryptPii, maskPhone } from '@/lib/pii-crypto';

export async function GET(req: Request) {
  const { response, supabase, user } = await withAuth(req);
  if (response || !supabase || !user) return response;

  try {
    const { data, error } = await supabase
      .from('customers')
      .select('id, name, phone, total_debt, created_at')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false });

    if (error) return errorResponse(error);
    const decrypted = (data || []).map((row) => {
      const plainPhone = decryptPii(row.phone);
      return {
        ...row,
        phone: plainPhone,
        phone_masked: maskPhone(plainPhone),
      };
    });
    return NextResponse.json(decrypted);
  } catch (e) {
    return errorResponse(e);
  }
}

export async function POST(req: Request) {
  const { response, supabase, user } = await withAuth(req);
  if (response || !supabase || !user) return response;

  try {
    const body = await req.json();
    const { name, phone } = body || {};

    if (!name || typeof name !== 'string' || !name.trim()) {
      return NextResponse.json({ error: '고객 이름을 입력해 주세요.' }, { status: 400 });
    }

    const rawPhone = typeof phone === 'string' && phone.trim() ? phone.trim().slice(0, 40) : null;
    const encryptedPhone = encryptPii(rawPhone);

    const { data, error } = await supabase
      .from('customers')
      .insert([
        {
          user_id: user.id,
          name: name.trim().slice(0, 120),
          phone: encryptedPhone,
        },
      ])
      .select('id, name, phone, total_debt, created_at')
      .single();

    if (error) return errorResponse(error);
    const plainPhone = decryptPii(data.phone);
    return NextResponse.json({
      ...data,
      phone: plainPhone,
      phone_masked: maskPhone(plainPhone),
    });
  } catch (e) {
    return errorResponse(e);
  }
}
