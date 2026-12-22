import { NextRequest, NextResponse } from 'next/server';
import { PDFDocument, PDFFont, PDFImage, PDFPage, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import fs from 'fs';
import path from 'path';
import { createClient } from '@/lib/supabase-server';
import { serviceClient } from '@/lib/supabase-service';
import { decryptPii } from '@/lib/pii-crypto';
import type { ScheduleItem } from '@/lib/loan-contract';

type PdfDocType =
  | 'loan_agreement'
  | 'promissory_note'
  | 'repayment_schedule'
  | 'acknowledgment_of_receipt'
  | 'all';

const ALLOWED_DOCS: readonly PdfDocType[] = [
  'loan_agreement',
  'promissory_note',
  'repayment_schedule',
  'acknowledgment_of_receipt',
  'all',
];

const ALLOWED_STORAGE_BUCKETS = new Set([
  'id-verification',
  'payment-proofs',
  'user-ids',
  'loan-documents',
  'profile-assets',
]);

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5MB
const MAX_FONT_BYTES = 30 * 1024 * 1024; // 30MB
const FETCH_TIMEOUT_MS = 8000;
const NOT_SPECIFIED = '명시되지 않음 / Not specified';

// 서버 메모리 폰트 캐시 (읽기 전용 서버리스 환경 대응: 디스크 쓰기 금지)
let cachedFontBytes: ArrayBuffer | null = null;

async function fetchBufferWithLimit(url: string, maxBytes: number, timeoutMs: number): Promise<{ buffer: ArrayBuffer; contentType: string }> {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const declaredLen = Number(res.headers.get('content-length'));
  if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
    throw new Error(`Content too large: ${declaredLen}`);
  }
  const buffer = await res.arrayBuffer();
  if (buffer.byteLength > maxBytes) {
    throw new Error(`Payload exceeds size limit: ${buffer.byteLength}`);
  }
  return { buffer, contentType: res.headers.get('content-type') || '' };
}

async function getFontBytes(): Promise<ArrayBuffer> {
  if (cachedFontBytes) return cachedFontBytes;

  // 배포 번들에 포함된 로컬 폰트가 있으면 읽기 전용으로 우선 로드
  const localFontPath = path.join(process.cwd(), 'public', 'NotoSansCJKkr-Regular.otf');
  if (fs.existsSync(localFontPath)) {
    try {
      const buffer = fs.readFileSync(localFontPath);
      cachedFontBytes = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
      return cachedFontBytes;
    } catch (e) {
      console.error('[PDF API] Failed to read bundled local font:', e);
    }
  }

  // 원격 다운로드 후 메모리에만 캐시 (public 폴더 writeFileSync 금지)
  const fontUrls = [
    'https://raw.githubusercontent.com/notofonts/noto-cjk/main/Sans/OTF/Korean/NotoSansCJKkr-Regular.otf',
    'https://cdn.jsdelivr.net/fontsource/fonts/noto-sans-kr@latest/korean-400-normal.ttf',
  ];

  for (const fontUrl of fontUrls) {
    try {
      const { buffer } = await fetchBufferWithLimit(fontUrl, MAX_FONT_BYTES, 15000);
      cachedFontBytes = buffer;
      return cachedFontBytes;
    } catch (err) {
      console.error('[PDF API] Font download failed:', fontUrl, err);
    }
  }

  throw new Error('Failed to load Korean/English font');
}

// DB에 저장된 사진 값을 본 프로젝트 Supabase Storage 의 (bucket, path)로만 안전하게 파싱
function parseStorageLocation(rawValue: unknown): { bucket: string; filePath: string } | null {
  if (typeof rawValue !== 'string') return null;
  const trimmed = rawValue.trim();
  if (!trimmed || trimmed.startsWith('data:')) return null;

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  let supabaseOrigin = '';
  try {
    supabaseOrigin = new URL(supabaseUrl).origin;
  } catch {
    return null;
  }

  let candidateBucket = '';
  let candidatePath = '';

  if (/^https?:\/\//i.test(trimmed)) {
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      return null;
    }
    // SSRF 차단: 반드시 본 프로젝트 Supabase URL origin 과 일치해야 함
    if (parsed.origin !== supabaseOrigin) return null;

    const match = parsed.pathname.match(/^\/storage\/v1\/object\/(?:public|sign|authenticated)\/([^/]+)\/(.+)$/);
    if (!match || !match[1] || !match[2]) return null;
    candidateBucket = decodeURIComponent(match[1]);
    candidatePath = decodeURIComponent(match[2]);
  } else {
    const clean = trimmed.replace(/^\/+/, '');
    const slashIdx = clean.indexOf('/');
    if (slashIdx > 0) {
      const firstSeg = clean.slice(0, slashIdx);
      if (ALLOWED_STORAGE_BUCKETS.has(firstSeg)) {
        candidateBucket = firstSeg;
        candidatePath = clean.slice(slashIdx + 1);
      } else {
        candidateBucket = 'id-verification';
        candidatePath = clean;
      }
    } else {
      return null;
    }
  }

  if (!ALLOWED_STORAGE_BUCKETS.has(candidateBucket)) return null;
  if (!candidatePath || candidatePath.includes('..') || candidatePath.startsWith('/')) return null;

  return { bucket: candidateBucket, filePath: candidatePath };
}

