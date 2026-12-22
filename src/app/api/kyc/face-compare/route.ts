import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/bff-helpers';
import { serviceClient } from '@/lib/supabase-service';
import { classifyFaceMatch, type FaceMatchDecision } from '@/lib/kyc';

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_FILE_SIZE_BYTES = 8 * 1024 * 1024;
const DEFAULT_MODEL = 'gemini-2.5-flash';

interface GeminiFaceCompareRaw {
  same_person?: boolean;
  confidence?: number;
  reasons?: unknown;
}

interface ImagePayload {
  mimeType: string;
  base64: string;
}

const COMPARE_PROMPT = [
  'You are a strict KYC identity verification assistant.',
  'Compare Image 1 (an identity document photo) and Image 2 (a live selfie of the applicant).',
  'Judge whether the face shown in Image 1 and the face shown in Image 2 belong to the same person.',
  'Consider facial structure, eyes, nose, mouth, and ears while allowing minor differences due to lighting, angle, glasses, or age.',
  'Return ONLY valid JSON with no markdown fences and no extra text:',
  '{',
  '  "same_person": true or false,',
  '  "confidence": number between 0 and 1 representing the similarity score that both images depict the same person (1.0 = definitely same person, 0.0 = definitely different person or no face visible),',
  '  "reasons": ["short factual observations in English"]',
  '}',
  'If either image does not clearly show a face (for example, back of an ID card, blank photo, extreme blur/glare), set "same_person": false, "confidence": 0, and explain why in "reasons".',
].join('\n');

function extractJsonObject(rawText: string): GeminiFaceCompareRaw {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(cleaned) as GeminiFaceCompareRaw;
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1)) as GeminiFaceCompareRaw;
    }
    throw new Error('Failed to parse JSON from Gemini face comparison response');
  }
}

function normalizeUserPath(rawPath: string, userId: string): string | null {
  const cleaned = rawPath.trim().replace(/^\/+/, '');
  if (!cleaned || cleaned.includes('..') || cleaned.includes('\\')) return null;
  if (!cleaned.startsWith(`${userId}/`)) return null;
  return cleaned;
}

function detectMimeTypeFromPath(path: string, fallbackType?: string): string {
  if (fallbackType && ALLOWED_MIME_TYPES.has(fallbackType)) return fallbackType;
  const lower = path.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

async function fileToPayload(file: File): Promise<ImagePayload> {
  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    throw new Error('UNSUPPORTED_MIME');
  }
  if (file.size === 0 || file.size > MAX_FILE_SIZE_BYTES) {
    throw new Error('INVALID_FILE_SIZE');
  }
  const bytes = Buffer.from(await file.arrayBuffer());
  return {
    mimeType: file.type,
    base64: bytes.toString('base64'),
  };
}

async function storagePathToPayload(path: string): Promise<ImagePayload> {
  const { data, error } = await serviceClient.storage.from('user-ids').download(path);
  if (error || !data) {
    throw new Error('STORAGE_DOWNLOAD_FAILED');
  }
  if (data.size === 0 || data.size > MAX_FILE_SIZE_BYTES) {
    throw new Error('INVALID_FILE_SIZE');
  }
  const mimeType = detectMimeTypeFromPath(path, data.type);
  if (!ALLOWED_MIME_TYPES.has(mimeType)) {
    throw new Error('UNSUPPORTED_MIME');
  }
  const bytes = Buffer.from(await data.arrayBuffer());
  return {
    mimeType,
    base64: bytes.toString('base64'),
  };
}

