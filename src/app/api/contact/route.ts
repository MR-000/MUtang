import { NextResponse } from 'next/server';
import { withAuth, errorResponse, createNotification } from '@/lib/bff-helpers';
import { serviceClient } from '@/lib/supabase-service';

const RESEND_API_KEY = process.env.RESEND_API_KEY || '';
const RESEND_FROM = process.env.RESEND_FROM || 'MUtang <onboarding@resend.dev>';

export async function POST(req: Request) {
  const { response, user } = await withAuth(req);
  if (response || !user) return response;

  try {
    const { subject, message } = await req.json();

    if (!message || typeof message !== 'string' || message.trim().length === 0) {
      return NextResponse.json({ error: '메시지를 입력해주세요.' }, { status: 400 });
    }

    const safeSubject =
      typeof subject === 'string' && subject.trim().length > 0 ? subject.trim().slice(0, 120) : '문의사항';
    const safeMessage = message.trim().slice(0, 4000);
    const senderName = user.user_metadata?.full_name || user.email || '알 수 없는 사용자';

    // RLS 제약 없이 serviceClient 로 관리자 목록 조회 및 알림 발송
    const { data: admins, error: adminErr } = await serviceClient
      .from('profiles')
      .select('id, email')
      .eq('is_admin', true);

    if (adminErr) {
      console.error('[Contact] 관리자 조회 실패:', adminErr);
    }

    const adminEmails: string[] = [];
    if (admins && admins.length > 0) {
      await Promise.all(
        admins.map((a: { id: string; email?: string | null }) => {
          if (a.email) adminEmails.push(a.email);
          return createNotification(
            a.id,
            `[문의] ${safeSubject}`,
            `[${senderName}] ${safeMessage}`,
            'contact'
          );
        })
      );
    }

    if (RESEND_API_KEY && adminEmails.length > 0) {
      try {
        await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${RESEND_API_KEY}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: RESEND_FROM,
            to: adminEmails,
            reply_to: user.email || undefined,
            subject: `[MUtang 문의] ${safeSubject}`,
            text: `보낸 사람: ${senderName} (${user.email || '이메일 없음'})\nUID: ${user.id}\n\n${safeMessage}`,
          }),
        });
      } catch (emailErr) {
        console.error('[Contact] 이메일 전송 실패:', emailErr);
      }
    }

    return NextResponse.json({ success: true });
  } catch (e) {
    return errorResponse(e);
  }
}
