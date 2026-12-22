'use client';

import * as ort from 'onnxruntime-web';

/**
 * 구글/외부 클라우드 API 없이 브라우저 내부에서 동작하는 로컬 전용 KYC 엔진.
 * public/pwa/models/ 에 이미 배포된 ONNX 모델과 WASM 런타임을 그대로 재사용합니다.
 * - 얼굴 비교: InsightFace SCRFD (det_500m.onnx) + MobileFaceNet (w600k_mbf.onnx)
 * - 신분증 OCR: PP-OCRv6 (ch_PP-OCRv6_det_infer.onnx + ch_PP-OCRv6_rec_infer.onnx)
 * OpenCV.js 없이 순수 HTML5 Canvas + BFS 연결 요소 추출로 동작합니다.
 */

const CACHE_NAME = 'mutang-kyc-onnx-v1';
const MODEL_BASE = '/pwa/models';
const WASM_BASE = '/pwa/';

const MODEL_PATHS = {
  dict: `${MODEL_BASE}/ppocr_keys_v1.txt`,
  ocrDet: `${MODEL_BASE}/ch_PP-OCRv6_det_infer.onnx`,
  ocrRec: `${MODEL_BASE}/ch_PP-OCRv6_rec_infer.onnx`,
  faceDet: `${MODEL_BASE}/det_500m.onnx`,
  faceEmbed: `${MODEL_BASE}/w600k_mbf.onnx`,
} as const;

export type LocalFaceDecision = 'auto_pass' | 'manual_review' | 'retry';

export interface LocalFaceCompareResult {
  success: boolean;
  similarity: number;
  decision: LocalFaceDecision;
  engine: 'local-insightface-onnx';
  reason?: string;
}

export interface LocalOcrLine {
  text: string;
  confidence: number;
  box: [number, number, number, number]; // [x1, y1, x2, y2]
}

export interface ParsedPhilippineId {
  id_type: string;
  full_name: string;
  id_number: string;
  date_of_birth: string;
  expiry_date: string;
  raw_text: string;
  line_count: number;
}

export interface LocalOcrResult {
  success: boolean;
  engine: 'local-ppocr-onnx';
  lines: LocalOcrLine[];
  parsed: ParsedPhilippineId;
  message?: string;
}

let ortConfigured = false;
let faceDetSession: ort.InferenceSession | null = null;
let faceEmbedSession: ort.InferenceSession | null = null;
let ocrDetSession: ort.InferenceSession | null = null;
let ocrRecSession: ort.InferenceSession | null = null;
let ocrDict: string[] | null = null;

