import { supabase } from './supabase';

export type FaceMatchDecision = 'auto_pass' | 'manual_review' | 'retry';

export const FACE_MATCH_THRESHOLDS = {
  AUTO_PASS: 0.55,
  MANUAL_REVIEW: 0.40,
} as const;

export function classifyFaceMatch(similarity: number): FaceMatchDecision {
  if (similarity >= FACE_MATCH_THRESHOLDS.AUTO_PASS) return 'auto_pass';
  if (similarity >= FACE_MATCH_THRESHOLDS.MANUAL_REVIEW) return 'manual_review';
  return 'retry';
}

export type ImageQualityErrorCode = 'GLARE' | 'BLUR' | 'DARK';

export interface ImageQualityResult {
  success: boolean;
  message: string;
  code?: ImageQualityErrorCode;
}

export interface KYCResult {
  success: boolean;
  message: string;
  ocr_engine?: string;
  manual_fallback?: boolean;
  data?: {
    id_type?: string;
    expiry_date?: string;
    id_number?: string;
    full_name?: string;
    date_of_birth?: string;
    is_readable?: boolean;
    suspicion_flags?: string[];
  };
}

export interface FaceCompareResult {
  success: boolean;
  similarity: number;
  decision: FaceMatchDecision;
  engine: string;
  reason?: string;
}

/**
 * 클라이언트 사이드 이미지 압축
 * @param file 원본 파일
 * @param maxWidth 최대 너비 (기본 1280px)
 * @param quality 품질 (0.1 ~ 1.0)
 */
export const compressImage = (file: File, maxWidth = 1280, quality = 0.8): Promise<Blob> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = (event) => {
      const img = new Image();
      img.src = event.target?.result as string;
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let width = img.width;
        let height = img.height;

        if (width > maxWidth) {
          height = (height * maxWidth) / width;
          width = maxWidth;
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(img, 0, 0, width, height);
        
        canvas.toBlob(
          (blob) => {
            if (blob) resolve(blob);
            else reject(new Error('Canvas to Blob conversion failed'));
          },
          'image/jpeg',
          quality
        );
      };
      img.onerror = (err) => reject(err);
    };
    reader.onerror = (err) => reject(err);
  });
};

/**
 * 이미지 화질 정밀 분석 (빛반사 및 흐릿함 자동 판별)
 * Canvas API를 활용해 픽셀 명도 분석 및 라플라시안 에지 검출 시뮬레이션을 수행합니다.
 */
