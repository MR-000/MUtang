import * as ort from 'onnxruntime-web';

let ortConfigured = false;

/**
 * Vite base 경로(/pwa/)를 기준으로 정적 자산 URL 생성
 */
export function getAssetUrl(relativePath: string): string {
  const base = import.meta.env.BASE_URL.endsWith('/')
    ? import.meta.env.BASE_URL
    : `${import.meta.env.BASE_URL}/`;
  const cleanPath = relativePath.replace(/^\/+/, '');
  return `${base}${cleanPath}`;
}

/**
 * 저사양 기기 메인 스레드 멈춤 방지를 위한 ONNX Runtime Web WASM 설정
 * - proxy: true 로 워커 스레드에서 추론 실행
 * - numThreads: COOP/COEP 활성화 환경에서만 최대 2개 스레드로 제한
 */
export function configureOrtEnv(): void {
  if (ortConfigured) return;

  const base = import.meta.env.BASE_URL.endsWith('/')
    ? import.meta.env.BASE_URL
    : `${import.meta.env.BASE_URL}/`;

  ort.env.wasm.wasmPaths = base;
  ort.env.wasm.proxy = true;

  const hwThreads =
    typeof navigator !== 'undefined' && typeof navigator.hardwareConcurrency === 'number'
      ? navigator.hardwareConcurrency
      : 1;
  const isIsolated = typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated;
  ort.env.wasm.numThreads = isIsolated ? Math.min(2, Math.max(1, hwThreads)) : 1;

  ortConfigured = true;
}
