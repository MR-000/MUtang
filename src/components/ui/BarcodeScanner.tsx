"use client";

import React, { useEffect, useRef, useState } from 'react';
import { Camera, X } from 'lucide-react';
import { Button } from './button';
import { useAuth } from '@/contexts/AuthContext';
import { BrowserMultiFormatReader, NotFoundException } from '@zxing/library';

type Lang = 'en' | 'tl' | 'ko' | 'zh' | 'ja';

const SCANNER_TEXT: Record<Lang, {
  scanBarcode: string;
  loadingCamera: string;
  alignHint: string;
  cameraNotFound: string;
  accessDenied: string;
  closeScanner: string;
}> = {
  en: {
    scanBarcode: 'Scan Barcode',
    loadingCamera: 'Loading camera...',
    alignHint: 'Align barcode inside the frame (bring it closer to scan)',
    cameraNotFound: 'Camera device not found.',
    accessDenied: 'No camera access or camera is in use. Please grant permission.',
    closeScanner: 'Close scanner',
  },
  tl: {
    scanBarcode: 'I-scan ang Barcode',
    loadingCamera: 'Binubuksan ang camera...',
    alignHint: 'Ihanay ang barcode sa loob ng frame (ilapit upang ma-scan)',
    cameraNotFound: 'Hindi makita ang camera device.',
    accessDenied: 'Walang pahintulot sa camera o ginagamit ito. Mangyaring bigyan ng pahintulot.',
    closeScanner: 'Isara ang scanner',
  },
  ko: {
    scanBarcode: '바코드 스캔',
    loadingCamera: '카메라를 불러오는 중...',
    alignHint: '바코드를 사각형 프레임 안에 맞춰 주세요 (가까이 대면 잘 인식됩니다)',
    cameraNotFound: '카메라 장치를 찾을 수 없습니다.',
    accessDenied: '카메라 접근 권한이 없거나 다른 앱에서 사용 중입니다.',
    closeScanner: '스캐너 닫기',
  },
  zh: {
    scanBarcode: '扫描条形码',
    loadingCamera: '正在打开相机...',
    alignHint: '请将条形码对齐到框内（靠近一些更易识别）',
    cameraNotFound: '未找到相机设备。',
    accessDenied: '没有相机权限或相机正被占用，请授予权限。',
    closeScanner: '关闭扫描器',
  },
  ja: {
    scanBarcode: 'バーコードスキャン',
    loadingCamera: 'カメラを起動しています...',
    alignHint: '枠内にバーコードを合わせてください（近づけると読み取りやすくなります）',
    cameraNotFound: 'カメラデバイスが見つかりません。',
    accessDenied: 'カメラ権限がないか他のアプリで使用中です。権限を許可してください。',
    closeScanner: 'スキャナーを閉じる',
  },
};

interface BarcodeScannerProps {
  onScan: (barcode: string) => void;
  onClose: () => void;
}

