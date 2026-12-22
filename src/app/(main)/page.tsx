"use client";

import { useAuth } from '@/contexts/AuthContext';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import {
  ShieldCheck,
  Users,
  Package,
  TrendingUp,
  Clock,
  Bell,
  Coins,
  X,
  CheckCheck,
  AlertTriangle,
  ArrowRight,
} from 'lucide-react';
import Link from 'next/link';
import { TierBadge } from '@/components/ui/tier-badge';
import { useState, useEffect, useCallback } from 'react';
import { bffGet, bffPost } from '@/lib/bff-client';
import { supabase } from '@/lib/supabase';
import { toast } from 'sonner';
import { useRouter } from 'next/navigation';
import { format } from 'date-fns';

type Lang = 'en' | 'tl' | 'ko' | 'zh' | 'ja';

const DICT: Record<Lang, {
  adminConsole: string;
  creditUpdatedToast: string;
  notificationsTitle: string;
  noNotifications: string;
  markAllRead: string;
  close: string;
  loading: string;
  borrowRequest: string;
  lendOffer: string;
  actionRequired: string;
  dueOn: string;
  overdueTag: string;
  waitingSignature: string;
  waitingTransfer: string;
  waitingReceipt: string;
  activeLoan: string;
  proofSubmitted: string;
  ratePerYear: string;
}> = {
  en: {
    adminConsole: 'Admin Console',
    creditUpdatedToast: 'Your credit balance has been updated from your deposit!',
    notificationsTitle: 'Notifications',
    noNotifications: 'No notifications yet.',
    markAllRead: 'Mark all read',
    close: 'Close',
    loading: 'Loading...',
    borrowRequest: 'Borrow Request',
    lendOffer: 'Lend Offer',
    actionRequired: 'Action needed',
    dueOn: 'Due',
    overdueTag: 'Overdue',
    waitingSignature: 'Signature pending',
    waitingTransfer: 'Waiting for transfer',
    waitingReceipt: 'Confirm receipt',
    activeLoan: 'Active loan',
    proofSubmitted: 'Repayment proof submitted',
    ratePerYear: '/yr',
  },
  tl: {
    adminConsole: 'Admin Console',
    creditUpdatedToast: 'Na-update na ang iyong credit balance mula sa deposit!',
    notificationsTitle: 'Mga Abiso',
    noNotifications: 'Wala pang abiso.',
    markAllRead: 'Markahan lahat',
    close: 'Isara',
    loading: 'Naglo-load...',
    borrowRequest: 'Hiling na Utang',
    lendOffer: 'Alok na Pautang',
    actionRequired: 'Kailangan ng aksyon',
    dueOn: 'Due',
    overdueTag: 'Lampas na sa petsa',
    waitingSignature: 'Naghihintay ng pirma',
    waitingTransfer: 'Naghihintay ng transfer',
    waitingReceipt: 'Kumpirmahin ang pagtanggap',
    activeLoan: 'Aktibong utang',
    proofSubmitted: 'May isinumiteng resibo',
    ratePerYear: '/taon',
  },
  ko: {
    adminConsole: '관리자 콘솔',
    creditUpdatedToast: '보유 크레딧이 실시간 입금 처리로 자동 갱신되었습니다!',
    notificationsTitle: '알림',
    noNotifications: '도착한 알림이 없습니다.',
    markAllRead: '모두 읽음',
    close: '닫기',
    loading: '불러오는 중...',
    borrowRequest: '대출 요청',
    lendOffer: '대출 제안',
    actionRequired: '확인 필요',
    dueOn: '만기',
    overdueTag: '연체',
    waitingSignature: '서명 대기',
    waitingTransfer: '송금 대기',
    waitingReceipt: '수령 확인 대기',
    activeLoan: '진행 중 대출',
    proofSubmitted: '상환 영수증 확인 필요',
    ratePerYear: '/연',
  },
  zh: {
    adminConsole: '管理后台',
    creditUpdatedToast: '您的充值已到账，积分余额已自动更新！',
    notificationsTitle: '通知',
    noNotifications: '暂无通知。',
    markAllRead: '全部已读',
    close: '关闭',
    loading: '加载中...',
    borrowRequest: '借款请求',
    lendOffer: '出借报价',
    actionRequired: '待处理',
    dueOn: '到期',
    overdueTag: '已逾期',
    waitingSignature: '等待签名',
    waitingTransfer: '等待转账',
    waitingReceipt: '等待收款确认',
    activeLoan: '进行中贷款',
    proofSubmitted: '已提交还款凭证',
    ratePerYear: '/年',
  },
  ja: {
    adminConsole: '管理コンソール',
    creditUpdatedToast: '入金が確認され、クレジット残高が自動更新されました！',
    notificationsTitle: '通知',
    noNotifications: '通知はありません。',
    markAllRead: 'すべて既読',
    close: '閉じる',
    loading: '読み込み中...',
    borrowRequest: '借入リクエスト',
    lendOffer: '貸出オファー',
    actionRequired: '要対応',
    dueOn: '期日',
    overdueTag: '延滞',
    waitingSignature: '署名待ち',
    waitingTransfer: '送金待ち',
    waitingReceipt: '受領確認待ち',
    activeLoan: '進行中の貸借',
    proofSubmitted: '返済証憑を確認',
    ratePerYear: '/年',
  },
};

