import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/bff-helpers';

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_FILE_SIZE_BYTES = 8 * 1024 * 1024;

function isLocalhostUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  } catch {
    return true;
  }
}

/**
 * 구글 API 없는 로컬 전용 OCR 엔드포인트.
 * 자체 로컬 OCR 서버(OCR_SERVER_URL)가 연결되어 있으면 프록시하고,
 * 미설정이거나 연결할 수 없으면 브라우저 내장 ONNX 엔진을 쓰도록 fallbackToBrowser를 반환합니다.
 */
export async function POST(req: Request) {
  try {
    const { response, user } = await withAuth(req);
    if (response || !user) {
      return response ?? NextResponse.json({ success: false, message: 'Authentication required.' }, { status: 401 });
    }

    const formData = await req.formData();
    const file = formData.get('file');
    if (!(file instanceof File)) {
      return NextResponse.json({ success: false, message: 'ID image file is required.' }, { status: 400 });
    }
    if (!ALLOWED_MIME_TYPES.has(file.type)) {
      return NextResponse.json({ success: false, message: 'Unsupported image format.' }, { status: 400 });
    }
    if (file.size === 0 || file.size > MAX_FILE_SIZE_BYTES) {
      return NextResponse.json({ success: false, message: 'Image must be 8MB or smaller.' }, { status: 400 });
    }

    const rawBaseUrl = (process.env.OCR_SERVER_URL || '').trim().replace(/\/+$/, '');
    const isProd = process.env.NODE_ENV === 'production';

    if (!rawBaseUrl || (isProd && isLocalhostUrl(rawBaseUrl))) {
      return NextResponse.json(
        {
          success: false,
          fallbackToBrowser: true,
          ocr_engine: 'local-browser-onnx',
          message: 'Self-hosted local OCR server is not configured; using browser ONNX OCR.',
        },
        { status: 200 }
      );
    }

    const targetUrl = rawBaseUrl.endsWith('/ocr') ? rawBaseUrl : `${rawBaseUrl}/ocr`;
    const proxyForm = new FormData();
    proxyForm.append('file', file, file.name || 'id_capture.jpg');

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 20000);

    try {
      const apiKey = (process.env.OCR_SERVER_API_KEY || '').trim();
      const upstream = await fetch(targetUrl, {
        method: 'POST',
        headers: apiKey ? { 'X-API-Key': apiKey } : undefined,
        body: proxyForm,
        signal: controller.signal,
      });

      if (!upstream.ok) {
        return NextResponse.json(
          {
            success: false,
            fallbackToBrowser: true,
            ocr_engine: 'local-browser-onnx',
            message: `Local OCR server returned HTTP ${upstream.status}; using browser ONNX OCR.`,
          },
          { status: 200 }
        );
      }

      const data = await upstream.json();
      return NextResponse.json(
        {
          success: Boolean(data?.success ?? data?.text),
          ocr_engine: data?.ocr_engine || 'local-paddleocr-server',
          message: data?.message || 'Local OCR completed.',
          data: {
            id_type: data?.data?.id_type || '',
            full_name: data?.data?.full_name || '',
            id_number: data?.data?.id_number || '',
            date_of_birth: data?.data?.date_of_birth || '',
            expiry_date: data?.data?.expiry_date || '',
            is_readable: data?.data?.is_readable ?? true,
            suspicion_flags: Array.isArray(data?.data?.suspicion_flags) ? data.data.suspicion_flags : [],
            text: data?.text || '',
          },
        },
        { status: 200 }
      );
    } finally {
      clearTimeout(timeoutId);
    }
  } catch (error) {
    console.warn('[Local OCR API] Proxy unavailable, falling back to browser ONNX:', error);
    return NextResponse.json(
      {
        success: false,
        fallbackToBrowser: true,
        ocr_engine: 'local-browser-onnx',
        message: 'Local OCR server unavailable; using browser ONNX OCR.',
      },
      { status: 200 }
    );
  }
}