export const checkImageQuality = (blob: Blob): Promise<ImageQualityResult> => {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.readAsDataURL(blob);
    reader.onload = (event) => {
      const img = new Image();
      img.src = event.target?.result as string;
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({ success: true, message: 'Quality check skipped (Canvas not supported)' });
          return;
        }

        // 분석 속도 최적화를 위해 고정 너비로 축소 후 픽셀 연산 수행
        const width = 300;
        const height = Math.floor((img.height * 300) / img.width);
        canvas.width = width;
        canvas.height = height;
        ctx.drawImage(img, 0, 0, width, height);

        const imageData = ctx.getImageData(0, 0, width, height);
        const data = imageData.data;
        
        let totalBrightness = 0;
        let glarePixels = 0; // 빛반사 의심 픽셀 (밝기 > 242)
        let edgeDeltaSum = 0; // 선명도(에지 강도) 판별을 위한 인접 픽셀 차이값 합산

        const pixelCount = width * height;
        const gray = new Uint8Array(pixelCount);
        
        // 1. 회색조(Grayscale) 변환 및 명도, 빛반사 픽셀 추출 (2픽셀 단위 샘플링으로 연산 부하 50% 절감)
        for (let i = 0; i < pixelCount; i += 2) {
          const r = data[i * 4]!;
          const g = data[i * 4 + 1]!;
          const b = data[i * 4 + 2]!;
          
          // 인간의 시각 인지 특성을 반영한 Luminance 공식 적용
          const brightness = 0.299 * r + 0.587 * g + 0.114 * b;
          gray[i] = brightness;
          if (i + 1 < pixelCount) {
            gray[i + 1] = brightness; // 인접 픽셀 보간으로 메모리 구조 보장
          }
          totalBrightness += brightness * 2;

          // 극도로 밝은 빛반사 픽셀 체크
          if (brightness > 242) {
            glarePixels += 2;
          }
        }

        const avgBrightness = totalBrightness / pixelCount;

        // 2. 인접 픽셀 간 차이를 활용한 선명도(초점) 시뮬레이션 검사 (3픽셀 단위 간격 연산으로 성능 극대화)
        for (let y = 1; y < height - 1; y += 3) {
          for (let x = 1; x < width - 1; x += 3) {
            const idx = y * width + x;
            const val = gray[idx]!;
            const diffX = Math.abs(val - gray[idx + 1]!);
            const diffY = Math.abs(val - gray[idx + width]!);
            edgeDeltaSum += diffX + diffY;
          }
        }
        
        // 평균 에지 강도 (선명도 계수 보정)
        const sharpnessScore = edgeDeltaSum / (pixelCount / 9);

        // [판별 규칙 1] 빛반사 검사 (흰색 반사 영역이 15% 초과할 때 판정)
        const glareRatio = glarePixels / pixelCount;
        if (glareRatio > 0.15) {
          resolve({
            success: false,
            code: 'GLARE',
            message: 'Strong glare detected on the ID. Please adjust the angle away from direct light and retake the photo.'
          });
          return;
        }

        // [판별 규칙 2] 흐릿함 검사 (선명도 계수가 3.0 이하일 때 흔들림 판정)
        if (sharpnessScore < 3.0) {
          resolve({
            success: false,
            code: 'BLUR',
            message: 'The photo is blurry or out of focus. Please hold your phone steady and retake the photo.'
          });
          return;
        }

        // [판별 규칙 3] 촬영 환경 밝기 검사 (Luminance 평균 25 이하일 때 어두움 판정)
        if (avgBrightness < 25) {
          resolve({
            success: false,
            code: 'DARK',
            message: 'The photo is too dark. Please move to a brighter area and retake the photo.'
          });
          return;
        }

        resolve({ success: true, message: 'Image quality check passed.' });
      };
      img.onerror = () => resolve({ success: false, message: 'Failed to load image for quality check.' });
    };
    reader.onerror = () => resolve({ success: false, message: 'Failed to read image file for quality check.' });
  });
};

/**
 * 구글 API 없는 100% 로컬 전용 신분증 OCR.
 * 1순위: 브라우저 내장 PP-OCRv6 ONNX (public/pwa/models)
 * 2순위: 자체 로컬 OCR 서버(/api/kyc/ocr, 설정된 경우)
 * 3순위: 수동 입력 폴백(manual_fallback: true)
 */
export const analyzeWithOCR = async (
  blob: Blob,
  onProgress?: (message: string) => void
): Promise<KYCResult> => {
  // 1순위: 브라우저 내부 ONNX 실행
  if (typeof window !== 'undefined') {
    try {
      const { runLocalOcrOnBlob } = await import('./local-kyc-engine');
      const localResult = await runLocalOcrOnBlob(blob, onProgress);
      const p = localResult.parsed;

      if (localResult.success && (p.id_number || p.full_name || p.expiry_date)) {
        return {
          success: true,
          ocr_engine: localResult.engine,
          message: 'Local ONNX OCR completed.',
          data: {
            id_type: p.id_type,
            full_name: p.full_name,
            id_number: p.id_number,
            date_of_birth: p.date_of_birth,
            expiry_date: p.expiry_date,
            is_readable: true,
            suspicion_flags: [],
          },
        };
      }
    } catch (localErr) {
      console.warn('[Local OCR] Browser ONNX OCR failed, trying self-hosted OCR server:', localErr);
    }
  }

  // 2순위: 자체 로컬 OCR 서버 프록시 (/api/kyc/ocr)
  try {
    const formData = new FormData();
    formData.append('file', blob, 'id_capture.jpg');

    const { data: sessionData } = await supabase.auth.getSession();
    const accessToken = sessionData.session?.access_token;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 20000);

    const response = await fetch('/api/kyc/ocr', {
      method: 'POST',
      headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined,
      body: formData,
      signal: controller.signal,
    });

    clearTimeout(timeoutId);
    const resData = await response.json().catch(() => null);

    if (response.ok && resData?.success) {
      return {
        success: true,
        ocr_engine: resData.ocr_engine || 'local-paddleocr-server',
        message: resData.message || 'Local OCR server completed.',
        data: {
          id_type: resData.data?.id_type || '',
          full_name: resData.data?.full_name || '',
          id_number: resData.data?.id_number || '',
          date_of_birth: resData.data?.date_of_birth || '',
          expiry_date: resData.data?.expiry_date || '',
          is_readable: resData.data?.is_readable ?? true,
          suspicion_flags: resData.data?.suspicion_flags || [],
        },
      };
    }
  } catch (serverErr) {
    console.warn('[Local OCR] Self-hosted OCR server unavailable:', serverErr);
  }

  // 3순위: 수동 입력 폴백 (화질 검사는 이미 통과했으므로 차단하지 않음)
  return {
    success: false,
    manual_fallback: true,
    ocr_engine: 'manual',
    message: 'Automatic local OCR could not read fields clearly. Please enter the ID expiry date manually.',
    data: {
      is_readable: true,
      suspicion_flags: [],
    },
  };
};