// 본 프로젝트 Supabase Storage 의 단기 서명 URL 로만 이미지 다운로드 (SSRF 및 과대 파일 차단)
async function embedImageFromStorage(pdfDoc: PDFDocument, rawValue: unknown): Promise<PDFImage | null> {
  const loc = parseStorageLocation(rawValue);
  if (!loc) return null;

  try {
    const { data, error } = await serviceClient.storage
      .from(loc.bucket)
      .createSignedUrl(loc.filePath, 120);

    if (error || !data?.signedUrl) {
      console.error('[PDF API] createSignedUrl failed:', loc.bucket, error?.message);
      return null;
    }

    const supabaseOrigin = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).origin;
    const signedOrigin = new URL(data.signedUrl).origin;
    if (signedOrigin !== supabaseOrigin) {
      console.error('[PDF API] Signed URL origin mismatch');
      return null;
    }

    const { buffer, contentType } = await fetchBufferWithLimit(data.signedUrl, MAX_IMAGE_BYTES, FETCH_TIMEOUT_MS);
    const lowerPath = loc.filePath.toLowerCase();
    if (contentType.includes('image/png') || lowerPath.endsWith('.png')) {
      return await pdfDoc.embedPng(buffer);
    }
    return await pdfDoc.embedJpg(buffer);
  } catch (e) {
    console.error('[PDF API] Failed to embed storage image:', e);
    return null;
  }
}

// DB 서명 base64 이미지 임베딩
async function embedBase64Image(pdfDoc: PDFDocument, base64Data: unknown): Promise<PDFImage | null> {
  if (typeof base64Data !== 'string' || !base64Data.trim()) return null;
  try {
    let base64Str = base64Data.trim();
    let isPng = true;

    if (base64Str.includes(',')) {
      const parts = base64Str.split(',');
      const header = parts[0] || '';
      base64Str = parts[1] || '';
      if (header.includes('image/jpeg') || header.includes('image/jpg')) {
        isPng = false;
      }
    } else if (base64Str.startsWith('/9j/')) {
      isPng = false;
    }

    const buffer = Buffer.from(base64Str, 'base64');
    if (buffer.byteLength === 0 || buffer.byteLength > MAX_IMAGE_BYTES) return null;
    return isPng ? await pdfDoc.embedPng(buffer) : await pdfDoc.embedJpg(buffer);
  } catch (e) {
    console.error('[PDF API] Failed to embed base64 signature:', e);
    return null;
  }
}

// 한글/영문 공용 자동 줄바꿈 (공백이 없는 긴 문장도 글자 단위로 분할)
function wrapText(text: string, font: PDFFont, fontSize: number, maxWidth: number): string[] {
  const safeText = String(text ?? '');
  const paragraphs = safeText.split(/\r?\n/);
  const lines: string[] = [];

  for (const para of paragraphs) {
    if (!para) {
      lines.push('');
      continue;
    }
    let currentLine = '';
    for (const ch of para) {
      const candidate = currentLine + ch;
      if (font.widthOfTextAtSize(candidate, fontSize) > maxWidth && currentLine.length > 0) {
        lines.push(currentLine.trimEnd());
        currentLine = ch === ' ' ? '' : ch;
      } else {
        currentLine = candidate;
      }
    }
    if (currentLine.length > 0) lines.push(currentLine);
  }

  return lines.length > 0 ? lines : [''];
}

