/**
 * 대용량 AI 모델 ONNX 자산을 브라우저 Cache API에 보관하여 오프라인 기동 시 고속 로딩 지원
 */
export async function fetchWithCache(url: string, onProgress?: (msg: string) => void): Promise<ArrayBuffer> {
  const cacheName = 'mutang-ai-models';
  const fileName = url.split('/').pop() || url;
  try {
    const cache = await caches.open(cacheName);
    const cachedResponse = await cache.match(url);
    if (cachedResponse) {
      console.log(`[Cache] Found model in Cache Storage: ${url}`);
      if (onProgress) onProgress(`Loading from cache: ${fileName}`);
      return await cachedResponse.arrayBuffer();
    }

    console.log(`[Cache] Cache miss. Fetching from network: ${url}`);
    if (onProgress) onProgress(`Downloading model (first time): ${fileName}`);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Network response was not ok (${response.status}): ${url}`);

    // 캐시에 응답 복사본 저장
    await cache.put(url, response.clone());
    return await response.arrayBuffer();
  } catch (err) {
    console.warn(`[Cache] Cache API load failed, falling back to direct network fetch: ${err}`);
    if (onProgress) onProgress(`Downloading directly: ${fileName}`);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Direct fetch failed (${response.status}): ${url}`);
    return await response.arrayBuffer();
  }
}
