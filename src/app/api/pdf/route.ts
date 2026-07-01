import { NextRequest, NextResponse } from 'next/server';
import { PDFDocument, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import fs from 'fs';
import path from 'path';

// 폰트 바이너리 캐시
let cachedFontBytes: ArrayBuffer | null = null;

async function getFontBytes() {
  if (cachedFontBytes) return cachedFontBytes;
  
  const localFontPath = path.join(process.cwd(), 'public', 'NotoSansCJKkr-Regular.otf');
  
  // Try to load from local file cache first to prevent slow fetches
  if (fs.existsSync(localFontPath)) {
    try {
      const buffer = fs.readFileSync(localFontPath);
      cachedFontBytes = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
      return cachedFontBytes;
    } catch (e) {
      console.error('Failed to read local font cache:', e);
    }
  }

  // Google Fonts or Github fallback with auto local caching
  const fontUrl = 'https://raw.githubusercontent.com/notofonts/noto-cjk/main/Sans/OTF/Korean/NotoSansCJKkr-Regular.otf';
  try {
    const res = await fetch(fontUrl);
    if (!res.ok) {
      throw new Error(`Font server returned status: ${res.status}`);
    }
    const arrayBuffer = await res.arrayBuffer();
    cachedFontBytes = arrayBuffer;
    
    // Save to local cache asynchronously for next requests
    try {
      const dir = path.dirname(localFontPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(localFontPath, Buffer.from(arrayBuffer));
    } catch (writeErr) {
      console.error('Failed to write local font cache:', writeErr);
    }
    
    return cachedFontBytes;
  } catch (error) {
    console.error('Failed to download Noto Sans CJK KR font from primary URL:', error);
    const fallbackUrl = 'https://fonts.gstatic.com/s/notosanskr/v35/yGy47oWpbf3gURWgcQ2oO7mRL1A.ttf';
    try {
      const fallbackRes = await fetch(fallbackUrl);
      if (!fallbackRes.ok) {
        throw new Error(`Fallback returned status: ${fallbackRes.status}`);
      }
      const arrayBuffer = await fallbackRes.arrayBuffer();
      cachedFontBytes = arrayBuffer;
      
      // Save fallback to local cache
      try {
        const dir = path.dirname(localFontPath);
        if (!fs.existsSync(dir)) {
          fs.mkdirSync(dir, { recursive: true });
        }
        fs.writeFileSync(localFontPath, Buffer.from(arrayBuffer));
      } catch (writeErr) {
        console.error('Failed to write local font cache for fallback:', writeErr);
      }
      
      return cachedFontBytes;
    } catch (fallbackError) {
      console.error('Failed to download Noto Sans KR font from fallback URL:', fallbackError);
      throw new Error('Failed to download Noto Sans KR font from all URLs');
    }
  }
}

// 외부 이미지 임베딩 (서버에서 가져오므로 CORS 문제 없음)
async function embedImageFromUrl(pdfDoc: PDFDocument, url: string) {
  if (!url) {
    return null;
  }
  if (url.startsWith('data:') || url.includes('base64,')) {
    return await embedBase64Image(pdfDoc, url);
  }
  try {
    const res = await fetch(url);
    if (!res.ok) {
      console.error(`[embedImageFromUrl] Failed to fetch image: status=${res.status}, url=${url}`);
      return null;
    }
    const arrayBuffer = await res.arrayBuffer();
    
    // URL 확장자 또는 Content-Type 기반으로 png/jpg 판별
    const contentType = res.headers.get('content-type') || '';
    if (url.toLowerCase().endsWith('.png') || contentType.includes('image/png')) {
      return await pdfDoc.embedPng(arrayBuffer);
    } else {
      return await pdfDoc.embedJpg(arrayBuffer);
    }
  } catch (e) {
    console.error('[embedImageFromUrl] Failed to embed image from url:', url, e);
    return null;
  }
}

// base64 서명 이미지 임베딩
async function embedBase64Image(pdfDoc: PDFDocument, base64Data: string) {
  if (!base64Data) {
    return null;
  }
  try {
    let base64Str = base64Data;
    let isPng = true; // 기본값 png로 세팅

    if (base64Data.includes(',')) {
      const parts = base64Data.split(',');
      base64Str = parts[1] ?? '';
      const header = parts[0];
      if (header?.includes('image/jpeg') || header?.includes('image/jpg')) {
        isPng = false;
      }
    } else {
      // data: 접두사가 없는 경우 데이터 내용을 통해 png 여부 간이 판별
      if (base64Data.startsWith('/9j/')) {
        isPng = false; // JPEG magic number
      }
    }

    const buffer = Buffer.from(base64Str, 'base64');
    if (isPng) {
      return await pdfDoc.embedPng(buffer);
    } else {
      return await pdfDoc.embedJpg(buffer);
    }
  } catch (e) {
    console.error('[embedBase64Image] Failed to embed base64 image:', e);
    return null;
  }
}

// 텍스트 자동 줄바꿈 헬퍼
function wrapText(text: string, font: any, fontSize: number, maxWidth: number): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let currentLine = '';

  for (const word of words) {
    const testLine = currentLine ? `${currentLine} ${word}` : word;
    const width = font.widthOfTextAtSize(testLine, fontSize);
    if (width > maxWidth) {
      if (currentLine) lines.push(currentLine);
      currentLine = word;
    } else {
      currentLine = testLine;
    }
  }
  if (currentLine) {
    lines.push(currentLine);
  }
  return lines;
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    
    // Authorization 헤더에서 사용자 토큰 추출
    const authHeader = req.headers.get('Authorization');
    const userToken = authHeader?.replace('Bearer ', '') || null;
    
    let {
      id,
      lang,
      lenderName,
      lenderPhone,
      borrowerName,
      transactionDate,
      amount,
      interestRate,
      repayAmount,
      dueDate,
      localTitle,
      enTitle,
      localDescription,
      enDescription,
      localPolicy,
      enPolicy,
      localDisclaimer,
      enDisclaimer,
      lenderSig,
      borrowerSig,
      photos,
      transferredAt,
      receivedAt,
      labels
    } = body;

    console.log('[PDF API] Received payload:', {
      id,
      lang,
      lenderName,
      borrowerName,
      hasPhotosPayload: !!photos,
      photosKeys: photos ? Object.keys(photos) : []
    });

    // photos가 모두 null이거나 id가 있으면 Supabase DB에서 직접 조회하여 폴백 및 상태 검증
    let dbLenderSig = lenderSig;
    let dbBorrowerSig = borrowerSig;
    let isPendingSignature = false;

    if (id) {
      try {
        const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
        const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
        const supabase = createSupabaseClient(supabaseUrl, supabaseKey, {
          global: { headers: userToken ? { Authorization: `Bearer ${userToken}` } : {} }
        });
        
        // Query loan and related profiles in a single query
        const { data: loanData, error: loanError } = await supabase
          .from('loans')
          .select('status, verification_evidence, signature_data, lender_id, borrower_id, amount, repay_amount, description, due_date, created_at, lender:profiles!loans_lender_id_fkey(full_name, phone_number, gcash_number), borrower:profiles!loans_borrower_id_fkey(full_name, phone_number, gcash_number)')
          .eq('id', id)
          .single();

        if (loanError || !loanData) {
          console.error('[PDF API] DB Loan Load Error or Unauthenticated:', loanError);
          return NextResponse.json(
            { error: 'Failed to authorize or verify the loan record from DB.' },
            { status: 403 }
          );
        }
        
        let dbLenderGcash = '';
        let dbBorrowerGcash = '';

        if (loanData) {
          console.log('[PDF API] DB Load Success. status:', loanData.status);
          
          // Force binding database values to prevent client-side forgery
          amount = `₱${Number(loanData.amount).toFixed(2)}`;
          repayAmount = loanData.repay_amount ? `₱${Number(loanData.repay_amount).toFixed(2)}` : '-';
          
          if (loanData.amount && loanData.repay_amount && Number(loanData.amount) > 0) {
            const interest = ((Number(loanData.repay_amount) - Number(loanData.amount)) / Number(loanData.amount)) * 100;
            interestRate = `${interest.toFixed(1)}%`;
          } else {
            interestRate = '-';
          }
          
          dueDate = loanData.due_date || '-';
          localDescription = loanData.description || '-';
          enDescription = loanData.description || '-';
          
          if (loanData.created_at) {
            const cDate = new Date(loanData.created_at);
            transactionDate = cDate.toISOString().replace('T', ' ').substring(0, 16);
          }
          
          const dbLender: any = Array.isArray(loanData.lender) ? loanData.lender[0] : loanData.lender;
          const dbBorrower: any = Array.isArray(loanData.borrower) ? loanData.borrower[0] : loanData.borrower;

          lenderName = dbLender?.full_name || '-';
          lenderPhone = dbLender?.phone_number || '-';
          borrowerName = dbBorrower?.full_name || '-';
          
          dbLenderGcash = dbLender?.gcash_number || '';
          dbBorrowerGcash = dbBorrower?.gcash_number || '';

          if (['pending_signature', 'waiting_transfer', 'waiting_receipt'].includes(loanData.status)) {
            isPendingSignature = true;
          }
          let evidence = loanData.verification_evidence;
          if (typeof evidence === 'string') {
            try { evidence = JSON.parse(evidence); } catch { evidence = null; }
          }
          if (evidence) {
            if (evidence.photos) {
              photos = evidence.photos;
            }
            if (evidence.transferred_at && !transferredAt) {
              const formattedDate = new Date(evidence.transferred_at);
              transferredAt = formattedDate.toISOString().replace('T', ' ').substring(0, 16);
            }
            if (evidence.received_at && !receivedAt) {
              const formattedDate = new Date(evidence.received_at);
              receivedAt = formattedDate.toISOString().replace('T', ' ').substring(0, 16);
            }
          }
          // 서명도 DB에서 폴백
          if (!lenderSig || !borrowerSig) {
            let sigs = loanData.signature_data;
            if (typeof sigs === 'string') {
              try { sigs = JSON.parse(sigs); } catch { sigs = null; }
            }
            dbLenderSig = sigs?.lender || lenderSig;
            dbBorrowerSig = sigs?.borrower || borrowerSig;
          }
        }
        
        // 최종 주입용 변수로 정의
        body.dbLenderGcash = dbLenderGcash;
        body.dbBorrowerGcash = dbBorrowerGcash;
      } catch (dbErr) {
        console.error('[PDF API] DB fallback error:', dbErr);
        return NextResponse.json({ error: 'Internal server error validating PDF parameters.' }, { status: 500 });
      }
    }

    if (isPendingSignature) {
      return NextResponse.json(
        { error: 'PDF is not available before the transaction is fully signed and verified.' },
        { status: 403 }
      );
    }

    // DB 폴백 서명 적용
    if (dbLenderSig && !lenderSig) lenderSig = dbLenderSig;
    if (dbBorrowerSig && !borrowerSig) borrowerSig = dbBorrowerSig;

    // 다국어 기본값 세팅
    const defaultLabels = {
      lender: '채권자',
      borrower: '채무자',
      date: '거래 일자',
      termsTitle: '거래 조건 및 세부 규칙',
      principal: '원금',
      interest: '이율',
      repayment: '상환 총액',
      due: '만기일',
      lenderSignature: '채권자 서명',
      borrowerSignature: '채무자 서명',
      noSignature: '서명 미등록',
      description: '거래 내용',
      overdue: '연체 규정',
      transferStatus: '송수신 상태',
      transferCompleted: '송금 완료',
      receiptCompleted: '수령 완료'
    };
    const activeLabels = { ...defaultLabels, ...labels };

    // 1. PDF 도큐먼트 초기화 및 폰트 로드
    const pdfDoc = await PDFDocument.create();
    pdfDoc.registerFontkit(fontkit);
    const fontBytes = await getFontBytes();
    const font = await pdfDoc.embedFont(fontBytes);

    // GCash 데이터 바인딩
    const lenderGcash = body.dbLenderGcash || body.lenderGcash || '-';
    const borrowerGcash = body.dbBorrowerGcash || body.borrowerGcash || '-';

    // MUtang 로고 임베딩 (Vercel 및 로컬 호환)
    let logoImg: any = null;
    try {
      const primaryPath = path.join(process.cwd(), 'DOC', 'android.png');
      let logoBytes: Buffer | null = null;
      if (fs.existsSync(primaryPath)) {
        logoBytes = fs.readFileSync(primaryPath);
      } else {
        const secondaryPath = path.join(process.cwd(), 'public', 'pwa-512x512.png');
        if (fs.existsSync(secondaryPath)) {
          logoBytes = fs.readFileSync(secondaryPath);
        }
      }
      if (logoBytes) {
        logoImg = await pdfDoc.embedPng(logoBytes);
      }
    } catch (e) {
      console.error('[PDF API] Logo load or embed error:', e);
    }

    // 2. 공통 드로잉 스타일 도구
    const primaryColor = rgb(0.12, 0.23, 0.54); // #1e3a8a (Navy)
    const textColor = rgb(0.06, 0.09, 0.16); // #0f172a (Dark slate)
    const grayColor = rgb(0.39, 0.45, 0.55); // #64748b (Slate gray)
    const redColor = rgb(0.86, 0.11, 0.28); // #e11d48 (Rose)
    const borderGray = rgb(0.89, 0.91, 0.94); // #e2e8f0
    const lightBackground = rgb(0.97, 0.98, 0.99); // #f8fafc

    // 서명 이미지 미리 임베딩하여 공유
    const lenderSigImg = await embedBase64Image(pdfDoc, lenderSig);
    const borrowerSigImg = await embedBase64Image(pdfDoc, borrowerSig);

    const isEnglishOnly = lang === 'en';

    // ==========================================
    // 1페이지: 현지어 계약서 (한국어/타갈로그어 등) - 영어 선택 시 제외
    // ==========================================
    if (!isEnglishOnly) {
      const page1 = pdfDoc.addPage([612, 792]); // Letter 크기
      
      // 상단 타이틀 영역
      page1.drawText(localTitle || '외상거래 계약서 및 원장 기록', { x: 40, y: 720, size: 18, font, color: primaryColor });
      page1.drawText(`Transaction ID: ${id}`, { x: 40, y: 700, size: 8, font, color: grayColor });
      if (logoImg) {
        page1.drawImage(logoImg, { x: 520, y: 705, width: 45, height: 45 });
      }
      page1.drawLine({ start: { x: 40, y: 690 }, end: { x: 572, y: 690 }, thickness: 1.5, color: borderGray });

      // 당사자 인적 정보 박스 배경
      page1.drawRectangle({ x: 40, y: 560, width: 532, height: 115, color: lightBackground, borderColor: borderGray, borderWidth: 1 });
      
      // 당사자 정보 텍스트
      page1.drawText(`${activeLabels.lender}:`, { x: 55, y: 650, size: 10, font, color: grayColor });
      page1.drawText(`${lenderName || '-'} (GCash: ${lenderGcash})`, { x: 170, y: 650, size: 10, font, color: textColor });
      
      page1.drawText(`${activeLabels.borrower}:`, { x: 55, y: 630, size: 10, font, color: grayColor });
      page1.drawText(`${borrowerName || '-'} (GCash: ${borrowerGcash})`, { x: 170, y: 630, size: 10, font, color: textColor });
      
      page1.drawText(`${activeLabels.date}:`, { x: 55, y: 610, size: 10, font, color: grayColor });
      page1.drawText(`${transactionDate || '-'}`, { x: 170, y: 610, size: 10, font, color: textColor });

      // 송금 및 수령 완료 정보
      const transferStatusText = `${activeLabels.transferStatus}: ${activeLabels.transferCompleted} (${transferredAt || '-'}) / ${activeLabels.receiptCompleted} (${receivedAt || '-'})`;
      page1.drawText(transferStatusText, { x: 55, y: 590, size: 9, font, color: primaryColor });

      // 거래 조건 표 (Table)
      page1.drawText(activeLabels.termsTitle, { x: 40, y: 530, size: 12, font, color: textColor });
      
      // 표 헤더 배경
      page1.drawRectangle({ x: 40, y: 485, width: 532, height: 30, color: lightBackground, borderColor: borderGray, borderWidth: 1 });
      page1.drawText(activeLabels.principal, { x: 55, y: 497, size: 9, font, color: grayColor });
      page1.drawText(activeLabels.interest, { x: 180, y: 497, size: 9, font, color: grayColor });
      page1.drawText(activeLabels.repayment, { x: 300, y: 497, size: 9, font, color: grayColor });
      page1.drawText(activeLabels.due, { x: 450, y: 497, size: 9, font, color: grayColor });

      // 표 데이터
      page1.drawRectangle({ x: 40, y: 445, width: 532, height: 40, borderColor: borderGray, borderWidth: 1 });
      page1.drawText(amount || '-', { x: 55, y: 460, size: 11, font, color: textColor });
      page1.drawText(interestRate || '-', { x: 180, y: 460, size: 11, font, color: primaryColor });
      page1.drawText(repayAmount || '-', { x: 300, y: 460, size: 11, font, color: textColor });
      page1.drawText(dueDate || '-', { x: 450, y: 460, size: 11, font, color: redColor });

      // 상세 내용 및 연체 규정 박스
      page1.drawRectangle({ x: 40, y: 340, width: 532, height: 90, color: lightBackground, borderColor: borderGray, borderWidth: 1 });
      
      const wrappedLocalDesc = wrapText(`${activeLabels.description}: ${localDescription || '-'}`, font, 10, 500);
      let descY = 410;
      wrappedLocalDesc.slice(0, 2).forEach(line => {
        page1.drawText(line, { x: 55, y: descY, size: 10, font, color: textColor });
        descY -= 16;
      });

      const wrappedLocalPolicy = wrapText(`${activeLabels.overdue}: ${localPolicy || '-'}`, font, 10, 500);
      let policyY = descY - 6;
      wrappedLocalPolicy.slice(0, 2).forEach(line => {
        page1.drawText(line, { x: 55, y: policyY, size: 10, font, color: redColor });
        policyY -= 16;
      });

      // 법적 서약 및 고지 사항
      page1.drawRectangle({ x: 40, y: 210, width: 532, height: 115, color: lightBackground, borderColor: borderGray, borderWidth: 1 });
      const wrappedLocalDisclaimer = wrapText(localDisclaimer || '', font, 9, 500);
      let discLocalY = 300;
      wrappedLocalDisclaimer.slice(0, 6).forEach(line => {
        page1.drawText(line, { x: 55, y: discLocalY, size: 9, font, color: grayColor });
        discLocalY -= 14;
      });

      // 채권자 서명 박스
      page1.drawRectangle({ x: 40, y: 60, width: 250, height: 140, borderColor: borderGray, borderWidth: 1 });
      page1.drawText(activeLabels.lenderSignature, { x: 50, y: 180, size: 10, font, color: grayColor });
      if (lenderSigImg) {
        page1.drawImage(lenderSigImg, { x: 75, y: 90, width: 180, height: 65 });
      } else {
        page1.drawText(activeLabels.noSignature, { x: 120, y: 115, size: 10, font, color: grayColor });
      }
      page1.drawText(lenderName || '-', { x: 50, y: 70, size: 10, font, color: textColor });
      // 채무자 서명 박스
      page1.drawRectangle({ x: 322, y: 60, width: 250, height: 140, borderColor: borderGray, borderWidth: 1 });
      page1.drawText(activeLabels.borrowerSignature, { x: 332, y: 180, size: 10, font, color: grayColor });
      if (borrowerSigImg) {
        page1.drawImage(borrowerSigImg, { x: 357, y: 90, width: 180, height: 65 });
      } else {
        page1.drawText(activeLabels.noSignature, { x: 402, y: 115, size: 10, font, color: grayColor });
      }
      page1.drawText(borrowerName || '-', { x: 332, y: 70, size: 10, font, color: textColor });
    }

    // ==========================================
    // 2페이지 (영어 선택 시 1페이지): 영문 계약서 (English Version)
    // ==========================================
    const page2 = pdfDoc.addPage([612, 792]);
    
    // 상단 타이틀 영역
    page2.drawText(enTitle || 'Credit Transaction Agreement', { x: 40, y: 720, size: 18, font, color: primaryColor });
    page2.drawText(`Transaction ID: ${id}`, { x: 40, y: 700, size: 8, font, color: grayColor });
    if (logoImg) {
      page2.drawImage(logoImg, { x: 520, y: 705, width: 45, height: 45 });
    }
    page2.drawLine({ start: { x: 40, y: 690 }, end: { x: 572, y: 690 }, thickness: 1.5, color: borderGray });

    // 당사자 인적 정보 박스 배경
    page2.drawRectangle({ x: 40, y: 560, width: 532, height: 115, color: lightBackground, borderColor: borderGray, borderWidth: 1 });
    
    // 당사자 정보 텍스트
    page2.drawText(`Lender:`, { x: 55, y: 650, size: 10, font, color: grayColor });
    page2.drawText(`${lenderName || '-'} (GCash: ${lenderGcash})`, { x: 170, y: 650, size: 10, font, color: textColor });
    
    page2.drawText(`Borrower:`, { x: 55, y: 630, size: 10, font, color: grayColor });
    page2.drawText(`${borrowerName || '-'} (GCash: ${borrowerGcash})`, { x: 170, y: 630, size: 10, font, color: textColor });
    
    page2.drawText(`Transaction Date:`, { x: 55, y: 610, size: 10, font, color: grayColor });
    page2.drawText(`${transactionDate || '-'}`, { x: 170, y: 610, size: 10, font, color: textColor });

    // 송금 및 수령 완료 정보
    const transferStatusEnText = `Transfer Status: Sent (${transferredAt || '-'}) / Received (${receivedAt || '-'})`;
    page2.drawText(transferStatusEnText, { x: 55, y: 590, size: 9, font, color: primaryColor });

    // 거래 조건 표 (Table)
    page2.drawText('Financial Terms and Conditions', { x: 40, y: 530, size: 12, font, color: textColor });
    
    // 표 헤더 배경
    page2.drawRectangle({ x: 40, y: 485, width: 532, height: 30, color: lightBackground, borderColor: borderGray, borderWidth: 1 });
    page2.drawText('Principal Amount', { x: 55, y: 497, size: 9, font, color: grayColor });
    page2.drawText('Interest Rate', { x: 180, y: 497, size: 9, font, color: grayColor });
    page2.drawText('Repayment Amount', { x: 300, y: 497, size: 9, font, color: grayColor });
    page2.drawText('Due Date', { x: 450, y: 497, size: 9, font, color: grayColor });

    // 표 데이터
    page2.drawRectangle({ x: 40, y: 445, width: 532, height: 40, borderColor: borderGray, borderWidth: 1 });
    page2.drawText(amount || '-', { x: 55, y: 460, size: 11, font, color: textColor });
    page2.drawText(interestRate || '-', { x: 180, y: 460, size: 11, font, color: primaryColor });
    page2.drawText(repayAmount || '-', { x: 300, y: 460, size: 11, font, color: textColor });
    page2.drawText(dueDate || '-', { x: 450, y: 460, size: 11, font, color: redColor });

    // 상세 내용 및 연체 규정 박스
    page2.drawRectangle({ x: 40, y: 340, width: 532, height: 90, color: lightBackground, borderColor: borderGray, borderWidth: 1 });
    
    const wrappedEnDesc = wrapText(`Description: ${enDescription || '-'}`, font, 10, 500);
    let descEnY = 410;
    wrappedEnDesc.slice(0, 2).forEach(line => {
      page2.drawText(line, { x: 55, y: descEnY, size: 10, font, color: textColor });
      descEnY -= 16;
    });

    const wrappedEnPolicy = wrapText(`Overdue Rules: ${enPolicy || '-'}`, font, 10, 500);
    let policyEnY = descEnY - 6;
    wrappedEnPolicy.slice(0, 2).forEach(line => {
      page2.drawText(line, { x: 55, y: policyEnY, size: 10, font, color: redColor });
      policyEnY -= 16;
    });

    // 법적 서약 및 고지 사항
    page2.drawRectangle({ x: 40, y: 210, width: 532, height: 115, color: lightBackground, borderColor: borderGray, borderWidth: 1 });
    const wrappedEnDisclaimer = wrapText(enDisclaimer || '', font, 9, 500);
    let discEnY2 = 300;
    wrappedEnDisclaimer.slice(0, 6).forEach(line => {
      page2.drawText(line, { x: 55, y: discEnY2, size: 9, font, color: grayColor });
      discEnY2 -= 14;
    });

    // 서명 영역 그리기
    // 채권자 서명 박스
    page2.drawRectangle({ x: 40, y: 60, width: 250, height: 140, borderColor: borderGray, borderWidth: 1 });
    page2.drawText('Lender Signature', { x: 50, y: 180, size: 10, font, color: grayColor });
    if (lenderSigImg) {
      page2.drawImage(lenderSigImg, { x: 75, y: 90, width: 180, height: 65 });
    } else {
      page2.drawText('No Signature', { x: 120, y: 115, size: 10, font, color: grayColor });
    }
    page2.drawText(lenderName || '-', { x: 50, y: 70, size: 10, font, color: textColor });

    // 채무자 서명 박스
    page2.drawRectangle({ x: 322, y: 60, width: 250, height: 140, borderColor: borderGray, borderWidth: 1 });
    page2.drawText('Borrower Signature', { x: 332, y: 180, size: 10, font, color: grayColor });
    if (borrowerSigImg) {
      page2.drawImage(borrowerSigImg, { x: 357, y: 90, width: 180, height: 65 });
    } else {
      page2.drawText('No Signature', { x: 402, y: 115, size: 10, font, color: grayColor });
    }
    page2.drawText(borrowerName || '-', { x: 332, y: 70, size: 10, font, color: textColor });


    // ==========================================
    // 3페이지 및 4페이지: 법적 신원 증빙 자료 첨부 (Lender & Borrower 분할)
    // ==========================================
    const renderEvidencePage = async (title: string, personPhotos: any) => {
      console.log(`[PDF API] renderEvidencePage start. title=${title}, photos=${JSON.stringify(personPhotos)}`);
      if (!personPhotos) {
        console.log(`[PDF API] personPhotos is null for title=${title}`);
        return;
      }
      const keys = ['front1', 'back1', 'front2', 'back2', 'selfie'];
      const hasAnyPhoto = keys.some(k => personPhotos[k]);
      console.log(`[PDF API] hasAnyPhoto for title=${title} is ${hasAnyPhoto}`);
      if (!hasAnyPhoto) return;

      const page = pdfDoc.addPage([612, 792]);
      
      // 상단 타이틀 영역
      page.drawText(title, { x: 40, y: 720, size: 16, font, color: primaryColor });
      page.drawText('Transaction Legal Security Records', { x: 40, y: 700, size: 8, font, color: grayColor });
      page.drawLine({ start: { x: 40, y: 690 }, end: { x: 572, y: 690 }, thickness: 1.5, color: borderGray });

      // 안내 문구
      page.drawText(
        'The following documents were securely captured and verified through AI ML Kit scanning during transaction',
        { x: 40, y: 665, size: 8, font, color: textColor }
      );
      page.drawText(
        'agreement to ensure the legal binding and non-repudiation.',
        { x: 40, y: 652, size: 8, font, color: textColor }
      );

      const photoLabels: Record<string, string> = {
        front1: 'ID FRONT 1',
        back1: 'ID BACK 1',
        front2: 'ID FRONT 2',
        back2: 'ID BACK 2',
        selfie: 'LIVELINESS SELFIE'
      };

      let xPos = 40;
      let yPos = 460;
      const cardWidth = 150;
      const cardHeight = 150;
      const gap = 20;

      for (const key of keys) {
        const imgUrl = personPhotos[key];
        console.log(`[PDF API] key=${key}, imgUrl=${imgUrl}`);
        if (!imgUrl) continue;

        const embedImg = await embedImageFromUrl(pdfDoc, imgUrl);
        console.log(`[PDF API] embedImageResult for key=${key} is ${!!embedImg}`);
        if (embedImg) {
          page.drawRectangle({ x: xPos, y: yPos, width: cardWidth, height: cardHeight, borderColor: borderGray, borderWidth: 1 });
          page.drawImage(embedImg, { x: xPos + 10, y: yPos + 30, width: cardWidth - 20, height: cardHeight - 50 });
          page.drawText(photoLabels[key] ?? '', { x: xPos + 15, y: yPos + 12, size: 8, font, color: grayColor });

          xPos += cardWidth + gap;
          if (xPos + cardWidth > 572) {
            xPos = 40;
            yPos -= cardHeight + gap;
          }
        }
      }
    };

    console.log('[PDF API] photos value right before render:', JSON.stringify(photos));
    if (photos) {
      if (photos.lender || photos.borrower) {
        console.log('[PDF API] Rendering split pages for lender and borrower');
        await renderEvidencePage('Lender Identity Verification Evidence', photos.lender);
        await renderEvidencePage('Borrower Identity Verification Evidence', photos.borrower);
      } else {
        console.log('[PDF API] Rendering single fallback page');
        // 기존 구조 호환을 위한 폴백
        await renderEvidencePage('Identity Verification Evidence', photos);
      }
    }

    // 4. PDF 최종 빌드 및 응답 스트림 전송
    const pdfBytes = await pdfDoc.save();
    return new NextResponse(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename=Agreement_${id}.pdf`
      }
    });

  } catch (error: any) {
    console.error('Server PDF Generation Error:', error);
    return NextResponse.json({ error: error.message || 'Failed to generate PDF' }, { status: 500 });
  }
}