export function BarcodeScanner({ onScan, onClose }: BarcodeScannerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const [scanType, setScanType] = useState<'web-detector' | 'zxing' | 'loading'>('loading');
  const { t, language } = useAuth();
  const copy = SCANNER_TEXT[(language as Lang) in SCANNER_TEXT ? (language as Lang) : 'en'];

  const onScanRef = useRef(onScan);
  const onCloseRef = useRef(onClose);

  useEffect(() => { onScanRef.current = onScan; }, [onScan]);
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);

  const translateOrFallback = (key: string, fallback: string) => {
    const val = t(key);
    return !val || val === key ? fallback : val;
  };

  useEffect(() => {
    window.dispatchEvent(new CustomEvent('utang-event-scanner-mount'));
    let active = true;
    let stream: MediaStream | null = null;
    let codeReader: BrowserMultiFormatReader | null = null;
    let animationFrameId: number | null = null;

    const stopStreamTracks = (target: MediaStream | null) => {
      if (target) {
        target.getTracks().forEach((track) => track.stop());
      }
    };

    const initScanner = async () => {
      if (typeof window === 'undefined') return;

      try {
        const tempReader = new BrowserMultiFormatReader();
        const videoInputDevices = await tempReader.listVideoInputDevices();
        if (!active) return;

        if (videoInputDevices.length === 0) {
          throw new Error('camera_not_found');
        }

        let selectedDeviceId = videoInputDevices[0]!.deviceId;
        for (const device of videoInputDevices) {
          const label = device.label.toLowerCase();
          if (
            label.includes('back') ||
            label.includes('environment') ||
            label.includes('rear') ||
            label.includes('후면')
          ) {
            selectedDeviceId = device.deviceId;
            break;
          }
        }

        const constraints: MediaStreamConstraints = {
          video: {
            deviceId: { exact: selectedDeviceId },
            facingMode: { ideal: 'environment' },
            width: { min: 640, ideal: 1280, max: 1920 },
            height: { min: 480, ideal: 720, max: 1080 },
          },
          audio: false,
        };

        const acquiredStream = await navigator.mediaDevices.getUserMedia(constraints);

        // getUserMedia 대기 중 언마운트되었으면 즉시 트랙 종료하여 하드웨어 누수 차단
        if (!active) {
          stopStreamTracks(acquiredStream);
          return;
        }
        stream = acquiredStream;

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.setAttribute('playsinline', 'true');
          await videoRef.current.play().catch((playErr) => {
            if (playErr?.name !== 'AbortError') {
              console.warn('Scanner video play warning:', playErr);
            }
          });
        }

        if (!active) return;

        if ('BarcodeDetector' in window) {
          setScanType('web-detector');
          const BarcodeDetectorClass = (window as unknown as { BarcodeDetector: new (opts: { formats: string[] }) => { detect: (el: HTMLVideoElement) => Promise<{ rawValue: string }[]> } }).BarcodeDetector;
          const detector = new BarcodeDetectorClass({
            formats: ['qr_code', 'code_128', 'code_39', 'ean_13', 'ean_8', 'upc_a', 'upc_e'],
          });

          const detectFrame = async () => {
            if (!videoRef.current || !active) return;
            try {
              if (videoRef.current.readyState === videoRef.current.HAVE_ENOUGH_DATA) {
                const barcodes = await detector.detect(videoRef.current);
                if (barcodes.length > 0 && active) {
                  active = false;
                  onScanRef.current(barcodes[0]!.rawValue);
                  onCloseRef.current();
                  return;
                }
              }
            } catch (err) {
              console.error('BarcodeDetector error:', err);
            }
            if (active) {
              animationFrameId = requestAnimationFrame(detectFrame);
            }
          };
          detectFrame();
          return;
        }

        // 구형 브라우저 ZXing 폴백: 기존 stream 재사용으로 카메라 중복 오픈 방지
        if (active && videoRef.current) {
          setScanType('zxing');
          codeReader = new BrowserMultiFormatReader();
          await codeReader.decodeFromStream(
            stream,
            videoRef.current,
            (result, err) => {
              if (result && active) {
                active = false;
                codeReader?.reset();
                onScanRef.current(result.getText());
                onCloseRef.current();
              }
              if (err && !(err instanceof NotFoundException)) {
                console.error('zxing scanner error:', err);
              }
            }
          );
        }
      } catch (err: unknown) {
        if (!active) return;
        console.error('Web Camera init error:', err);
        const errMessage = err instanceof Error ? err.message : '';
        if (errorRef.current) {
          const msg = errMessage === 'camera_not_found'
            ? translateOrFallback('camera_not_found', copy.cameraNotFound)
            : translateOrFallback('camera_access_denied', copy.accessDenied);

          errorRef.current.textContent = msg;
          errorRef.current.style.display = 'flex';
        }
        if (videoRef.current) {
          videoRef.current.style.display = 'none';
        }
        setScanType('zxing');
      }
    };

    initScanner();

    const videoEl = videoRef.current;

    return () => {
      active = false;
      window.dispatchEvent(new CustomEvent('utang-event-scanner-unmount'));

      if (codeReader) {
        codeReader.reset();
      }
      if (animationFrameId !== null) {
        cancelAnimationFrame(animationFrameId);
      }
      stopStreamTracks(stream);
      stream = null;
      if (videoEl) {
        videoEl.srcObject = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="fixed inset-0 bg-black z-50 flex flex-col">
      <div className="flex justify-between items-center p-4 bg-black/50 text-white z-10 absolute top-0 left-0 right-0">
        <h3 className="font-bold text-lg flex items-center gap-2">
          <Camera className="w-5 h-5" />
          {translateOrFallback('scan_barcode', copy.scanBarcode)}
        </h3>
        <Button
          variant="ghost"
          size="icon"
          aria-label={copy.closeScanner}
          onClick={onClose}
          className="min-w-[44px] min-h-[44px] w-11 h-11 text-white hover:bg-white/20 rounded-full"
        >
          <X className="w-6 h-6" />
        </Button>
      </div>

      <div className="relative flex-1 flex items-center justify-center overflow-hidden">
        <div
          ref={errorRef}
          style={{ display: 'none' }}
          className="text-red-400 font-bold p-6 bg-white/10 rounded-2xl text-center backdrop-blur-md max-w-xs mx-auto leading-relaxed text-xs items-center justify-center z-20"
        />

        {scanType === 'loading' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black text-white z-10">
            <div className="w-8 h-8 border-4 border-t-green-500 border-green-200 rounded-full animate-spin mb-4" />
            <p className="text-xs font-bold">{translateOrFallback('loading_camera', copy.loadingCamera)}</p>
          </div>
        )}

        <video
          ref={videoRef}
          className="w-full h-full object-cover"
          playsInline
          muted
        />

        <div className="absolute inset-0 flex items-center justify-center pointer-events-none bg-black/40">
          <div className="w-[85%] max-w-sm h-40 border-2 border-green-500 rounded-2xl relative bg-transparent flex flex-col justify-between overflow-hidden">
            <div className="absolute -top-1 -left-1 w-6 h-6 border-t-4 border-l-4 border-green-500 rounded-tl-md" />
            <div className="absolute -top-1 -right-1 w-6 h-6 border-t-4 border-r-4 border-green-500 rounded-tr-md" />
            <div className="absolute -bottom-1 -left-1 w-6 h-6 border-b-4 border-l-4 border-green-500 rounded-bl-md" />
            <div className="absolute -bottom-1 -right-1 w-6 h-6 border-b-4 border-r-4 border-green-500 rounded-br-md" />
            <div className="w-full h-0.5 bg-green-500 animate-[pulse_2s_ease-in-out_infinite] shadow-[0_0_8px_2px_rgba(34,197,94,0.6)] my-auto" />
          </div>
        </div>

        <p className="absolute bottom-10 text-white/90 font-bold text-xs bg-black/75 px-4 py-2.5 rounded-full text-center max-w-[90%] backdrop-blur-sm tracking-wide z-10">
          {translateOrFallback('align_barcode_hint', copy.alignHint)}
        </p>
      </div>
    </div>
  );
}
