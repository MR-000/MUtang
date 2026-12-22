'use client';

import React from 'react';
import { Button } from '@/components/ui/button';
import { AlertTriangle, RefreshCcw } from 'lucide-react';
import { getTranslation } from '@/lib/i18n';

type Lang = 'en' | 'tl' | 'ko' | 'zh' | 'ja';

function getCurrentLang(): Lang {
  if (typeof window === 'undefined') return 'en';
  const stored = window.localStorage.getItem('utang_lang') || document.documentElement.lang;
  const supported: Lang[] = ['en', 'tl', 'ko', 'zh', 'ja'];
  return supported.includes(stored as Lang) ? (stored as Lang) : 'en';
}

interface Props {
  children: React.ReactNode;
  fallback?: React.ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export default class ErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  override componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('[ErrorBoundary] Uncaught error:', error, errorInfo);
  }

  override render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }

      const lang = getCurrentLang();

      return (
        <div className="min-h-screen flex flex-col items-center justify-center p-6 bg-slate-50 dark:bg-slate-950 text-center gap-4">
          <div className="w-16 h-16 rounded-full bg-rose-100 dark:bg-rose-500/10 flex items-center justify-center">
            <AlertTriangle className="w-8 h-8 text-rose-600 dark:text-rose-400" />
          </div>
          <h2 className="text-xl font-black text-slate-900 dark:text-white">
            {getTranslation('err_boundary_title', lang)}
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 max-w-xs">
            {this.state.error?.message || getTranslation('err_boundary_desc', lang)}
          </p>
          <Button
            onClick={() => {
              this.setState({ hasError: false, error: null });
              window.location.reload();
            }}
            className="min-h-[44px] h-12 px-6 bg-blue-600 hover:bg-blue-700 text-white rounded-2xl font-black text-sm gap-2"
          >
            <RefreshCcw className="w-4 h-4" />
            {getTranslation('err_boundary_reload', lang)}
          </Button>
        </div>
      );
    }

    return this.props.children;
  }
}