function pickLang(l: string | undefined): Lang {
  return (['en', 'tl', 'ko', 'zh', 'ja'] as string[]).includes(l || '') ? (l as Lang) : 'en';
}

interface NotificationItem {
  id: string;
  title: string;
  message?: string;
  content?: string;
  type?: string;
  is_read?: boolean;
  created_at: string;
}

export default function Dashboard() {
  const { profile, t, language, refreshProfile } = useAuth();
  const L = DICT[pickLang(language)];
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const [activeLoans, setActiveLoans] = useState(0);
  const [customerCount, setCustomerCount] = useState(0);
  const [inventoryCount, setInventoryCount] = useState(0);
  const [statsLoading, setStatsLoading] = useState(true);

  // 실제 매칭 공고 요약 및 대출 리마인더
  const [recentMatches, setRecentMatches] = useState<any[]>([]);
  const [reminders, setReminders] = useState<any[]>([]);
  const [listsLoading, setListsLoading] = useState(true);

  // 알림 모달 상태
  const [isNotifOpen, setIsNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [notifLoading, setNotifLoading] = useState(false);

  const loadNotifications = useCallback(async () => {
    if (!profile?.id) return;
    setNotifLoading(true);
    try {
      const res = await bffGet<any>('/api/bff/notifications');
      const items = Array.isArray(res) ? res : (res?.notifications || []);
      setNotifications(items);
    } catch {
      // BFF GET 미지원 시 본인 행에 한해 RLS 보호 조회
      try {
        const { data } = await supabase
          .from('notifications')
          .select('id, title, message, type, is_read, created_at')
          .eq('user_id', profile.id)
          .order('created_at', { ascending: false })
          .limit(20);
        setNotifications((data as NotificationItem[]) || []);
      } catch (err) {
        console.warn('[Dashboard] Failed to load notifications:', err);
      }
    } finally {
      setNotifLoading(false);
    }
  }, [profile?.id]);

  const markAllNotificationsRead = async () => {
    if (!profile?.id || notifications.length === 0) return;
    const unreadIds = notifications.filter((n) => !n.is_read).map((n) => n.id);
    if (unreadIds.length === 0) return;
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
    try {
      await bffPost('/api/bff/notifications', { action: 'mark_read', ids: unreadIds });
    } catch {
      try {
        await supabase
          .from('notifications')
          .update({ is_read: true })
          .eq('user_id', profile.id)
          .in('id', unreadIds);
      } catch (err) {
        console.warn('[Dashboard] Failed to mark notifications read:', err);
      }
    }
  };

  useEffect(() => {
    if (!profile?.id) return;

    const loadDashboardData = async () => {
      try {
        const [statsRes, marketRes, loansRes] = await Promise.allSettled([
          bffGet<{ activeLoans: number; customerCount: number; inventoryCount: number }>('/api/bff/stats'),
          bffGet<{ borrowerPosts: any[]; lenderPosts: any[] }>('/api/bff/marketplace'),
          bffGet<any[]>('/api/bff/loans'),
        ]);

        if (statsRes.status === 'fulfilled' && statsRes.value) {
          setActiveLoans(statsRes.value.activeLoans ?? 0);
          setCustomerCount(statsRes.value.customerCount ?? 0);
          setInventoryCount(statsRes.value.inventoryCount ?? 0);
        }

        if (marketRes.status === 'fulfilled' && marketRes.value) {
          const allPosts = [
            ...(marketRes.value.borrowerPosts || []).map((p) => ({ ...p, _kind: 'borrower' })),
            ...(marketRes.value.lenderPosts || []).map((p) => ({ ...p, _kind: 'lender' })),
          ]
            .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
            .slice(0, 3);
          setRecentMatches(allPosts);
        }

        if (loansRes.status === 'fulfilled' && Array.isArray(loansRes.value)) {
          const relevant = loansRes.value
            .filter((loan) =>
              ['pending_signature', 'waiting_transfer', 'waiting_receipt', 'active', 'overdue', 'pending'].includes(loan.status)
            )
            .sort((a, b) => {
              const priority = (s: string) =>
                s === 'overdue' ? 0 : s === 'waiting_receipt' ? 1 : s === 'waiting_transfer' ? 2 : s === 'pending_signature' ? 3 : 4;
              const diff = priority(a.status) - priority(b.status);
              if (diff !== 0) return diff;
              return (a.due_date || '9999').localeCompare(b.due_date || '9999');
            })
            .slice(0, 3);
          setReminders(relevant);
        }
      } catch (err) {
        console.warn('[Dashboard] Failed to load dashboard data:', err);
      } finally {
        setStatsLoading(false);
        setListsLoading(false);
      }
    };

    loadDashboardData();
    loadNotifications();

    const channel = supabase
      .channel(`db_deposit_dashboard_${profile.id}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'deposit_requests',
          filter: `user_id=eq.${profile.id}`,
        },
        (payload: any) => {
          if (payload.new && payload.new.status === 'completed') {
            refreshProfile();
            toast.success(L.creditUpdatedToast);
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [profile?.id, loadNotifications, refreshProfile, L.creditUpdatedToast]);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) return null;

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  const statusLabel = (loan: any) => {
    const hasSubmittedProof = Array.isArray(loan.payment_proofs) && loan.payment_proofs.some((p: any) => p.status === 'submitted');
    if (hasSubmittedProof) return L.proofSubmitted;
    switch (loan.status) {
      case 'overdue': return L.overdueTag;
      case 'pending_signature': return L.waitingSignature;
      case 'waiting_transfer': return L.waitingTransfer;
      case 'waiting_receipt': return L.waitingReceipt;
      default: return L.activeLoan;
    }
  };

  const stats = [
    { label: t('active_records'), value: statsLoading ? '-' : String(activeLoans), icon: ShieldCheck, color: 'text-blue-500' },
    { label: t('reputation'), value: <TierBadge tier={profile?.tier || 'Bronze'} />, icon: TrendingUp, color: 'text-amber-500' },
    { label: t('customers'), value: statsLoading ? '-' : String(customerCount), icon: Users, color: 'text-emerald-500' },
    { label: t('inventory'), value: statsLoading ? '-' : String(inventoryCount), icon: Package, color: 'text-indigo-500' },
  ];

  return (
    <div className="space-y-3 pb-4">
      {/* Welcome Section */}
      <section className="relative overflow-hidden bg-[#0A0F1E] rounded-2xl p-4 text-white shadow-xl">
        <div className="absolute top-0 right-0 w-48 h-48 bg-blue-600/20 blur-[80px] rounded-full -mr-16 -mt-16"></div>
        <div className="relative flex flex-col gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-1.5 mb-1">
              <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-amber-500/10 border border-amber-500/20 text-amber-500 text-[10px] font-bold uppercase tracking-wider">
                <ShieldCheck className="w-2.5 h-2.5" />
                {profile?.tier || 'Bronze'} Tier
              </div>
              {profile?.is_admin && (
                <Link href="/admin">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-500/20 border border-blue-500/40 text-blue-400 text-[10px] font-bold uppercase tracking-wider hover:bg-blue-500/30 transition-all cursor-pointer">
                    <ShieldCheck className="w-2.5 h-2.5 text-blue-400 animate-pulse" />
                    {L.adminConsole}
                  </span>
                </Link>
              )}
            </div>
            <h1 className="text-lg font-black tracking-tight">{t('hello')}, {profile?.full_name || t('user')}</h1>
            <p className="text-[11px] text-slate-400 font-medium">{t('dashboard_subtitle')}</p>
          </div>

          {/* Credit Button and Action Buttons */}
          <div className="flex flex-col gap-2.5 w-full">
            <div className="w-full flex items-center justify-between bg-white/5 p-2 rounded-xl border border-white/5">
              <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider px-1">{t('credit_balance')}</span>
              <Button
                onClick={() => router.push('/deposit')}
                className="bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-xl px-4 h-11 font-black transition-all shadow-md shadow-amber-500/15 flex items-center justify-center gap-1.5 text-xs"
              >
                <Coins className="w-4 h-4 stroke-[2.5]" />
                <span>{profile?.credit !== undefined && profile?.credit !== null ? Math.floor(Number(profile.credit)).toLocaleString('en-US') : '0'}</span>
              </Button>
            </div>

            <div className="flex gap-2 w-full">
              <Link href="/debts" className="flex-1">
                <Button className="w-full bg-white text-slate-950 hover:bg-slate-200 rounded-xl h-11 font-bold text-xs transition-all shadow-md shadow-white/5">
                  {t('new_record')}
                </Button>
              </Link>
              <Button
                type="button"
                variant="outline"
                aria-label={L.notificationsTitle}
                onClick={() => {
                  setIsNotifOpen(true);
                  loadNotifications();
                }}
                className="relative border-white/10 bg-white/5 hover:bg-white/10 text-white rounded-xl w-11 h-11 p-0 shrink-0 flex items-center justify-center"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-black flex items-center justify-center">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </Button>
            </div>
          </div>
        </div>
      </section>

      {/* Stats Grid */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        {stats.map((stat, i) => (
          <Card key={i} className="p-3 bg-white dark:bg-slate-900/50 border-slate-100 dark:border-white/5 rounded-2xl shadow-sm hover:shadow-md transition-all group flex flex-col items-center text-center">
            <div className="space-y-2 flex flex-col items-center">
              <div className={`w-8 h-8 rounded-xl bg-slate-50 dark:bg-white/5 flex items-center justify-center ${stat.color} group-hover:scale-110 transition-transform`}>
                <stat.icon className="w-4 h-4" />
              </div>
              <div className="flex flex-col items-center">
                <p className="text-[10px] text-slate-500 dark:text-slate-400 font-bold">{stat.label}</p>
                <div className="text-base font-black text-slate-900 dark:text-white mt-0.5 flex justify-center">
                  {stat.value}
                </div>
              </div>
            </div>
          </Card>
        ))}
      </div>

      {/* Quick Actions & Live Data */}
      <div className="grid md:grid-cols-2 gap-3">
        {/* Matching Section */}
        <section className="space-y-2">
          <div className="flex items-center justify-between px-2">
            <h2 className="text-xs font-black text-slate-900 dark:text-white">{t('matching_system')}</h2>
            <Link href="/marketplace" className="min-h-[44px] inline-flex items-center text-[11px] font-bold text-blue-500 hover:underline px-1">
              {t('view_all')}
            </Link>
          </div>
          <Card className="overflow-hidden border-slate-100 dark:border-white/5 rounded-2xl bg-white dark:bg-slate-900/50 shadow-sm">
            <div className="p-3 space-y-2">
              {listsLoading ? (
                <div className="text-center py-4 text-slate-400 text-xs animate-pulse">{L.loading}</div>
              ) : recentMatches.length > 0 ? (
                recentMatches.map((post) => {
                  const targetRole = post._kind === 'borrower' ? 'lender' : 'borrower';
                  return (
                    <Link
                      key={post.id}
                      href={`/debts?tab=marketplace&requestId=${encodeURIComponent(post.id)}&role=${targetRole}`}
                      className="flex min-h-[44px] items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-white/5 hover:bg-slate-100 dark:hover:bg-white/10 transition"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${post._kind === 'borrower' ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300' : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'}`}>
                            {post._kind === 'borrower' ? L.borrowRequest : L.lendOffer}
                          </span>
                          <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                            {post.poster_profile?.full_name || '-'}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {Number(post.interest_rate || 0)}% {L.ratePerYear}
                          {post.term_days ? ` · ${post.term_days}d` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-xs font-black text-slate-900 dark:text-white">
                          ₱{Number(post.amount || 0).toLocaleString()}
                        </span>
                        <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                      </div>
                    </Link>
                  );
                })
              ) : (
                <div className="text-center py-4 text-slate-500 text-xs italic">
                  {t('no_requests')}
                </div>
              )}
            </div>
            <div className="bg-slate-50 dark:bg-white/5 p-2.5 text-center border-t border-slate-100 dark:border-white/5">
              <p className="text-[10px] font-bold text-slate-500 dark:text-slate-400">{t('matching_hint')}</p>
            </div>
          </Card>
        </section>

        {/* Reminders Section */}
        <section className="space-y-2">
          <div className="flex items-center justify-between px-2">
            <h2 className="text-xs font-black text-slate-900 dark:text-white">{t('reminders')}</h2>
            <Link href="/debts?tab=history" className="min-h-[44px] inline-flex items-center text-[11px] font-bold text-blue-500 hover:underline px-1">
              {t('view_all')}
            </Link>
          </div>
          <Card className="p-3 border-slate-100 dark:border-white/5 rounded-2xl bg-white dark:bg-slate-900/50 shadow-sm space-y-2">
            {listsLoading ? (
              <div className="text-center py-4 text-slate-400 text-xs animate-pulse">{L.loading}</div>
            ) : reminders.length > 0 ? (
              reminders.map((loan) => {
                const isOverdue = loan.status === 'overdue';
                const isLender = loan.lender_id === profile?.id;
                const partnerName = isLender ? loan.borrower?.full_name : loan.lender?.full_name;
                return (
                  <Link
                    key={loan.id}
                    href="/debts?tab=history"
                    className="flex min-h-[44px] items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-white/5 hover:bg-slate-100 dark:hover:bg-white/10 transition"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${isOverdue ? 'bg-rose-100 text-rose-600 dark:bg-rose-900/40 dark:text-rose-400' : 'bg-blue-100 text-blue-600 dark:bg-blue-900/30 dark:text-blue-400'}`}>
                        {isOverdue ? <AlertTriangle className="w-4 h-4" /> : <Clock className="w-4 h-4" />}
                      </div>
                      <div className="min-w-0">
                        <p className="font-bold text-xs text-slate-900 dark:text-white truncate">
                          {partnerName || L.actionRequired}
                        </p>
                        <p className={`text-[10px] font-bold ${isOverdue ? 'text-rose-600 dark:text-rose-400' : 'text-slate-500 dark:text-slate-400'}`}>
                          {statusLabel(loan)}
                          {loan.due_date ? ` · ${L.dueOn} ${String(loan.due_date).slice(0, 10)}` : ''}
                        </p>
                      </div>
                    </div>
                    <span className="text-xs font-black text-slate-900 dark:text-white shrink-0">
                      ₱{Number(loan.repay_amount ?? loan.amount ?? 0).toLocaleString()}
                    </span>
                  </Link>
                );
              })
            ) : (
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-full bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center text-blue-600 dark:text-blue-400 shrink-0">
                  <Clock className="w-4 h-4" />
                </div>
                <div className="space-y-0.5">
                  <p className="font-bold text-xs text-slate-900 dark:text-white">{t('all_caught_up')}</p>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">{t('no_reminders')}</p>
                </div>
              </div>
            )}
          </Card>
        </section>
      </div>

      {/* Notifications Drawer / Modal */}
      {isNotifOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div
            onClick={() => setIsNotifOpen(false)}
            className="absolute inset-0 bg-slate-900/70 backdrop-blur-sm"
          />
          <div className="relative w-full max-w-md max-h-[80vh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden">
            <div className="flex items-center justify-between p-4 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Bell className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <h3 className="text-sm font-black text-slate-900 dark:text-white">{L.notificationsTitle}</h3>
                {unreadCount > 0 && (
                  <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-rose-100 text-rose-600 dark:bg-rose-900/40 dark:text-rose-300">
                    {unreadCount}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1">
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={markAllNotificationsRead}
                    className="min-h-[44px] px-3 rounded-xl text-xs font-bold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 flex items-center gap-1"
                  >
                    <CheckCheck className="w-3.5 h-3.5" />
                    <span>{L.markAllRead}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsNotifOpen(false)}
                  aria-label={L.close}
                  className="w-11 h-11 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
              {notifLoading ? (
                <div className="text-center py-8 text-xs text-slate-400 animate-pulse">{L.loading}</div>
              ) : notifications.length > 0 ? (
                notifications.map((n) => (
                  <div
                    key={n.id}
                    className={`p-3 rounded-2xl border ${
                      n.is_read
                        ? 'bg-slate-50/70 dark:bg-slate-800/40 border-slate-100 dark:border-slate-800'
                        : 'bg-blue-50/70 dark:bg-blue-950/30 border-blue-200 dark:border-blue-800'
                    }`}
                  >
                    <p className="text-xs font-black text-slate-900 dark:text-white">{n.title}</p>
                    {(n.message || n.content) && (
                      <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                        {n.message || n.content}
                      </p>
                    )}
                    {n.created_at && (
                      <p className="text-[10px] text-slate-400 mt-1.5 font-medium">
                        {format(new Date(n.created_at), 'yyyy-MM-dd HH:mm')}
                      </p>
                    )}
                  </div>
                ))
              ) : (
                <div className="text-center py-10 text-xs text-slate-400">{L.noNotifications}</div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
