import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase-server';

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_FILE_SIZE_BYTES = 8 * 1024 * 1024;
const DEFAULT_MODEL = 'gemini-2.5-flash';

interface ExtractedIdData {
  id_type?: string;
  full_name?: string;
  first_name?: string;
  last_name?: string;
  id_number?: string;
  date_of_birth?: string;
  expiry_date?: string;
  is_readable?: boolean;
  suspicion_flags?: string[];
}

const EXTRACTION_PROMPT = [
  'You are a strict KYC identity document OCR extractor specializing in Philippine IDs (PhilID/National ID, Driver\'s License, UMID, SSS, TIN, Passport, Postal ID, PRC, Voter\'s ID) and international passports.',
  'Extract the visible printed fields from this ID image and return ONLY valid JSON with no markdown fences and no extra commentary:',
  '{',
  '  "id_type": "detected ID type in English or empty string",',
  '  "full_name": "full printed name in uppercase or empty string",',
  '  "first_name": "first/given name or empty string",',
  '  "last_name": "last/surname or empty string",',
  '  "id_number": "printed ID number without spaces or empty string",',
  '  "date_of_birth": "YYYY-MM-DD if readable or empty string",',
  '  "expiry_date": "YYYY-MM-DD if printed and readable or empty string",',
  '  "is_readable": true or false,',
  '  "suspicion_flags": ["list any signs of screen recapture, heavy glare, blur, cut-off corners, or obvious tampering"]',
  '}',
  'Never invent or guess illegible characters. Use empty strings for missing fields.',
].join('\n');

function extractJsonObject(rawText: string): ExtractedIdData {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(cleaned) as ExtractedIdData;
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1)) as ExtractedIdData;
    }
    throw new Error('Failed to parse JSON from Gemini OCR response');
  }
}

export async function POST(req: Request) {
  try {
    const authHeader = req.headers.get('Authorization');
    const token = authHeader?.startsWith('Bearer ') ? authHeader.substring(7) : null;
    const supabase = await createClient(token);

    const { data: authData, error: authError } = token
      ? await supabase.auth.getUser(token)
      : await supabase.auth.getUser();

    if (authError || !authData.user) {
      return NextResponse.json({ success: false, message: '로그인이 필요합니다.' }, { status: 401 });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        {
          success: false,
          message: 'GEMINI_API_KEY가 서버 환경변수에 아직 설정되지 않았습니다.',
        },
        { status: 503 }
      );
    }

    const formData = await req.formData();
    const file = formData.get('file');
    if (!(file instanceof File)) {
      return NextResponse.json({ success: false, message: '신분증 이미지 파일이 필요합니다.' }, { status: 400 });
    }

    if (!ALLOWED_MIME_TYPES.has(file.type)) {
      return NextResponse.json({ success: false, message: '지원하지 않는 이미지 형식입니다.' }, { status: 400 });
    }

    if (file.size === 0 || file.size > MAX_FILE_SIZE_BYTES) {
      return NextResponse.json({ success: false, message: '이미지 크기는 8MB 이하만 지원합니다.' }, { status: 400 });
    }

    const model = process.env.GEMINI_OCR_MODEL || DEFAULT_MODEL;
    const bytes = Buffer.from(await file.arrayBuffer());
    const base64Image = bytes.toString('base64');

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
              { text: EXTRACTION_PROMPT },
              {
                inlineData: {
                  mimeType: file.type,
                  data: base64Image,
                },
              },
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
      console.error('[KYC Gemini OCR] API error:', geminiResponse.status, errBody.slice(0, 300));
      return NextResponse.json(
        { success: false, message: '신분증 인식 AI 호출에 실패했습니다. 잠시 후 다시 시도해 주세요.' },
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
        { success: false, message: '신분증 텍스트를 읽지 못했습니다. 다시 선명하게 촬영해 주세요.' },
        { status: 200 }
      );
    }

    const extracted = extractJsonObject(rawText);
    const fullName = (extracted.full_name || '').trim();
    const idNumber = (extracted.id_number || '').trim();
    const expiryDate = (extracted.expiry_date || '').trim();
    const idType = (extracted.id_type || '').trim();
    const dateOfBirth = (extracted.date_of_birth || '').trim();
    const isReadable = extracted.is_readable !== false;
    const suspicionFlags = Array.isArray(extracted.suspicion_flags)
      ? extracted.suspicion_flags.filter((f): f is string => typeof f === 'string' && f.trim().length > 0)
      : [];

    if (!isReadable || (!fullName && !idNumber)) {
      return NextResponse.json(
        {
          success: false,
          ocr_engine: model,
          message: '신분증 정보를 정확히 읽을 수 없습니다. 빛반사를 피해 다시 촬영해 주세요.',
          data: {
            id_type: idType,
            full_name: fullName,
            id_number: idNumber,
            date_of_birth: dateOfBirth,
            expiry_date: expiryDate,
            is_readable: isReadable,
            suspicion_flags: suspicionFlags,
          },
        },
        { status: 200 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        ocr_engine: model,
        message: `OCR 분석 완료 (${model})`,
        data: {
          id_type: idType,
          full_name: fullName,
          first_name: (extracted.first_name || '').trim(),
          last_name: (extracted.last_name || '').trim(),
          id_number: idNumber,
          date_of_birth: dateOfBirth,
          expiry_date: expiryDate,
          is_readable: isReadable,
          suspicion_flags: suspicionFlags,
        },
      },
      { status: 200 }
    );
  } catch (error) {
    console.error('[KYC Gemini OCR] Processing failed:', error);
    return NextResponse.json(
      { success: false, message: '신분증 인식 처리 중 오류가 발생했습니다.' },
      { status: 500 }
    );
  }
}