export async function POST(req: Request) {
  // 로그인 필수 검증
  const { response, user } = await withAuth(req);
  if (response || !user) {
    return response ?? NextResponse.json(
      { success: false, decision: 'manual_review' as FaceMatchDecision, message: 'Authentication required.' },
      { status: 401 }
    );
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      {
        success: false,
        decision: 'manual_review' as FaceMatchDecision,
        requires_admin_approval: true,
        message: 'GEMINI_API_KEY is not configured. Sent to manual admin review.',
      },
      { status: 503 }
    );
  }

  try {
    const contentType = req.headers.get('content-type') || '';
    let idPayload: ImagePayload;
    let selfiePayload: ImagePayload;

    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData();
      const idFile = formData.get('id_image') ?? formData.get('idImage');
      const selfieFile = formData.get('selfie_image') ?? formData.get('selfieImage');

      if (!(idFile instanceof File) || !(selfieFile instanceof File)) {
        return NextResponse.json(
          { success: false, message: 'Both ID image and selfie image files are required.' },
          { status: 400 }
        );
      }

      idPayload = await fileToPayload(idFile);
      selfiePayload = await fileToPayload(selfieFile);
    } else {
      const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
      if (!serviceKey || serviceKey === 'placeholder-service-role-key') {
        return NextResponse.json(
          {
            success: false,
            decision: 'manual_review' as FaceMatchDecision,
            requires_admin_approval: true,
            message: 'Storage service key is not configured. Sent to manual admin review.',
          },
          { status: 503 }
        );
      }

      const body = await req.json().catch(() => null);
      const rawIdPath = body?.idPath ?? body?.idImagePath ?? body?.id_path;
      const rawSelfiePath = body?.selfiePath ?? body?.selfieImagePath ?? body?.selfie_path;

      if (typeof rawIdPath !== 'string' || typeof rawSelfiePath !== 'string') {
        return NextResponse.json(
          { success: false, message: 'Both idPath and selfiePath are required.' },
          { status: 400 }
        );
      }

      // 본인 폴더({user.id}/) 소속 파일만 접근 허용
      const idPath = normalizeUserPath(rawIdPath, user.id);
      const selfiePath = normalizeUserPath(rawSelfiePath, user.id);

      if (!idPath || !selfiePath) {
        return NextResponse.json(
          { success: false, message: 'Access denied: only files in your own folder are allowed.' },
          { status: 403 }
        );
      }

      [idPayload, selfiePayload] = await Promise.all([
        storagePathToPayload(idPath),
        storagePathToPayload(selfiePath),
      ]);
    }

    const model = process.env.GEMINI_OCR_MODEL || DEFAULT_MODEL;
    const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 25000);

    const geminiResponse = await fetch(geminiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              { text: COMPARE_PROMPT },
              { text: 'Image 1 (ID document photo):' },
              { inlineData: { mimeType: idPayload.mimeType, data: idPayload.base64 } },
              { text: 'Image 2 (Live selfie):' },
              { inlineData: { mimeType: selfiePayload.mimeType, data: selfiePayload.base64 } },
            ],
          },
        ],
        generationConfig: {
          temperature: 0,
          responseMimeType: 'application/json',
        },
      }),
    });

    clearTimeout(timeoutId);

    if (!geminiResponse.ok) {
      const errBody = await geminiResponse.text();
      console.error('[KYC Face Compare] Gemini API error:', geminiResponse.status, errBody.slice(0, 300));
      return NextResponse.json(
        {
          success: false,
          decision: 'manual_review' as FaceMatchDecision,
          requires_admin_approval: true,
          message: 'Face comparison AI call failed. Please retry or wait for manual review.',
        },
        { status: 502 }
      );
    }

    const geminiJson = await geminiResponse.json();
    const rawText: string =
      geminiJson?.candidates?.[0]?.content?.parts
        ?.map((part: { text?: string }) => part.text || '')
        .join('')
        .trim() || '';

    if (!rawText) {
      return NextResponse.json(
        {
          success: false,
          decision: 'manual_review' as FaceMatchDecision,
          requires_admin_approval: true,
          message: 'Empty response from face comparison AI.',
        },
        { status: 502 }
      );
    }

    const parsed = extractJsonObject(rawText);
    const samePerson = parsed.same_person === true;
    const rawConfidence = typeof parsed.confidence === 'number' && Number.isFinite(parsed.confidence)
      ? Math.max(0, Math.min(1, parsed.confidence))
      : 0;

    // same_person이 false인 경우 과대 통과를 막기 위해 유사도 상한을 retry 구간 이하로 제한
    const effectiveConfidence = samePerson ? rawConfidence : Math.min(rawConfidence, 0.39);
    const decision = classifyFaceMatch(effectiveConfidence);
    const reasons = Array.isArray(parsed.reasons)
      ? parsed.reasons.filter((r): r is string => typeof r === 'string' && r.trim().length > 0)
      : [];

    return NextResponse.json(
      {
        success: true,
        engine: model,
        same_person: samePerson,
        confidence: effectiveConfidence,
        decision,
        reasons,
        requires_admin_approval: true,
      },
      { status: 200 }
    );
  } catch (err) {
    const code = err instanceof Error ? err.message : '';
    if (code === 'UNSUPPORTED_MIME') {
      return NextResponse.json({ success: false, message: 'Unsupported image format.' }, { status: 400 });
    }
    if (code === 'INVALID_FILE_SIZE') {
      return NextResponse.json({ success: false, message: 'Image size must be between 1 byte and 8MB.' }, { status: 400 });
    }
    if (code === 'STORAGE_DOWNLOAD_FAILED') {
      return NextResponse.json({ success: false, message: 'Failed to load uploaded KYC images.' }, { status: 404 });
    }

    console.error('[KYC Face Compare] Processing failed:', err);
    return NextResponse.json(
      {
        success: false,
        decision: 'manual_review' as FaceMatchDecision,
        requires_admin_approval: true,
        message: 'Face comparison processing failed.',
      },
      { status: 500 }
    );
  }
}
