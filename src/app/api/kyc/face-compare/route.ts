import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/bff-helpers';
import { serviceClient } from '@/lib/supabase-service';
import { classifyFaceMatch, type FaceMatchDecision } from '@/lib/kyc';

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

function normalizeUserPath(rawPath: string, userId: string): string | null {
  const cleaned = rawPath.trim().replace(/^\/+/, '');
  if (!cleaned || cleaned.includes('..') || cleaned.includes('\\')) return null;
  if (!cleaned.startsWith(`${userId}/`)) return null;
  return cleaned;
}

/**
 * 구글 API 없는 로컬 전용 얼굴 비교 엔드포인트.
 * 자체 로컬 얼굴 비교 서버(OCR_SERVER_URL/face-compare)가 있으면 프록시하고,
 * 미설정이거나 연결 불가 시 브라우저 내장 InsightFace ONNX로 처리하도록 fallbackToBrowser를 반환합니다.
 * 최종 신원 인증 승인은 항상 관리자가 수동으로 처리합니다.
 */
export async function POST(req: Request) {
  const { response, user } = await withAuth(req);
  if (response || !user) {
    return response ?? NextResponse.json(
      { success: false, decision: 'manual_review' as FaceMatchDecision, message: 'Authentication required.' },
      { status: 401 }
    );
  }

  const rawBaseUrl = (process.env.OCR_SERVER_URL || '').trim().replace(/\/+$/, '');
  const isProd = process.env.NODE_ENV === 'production';

  if (!rawBaseUrl || (isProd && isLocalhostUrl(rawBaseUrl))) {
    return NextResponse.json(
      {
        success: false,
        fallbackToBrowser: true,
        decision: 'manual_review' as FaceMatchDecision,
        requires_admin_approval: true,
        engine: 'local-browser-onnx',
        message: 'Self-hosted local face-compare server is not configured; use browser InsightFace ONNX.',
      },
      { status: 200 }
    );
  }

  try {
    const contentType = req.headers.get('content-type') || '';
    const proxyForm = new FormData();

    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData();
      const idFile = formData.get('id_image') ?? formData.get('idImage');
      const selfieFile = formData.get('selfie_image') ?? formData.get('selfieImage');

      if (!(idFile instanceof File) || !(selfieFile instanceof File)) {
        return NextResponse.json(
          { success: false, decision: 'retry' as FaceMatchDecision, message: 'Both ID and selfie images are required.' },
          { status: 400 }
        );
      }
      if (!ALLOWED_MIME_TYPES.has(idFile.type) || !ALLOWED_MIME_TYPES.has(selfieFile.type)) {
        return NextResponse.json(
          { success: false, decision: 'retry' as FaceMatchDecision, message: 'Unsupported image format.' },
          { status: 400 }
        );
      }
      if (idFile.size > MAX_FILE_SIZE_BYTES || selfieFile.size > MAX_FILE_SIZE_BYTES) {
        return NextResponse.json(
          { success: false, decision: 'retry' as FaceMatchDecision, message: 'Images must be 8MB or smaller.' },
          { status: 400 }
        );
      }
      proxyForm.append('id_image', idFile, idFile.name || 'id_front.jpg');
      proxyForm.append('selfie_image', selfieFile, selfieFile.name || 'selfie.jpg');
    } else {
      const body = await req.json().catch(() => null);
      const rawIdPath = typeof body?.idPath === 'string' ? body.idPath : '';
      const rawSelfiePath = typeof body?.selfiePath === 'string' ? body.selfiePath : '';
      const idPath = normalizeUserPath(rawIdPath, user.id);
      const selfiePath = normalizeUserPath(rawSelfiePath, user.id);

      if (!idPath || !selfiePath) {
        return NextResponse.json(
          { success: false, decision: 'retry' as FaceMatchDecision, message: 'Invalid storage path for face comparison.' },
          { status: 403 }
        );
      }

      const [idRes, selfieRes] = await Promise.all([
        serviceClient.storage.from('user-ids').download(idPath),
        serviceClient.storage.from('user-ids').download(selfiePath),
      ]);
      if (idRes.error || !idRes.data || selfieRes.error || !selfieRes.data) {
        return NextResponse.json(
          { success: false, decision: 'manual_review' as FaceMatchDecision, requires_admin_approval: true, message: 'Failed to load verification images.' },
          { status: 404 }
        );
      }

      proxyForm.append('id_image', idRes.data, 'id_front.jpg');
      proxyForm.append('selfie_image', selfieRes.data, 'selfie.jpg');
    }

    const baseWithoutOcr = rawBaseUrl.replace(/\/ocr$/, '');
    const targetUrl = `${baseWithoutOcr}/face-compare`;
    const apiKey = (process.env.OCR_SERVER_API_KEY || '').trim();

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 20000);
    try {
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
            decision: 'manual_review' as FaceMatchDecision,
            requires_admin_approval: true,
            engine: 'local-browser-onnx',
            message: `Local face-compare server returned HTTP ${upstream.status}; use browser ONNX.`,
          },
          { status: 200 }
        );
      }

      const data = await upstream.json();
      const rawSim = Number(data?.similarity ?? data?.confidence ?? 0);
      const similarity = Number.isFinite(rawSim) ? Math.max(0, Math.min(1, rawSim)) : 0;
      const decision: FaceMatchDecision = classifyFaceMatch(similarity);

      return NextResponse.json(
        {
          success: true,
          similarity,
          same_person: decision !== 'retry',
          decision,
          requires_admin_approval: true,
          engine: data?.engine || 'local-insightface-server',
        },
        { status: 200 }
      );
    } finally {
      clearTimeout(timeoutId);
    }
  } catch (error) {
    console.warn('[Local Face Compare API] Proxy unavailable, falling back to browser ONNX:', error);
    return NextResponse.json(
      {
        success: false,
        fallbackToBrowser: true,
        decision: 'manual_review' as FaceMatchDecision,
        requires_admin_approval: true,
        engine: 'local-browser-onnx',
        message: 'Local face-compare server unavailable; use browser ONNX.',
      },
      { status: 200 }
    );
  }
}