function configureOrt(): void {
  if (ortConfigured) return;
  ort.env.wasm.wasmPaths = WASM_BASE;
  ort.env.wasm.proxy = true;
  const isolated = typeof globalThis !== 'undefined' && Boolean((globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated);
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 2 : 1;
  ort.env.wasm.numThreads = isolated ? Math.max(1, Math.min(2, cores)) : 1;
  ortConfigured = true;
}

async function fetchModelWithCache(
  url: string,
  onProgress?: (message: string) => void
): Promise<ArrayBuffer> {
  if (typeof window !== 'undefined' && 'caches' in window) {
    try {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(url);
      if (cached) {
        return await cached.arrayBuffer();
      }
      if (onProgress) onProgress(`Loading local model: ${url.split('/').pop() || url}`);
      const res = await fetch(url);
      if (!res.ok) {
        throw new Error(`Failed to fetch model ${url} (HTTP ${res.status})`);
      }
      await cache.put(url, res.clone());
      return await res.arrayBuffer();
    } catch (err) {
      console.warn('[LocalKYC] Cache fallback to direct fetch:', err);
    }
  }
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch model ${url} (HTTP ${res.status})`);
  }
  return await res.arrayBuffer();
}

export async function releaseFaceSessions(): Promise<void> {
  const det = faceDetSession;
  const embed = faceEmbedSession;
  faceDetSession = null;
  faceEmbedSession = null;
  if (det) {
    await det.release().catch(() => {});
  }
  if (embed) {
    await embed.release().catch(() => {});
  }
}

export async function releaseOcrSessions(): Promise<void> {
  const det = ocrDetSession;
  const rec = ocrRecSession;
  ocrDetSession = null;
  ocrRecSession = null;
  if (det) {
    await det.release().catch(() => {});
  }
  if (rec) {
    await rec.release().catch(() => {});
  }
}

async function ensureFaceSessions(onProgress?: (message: string) => void): Promise<void> {
  configureOrt();
  if (!faceDetSession) {
    const detBuf = await fetchModelWithCache(MODEL_PATHS.faceDet, onProgress);
    faceDetSession = await ort.InferenceSession.create(detBuf, {
      executionProviders: ['wasm'],
      graphOptimizationLevel: 'all',
    });
  }
  if (!faceEmbedSession) {
    const embedBuf = await fetchModelWithCache(MODEL_PATHS.faceEmbed, onProgress);
    faceEmbedSession = await ort.InferenceSession.create(embedBuf, {
      executionProviders: ['wasm'],
      graphOptimizationLevel: 'all',
    });
  }
}

async function ensureOcrSessions(onProgress?: (message: string) => void): Promise<void> {
  configureOrt();
  if (!ocrDict) {
    const dictBuf = await fetchModelWithCache(MODEL_PATHS.dict, onProgress);
    const dictText = new TextDecoder('utf-8').decode(dictBuf);
    ocrDict = dictText.split(/\r?\n/);
    ocrDict.push(''); // CTC blank token
  }
  if (!ocrDetSession) {
    const detBuf = await fetchModelWithCache(MODEL_PATHS.ocrDet, onProgress);
    ocrDetSession = await ort.InferenceSession.create(detBuf, {
      executionProviders: ['wasm'],
      graphOptimizationLevel: 'all',
    });
  }
  if (!ocrRecSession) {
    const recBuf = await fetchModelWithCache(MODEL_PATHS.ocrRec, onProgress);
    ocrRecSession = await ort.InferenceSession.create(recBuf, {
      executionProviders: ['wasm'],
      graphOptimizationLevel: 'all',
    });
  }
}

function blobToCanvas(blob: Blob, maxSide = 1280): Promise<HTMLCanvasElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      try {
        let w = img.naturalWidth || img.width;
        let h = img.naturalHeight || img.height;
        if (Math.max(w, h) > maxSide) {
          const ratio = maxSide / Math.max(w, h);
          w = Math.max(1, Math.round(w * ratio));
          h = Math.max(1, Math.round(h * ratio));
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas 2D context unavailable'));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas);
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Failed to decode image blob'));
    };
    img.src = url;
  });
}

function cropCanvas(
  src: HTMLCanvasElement,
  box: [number, number, number, number],
  targetW: number,
  targetH: number,
  paddingRatio = 0.1
): HTMLCanvasElement {
  const bw = box[2] - box[0];
  const bh = box[3] - box[1];
  const padX = bw * paddingRatio;
  const padY = bh * paddingRatio;
  const sx = Math.max(0, Math.floor(box[0] - padX));
  const sy = Math.max(0, Math.floor(box[1] - padY));
  const ex = Math.min(src.width, Math.ceil(box[2] + padX));
  const ey = Math.min(src.height, Math.ceil(box[3] + padY));
  const sw = Math.max(1, ex - sx);
  const sh = Math.max(1, ey - sy);

  const out = document.createElement('canvas');
  out.width = targetW;
  out.height = targetH;
  const ctx = out.getContext('2d')!;
  ctx.drawImage(src, sx, sy, sw, sh, 0, 0, targetW, targetH);
  return out;
}

function classifySimilarity(similarity: number): LocalFaceDecision {
  if (similarity >= 0.55) return 'auto_pass';
  if (similarity >= 0.40) return 'manual_review';
  return 'retry';
}

function l2Normalize(vec: Float32Array): Float32Array {
  let sumSq = 0;
  for (let i = 0; i < vec.length; i++) {
    const v = vec[i] ?? 0;
    sumSq += v * v;
  }
  const norm = Math.sqrt(sumSq);
  if (norm === 0) return vec;
  const out = new Float32Array(vec.length);
  for (let i = 0; i < vec.length; i++) {
    out[i] = (vec[i] ?? 0) / norm;
  }
  return out;
}

function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < len; i++) {
    const va = a[i] ?? 0;
    const vb = b[i] ?? 0;
    dot += va * vb;
    na += va * va;
    nb += vb * vb;
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

/**
 * SCRFD (det_500m.onnx) 멀티 스케일(stride 8, 16, 32, 2 anchors) 출력에서 최고 점수 얼굴 박스를 복원.
 */
function parseScrfdBestBox(
  outputs: Record<string, ort.Tensor>,
  outputNames: readonly string[],
  inputSize: number,
  origW: number,
  origH: number,
  threshold = 0.45
): [number, number, number, number] | null {
  const scaleX = origW / inputSize;
  const scaleY = origH / inputSize;

  let bestScore = threshold;
  let bestBox: [number, number, number, number] | null = null;

  // det_500m 표준 출력: scores(3개: 12800, 3200, 800), bboxes(3개: x4), kps(3개: x10)
  const scoreTensors: { stride: number; tensor: ort.Tensor }[] = [];
  const bboxTensors: { stride: number; tensor: ort.Tensor }[] = [];

  for (const name of outputNames) {
    const t = outputs[name];
    if (!t) continue;
    const dims = t.dims;
    const lastDim = Number(dims[dims.length - 1] ?? 0);
    const total = t.data.length;
    if (lastDim === 1) {
      if (total === 12800) scoreTensors.push({ stride: 8, tensor: t });
      else if (total === 3200) scoreTensors.push({ stride: 16, tensor: t });
      else if (total === 800) scoreTensors.push({ stride: 32, tensor: t });
    } else if (lastDim === 4) {
      const count = total / 4;
      if (count === 12800) bboxTensors.push({ stride: 8, tensor: t });
      else if (count === 3200) bboxTensors.push({ stride: 16, tensor: t });
      else if (count === 800) bboxTensors.push({ stride: 32, tensor: t });
    }
  }

  for (const st of scoreTensors) {
    const bt = bboxTensors.find((b) => b.stride === st.stride);
    if (!bt) continue;
    const scores = st.tensor.data as Float32Array;
    const bboxes = bt.tensor.data as Float32Array;
    const featSize = Math.floor(inputSize / st.stride);
    const numAnchors = 2;

    for (let i = 0; i < scores.length; i++) {
      const score = scores[i] ?? 0;
      if (score <= bestScore) continue;

      const gridIdx = Math.floor(i / numAnchors);
      const gy = Math.floor(gridIdx / featSize);
      const gx = gridIdx % featSize;
      const anchorX = gx * st.stride;
      const anchorY = gy * st.stride;

      const bi = i * 4;
      const l = (bboxes[bi] ?? 0) * st.stride;
      const top = (bboxes[bi + 1] ?? 0) * st.stride;
      const r = (bboxes[bi + 2] ?? 0) * st.stride;
      const b = (bboxes[bi + 3] ?? 0) * st.stride;

      const x1 = Math.max(0, (anchorX - l) * scaleX);
      const y1 = Math.max(0, (anchorY - top) * scaleY);
      const x2 = Math.min(origW, (anchorX + r) * scaleX);
      const y2 = Math.min(origH, (anchorY + b) * scaleY);

      if (x2 - x1 > 16 && y2 - y1 > 16) {
        bestScore = score;
        bestBox = [x1, y1, x2, y2];
      }
    }
  }

  // 보조 폴백: 명시적 이름("score" / "bbox")을 쓰는 변형 모델 호환
  if (!bestBox) {
    let scoreT: ort.Tensor | null = null;
    let bboxT: ort.Tensor | null = null;
    for (const k of outputNames) {
      if (k.toLowerCase().includes('score')) scoreT = outputs[k] ?? null;
      if (k.toLowerCase().includes('bbox')) bboxT = outputs[k] ?? null;
    }
    if (scoreT && bboxT && scoreT.data.length * 4 === bboxT.data.length) {
      const scores = scoreT.data as Float32Array;
      const bboxes = bboxT.data as Float32Array;
      for (let i = 0; i < scores.length; i++) {
        const s = scores[i] ?? 0;
        if (s > bestScore) {
          const bi = i * 4;
          const x1 = Math.max(0, (bboxes[bi] ?? 0) * scaleX);
          const y1 = Math.max(0, (bboxes[bi + 1] ?? 0) * scaleY);
          const x2 = Math.min(origW, (bboxes[bi + 2] ?? 0) * scaleX);
          const y2 = Math.min(origH, (bboxes[bi + 3] ?? 0) * scaleY);
          if (x2 - x1 > 16 && y2 - y1 > 16) {
            bestScore = s;
            bestBox = [x1, y1, x2, y2];
          }
        }
      }
    }
  }

  return bestBox;
}

async function extractFaceEmbedding(canvas: HTMLCanvasElement): Promise<Float32Array | null> {
  if (!faceDetSession || !faceEmbedSession) return null;

  const detSize = 640;
  const detCanvas = document.createElement('canvas');
  detCanvas.width = detSize;
  detCanvas.height = detSize;
  detCanvas.getContext('2d')!.drawImage(canvas, 0, 0, detSize, detSize);
  const detImg = detCanvas.getContext('2d')!.getImageData(0, 0, detSize, detSize).data;

  const detPlane = detSize * detSize;
  const detFloat = new Float32Array(3 * detPlane);
  for (let i = 0; i < detPlane; i++) {
    detFloat[i] = ((detImg[i * 4] ?? 0) - 127.5) / 128.0;
    detFloat[detPlane + i] = ((detImg[i * 4 + 1] ?? 0) - 127.5) / 128.0;
    detFloat[2 * detPlane + i] = ((detImg[i * 4 + 2] ?? 0) - 127.5) / 128.0;
  }

  const detInputName = faceDetSession.inputNames[0] || 'input';
  const detOutputs = await faceDetSession.run({
    [detInputName]: new ort.Tensor('float32', detFloat, [1, 3, detSize, detSize]),
  });

  const faceBox = parseScrfdBestBox(
    detOutputs,
    faceDetSession.outputNames,
    detSize,
    canvas.width,
    canvas.height
  );

  if (!faceBox) {
    return null;
  }

  const aligned = cropCanvas(canvas, faceBox, 112, 112, 0.12);
  const img = aligned.getContext('2d')!.getImageData(0, 0, 112, 112).data;
  const plane = 112 * 112;
  const embedFloat = new Float32Array(3 * plane);
  for (let i = 0; i < plane; i++) {
    embedFloat[i] = ((img[i * 4] ?? 0) - 127.5) / 128.0;
    embedFloat[plane + i] = ((img[i * 4 + 1] ?? 0) - 127.5) / 128.0;
    embedFloat[2 * plane + i] = ((img[i * 4 + 2] ?? 0) - 127.5) / 128.0;
  }

  const embedInputName = faceEmbedSession.inputNames[0] || 'data';
  const embedOutputs = await faceEmbedSession.run({
    [embedInputName]: new ort.Tensor('float32', embedFloat, [1, 3, 112, 112]),
  });
  const embedOutName = faceEmbedSession.outputNames[0]!;
  const embedding = embedOutputs[embedOutName]!.data as Float32Array;
  return l2Normalize(embedding);
}

/**
 * 구글 API 없이 브라우저 내부 InsightFace ONNX 모델로 두 얼굴 사진을 비교합니다.
 */
export async function compareFacesLocally(
  idBlob: Blob,
  selfieBlob: Blob,
  onProgress?: (message: string) => void
): Promise<LocalFaceCompareResult> {
  // OCR 대형 모델(약 83MB)이 남아 있으면 먼저 해제해 저사양 폰 OOM 방지
  await releaseOcrSessions();
  try {
    await ensureFaceSessions(onProgress);

    const [idCanvas, selfieCanvas] = await Promise.all([
      blobToCanvas(idBlob, 1024),
      blobToCanvas(selfieBlob, 1024),
    ]);

    if (onProgress) onProgress('Detecting face on ID photo...');
    const idEmb = await extractFaceEmbedding(idCanvas);
    if (!idEmb) {
      return {
        success: false,
        similarity: 0,
        decision: 'retry',
        engine: 'local-insightface-onnx',
        reason: 'NO_FACE_DETECTED_ID',
      };
    }

    if (onProgress) onProgress('Detecting face on selfie...');
    const selfieEmb = await extractFaceEmbedding(selfieCanvas);
    if (!selfieEmb) {
      return {
        success: false,
        similarity: 0,
        decision: 'retry',
        engine: 'local-insightface-onnx',
        reason: 'NO_FACE_DETECTED_SELFIE',
      };
    }

    const rawSim = cosineSimilarity(idEmb, selfieEmb);
    const similarity = Math.max(0, Math.min(1, Number(rawSim.toFixed(4))));
    const decision = classifySimilarity(similarity);

    return {
      success: true,
      similarity,
      decision,
      engine: 'local-insightface-onnx',
    };
  } finally {
    await releaseFaceSessions();
  }
}

/**
 * OpenCV 없이 BFS 연결 요소(Connected Components)로 DBNet 확률 맵에서 텍스트 박스를 추출합니다.
 */
function extractBoxesByBfs(
  probMap: Float32Array,
  mapW: number,
  mapH: number,
  origW: number,
  origH: number,
  threshold = 0.3
): [number, number, number, number][] {
  const total = mapW * mapH;
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  const rawBoxes: [number, number, number, number][] = [];

  for (let y = 0; y < mapH; y++) {
    const rowOff = y * mapW;
    for (let x = 0; x < mapW; x++) {
      const start = rowOff + x;
      if (visited[start] || (probMap[start] ?? 0) <= threshold) continue;

      let head = 0;
      let tail = 0;
      queue[tail++] = start;
      visited[start] = 1;

      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;
      let count = 0;

      while (head < tail) {
        const idx = queue[head++]!;
        const cy = Math.floor(idx / mapW);
        const cx = idx - cy * mapW;
        count++;

        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        if (cx > 0) {
          const n = idx - 1;
          if (!visited[n] && (probMap[n] ?? 0) > threshold) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        }
        if (cx + 1 < mapW) {
          const n = idx + 1;
          if (!visited[n] && (probMap[n] ?? 0) > threshold) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        }
        if (cy > 0) {
          const n = idx - mapW;
          if (!visited[n] && (probMap[n] ?? 0) > threshold) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        }
        if (cy + 1 < mapH) {
          const n = idx + mapW;
          if (!visited[n] && (probMap[n] ?? 0) > threshold) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        }
      }

      if (count < 16) continue;
      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      if (bw < 6 || bh < 4) continue;

      // DBNet 축소 마스크를 살짝 확장(unclip)해 글자 잘림 방지
      const padX = Math.max(2, Math.round(bw * 0.08));
      const padY = Math.max(2, Math.round(bh * 0.25));
      const sx = origW / mapW;
      const sy = origH / mapH;

      const x1 = Math.max(0, (minX - padX) * sx);
      const y1 = Math.max(0, (minY - padY) * sy);
      const x2 = Math.min(origW, (maxX + padX) * sx);
      const y2 = Math.min(origH, (maxY + padY) * sy);

      if (x2 - x1 >= 10 && y2 - y1 >= 8) {
        rawBoxes.push([x1, y1, x2, y2]);
      }
    }
  }

  // 위 -> 아래, 같은 줄이면 좌 -> 우 정렬 (최대 40줄로 제한해 저사양 폰 보호)
  rawBoxes.sort((a, b) => {
    const cyA = (a[1] + a[3]) / 2;
    const cyB = (b[1] + b[3]) / 2;
    if (Math.abs(cyA - cyB) < 16) return a[0] - b[0];
    return cyA - cyB;
  });

  return rawBoxes.slice(0, 40);
}

function ctcDecode(
  data: Float32Array,
  dims: readonly number[],
  dict: string[]
): { text: string; confidence: number } {
  const seqLen = Number(dims[1] ?? 0);
  const numClasses = Number(dims[2] ?? 0);
  if (seqLen <= 0 || numClasses <= 0) return { text: '', confidence: 0 };

  let text = '';
  let scoreSum = 0;
  let lastIdx = -1;

  for (let t = 0; t < seqLen; t++) {
    const base = t * numClasses;
    let maxVal = -Infinity;
    let maxIdx = 0;
    for (let c = 0; c < numClasses; c++) {
      const v = data[base + c] ?? -Infinity;
      if (v > maxVal) {
        maxVal = v;
        maxIdx = c;
      }
    }

    const isBlank = maxIdx === 0 || maxIdx === numClasses - 1 || maxIdx >= dict.length;
    if (!isBlank && maxIdx !== lastIdx) {
      let expSum = 0;
      for (let c = 0; c < numClasses; c++) {
        expSum += Math.exp((data[base + c] ?? -Infinity) - maxVal);
      }
      const prob = expSum > 0 ? 1 / expSum : 0;
      text += dict[maxIdx] ?? '';
      scoreSum += prob;
    }
    lastIdx = maxIdx;
  }

  return {
    text: text.trim(),
    confidence: text.length > 0 ? scoreSum / text.length : 0,
  };
}

const MONTH_MAP: Record<string, string> = {
  jan: '01', january: '01',
  feb: '02', february: '02',
  mar: '03', march: '03',
  apr: '04', april: '04',
  may: '05',
  jun: '06', june: '06',
  jul: '07', july: '07',
  aug: '08', august: '08',
  sep: '09', sept: '09', september: '09',
  oct: '10', october: '10',
  nov: '11', november: '11',
  dec: '12', december: '12',
};

function normalizeDateToIso(raw: string): string {
  const s = raw.trim().replace(/\s+/g, ' ');
  // YYYY-MM-DD or YYYY/MM/DD
  const ymd = s.match(/\b(19|20)\d{2}[-/.](0?[1-9]|1[0-2])[-/.](0?[1-9]|[12]\d|3[01])\b/);
  if (ymd) {
    const parts = ymd[0].split(/[-/.]/);
    return `${parts[0]}-${String(parts[1]).padStart(2, '0')}-${String(parts[2]).padStart(2, '0')}`;
  }
  // DD MMM YYYY (필리핀 여권/신분증 흔한 형식)
  const dmy = s.match(/\b(0?[1-9]|[12]\d|3[01])\s+([A-Za-z]{3,9})\s+((?:19|20)\d{2})\b/);
  if (dmy) {
    const month = MONTH_MAP[(dmy[2] ?? '').toLowerCase()];
    if (month) {
      return `${dmy[3]}-${month}-${String(dmy[1]).padStart(2, '0')}`;
    }
  }
  // MM/DD/YYYY
  const mdy = s.match(/\b(0?[1-9]|1[0-2])[-/](0?[1-9]|[12]\d|3[01])[-/]((19|20)\d{2})\b/);
  if (mdy) {
    return `${mdy[3]}-${String(mdy[1]).padStart(2, '0')}-${String(mdy[2]).padStart(2, '0')}`;
  }
  return '';
}

/**
 * 필리핀 주요 신분증(PhilID, 운전면허, UMID, SSS, TIN, 여권, Postal ID) 텍스트에서 주요 필드를 추출합니다.
 */
export function parsePhilippineIdText(lines: LocalOcrLine[]): ParsedPhilippineId {
  const texts = lines.map((l) => l.text.trim()).filter(Boolean);
  const fullText = texts.join('\n');
  const upper = fullText.toUpperCase();

  let idType = '';
  if (/PHILSYS|PHILID|PAMBANSANG\s*PAGKAKAKILANLAN|REPUBLIC\s*OF\s*THE\s*PHILIPPINES/.test(upper) && /\b\d{4}[-\s]?\d{4}[-\s]?\d{4}[-\s]?\d{4}\b/.test(upper)) {
    idType = 'PhilID';
  } else if (/DRIVER'?S\s*LICENSE|LAND\s*TRANSPORTATION\s*OFFICE|\bLTO\b/.test(upper)) {
    idType = "Driver's License";
  } else if (/UNIFIED\s*MULTI[-\s]*PURPOSE|\bUMID\b|\bCRN\b/.test(upper)) {
    idType = 'UMID';
  } else if (/SOCIAL\s*SECURITY|\bSSS\b/.test(upper)) {
    idType = 'SSS ID';
  } else if (/INTERNAL\s*REVENUE|\bTIN\b|TAXPAYER/.test(upper)) {
    idType = 'TIN ID';
  } else if (/PASSPORT|PASAPORTE/.test(upper)) {
    idType = 'Passport';
  } else if (/POSTAL\s*ID|PHLPOST/.test(upper)) {
    idType = 'Postal ID';
  }

  let idNumber = '';
  const idPatterns: RegExp[] = [
    /\b(\d{4}[-\s]\d{4}[-\s]\d{4}[-\s]\d{4})\b/, // PhilID 16자리
    /\b([A-Z]\d{2}-\d{2}-\d{6})\b/,             // LTO 운전면허
    /\b(CRN[-\s:]?\d{4}[-\s]?\d{7}[-\s]?\d)\b/i, // UMID CRN
    /\b(\d{2}-\d{7}-\d)\b/,                      // SSS
    /\b(\d{3}-\d{3}-\d{3}(?:-\d{3,5})?)\b/,      // TIN
    /\b([A-Z]\d{7}[A-Z])\b/,                     // 필리핀 신여권
    /\b([A-Z]{2}\d{7})\b/,                       // 구여권/Postal 변형
  ];
  for (const pat of idPatterns) {
    const m = upper.match(pat);
    if (m?.[1]) {
      idNumber = m[1].replace(/^CRN[-\s:]?/i, '').replace(/\s+/g, '-').trim();
      break;
    }
  }

  let expiryDate = '';
  let dateOfBirth = '';

  for (let i = 0; i < texts.length; i++) {
    const line = texts[i]!;
    const lower = line.toLowerCase();
    const combined = i + 1 < texts.length ? `${line} ${texts[i + 1]}` : line;

    if (!expiryDate && /(expir|valid\s*until|valid\s*thru|validity)/.test(lower)) {
      const iso = normalizeDateToIso(line) || normalizeDateToIso(combined);
      if (iso) expiryDate = iso;
    }
    if (!dateOfBirth && /(birth|born|dob|kapanganakan)/.test(lower)) {
      const iso = normalizeDateToIso(line) || normalizeDateToIso(combined);
      if (iso) dateOfBirth = iso;
    }
  }

  let fullName = '';
  const nameLabel = /(surname|last\s*name|apelyido|given\s*names?|first\s*name|full\s*name|\bname\b)/i;
  for (let i = 0; i < texts.length; i++) {
    const line = texts[i]!;
    if (nameLabel.test(line)) {
      const after = line.replace(nameLabel, '').replace(/^[:.,\s\-/]+/, '').trim();
      if (after.length >= 3 && /[A-Za-z]{2,}/.test(after) && !/\d{3,}/.test(after)) {
        fullName = after.toUpperCase();
        break;
      }
      const next = (texts[i + 1] || '').trim();
      if (next.length >= 3 && /^[A-Za-z\s,.'\-]+$/.test(next)) {
        fullName = next.toUpperCase();
        break;
      }
    }
  }

  return {
    id_type: idType,
    full_name: fullName,
    id_number: idNumber,
    date_of_birth: dateOfBirth,
    expiry_date: expiryDate,
    raw_text: fullText,
    line_count: texts.length,
  };
}

/**
 * 구글 API 없이 브라우저 내부 PP-OCRv6 ONNX 모델로 신분증 텍스트를 읽습니다.
 * 저사양 폰 메모리 보호를 위해 검출 해상도는 640x640으로 제한합니다.
 */
export async function runLocalOcrOnBlob(
  blob: Blob,
  onProgress?: (message: string) => void
): Promise<LocalOcrResult> {
  try {
    await ensureOcrSessions(onProgress);
    if (!ocrDetSession || !ocrRecSession || !ocrDict) {
      throw new Error('Local OCR sessions failed to initialize');
    }

    if (onProgress) onProgress('Detecting text regions locally...');
    const srcCanvas = await blobToCanvas(blob, 1280);

    const detSize = 640;
    const detCanvas = document.createElement('canvas');
    detCanvas.width = detSize;
    detCanvas.height = detSize;
    detCanvas.getContext('2d')!.drawImage(srcCanvas, 0, 0, detSize, detSize);
    const detPixels = detCanvas.getContext('2d')!.getImageData(0, 0, detSize, detSize).data;

    const plane = detSize * detSize;
    const detFloat = new Float32Array(3 * plane);
    const mean = [0.485, 0.456, 0.406];
    const std = [0.229, 0.224, 0.225];
    for (let i = 0; i < plane; i++) {
      detFloat[i] = ((detPixels[i * 4] ?? 0) / 255 - mean[0]!) / std[0]!;
      detFloat[plane + i] = ((detPixels[i * 4 + 1] ?? 0) / 255 - mean[1]!) / std[1]!;
      detFloat[2 * plane + i] = ((detPixels[i * 4 + 2] ?? 0) / 255 - mean[2]!) / std[2]!;
    }

    const detInputName = ocrDetSession.inputNames[0] || 'x';
    const detOut = await ocrDetSession.run({
      [detInputName]: new ort.Tensor('float32', detFloat, [1, 3, detSize, detSize]),
    });
    const detOutName = ocrDetSession.outputNames[0]!;
    const probMap = detOut[detOutName]!.data as Float32Array;

    const boxes = extractBoxesByBfs(probMap, detSize, detSize, srcCanvas.width, srcCanvas.height, 0.3);
    const lines: LocalOcrLine[] = [];

    if (onProgress) onProgress(`Recognizing ${boxes.length} text lines locally...`);
    const recInputName = ocrRecSession.inputNames[0] || 'x';
    const recOutName = ocrRecSession.outputNames[0]!;

    for (const box of boxes) {
      const bw = Math.max(1, box[2] - box[0]);
      const bh = Math.max(1, box[3] - box[1]);
      // 세로가 과도하게 긴 영역은 스킵
      if (bh > bw * 2.5) continue;

      const recH = 48;
      const recW = Math.max(64, Math.min(320, Math.round((bw * recH) / bh)));
      const cropped = cropCanvas(srcCanvas, box, recW, recH, 0.04);
      const pixels = cropped.getContext('2d')!.getImageData(0, 0, recW, recH).data;

      const recPlane = recW * recH;
      const recFloat = new Float32Array(3 * recPlane);
      for (let i = 0; i < recPlane; i++) {
        recFloat[i] = ((pixels[i * 4] ?? 0) / 255 - 0.5) / 0.5;
        recFloat[recPlane + i] = ((pixels[i * 4 + 1] ?? 0) / 255 - 0.5) / 0.5;
        recFloat[2 * recPlane + i] = ((pixels[i * 4 + 2] ?? 0) / 255 - 0.5) / 0.5;
      }

      const recOut = await ocrRecSession.run({
        [recInputName]: new ort.Tensor('float32', recFloat, [1, 3, recH, recW]),
      });
      const outTensor = recOut[recOutName]!;
      const decoded = ctcDecode(outTensor.data as Float32Array, outTensor.dims, ocrDict);
      if (decoded.text.length > 0 && decoded.confidence >= 0.35) {
        lines.push({ text: decoded.text, confidence: decoded.confidence, box });
      }
    }

    const parsed = parsePhilippineIdText(lines);
    return {
      success: Boolean(parsed.id_number || parsed.full_name || parsed.expiry_date || lines.length > 0),
      engine: 'local-ppocr-onnx',
      lines,
      parsed,
    };
  } finally {
    // 83MB OCR 모델 메모리를 즉시 해제 (Cache API 캐시는 남아 있어 재로딩 시 네트워크 비용 없음)
    await releaseOcrSessions();
  }
}
