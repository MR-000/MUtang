import React, { useEffect, useRef, useState } from 'react';
import { Camera, RefreshCw, X, AlertCircle } from 'lucide-react';

type Lang = 'en' | 'tl' | 'ko' | 'zh' | 'ja';

const CAMERA_COPY: Record<Lang, {
  selfieTitle: string;
  idTitle: string;
  receiptTitle: string;
  switchCamera: string;
  close: string;
  accessError: string;
  retry: string;
  rectGuide: string;
  takePhoto: string;
}> = {
  en: {
    selfieTitle: 'Selfie Capture',
    idTitle: 'ID Card Capture',
    receiptTitle: 'Receipt Capture',
    switchCamera: 'Switch camera',
    close: 'Close',
    accessError: 'Camera permission denied or camera is in use by another app.',
    retry: 'Try Again',
    rectGuide: 'Align document inside the frame',
    takePhoto: 'Take photo',
  },
  tl: {
    selfieTitle: 'Kuha ng Selfie',
    idTitle: 'Kuha ng ID',
    receiptTitle: 'Kuha ng Resibo',
    switchCamera: 'Palitan ang camera',
    close: 'Isara',
    accessError: 'Walang pahintulot sa camera o ginagamit ito ng ibang app.',
    retry: 'Subukan Muli',
    rectGuide: 'Ihanay ang dokumento sa loob ng frame',
    takePhoto: 'Kunan ng larawan',
  },
  ko: {
    selfieTitle: '본인 얼굴 촬영',
    idTitle: '신분증 촬영',
    receiptTitle: '영수증 촬영',
    switchCamera: '카메라 전환',
    close: '닫기',
    accessError: '카메라 접근 권한이 없거나 다른 앱에서 사용 중입니다.',
    retry: '다시 시도하기',
    rectGuide: '사각형 영역에 수평을 맞춰 주세요',
    takePhoto: '사진 촬영',
  },
  zh: {
    selfieTitle: '自拍拍摄',
    idTitle: '证件拍摄',
    receiptTitle: '收据拍摄',
    switchCamera: '切换镜头',
    close: '关闭',
    accessError: '没有相机权限或相机正被其他应用占用。',
    retry: '重试',
    rectGuide: '请将证件对齐到框内',
    takePhoto: '拍照',
  },
  ja: {
    selfieTitle: 'セルフィー撮影',
    idTitle: '本人確認書類撮影',
    receiptTitle: '領収書撮影',
    switchCamera: 'カメラ切替',
    close: '閉じる',
    accessError: 'カメラ権限がないか、他のアプリで使用中です。',
    retry: '再試行',
    rectGuide: '枠内に水平に合わせてください',
    takePhoto: '撮影する',
  },
};

function detectLanguage(): Lang {
  if (typeof window !== 'undefined') {
    const saved = window.localStorage.getItem('utang_lang');
    if (saved && saved in CAMERA_COPY) return saved as Lang;
  }
  if (typeof navigator !== 'undefined' && navigator.language) {
    const prefix = navigator.language.split('-')[0]?.toLowerCase();
    if (prefix && prefix in CAMERA_COPY) return prefix as Lang;
  }
  return 'en';
}

interface CameraCaptureProps {
  mode: 'id' | 'selfie' | 'receipt';
  onCapture: (canvas: HTMLCanvasElement) => void;
  onClose: () => void;
}