function formatPhp(value: unknown): string {
  if (value === null || value === undefined || value === '') return NOT_SPECIFIED;
  const num = Number(value);
  if (!Number.isFinite(num)) return NOT_SPECIFIED;
  return `PHP ${num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatRate(value: unknown): string {
  if (value === null || value === undefined || value === '') return NOT_SPECIFIED;
  const num = Number(value);
  if (!Number.isFinite(num)) return NOT_SPECIFIED;
  return `${num.toFixed(2)}% p.a. (연 ${num.toFixed(2)}%)`;
}

function formatTextOrMissing(value: unknown): string {
  if (typeof value !== 'string') return NOT_SPECIFIED;
  const trimmed = value.trim();
  return trimmed ? trimmed : NOT_SPECIFIED;
}

function formatDateTime(value: unknown): string {
  if (!value) return NOT_SPECIFIED;
  const d = new Date(String(value));
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
}

function parseJsonObject(raw: unknown): Record<string, any> | null {
  if (!raw) return null;
  if (typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, any>;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }
  return null;
}

function parseSchedule(raw: unknown): ScheduleItem[] {
  let list: unknown = raw;
  if (typeof raw === 'string') {
    try {
      list = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(list)) return [];
  return list
    .map((item, idx) => ({
      no: Number(item?.no ?? idx + 1),
      dueDate: String(item?.dueDate ?? item?.due_date ?? ''),
      principal: Number(item?.principal ?? 0),
      interest: Number(item?.interest ?? 0),
      total: Number(item?.total ?? 0),
    }))
    .filter((item) => item.dueDate && Number.isFinite(item.total));
}

export async function POST(req: NextRequest) {
  try {
    // 1. 진입 즉시 로그인 검증 (Authorization Bearer 또는 쿠키 세션)
    const authHeader = req.headers.get('Authorization');
    const userToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
    const authSupabase = await createClient(userToken);
    const { data: authData, error: authError } = userToken
      ? await authSupabase.auth.getUser(userToken)
      : await authSupabase.auth.getUser();

    const caller = authData?.user;
    if (authError || !caller) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // 2. 요청 본문 검증 (id 필수, body.photos 완전 무시)
    let body: Record<string, unknown>;
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
    }

    const id = typeof body?.id === 'string' ? body.id.trim() : '';
    if (!id || !UUID_REGEX.test(id)) {
      return NextResponse.json({ error: 'A valid loan id (UUID) is required.' }, { status: 400 });
    }

    const rawDoc = body?.doc === undefined || body?.doc === null || body?.doc === '' ? 'all' : body.doc;
    if (typeof rawDoc !== 'string' || !ALLOWED_DOCS.includes(rawDoc as PdfDocType)) {
      return NextResponse.json({ error: 'Invalid doc parameter.' }, { status: 400 });
    }
    const docType = rawDoc as PdfDocType;

    // 3. serviceClient 로 호출자 관리자 여부 및 대출 정보 조회 (실제 DB 컬럼만 사용)
    const [{ data: callerProfile }, { data: loanData, error: loanError }] = await Promise.all([
      serviceClient.from('profiles').select('is_admin').eq('id', caller.id).maybeSingle(),
      serviceClient
        .from('loans')
        .select(`
          id, status, lender_id, borrower_id, amount, repay_amount, description, due_date, created_at,
          signature_data, verification_evidence, paid_at, payment_method, payment_reference,
          principal_amount, processing_fee, net_proceeds, interest_rate, total_interest,
          term_days, installment_count, installment_amount, repayment_schedule,
          penalty_interest_rate, late_fee, prepayment_terms, default_terms, collection_terms,
          required_documents, terms_accepted_at,
          lender:profiles!loans_lender_id_fkey(full_name, phone, gcash_number),
          borrower:profiles!loans_borrower_id_fkey(full_name, phone, gcash_number)
        `)
        .eq('id', id)
        .maybeSingle(),
    ]);

    if (loanError) {
      console.error('[PDF API] Failed to load loan:', loanError.message);
      return NextResponse.json({ error: 'Failed to load loan record.' }, { status: 500 });
    }
    if (!loanData) {
      return NextResponse.json({ error: 'Loan not found.' }, { status: 404 });
    }

    const isAdmin = Boolean(callerProfile?.is_admin);
    const isParticipant = loanData.lender_id === caller.id || loanData.borrower_id === caller.id;
    if (!isParticipant && !isAdmin) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    if (['pending_signature', 'waiting_transfer', 'waiting_receipt'].includes(String(loanData.status || ''))) {
      return NextResponse.json(
        { error: 'PDF is not available before the transaction is fully signed and verified.' },
        { status: 403 }
      );
    }

    // 4. DB 데이터 정규화 (클라이언트 위조 방지: body의 금액/사진/서명은 사용하지 않음)
    const dbLender = Array.isArray(loanData.lender) ? loanData.lender[0] : loanData.lender;
    const dbBorrower = Array.isArray(loanData.borrower) ? loanData.borrower[0] : loanData.borrower;

    const lenderName = dbLender?.full_name || NOT_SPECIFIED;
    const lenderPhone = decryptPii(dbLender?.phone) || NOT_SPECIFIED;
    const lenderGcash = decryptPii(dbLender?.gcash_number) || NOT_SPECIFIED;
    const borrowerName = dbBorrower?.full_name || NOT_SPECIFIED;
    const borrowerPhone = decryptPii(dbBorrower?.phone) || NOT_SPECIFIED;
    const borrowerGcash = decryptPii(dbBorrower?.gcash_number) || NOT_SPECIFIED;

    const evidence = parseJsonObject(loanData.verification_evidence);
    const dbPhotos = evidence?.photos && typeof evidence.photos === 'object' ? evidence.photos : null;
    const transferredAt = formatDateTime(evidence?.transferred_at);
    const receivedAt = formatDateTime(evidence?.received_at);
    const createdAtText = formatDateTime(loanData.created_at);
    const termsAcceptedAt = formatDateTime(loanData.terms_accepted_at);

    const sigs = parseJsonObject(loanData.signature_data);
    const lenderSigData = sigs?.lender || null;
    const borrowerSigData = sigs?.borrower || null;

    const principalVal = loanData.principal_amount ?? loanData.amount;
    const principalText = formatPhp(principalVal);
    const processingFeeText = formatPhp(loanData.processing_fee);
    const netProceedsText = formatPhp(loanData.net_proceeds);
    const interestRateText = formatRate(loanData.interest_rate);
    const totalInterestText = formatPhp(loanData.total_interest);
    const totalRepayText = formatPhp(loanData.repay_amount);
    const termDaysText =
      loanData.term_days !== null && loanData.term_days !== undefined
        ? `${loanData.term_days} days (${loanData.term_days}일)`
        : NOT_SPECIFIED;
    const installmentText =
      loanData.installment_count !== null &&
      loanData.installment_count !== undefined &&
      loanData.installment_amount !== null &&
      loanData.installment_amount !== undefined
        ? `${loanData.installment_count}회 / ${formatPhp(loanData.installment_amount)}`
        : loanData.installment_count !== null && loanData.installment_count !== undefined
          ? `${loanData.installment_count}회`
          : NOT_SPECIFIED;
    const dueDateText = loanData.due_date ? String(loanData.due_date) : NOT_SPECIFIED;
    const penaltyInterestText = formatRate(loanData.penalty_interest_rate);
    const lateFeeText = formatPhp(loanData.late_fee);
    const prepaymentText = formatTextOrMissing(loanData.prepayment_terms);
    const defaultTermsText = formatTextOrMissing(loanData.default_terms);
    const collectionTermsText = formatTextOrMissing(loanData.collection_terms);
    const descriptionText = formatTextOrMissing(loanData.description);
    const schedule = parseSchedule(loanData.repayment_schedule);

    // 5. PDF 초기화 및 폰트/서명/로고 로드
    const pdfDoc = await PDFDocument.create();
    pdfDoc.registerFontkit(fontkit);
    const fontBytes = await getFontBytes();
    const font = await pdfDoc.embedFont(fontBytes);

    let logoImg: PDFImage | null = null;
    try {
      const logoCandidates = [
        path.join(process.cwd(), 'public', 'icon-192.png'),
        path.join(process.cwd(), 'public', 'android-192.png'),
        path.join(process.cwd(), 'DOC', 'android.png'),
      ];
      for (const candidate of logoCandidates) {
        if (fs.existsSync(candidate)) {
          logoImg = await pdfDoc.embedPng(fs.readFileSync(candidate));
          break;
        }
      }
    } catch (e) {
      console.error('[PDF API] Logo load error:', e);
    }

    const lenderSigImg = await embedBase64Image(pdfDoc, lenderSigData);
    const borrowerSigImg = await embedBase64Image(pdfDoc, borrowerSigData);

    // 공통 스타일
    const PAGE_W = 595.28; // A4
    const PAGE_H = 841.89;
    const MARGIN = 40;
    const CONTENT_W = PAGE_W - MARGIN * 2;
    const primaryColor = rgb(0.12, 0.23, 0.54);
    const textColor = rgb(0.06, 0.09, 0.16);
    const grayColor = rgb(0.39, 0.45, 0.55);
    const redColor = rgb(0.75, 0.12, 0.22);
    const borderGray = rgb(0.86, 0.89, 0.93);
    const bgLight = rgb(0.97, 0.98, 0.99);
    const bgWarn = rgb(0.99, 0.95, 0.95);

    const drawHeader = (page: PDFPage, titleEn: string, titleKo: string): number => {
      page.drawText(titleEn, { x: MARGIN, y: PAGE_H - 48, size: 16, font, color: primaryColor });
      page.drawText(titleKo, { x: MARGIN, y: PAGE_H - 66, size: 11, font, color: textColor });
      page.drawText(`Loan ID: ${id}  |  Status: ${loanData.status || '-'}  |  Created: ${createdAtText}`, {
        x: MARGIN,
        y: PAGE_H - 82,
        size: 7.5,
        font,
        color: grayColor,
      });
      if (logoImg) {
        page.drawImage(logoImg, { x: PAGE_W - MARGIN - 38, y: PAGE_H - 76, width: 38, height: 38 });
      }
      page.drawLine({
        start: { x: MARGIN, y: PAGE_H - 92 },
        end: { x: PAGE_W - MARGIN, y: PAGE_H - 92 },
        thickness: 1.5,
        color: primaryColor,
      });
      return PAGE_H - 110;
    };

    const drawFooter = (page: PDFPage, label: string) => {
      page.drawText(`MUtang Legal Document  |  ${label}`, {
        x: MARGIN,
        y: 22,
        size: 7,
        font,
        color: grayColor,
      });
    };

    const drawSignatureSection = (page: PDFPage, yTop: number) => {
      const boxH = 100;
      const boxW = (CONTENT_W - 16) / 2;
      const yBox = yTop - boxH;

      // 채권자 서명
      page.drawRectangle({ x: MARGIN, y: yBox, width: boxW, height: boxH, borderColor: borderGray, borderWidth: 1, color: bgLight });
      page.drawText('Lender Signature / 대출자(채권자) 서명', { x: MARGIN + 10, y: yBox + boxH - 16, size: 8, font, color: grayColor });
      if (lenderSigImg) {
        page.drawImage(lenderSigImg, { x: MARGIN + 20, y: yBox + 26, width: boxW - 40, height: 50 });
      } else {
        page.drawText(NOT_SPECIFIED, { x: MARGIN + 12, y: yBox + 46, size: 8, font, color: grayColor });
      }
      page.drawText(`${lenderName}`, { x: MARGIN + 10, y: yBox + 10, size: 8.5, font, color: textColor });

      // 채무자 서명
      const rx = MARGIN + boxW + 16;
      page.drawRectangle({ x: rx, y: yBox, width: boxW, height: boxH, borderColor: borderGray, borderWidth: 1, color: bgLight });
      page.drawText('Borrower Signature / 채무자 서명', { x: rx + 10, y: yBox + boxH - 16, size: 8, font, color: grayColor });
      if (borrowerSigImg) {
        page.drawImage(borrowerSigImg, { x: rx + 20, y: yBox + 26, width: boxW - 40, height: 50 });
      } else {
        page.drawText(NOT_SPECIFIED, { x: rx + 12, y: yBox + 46, size: 8, font, color: grayColor });
      }
      page.drawText(`${borrowerName}`, { x: rx + 10, y: yBox + 10, size: 8.5, font, color: textColor });
    };

    const drawSecNotice = (page: PDFPage, yTop: number): number => {
      const notices = [
        '[필리핀 법규 및 SEC 안내 / Legal & SEC Interest Cap Notice]',
        '1. 이자 지급은 반드시 서면으로 명시 합의된 경우에만 효력이 있습니다 (Interest shall be payable only when expressly stipulated in writing - Civil Code Art. 1956).',
        '2. 과도하거나 비양심적인 이율은 필리핀 법원 및 SEC 규정에 따라 무효 또는 감경될 수 있으며, 본 플랫폼은 이자율과 연체이자율 모두 연 6% 상한을 적용합니다 (Excessive rates may be void; capped at 6% per annum on MUtang).',
        '3. 연체료(Late Payment Fee)는 원금의 5% 이내 정액으로 제한됩니다.',
      ];
      const boxLines: string[] = [];
      for (const n of notices) {
        boxLines.push(...wrapText(n, font, 7.2, CONTENT_W - 20));
      }
      const lineH = 10.5;
      const boxH = boxLines.length * lineH + 14;
      const yBox = yTop - boxH;

      page.drawRectangle({ x: MARGIN, y: yBox, width: CONTENT_W, height: boxH, color: bgWarn, borderColor: redColor, borderWidth: 0.7 });
      let yText = yTop - 13;
      boxLines.forEach((line, idx) => {
        page.drawText(line, { x: MARGIN + 10, y: yText, size: 7.2, font, color: idx === 0 ? redColor : textColor });
        yText -= lineH;
      });
      return yBox - 10;
    };

    const drawKeyValueTable = (
      startPage: PDFPage,
      startY: number,
      rows: Array<{ label: string; value: string; highlight?: boolean }>,
      footerLabel: string
    ): { page: PDFPage; y: number } => {
      let page = startPage;
      let y = startY;
      const labelW = 195;
      const valueW = CONTENT_W - labelW;

      for (const row of rows) {
        const valueLines = wrapText(row.value, font, 8.3, valueW - 14);
        const labelLines = wrapText(row.label, font, 8, labelW - 14);
        const rowLines = Math.max(valueLines.length, labelLines.length, 1);
        const rowH = Math.max(20, rowLines * 11 + 8);

        if (y - rowH < 52) {
          drawFooter(page, footerLabel);
          page = pdfDoc.addPage([PAGE_W, PAGE_H]);
          y = drawHeader(page, 'Loan Agreement (Continued)', '대출 계약서 (계속)');
        }

        page.drawRectangle({
          x: MARGIN,
          y: y - rowH,
          width: labelW,
          height: rowH,
          color: bgLight,
          borderColor: borderGray,
          borderWidth: 0.6,
        });
        page.drawRectangle({
          x: MARGIN + labelW,
          y: y - rowH,
          width: valueW,
          height: rowH,
          borderColor: borderGray,
          borderWidth: 0.6,
        });

        let ly = y - 12;
        for (const line of labelLines) {
          page.drawText(line, { x: MARGIN + 7, y: ly, size: 8, font, color: grayColor });
          ly -= 11;
        }
        let vy = y - 12;
        for (const line of valueLines) {
          page.drawText(line, { x: MARGIN + labelW + 7, y: vy, size: 8.3, font, color: row.highlight ? primaryColor : textColor });
          vy -= 11;
        }

        y -= rowH;
      }

      return { page, y };
    };

    const drawScheduleTable = (startPage: PDFPage, startY: number, items: ScheduleItem[], footerLabel: string): { page: PDFPage; y: number } => {
      let page = startPage;
      let y = startY;
      const cols = [
        { title: 'No. / 회차', x: MARGIN, w: 62 },
        { title: 'Due Date / 납부일', x: MARGIN + 62, w: 120 },
        { title: 'Principal / 원금', x: MARGIN + 182, w: 111 },
        { title: 'Interest / 이자', x: MARGIN + 293, w: 111 },
        { title: 'Total / 합계', x: MARGIN + 404, w: 111.28 },
      ];

      const drawTableHeader = () => {
        page.drawRectangle({ x: MARGIN, y: y - 22, width: CONTENT_W, height: 22, color: primaryColor });
        for (const c of cols) {
          page.drawText(c.title, { x: c.x + 6, y: y - 14, size: 7.8, font, color: rgb(1, 1, 1) });
        }
        y -= 22;
      };

      if (items.length === 0) {
        page.drawRectangle({ x: MARGIN, y: y - 24, width: CONTENT_W, height: 24, color: bgLight, borderColor: borderGray, borderWidth: 0.6 });
        page.drawText(`Repayment Schedule / 상환 일정표: ${NOT_SPECIFIED}`, { x: MARGIN + 8, y: y - 15, size: 8.2, font, color: grayColor });
        return { page, y: y - 32 };
      }

      const [colNo, colDue, colPrin, colInt, colTotal] = cols as [
        { title: string; x: number; w: number },
        { title: string; x: number; w: number },
        { title: string; x: number; w: number },
        { title: string; x: number; w: number },
        { title: string; x: number; w: number },
      ];

      drawTableHeader();
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (!item) continue;
        const rowH = 19;
        if (y - rowH < 52) {
          drawFooter(page, footerLabel);
          page = pdfDoc.addPage([PAGE_W, PAGE_H]);
          y = drawHeader(page, 'Repayment Schedule (Continued)', '상환 일정표 (계속)');
          drawTableHeader();
        }
        if (i % 2 === 1) {
          page.drawRectangle({ x: MARGIN, y: y - rowH, width: CONTENT_W, height: rowH, color: bgLight });
        }
        page.drawRectangle({ x: MARGIN, y: y - rowH, width: CONTENT_W, height: rowH, borderColor: borderGray, borderWidth: 0.4 });
        page.drawText(String(item.no), { x: colNo.x + 8, y: y - 13, size: 8, font, color: textColor });
        page.drawText(item.dueDate, { x: colDue.x + 6, y: y - 13, size: 8, font, color: textColor });
        page.drawText(formatPhp(item.principal), { x: colPrin.x + 6, y: y - 13, size: 7.8, font, color: textColor });
        page.drawText(formatPhp(item.interest), { x: colInt.x + 6, y: y - 13, size: 7.8, font, color: textColor });
        page.drawText(formatPhp(item.total), { x: colTotal.x + 6, y: y - 13, size: 7.8, font, color: primaryColor });
        y -= rowH;
      }

      return { page, y: y - 10 };
    };

    // 6-1. 대출 계약서 (Loan Agreement) - 필수 14개 항목 모두 영문+한글 병기
    if (docType === 'all' || docType === 'loan_agreement') {
      let page = pdfDoc.addPage([PAGE_W, PAGE_H]);
      let y = drawHeader(page, 'Loan Agreement', '대출 계약서');

      // 당사자 요약
      page.drawRectangle({ x: MARGIN, y: y - 58, width: CONTENT_W, height: 58, color: bgLight, borderColor: borderGray, borderWidth: 0.8 });
      page.drawText(`Lender / 대출자(채권자): ${lenderName}  |  Phone: ${lenderPhone}  |  GCash: ${lenderGcash}`, {
        x: MARGIN + 10,
        y: y - 18,
        size: 8.5,
        font,
        color: textColor,
      });
      page.drawText(`Borrower / 채무자: ${borrowerName}  |  Phone: ${borrowerPhone}  |  GCash: ${borrowerGcash}`, {
        x: MARGIN + 10,
        y: y - 34,
        size: 8.5,
        font,
        color: textColor,
      });
      page.drawText(`Terms Accepted At / 약정 동의 시각: ${termsAcceptedAt}  |  Description / 거래 내용: ${descriptionText}`, {
        x: MARGIN + 10,
        y: y - 49,
        size: 7.8,
        font,
        color: grayColor,
      });
      y -= 68;

      const contractRows = [
        { label: '1. Principal Amount\n대출 원금', value: principalText, highlight: true },
        { label: '2. Net Loan Proceeds\n실제 지급액 (처리비 차감 후)', value: `${netProceedsText} (Processing Fee / 처리비: ${processingFeeText})` },
        { label: '3. Interest Rate (per annum %)\n이자율 (연 %)', value: interestRateText, highlight: true },
        { label: '4. Total Interest\n총 이자액', value: totalInterestText },
        { label: '5. Loan Term\n대출 기간', value: termDaysText },
        { label: '6. Installment Amount\n상환 횟수 및 금액', value: `${installmentText}  |  Total Repayment / 총 상환액: ${totalRepayText}` },
        { label: '7. Payment Due Date\n최종 상환 날짜 (상환 일정표 참조)', value: dueDateText, highlight: true },
        { label: '8. Penalty Interest\n연체이자 (연 %)', value: penaltyInterestText },
        { label: '9. Late Payment Fee\n연체료 (정액)', value: lateFeeText },
        { label: '10. Prepayment Terms\n중도상환 조건', value: prepaymentText },
        { label: '11. Default Terms\n채무불이행 조건', value: defaultTermsText },
        { label: '12. Collection Terms\n채권 회수 조건', value: collectionTermsText },
        { label: '13. Lender Signature\n대출자 서명', value: lenderSigImg ? `Signed / 서명 완료 (${lenderName})` : NOT_SPECIFIED },
        { label: '14. Borrower Signature\n채무자 서명', value: borrowerSigImg ? `Signed / 서명 완료 (${borrowerName})` : NOT_SPECIFIED },
      ];

      const res = drawKeyValueTable(page, y, contractRows, 'Loan Agreement');
      page = res.page;
      y = res.y - 10;

      // 상환 일정표 요약 포함
      if (y < 140) {
        drawFooter(page, 'Loan Agreement');
        page = pdfDoc.addPage([PAGE_W, PAGE_H]);
        y = drawHeader(page, 'Loan Agreement - Schedule & Signatures', '대출 계약서 - 상환 일정표 및 서명');
      }
      page.drawText('Repayment Schedule Summary / 상환 일정표', { x: MARGIN, y: y - 4, size: 9.5, font, color: primaryColor });
      const schedRes = drawScheduleTable(page, y - 14, schedule, 'Loan Agreement');
      page = schedRes.page;
      y = schedRes.y;

      if (y < 210) {
        drawFooter(page, 'Loan Agreement');
        page = pdfDoc.addPage([PAGE_W, PAGE_H]);
        y = drawHeader(page, 'Loan Agreement - Legal Notice & Signatures', '대출 계약서 - 법규 안내 및 서명');
      }
      y = drawSecNotice(page, y);
      drawSignatureSection(page, y);
      drawFooter(page, 'Loan Agreement');
    }

    // 6-2. 차용증 (Promissory Note)
    if (docType === 'all' || docType === 'promissory_note') {
      const page = pdfDoc.addPage([PAGE_W, PAGE_H]);
      let y = drawHeader(page, 'Promissory Note', '차용증');

      const noteParagraphs = [
        `For value received, I, ${borrowerName} (Borrower / 채무자), unconditionally promise to pay to the order of ${lenderName} (Lender / 대출자), the Principal Amount of ${principalText}, together with agreed interest at ${interestRateText} (Total Interest / 총 이자액: ${totalInterestText}), making a Total Repayment of ${totalRepayText}.`,
        `본인 ${borrowerName}(채무자)은 대출자 ${lenderName}로부터 대출 원금 ${principalText}을(를) 정히 차용하였으며, 약정 이자율 ${interestRateText}(총 이자액 ${totalInterestText})을(를) 포함하여 총 ${totalRepayText}을(를) 아래 조건에 따라 틀림없이 상환할 것을 약속합니다.`,
      ];

      for (const para of noteParagraphs) {
        const lines = wrapText(para, font, 9, CONTENT_W - 16);
        const boxH = lines.length * 14 + 14;
        page.drawRectangle({ x: MARGIN, y: y - boxH, width: CONTENT_W, height: boxH, color: bgLight, borderColor: borderGray, borderWidth: 0.7 });
        let ty = y - 15;
        for (const line of lines) {
          page.drawText(line, { x: MARGIN + 8, y: ty, size: 9, font, color: textColor });
          ty -= 14;
        }
        y -= boxH + 10;
      }

      const noteRows = [
        { label: 'Principal Amount / 대출 원금', value: principalText, highlight: true },
        { label: 'Interest Rate / 이자율 (연 %)', value: interestRateText },
        { label: 'Total Interest / 총 이자액', value: totalInterestText },
        { label: 'Loan Term / 대출 기간', value: termDaysText },
        { label: 'Installment Amount / 상환 횟수 및 금액', value: installmentText },
        { label: 'Final Payment Due Date / 최종 만기일', value: dueDateText, highlight: true },
        { label: 'Penalty Interest / 연체이자', value: penaltyInterestText },
        { label: 'Late Payment Fee / 연체료', value: lateFeeText },
        { label: 'Default & Collection Terms / 채무불이행·회수 조건', value: `${defaultTermsText} / ${collectionTermsText}` },
      ];
      const res = drawKeyValueTable(page, y, noteRows, 'Promissory Note');
      y = drawSecNotice(res.page, res.y - 12);
      drawSignatureSection(res.page, y);
      drawFooter(res.page, 'Promissory Note');
    }

    // 6-3. 상환 일정표 (Repayment Schedule)
    if (docType === 'all' || docType === 'repayment_schedule') {
      let page = pdfDoc.addPage([PAGE_W, PAGE_H]);
      let y = drawHeader(page, 'Repayment Schedule', '상환 일정표');

      page.drawRectangle({ x: MARGIN, y: y - 42, width: CONTENT_W, height: 42, color: bgLight, borderColor: borderGray, borderWidth: 0.8 });
      page.drawText(`Principal / 원금: ${principalText}   |   Interest / 이자: ${totalInterestText} (${interestRateText})`, {
        x: MARGIN + 10,
        y: y - 16,
        size: 8.5,
        font,
        color: textColor,
      });
      page.drawText(`Total Repayment / 총 상환액: ${totalRepayText}   |   Installments / 회차: ${installmentText}   |   Due / 만기: ${dueDateText}`, {
        x: MARGIN + 10,
        y: y - 32,
        size: 8.2,
        font,
        color: primaryColor,
      });
      y -= 54;

      const schedRes = drawScheduleTable(page, y, schedule, 'Repayment Schedule');
      page = schedRes.page;
      y = schedRes.y - 8;

      if (y < 210) {
        drawFooter(page, 'Repayment Schedule');
        page = pdfDoc.addPage([PAGE_W, PAGE_H]);
        y = drawHeader(page, 'Repayment Schedule - Legal Notice & Signatures', '상환 일정표 - 법규 안내 및 서명');
      }
      y = drawSecNotice(page, y);
      drawSignatureSection(page, y);
      drawFooter(page, 'Repayment Schedule');
    }

    // 6-4. 대출금 수령 확인서 (Acknowledgment of Receipt)
    if (docType === 'all' || docType === 'acknowledgment_of_receipt') {
      const page = pdfDoc.addPage([PAGE_W, PAGE_H]);
      let y = drawHeader(page, 'Acknowledgment of Receipt', '대출금 수령 확인서');

      const ackText =
        `I, ${borrowerName} (Borrower / 채무자), hereby confirm and acknowledge that I have actually received the Net Loan Proceeds of ${netProceedsText} from ${lenderName} (Lender / 대출자) pursuant to the Loan Agreement identified above.\n\n` +
        `본인 ${borrowerName}(채무자)은 위 대출 계약에 따라 대출자 ${lenderName}로부터 실제 지급액 ${netProceedsText}을(를) 이상 없이 수령하였음을 확인합니다.`;
      const ackLines = wrapText(ackText, font, 9.2, CONTENT_W - 20);
      const ackBoxH = ackLines.length * 14 + 20;
      page.drawRectangle({ x: MARGIN, y: y - ackBoxH, width: CONTENT_W, height: ackBoxH, color: bgLight, borderColor: borderGray, borderWidth: 0.8 });
      let ay = y - 16;
      for (const line of ackLines) {
        page.drawText(line, { x: MARGIN + 10, y: ay, size: 9.2, font, color: textColor });
        ay -= 14;
      }
      y -= ackBoxH + 14;

      const ackRows = [
        { label: 'Principal Amount / 대출 원금', value: principalText },
        { label: 'Processing Fee / 선공제 처리비', value: processingFeeText },
        { label: 'Net Loan Proceeds / 실제 지급액', value: netProceedsText, highlight: true },
        { label: 'Transfer Completed At / 송금 일시', value: transferredAt },
        { label: 'Receipt Confirmed At / 수령 확인 일시', value: receivedAt },
        { label: 'Payment Method / 지급·상환 수단', value: formatTextOrMissing(loanData.payment_method) },
        { label: 'Payment Reference / 거래 참조 번호', value: formatTextOrMissing(loanData.payment_reference) },
        { label: 'Lender GCash / 대출자 GCash', value: lenderGcash },
        { label: 'Borrower GCash / 채무자 GCash', value: borrowerGcash },
      ];
      const res = drawKeyValueTable(page, y, ackRows, 'Acknowledgment of Receipt');
      y = Math.max(res.y - 24, 150);
      drawSignatureSection(res.page, y);
      drawFooter(res.page, 'Acknowledgment of Receipt');
    }

    // 6-5. DB 저장 신원 증빙 사진 페이지 (body.photos는 완전히 무시)
    const renderEvidencePage = async (titleEn: string, titleKo: string, personPhotos: Record<string, unknown> | null) => {
      if (!personPhotos || typeof personPhotos !== 'object') return;
      const keys = ['front1', 'back1', 'front2', 'back2', 'selfie'];
      const hasAny = keys.some((k) => Boolean(personPhotos[k]));
      if (!hasAny) return;

      const page = pdfDoc.addPage([PAGE_W, PAGE_H]);
      let y = drawHeader(page, titleEn, titleKo);

      const photoLabels: Record<string, string> = {
        front1: 'ID FRONT 1 / 신분증 앞면 1',
        back1: 'ID BACK 1 / 신분증 뒷면 1',
        front2: 'ID FRONT 2 / 신분증 앞면 2',
        back2: 'ID BACK 2 / 신분증 뒷면 2',
        selfie: 'SELFIE / 본인 셀피',
      };

      const cardW = 160;
      const cardH = 160;
      const gap = 17;
      let xPos = MARGIN;
      let yPos = y - cardH - 8;

      for (const key of keys) {
        const img = await embedImageFromStorage(pdfDoc, personPhotos[key]);
        if (!img) continue;

        if (yPos < 50) {
          drawFooter(page, titleEn);
          break;
        }
        page.drawRectangle({ x: xPos, y: yPos, width: cardW, height: cardH, borderColor: borderGray, borderWidth: 1, color: bgLight });
        page.drawImage(img, { x: xPos + 8, y: yPos + 28, width: cardW - 16, height: cardH - 38 });
        page.drawText(photoLabels[key] || key, { x: xPos + 8, y: yPos + 10, size: 7.2, font, color: grayColor });

        xPos += cardW + gap;
        if (xPos + cardW > PAGE_W - MARGIN + 2) {
          xPos = MARGIN;
          yPos -= cardH + gap;
        }
      }
      drawFooter(page, titleEn);
    };

    if ((docType === 'all' || docType === 'loan_agreement') && dbPhotos) {
      if (dbPhotos.lender || dbPhotos.borrower) {
        await renderEvidencePage('Lender Identity Evidence', '대출자 신원 증빙', dbPhotos.lender || null);
        await renderEvidencePage('Borrower Identity Evidence', '채무자 신원 증빙', dbPhotos.borrower || null);
      } else {
        await renderEvidencePage('Identity Evidence', '신원 증빙 자료', dbPhotos);
      }
    }

    const pdfBytes = await pdfDoc.save();
    const safePrefix = docType === 'all' ? 'Agreement' : `MUtang_${docType}`;
    return new NextResponse(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${safePrefix}_${id}.pdf"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    console.error('[PDF API] Generation error:', error);
    return NextResponse.json({ error: 'Failed to generate PDF' }, { status: 500 });
  }
}