/**
 * 구글 API 없는 100% 로컬 전용 얼굴 비교.
 * 브라우저 내장 InsightFace ONNX(SCRFD + MobileFaceNet)로 신분증 앞면과 셀피를 비교합니다.
 * 최종 신원 인증 승인은 항상 관리자가 수동으로 처리합니다.
 */
export const compareFaces = async (
  idBlob: Blob,
  selfieBlob: Blob,
  onProgress?: (message: string) => void
): Promise<FaceCompareResult> => {
  try {
    const { compareFacesLocally } = await import('./local-kyc-engine');
    const result = await compareFacesLocally(idBlob, selfieBlob, onProgress);
    return {
      success: result.success,
      similarity: result.similarity,
      decision: result.decision,
      engine: result.engine,
      reason: result.reason,
    };
  } catch (err) {
    console.warn('[Local Face Compare] Browser ONNX failed, falling back to manual admin review:', err);
    return {
      success: false,
      similarity: 0,
      decision: 'manual_review',
      engine: 'manual_review_fallback',
      reason: err instanceof Error ? err.message : 'LOCAL_ENGINE_ERROR',
    };
  }
};

/**
 * 문서 구조 분석 (PP-StructureV3)
 */
export const analyzeDocumentStructure = async (blob: Blob): Promise<{
  success: boolean;
  elements: { type: string; text: string }[];
  message: string;
}> => {
  try {
    const formData = new FormData();
    formData.append('file', blob, 'document.jpg');

    const baseUrl = process.env.NEXT_PUBLIC_OCR_URL;
    if (!baseUrl) {
      return {
        success: false,
        elements: [],
        message: 'Document structure OCR endpoint is not configured.',
      };
    }

    const url = baseUrl.replace('/ocr', '/structure');

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 30000);

    const response = await fetch(url, {
      method: 'POST',
      body: formData,
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (!response.ok) {
      throw new Error(`Structure Server HTTP error: ${response.status}`);
    }

    const resData = await response.json();

    return {
      success: true,
      elements: (resData.elements || []).map((el: any) => ({
        type: el.type || 'unknown',
        text: el.text || '',
      })),
      message: `PP-StructureV3 분석 완료 (${resData.element_count || 0}개 요소)`,
    };
  } catch (error: any) {
    console.error('[Structure] 서버 연결 실패:', error.message);
    return {
      success: false,
      elements: [],
      message: '문서 구조 분석 서버에 연결할 수 없습니다.',
    };
  }
};

function extractField(text: string, keywords: string[]): string {
  const lines = text.split('\n');
  for (const line of lines) {
    const lower = line.toLowerCase().trim();
    for (const kw of keywords) {
      if (lower.includes(kw)) {
        const after = line.substring(line.toLowerCase().indexOf(kw) + kw.length).trim();
        if (after && after.length < 60) {
          return after.replace(/^[:.\s\-]+/, '').trim();
        }
      }
    }
  }
  return '';
}

/**
 * 최종 신분증 검수 및 프로필 업데이트 (셀피 이미지 포함)
 */
export const verifyIDDocument = async (userId: string, paths: string[]): Promise<KYCResult> => {
  try {
    const { error } = await supabase
      .from('profiles')
      .update({
        id_front_url: paths[0],
        id_back_url: paths[1],
        id_front_url_2: paths[2],
        id_back_url_2: paths[3],
        selfie_url: paths[4], // 5단계 셀피 이미지 경로 추가 저장
        verification_status: 'pending',
        updated_at: new Date().toISOString()
      })
      .eq('id', userId);

    if (error) throw error;

    return {
      success: true,
      message: 'Verification documents submitted'
    };
  } catch (error: any) {
    return {
      success: false,
      message: error.message
    };
  }
};