export const CameraCapture: React.FC<CameraCaptureProps> = ({ mode, onCapture, onClose }) => {
  const copy = CAMERA_COPY[detectLanguage()];
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const mountedRef = useRef<boolean>(true);
  const requestIdRef = useRef<number>(0);

  const [facingMode, setFacingMode] = useState<'user' | 'environment'>(
    mode === 'selfie' ? 'user' : 'environment'
  );
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [isStreamActive, setIsStreamActive] = useState<boolean>(false);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    if (mountedRef.current) {
      setIsStreamActive(false);
    }
  };

  const startCamera = async () => {
    const currentReqId = ++requestIdRef.current;
    stopCamera();
    if (mountedRef.current) setErrorMsg('');

    try {
      const constraints: MediaStreamConstraints = {
        video: {
          facingMode,
          width: { ideal: 1280 },
          height: { ideal: 720 },
          aspectRatio: { ideal: 1.7777777778 },
        },
        audio: false,
      };

      const stream = await navigator.mediaDevices.getUserMedia(constraints);

      // getUserMedia 대기 중 언마운트 또는 재요청 발생 시 스트림 즉시 종료
      if (!mountedRef.current || currentReqId !== requestIdRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      streamRef.current = stream;

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch((playErr) => {
          if (playErr?.name !== 'AbortError') {
            console.warn('[CameraCapture] video play warning:', playErr);
          }
        });
        if (mountedRef.current && currentReqId === requestIdRef.current) {
          setIsStreamActive(true);
        }
      }
    } catch (err) {
      if (!mountedRef.current || currentReqId !== requestIdRef.current) return;
      console.error('Camera stream access failed:', err);
      setErrorMsg(copy.accessError);
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    startCamera();
    return () => {
      mountedRef.current = false;
      requestIdRef.current += 1;
      stopCamera();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [facingMode]);

  const toggleFacingMode = () => {
    setFacingMode((prev) => (prev === 'user' ? 'environment' : 'user'));
  };

  const capturePhoto = () => {
    if (!videoRef.current || !isStreamActive) return;

    const video = videoRef.current;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;

    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      stopCamera();
      onCapture(canvas);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-950 text-white select-none">
      {/* 상단 컨트롤바 */}
      <header className="flex items-center justify-between p-4 bg-slate-900/80 backdrop-blur-md">
        <span className="font-bold text-sm">
          {mode === 'selfie' ? copy.selfieTitle : mode === 'id' ? copy.idTitle : copy.receiptTitle}
        </span>
        <div className="flex gap-3">
          <button
            type="button"
            onClick={toggleFacingMode}
            className="min-w-[44px] min-h-[44px] w-11 h-11 flex items-center justify-center bg-slate-800 hover:bg-slate-700 rounded-full transition"
            title={copy.switchCamera}
            aria-label={copy.switchCamera}
          >
            <RefreshCw className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="min-w-[44px] min-h-[44px] w-11 h-11 flex items-center justify-center bg-slate-800 hover:bg-slate-700 rounded-full transition"
            title={copy.close}
            aria-label={copy.close}
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* 카메라 뷰포트 영역 */}
      <div className="relative flex-1 flex items-center justify-center overflow-hidden bg-black">
        {errorMsg ? (
          <div className="p-6 text-center max-w-xs space-y-4">
            <AlertCircle className="w-12 h-12 text-red-500 mx-auto" />
            <p className="text-sm font-semibold">{errorMsg}</p>
            <button
              type="button"
              onClick={startCamera}
              className="min-h-[44px] px-5 py-2.5 bg-blue-600 hover:bg-blue-700 rounded-xl text-xs font-bold transition"
            >
              {copy.retry}
            </button>
          </div>
        ) : (
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="w-full h-full object-cover"
          />
        )}

        {/* 촬영 가이드 오버레이 */}
        {!errorMsg && isStreamActive && (
          <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
            {mode === 'selfie' ? (
              <div className="w-64 h-80 rounded-full border-4 border-dashed border-blue-500 bg-transparent shadow-[0_0_0_9999px_rgba(15,23,42,0.6)]" />
            ) : (
              <div className="w-[85vw] max-w-md aspect-[1.58/1] rounded-3xl border-4 border-dashed border-blue-500 bg-transparent shadow-[0_0_0_9999px_rgba(15,23,42,0.6)] flex items-center justify-center">
                <span className="text-[11px] text-blue-300 font-bold bg-slate-900/90 px-3 py-1 rounded-full">
                  {copy.rectGuide}
                </span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 하단 캡처 컨트롤 영역 */}
      <footer className="p-6 bg-slate-900/90 backdrop-blur-md flex justify-center items-center">
        <button
          type="button"
          onClick={capturePhoto}
          disabled={!isStreamActive}
          className="min-w-[64px] min-h-[64px] w-18 h-18 bg-white hover:bg-slate-100 disabled:bg-slate-700 text-slate-950 rounded-full flex items-center justify-center shadow-lg transition active:scale-95 disabled:scale-100"
          title={copy.takePhoto}
          aria-label={copy.takePhoto}
        >
          <Camera className="w-8 h-8" />
        </button>
      </footer>
    </div>
  );
};

export default CameraCapture;
