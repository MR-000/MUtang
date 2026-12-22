"use client";

import React from 'react';
import Link from 'next/link';
import { ShieldAlert, Clock, XCircle, ArrowRight } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';

export type VerificationStatus = 'verified' | 'pending' | 'rejected' | 'unverified';

type Lang = 'en' | 'tl' | 'ko' | 'zh' | 'ja';

const GUARD_TEXT: Record<Lang, {
  titlePending: string;
  descPending: string;
  titleRejected: string;
  descRejected: string;
  titleUnverified: string;
  descUnverified: string;
  goToVerification: string;
  statusPending: string;
  statusRejected: string;
  statusUnverified: string;
}> = {
  en: {
    titlePending: 'Identity Verification Under Review',
    descPending: 'Your documents are currently being reviewed by an administrator. This feature will unlock once approved.',
    titleRejected: 'Identity Verification Rejected',
    descRejected: 'Your previous submission was rejected. Please resubmit valid documents to continue.',
    titleUnverified: 'Identity Verification Required',
    descUnverified: 'Please complete identity verification before using this feature.',
    goToVerification: 'Go to Verification',
    statusPending: 'Pending Review',
    statusRejected: 'Rejected',
    statusUnverified: 'Unverified',
  },
  tl: {
    titlePending: 'Sinusuri ang Pagpapatunay ng Pagkakakilanlan',
    descPending: 'Kasalukuyang sinusuri ng administrador ang iyong mga dokumento. Magbubukas ito kapag naaprubahan na.',
    titleRejected: 'Tinanggihan ang Pagpapatunay',
    descRejected: 'Tinanggihan ang iyong nakaraang pagsusumite. Mangyaring magsumite muli ng wastong dokumento.',
    titleUnverified: 'Kailangan ang Pagpapatunay ng Pagkakakilanlan',
    descUnverified: 'Mangyaring kumpletuhin muna ang pagpapatunay ng pagkakakilanlan bago gamitin ang feature na ito.',
    goToVerification: 'Pumunta sa Verification',
    statusPending: 'Nakabinbin',
    statusRejected: 'Tinanggihan',
    statusUnverified: 'Hindi pa na-verify',
  },
  ko: {
    titlePending: '신원 인증 심사 중',
    descPending: '제출하신 서류를 관리자가 검토하고 있습니다. 승인 완료 후 이 기능을 이용하실 수 있습니다.',
    titleRejected: '신원 인증 반려됨',
    descRejected: '이전 인증 요청이 반려되었습니다. 유효한 신분증으로 다시 제출해 주세요.',
    titleUnverified: '신원 인증 필요',
    descUnverified: '이 기능을 이용하려면 먼저 신원 인증을 완료해 주세요.',
    goToVerification: '신원 인증 하러 가기',
    statusPending: '심사 대기',
    statusRejected: '반려됨',
    statusUnverified: '미인증',
  },
  zh: {
    titlePending: '身份认证审核中',
    descPending: '管理员正在审核您提交的证件。审核通过后即可使用此功能。',
    titleRejected: '身份认证被拒绝',
    descRejected: '您之前的申请已被拒绝，请重新提交有效证件。',
    titleUnverified: '需要完成身份认证',
    descUnverified: '使用此功能前，请先完成身份认证。',
    goToVerification: '前往身份认证',
    statusPending: '审核中',
    statusRejected: '已拒绝',
    statusUnverified: '未认证',
  },
  ja: {
    titlePending: '本人確認を審査中',
    descPending: '提出された書類を管理者が確認しています。承認後にこの機能をご利用いただけます。',
    titleRejected: '本人確認が却下されました',
    descRejected: '前回の申請は却下されました。有効な本人確認書類を再提出してください。',
    titleUnverified: '本人確認が必要です',
    descUnverified: 'この機能を利用する前に、本人確認を完了してください。',
    goToVerification: '本人確認へ進む',
    statusPending: '審査中',
    statusRejected: '却下',
    statusUnverified: '未確認',
  },
};

function normalizeStatus(raw: unknown): VerificationStatus {
  if (raw === 'verified') return 'verified';
  if (raw === 'pending') return 'pending';
  if (raw === 'rejected') return 'rejected';
  return 'unverified';
}

export function useVerificationStatus(): { status: VerificationStatus; isVerified: boolean } {
  const { profile } = useAuth();
  const status = normalizeStatus(profile?.verification_status);
  return {
    status,
    isVerified: status === 'verified',
  };
}

interface VerificationGuardProps {
  children: React.ReactNode;
  fallback?: React.ReactNode;
}

export function VerificationGuard({ children, fallback }: VerificationGuardProps) {
  const { language, profile } = useAuth();
  const { status, isVerified } = useVerificationStatus();

  if (isVerified) {
    return <>{children}</>;
  }

  if (fallback !== undefined) {
    return <>{fallback}</>;
  }

  const copy = GUARD_TEXT[(language as Lang) in GUARD_TEXT ? (language as Lang) : 'en'];

  const isPending = status === 'pending';
  const isRejected = status === 'rejected';

  const Icon = isPending ? Clock : isRejected ? XCircle : ShieldAlert;
  const iconStyle = isPending
    ? 'bg-blue-500/10 text-blue-500'
    : isRejected
      ? 'bg-red-500/10 text-red-500'
      : 'bg-amber-500/10 text-amber-500';
  const badgeStyle = isPending
    ? 'bg-blue-500/10 text-blue-600 dark:text-blue-400'
    : isRejected
      ? 'bg-red-500/10 text-red-600 dark:text-red-400'
      : 'bg-amber-500/10 text-amber-600 dark:text-amber-400';

  const title = isPending ? copy.titlePending : isRejected ? copy.titleRejected : copy.titleUnverified;
  const desc = isPending ? copy.descPending : isRejected ? copy.descRejected : copy.descUnverified;
  const badge = isPending ? copy.statusPending : isRejected ? copy.statusRejected : copy.statusUnverified;
  const rejectedReason = isRejected && typeof profile?.rejected_reason === 'string' && profile.rejected_reason.trim()
    ? profile.rejected_reason.trim()
    : null;

  return (
    <div className="w-full max-w-md mx-auto p-6">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-8 shadow-sm text-center space-y-5">
        <div className={`w-16 h-16 mx-auto rounded-2xl flex items-center justify-center ${iconStyle}`}>
          <Icon className="w-8 h-8" />
        </div>

        <div className="space-y-2">
          <span className={`inline-block px-3 py-1 rounded-full text-xs font-bold ${badgeStyle}`}>
            {badge}
          </span>
          <h2 className="text-xl font-black text-slate-900 dark:text-white">{title}</h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">{desc}</p>
          {rejectedReason && (
            <p className="text-xs font-medium text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/30 rounded-xl p-3">
              {rejectedReason}
            </p>
          )}
        </div>

        {!isPending && (
          <Link href="/settings/verification" className="block w-full">
            <Button className="w-full min-h-[48px] bg-blue-600 hover:bg-blue-700 text-white rounded-2xl font-bold text-sm flex items-center justify-center gap-2">
              {copy.goToVerification}
              <ArrowRight className="w-4 h-4" />
            </Button>
          </Link>
        )}
      </div>
    </div>
  );
}

export default VerificationGuard;
