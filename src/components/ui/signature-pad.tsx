"use client";

import React, { useRef, useState, useEffect, useCallback } from 'react';
import { Button } from './button';
import { useAuth } from '@/contexts/AuthContext';

interface SignaturePadProps {
  onSave: (dataUrl: string) => void;
  onClear?: () => void;
}

export const SignaturePad: React.FC<SignaturePadProps> = ({ onSave, onClear }) => {
  const { t } = useAuth();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const ctxRef = useRef<CanvasRenderingContext2D | null>(null);
  const rectRef = useRef<DOMRect | null>(null);
  const isDrawingRef = useRef(false);
  const rafRef = useRef<number | null>(null);
  const pendingPointRef = useRef<{ x: number; y: number } | null>(null);

  const [hasDrawn, setHasDrawn] = useState(false);
  const [isConfirmed, setIsConfirmed] = useState(false);

  useEffect(() => {
    // memory-leak 디버거 연동 리소스 마운트 이벤트 방출
    window.dispatchEvent(new CustomEvent('utang-event-canvas-mount'));

    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // 고해상도(devicePixelRatio) 스케일링 적용
    const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    canvas.height = Math.max(1, Math.floor(rect.height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.strokeStyle = '#000';
    ctx.lineWidth = 2.5;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctxRef.current = ctx;
    rectRef.current = rect;

    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      ctxRef.current = null;
      rectRef.current = null;
      window.dispatchEvent(new CustomEvent('utang-event-canvas-unmount'));
    };
  }, []);

  const getCoordinates = useCallback((e: React.MouseEvent | React.TouchEvent, refreshRect = false) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };

    if (refreshRect || !rectRef.current) {
      rectRef.current = canvas.getBoundingClientRect();
    }
    const rect = rectRef.current;
    const touch = 'touches' in e ? e.touches[0] : null;
    const clientX = touch ? touch.clientX : (e as React.MouseEvent).clientX;
    const clientY = touch ? touch.clientY : (e as React.MouseEvent).clientY;

    return {
      x: clientX - rect.left,
      y: clientY - rect.top,
    };
  }, []);

  const startDrawing = (e: React.MouseEvent | React.TouchEvent) => {
    const ctx = ctxRef.current;
    if (!ctx) return;

    // 터치/마우스 시작 시점에만 getBoundingClientRect를 캐시하여 이동 중 리플로우 방지
    const { x, y } = getCoordinates(e, true);
    ctx.beginPath();
    ctx.moveTo(x, y);
    isDrawingRef.current = true;
    setHasDrawn(true);
    setIsConfirmed(false);
  };

  const draw = (e: React.MouseEvent | React.TouchEvent) => {
    if (!isDrawingRef.current) return;
    pendingPointRef.current = getCoordinates(e, false);

    // requestAnimationFrame으로 그리기 빈도 조절 (저사양 기기 멈춤 방지)
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      const point = pendingPointRef.current;
      const ctx = ctxRef.current;
      if (!point || !ctx) return;
      ctx.lineTo(point.x, point.y);
      ctx.stroke();
      pendingPointRef.current = null;
    });
  };

  const stopDrawing = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      const point = pendingPointRef.current;
      const ctx = ctxRef.current;
      if (point && ctx) {
        ctx.lineTo(point.x, point.y);
        ctx.stroke();
      }
      pendingPointRef.current = null;
    }
    isDrawingRef.current = false;
  };

  const confirmSignature = () => {
    if (!hasDrawn) return;
    if (canvasRef.current) {
      // 최종 확인 버튼 클릭 시에만 단 1회 무거운 toDataURL() 변환 수행
      onSave(canvasRef.current.toDataURL());
      setIsConfirmed(true);
    }
  };

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    const ctx = ctxRef.current;
    if (!canvas || !ctx) return;

    const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    ctx.clearRect(0, 0, canvas.width / dpr, canvas.height / dpr);
    setHasDrawn(false);
    setIsConfirmed(false);
    if (onClear) onClear();
  };

  return (
    <div className="space-y-4">
      <div className="border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-xl overflow-hidden bg-white relative">
        <canvas
          ref={canvasRef}
          onMouseDown={startDrawing}
          onMouseMove={draw}
          onMouseUp={stopDrawing}
          onMouseOut={stopDrawing}
          onTouchStart={startDrawing}
          onTouchMove={draw}
          onTouchEnd={stopDrawing}
          onTouchCancel={stopDrawing}
          className="w-full h-40 touch-none cursor-crosshair block"
        />
        {isConfirmed && (
          <div className="absolute inset-0 bg-emerald-500/10 backdrop-blur-[1px] flex items-center justify-center pointer-events-none">
            <span className="bg-emerald-500 text-white font-bold text-xs px-3 py-1 rounded-full shadow-md">
              {t('sig_completed_badge')}
            </span>
          </div>
        )}
      </div>
      <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3">
        <p className="text-[11px] text-slate-500 dark:text-slate-400 font-bold">
          {hasDrawn
            ? isConfirmed
              ? t('sig_done_hint')
              : t('sig_confirm_hint')
            : t('sig_draw_hint')}
        </p>
        <div className="flex space-x-2 shrink-0">
          <Button
            type="button"
            variant="outline"
            onClick={clearCanvas}
            className="min-h-[44px] h-11 px-4 text-xs rounded-xl font-bold"
          >
            {t('clear')}
          </Button>
          <Button
            type="button"
            variant={isConfirmed ? 'outline' : 'default'}
            disabled={!hasDrawn}
            onClick={confirmSignature}
            className={`min-h-[44px] h-11 px-4 text-xs rounded-xl font-bold transition-all ${
              isConfirmed
                ? 'border-emerald-500 text-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-950/30'
                : 'bg-blue-600 text-white hover:bg-blue-700'
            }`}
          >
            {isConfirmed ? t('sig_edit_btn') : t('sig_confirm_btn')}
          </Button>
        </div>
      </div>
    </div>
  );
};
