"use client";

import React, { useRef, useState, useEffect } from 'react';
import { Camera, X, RefreshCcw, Loader2, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';

type Lang = 'en' | 'tl' | 'ko' | 'zh' | 'ja';

const CAMERA_TEXT: Record<Lang, {
  liveCapture: string;
  loadingCamera: string;
  accessDenied: string;
  captureFailed: string;
  idGuide: string;
  selfieGuide: string;
  switchCamera: string;
  closeCamera: string;
  takePhoto: string;
  statusMessages: string[];
}> = {
  en: {
    liveCapture: 'AI Live Capture',
    loadingCamera: 'Loading camera...',
    accessDenied: 'Camera permission denied or camera is in use by another app.',
    captureFailed: 'Failed to capture image. Please try again.',
    idGuide: 'Align your ID inside the frame',
    selfieGuide: 'Look straight ahead and center your face',
    switchCamera: 'Switch camera',
    closeCamera: 'Close camera',
    takePhoto: 'Take photo',
    statusMessages: [
      'Waiting for quality check...',
      'Checking edge alignment...',
      'Monitoring glare and lighting...',
      'Checking focus and sharpness...',
      'Ready to capture',
    ],
  },
  tl: {
    liveCapture: 'AI Live Capture',
    loadingCamera: 'Binubuksan ang camera...',
    accessDenied: 'Walang pahintulot sa camera o ginagamit ito ng ibang app.',
    captureFailed: 'Nabigong kunan ang larawan. Pakisubukan muli.',
    idGuide: 'Ihanay ang iyong ID sa loob ng frame',
    selfieGuide: 'Tumingin nang diretso at igitna ang mukha',
    switchCamera: 'Palitan ang camera',
    closeCamera: 'Isara ang camera',
    takePhoto: 'Kunan ng larawan',
    statusMessages: [
      'Naghihintay ng pagsusuri sa kalidad...',
      'Sinusuri ang gilid ng dokumento...',
      'Sinusuri ang liwanag at silaw...',
      'Sinusuri ang linaw ng pokus...',
      'Handa na sa pagkuha',
    ],
  },
  ko: {
    liveCapture: 'AI 라이브 촬영',
    loadingCamera: '카메라를 불러오는 중...',
    accessDenied: '카메라 접근 권한이 없거나 다른 앱에서 사용 중입니다.',
    captureFailed: '이미지 추출에 실패했습니다. 다시 시도해 주세요.',
    idGuide: '여기에 신분증을 정렬해 주세요',
    selfieGuide: '정면을 바라보고 얼굴을 중앙에 맞춰 주세요',
    switchCamera: '카메라 전환',
    closeCamera: '카메라 닫기',
    takePhoto: '사진 촬영',
    statusMessages: [
      '화질 분석 대기 중...',
      '테두리 정렬 상태 확인 중...',
      '빛반사 및 조도 추적 중...',
      '초점 및 선명도 분석 중...',
      '촬영 준비 완료',
    ],
  },
  zh: {
    liveCapture: 'AI 实时拍摄',
    loadingCamera: '正在打开相机...',
    accessDenied: '没有相机权限或相机正被其他应用占用。',
    captureFailed: '图像截取失败，请重试。',
    idGuide: '请将证件对齐到框内',
    selfieGuide: '请直视镜头并将面部居中',
    switchCamera: '切换镜头',
    closeCamera: '关闭相机',
    takePhoto: '拍照',
    statusMessages: [
      '等待画质检测...',
      '正在检测边缘对齐...',
      '正在监测反光与亮度...',
      '正在检测对焦与清晰度...',
      '准备就绪，可以拍摄',
    ],
  },
  ja: {
    liveCapture: 'AI ライブ撮影',
    loadingCamera: 'カメラを起動しています...',
    accessDenied: 'カメラへのアクセス権限がないか、他のアプリで使用中です。',
    captureFailed: '画像の取得に失敗しました。もう一度お試しください。',
    idGuide: '枠内に本人確認書類を合わせてください',
    selfieGuide: '正面を向き、顔を中央に合わせてください',
    switchCamera: 'カメラ切替',
    closeCamera: 'カメラを閉じる',
    takePhoto: '撮影する',
    statusMessages: [
      '画質チェック待機中...',
      '枠の位置を確認中...',
      '反射と明るさを監視中...',
      'ピントと鮮明度を確認中...',
      '撮影準備完了',
    ],
  },
};

interface MLIDCameraProps {
  mode: 'id' | 'selfie';
  onCapture: (file: File, preview: string) => void;
  onClose: () => void;
  t: (key: string) => string;
  createPreview?: boolean;
}

export default function MLIDCamera({ mode, onCapture, onClose, t, createPreview = true }: MLIDCameraProps) {
  const { language } = useAuth();
  const copy = CAMERA_TEXT[(language as Lang) in CAMERA_TEXT ? (language as Lang) : 'en'];

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const onCloseRef = useRef(onClose);
  const [loading, setLoading] = useState(true);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>(mode === 'selfie' ? 'user' : 'environment');
  const [statusIndex, setStatusIndex] = useState(0);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const translateOrFallback = (key: string, fallback: string) => {
    const val = t(key);
    return !val || val === key ? fallback : val;
  };

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  };

  useEffect(() => {
    let active = true;

    const startCamera = async () => {
      setLoading(true);
      stopCamera();
      try {
        const constraints: MediaStreamConstraints = {
          video: {
            facingMode,
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        };
        const stream = await navigator.mediaDevices.getUserMedia(constraints);

        // getUserMedia 대기 중 언마운트 또는 카메라 전환 발생 시 즉시 스트림 해제
        if (!active) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.setAttribute('playsinline', 'true');
          await videoRef.current.play().catch((playErr) => {
            if (playErr?.name !== 'AbortError') {
              console.warn('Video play warning:', playErr);
            }
          });
        }
      } catch (err) {
        if (!active) return;
        console.error('Camera Access Error:', err);
        toast.error(translateOrFallback('camera_access_denied', copy.accessDenied));
        onCloseRef.current();
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    startCamera();

    return () => {
      active = false;
      stopCamera();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [facingMode]);

  useEffect(() => {
    const timer = setInterval(() => {
      setStatusIndex((prev) => (prev + 1) % copy.statusMessages.length);
    }, 2000);
    return () => clearInterval(timer);
  }, [copy.statusMessages.length]);

  const switchCamera = () => {
    setFacingMode((prev) => (prev === 'user' ? 'environment' : 'user'));
  };

  const capturePhoto = () => {
    if (!videoRef.current) return;
    try {
      const video = videoRef.current;
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth || 1280;
      canvas.height = video.videoHeight || 720;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // 전면 카메라 셀피일 때 좌우 반전 보정
      if (facingMode === 'user') {
        ctx.translate(canvas.width, 0);
        ctx.scale(-1, 1);
      }

      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

      canvas.toBlob(
        (blob) => {
          if (!blob) {
            toast.error(copy.captureFailed);
            return;
          }

          const file = new File([blob], `${mode}_capture_${Date.now()}.jpg`, { type: 'image/jpeg' });
          const preview = createPreview ? URL.createObjectURL(blob) : '';

          stopCamera();
          onCapture(file, preview);
        },
        'image/jpeg',
        0.85
      );
    } catch (e) {
      console.error(e);
      toast.error(copy.captureFailed);
    }
  };

  const analyzingText = copy.statusMessages[statusIndex] ?? copy.statusMessages[0];

  return (
    <div className="fixed inset-0 z-[100] bg-black flex flex-col justify-between overflow-hidden animate-in fade-in duration-300">
      {/* Header Overlay */}
      <div className="absolute top-0 inset-x-0 p-5 bg-gradient-to-b from-black/80 to-transparent flex items-center justify-between z-30">
        <span className="text-xs font-black uppercase tracking-[0.2em] text-blue-400 flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-blue-400 animate-pulse" />
          {copy.liveCapture}
        </span>
        <button
          type="button"
          aria-label={copy.closeCamera}
          onClick={() => {
            stopCamera();
            onClose();
          }}
          className="min-w-[44px] min-h-[44px] w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white backdrop-blur-md transition-all active:scale-95"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Video Viewport */}
      <div className="relative flex-1 w-full flex items-center justify-center bg-black">
        {loading && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/90 z-20 gap-4">
            <Loader2 className="w-10 h-10 text-blue-500 animate-spin" />
            <span className="text-xs font-bold tracking-wider text-slate-300">{copy.loadingCamera}</span>
          </div>
        )}

        <video
          ref={videoRef}
          className={`w-full h-full object-cover ${facingMode === 'user' ? 'scale-x-[-1]' : ''}`}
          muted
          playsInline
        />

        {/* Scan Guide Frame Overlay */}
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none z-10">
          {mode === 'id' ? (
            <div className="w-[85%] aspect-[1.58/1] max-w-sm border-2 border-dashed border-blue-500/80 rounded-2xl relative shadow-[0_0_0_9999px_rgba(0,0,0,0.65)]">
              <div className="absolute top-4 left-4 w-6 h-6 border-t-4 border-l-4 border-blue-500 rounded-tl-md" />
              <div className="absolute top-4 right-4 w-6 h-6 border-t-4 border-r-4 border-blue-500 rounded-tr-md" />
              <div className="absolute bottom-4 left-4 w-6 h-6 border-b-4 border-l-4 border-blue-500 rounded-bl-md" />
              <div className="absolute bottom-4 right-4 w-6 h-6 border-b-4 border-r-4 border-blue-500 rounded-br-md" />

              <div className="absolute inset-x-0 -bottom-9 text-center">
                <span className="text-[11px] font-bold text-blue-300 bg-black/70 px-3 py-1 rounded-full backdrop-blur-sm">
                  {translateOrFallback('camera_guide_overlay', copy.idGuide)}
                </span>
              </div>
            </div>
          ) : (
            <div className="w-[65%] aspect-[1/1.2] max-w-xs border-2 border-dashed border-blue-500/80 rounded-[120px] relative shadow-[0_0_0_9999px_rgba(0,0,0,0.65)]">
              <div className="absolute top-6 left-1/2 -translate-x-1/2 w-4 h-4 border-t-4 border-blue-500 rounded-full" />

              <div className="absolute inset-x-0 -bottom-9 text-center">
                <span className="text-[11px] font-bold text-blue-300 bg-black/70 px-3 py-1 rounded-full backdrop-blur-sm">
                  {copy.selfieGuide}
                </span>
              </div>
            </div>
          )}

          {/* Status Subtitle */}
          <div className="absolute bottom-[160px] text-center w-full px-6">
            <p className="text-[11px] font-bold tracking-wide text-slate-200 bg-blue-950/70 border border-blue-500/20 py-2 px-4 rounded-xl inline-block backdrop-blur-md">
              {analyzingText}
            </p>
          </div>

          {/* Capture Controls */}
          <div className="absolute bottom-[40px] inset-x-0 flex flex-col items-center gap-4 justify-center pointer-events-auto w-full">
            <div className="flex items-center gap-8">
              <button
                type="button"
                aria-label={copy.switchCamera}
                onClick={switchCamera}
                className="min-w-[48px] min-h-[48px] w-12 h-12 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white backdrop-blur-md transition-all active:scale-90"
              >
                <RefreshCcw className="w-5 h-5" />
              </button>

              <button
                type="button"
                aria-label={copy.takePhoto}
                onClick={capturePhoto}
                disabled={loading}
                className="w-20 h-20 rounded-full bg-blue-600 hover:bg-blue-500 disabled:bg-slate-600 border-4 border-white/40 active:scale-90 transition-all flex items-center justify-center text-white shadow-xl shadow-blue-500/20"
              >
                <Camera className="w-8 h-8" />
              </button>

              <div className="w-12 h-12" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
