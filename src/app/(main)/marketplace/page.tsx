"use client";

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { bffGet } from '@/lib/bff-client';
import { supabase } from '@/lib/supabase';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Search,
  Filter,
  TrendingUp,
  ShieldCheck,
  Info,
  X,
  CheckCircle2,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { TierBadge } from '@/components/ui/tier-badge';
import { toast } from 'sonner';

type Lang = 'en' | 'tl' | 'ko' | 'zh' | 'ja';

const DICT: Record<Lang, {
  borrowerRequests: string;
  lenderOffers: string;
  trustScore: string;
  pts: string;
  verified: string;
  myPost: string;
  managePost: string;
  applyNow: string;
  searchPlaceholder: string;
  minAmount: string;
  maxAmount: string;
  verifiedOnly: string;
  sortNewest: string;
  sortLowAmount: string;
  sortHighAmount: string;
  sortLowRate: string;
  resetFilters: string;
  rateLabel: string;
  termLabel: string;
  days: string;
  learnTitle: string;
  learnItem1: string;
  learnItem2: string;
  learnItem3: string;
  learnItem4: string;
  close: string;
  anonymousBorrower: string;
  anonymousLender: string;
  openingContract: string;
  noMatchingResults: string;
  offerAmount: string;
  docsRequired: string;
  docsUnit: string;
}> = {
  en: {
    borrowerRequests: 'Borrower Requests',
    lenderOffers: 'Lend Offers',
    trustScore: 'Trust Score',
    pts: 'pts',
    verified: 'ID Verified',
    myPost: 'My Post',
    managePost: 'Manage',
    applyNow: 'Apply Now',
    searchPlaceholder: 'Search by name or purpose...',
    minAmount: 'Min PHP',
    maxAmount: 'Max PHP',
    verifiedOnly: 'Verified users only',
    sortNewest: 'Newest',
    sortLowAmount: 'Lowest Amount',
    sortHighAmount: 'Highest Amount',
    sortLowRate: 'Lowest Rate',
    resetFilters: 'Reset',
    rateLabel: 'APR',
    termLabel: 'Term',
    days: 'days',
    learnTitle: 'How Trust-Based Matching Works',
    learnItem1: 'All interest and penalty interest rates are capped at 6% per year (APR) with written agreement required.',
    learnItem2: 'Credit conversion is unified at 1 PHP = 1 Credit. Platform fees are automatically deducted when a loan is created and refunded if canceled before transfer.',
    learnItem3: 'Lenders may select required documents (up to 14 types). Funds can be transferred only after all requested documents are approved.',
    learnItem4: 'Both parties complete signatures and identity verification before transfer and receipt confirmations are recorded.',
    close: 'Close',
    anonymousBorrower: 'Anonymous Borrower',
    anonymousLender: 'Anonymous Lender',
    openingContract: 'Opening contract form for',
    noMatchingResults: 'No matching posts found.',
    offerAmount: 'Available Amount',
    docsRequired: 'Docs',
    docsUnit: '',
  },
  tl: {
    borrowerRequests: 'Hiling na Utang',
    lenderOffers: 'Alok na Pautang',
    trustScore: 'Trust Score',
    pts: 'pts',
    verified: 'Verified ang ID',
    myPost: 'Aking Post',
    managePost: 'Pamahalaan',
    applyNow: 'Mag-apply',
    searchPlaceholder: 'Maghanap ng pangalan o layunin...',
    minAmount: 'Min PHP',
    maxAmount: 'Max PHP',
    verifiedOnly: 'Verified lang',
    sortNewest: 'Pinakabago',
    sortLowAmount: 'Pinakamababa',
    sortHighAmount: 'Pinakamataas',
    sortLowRate: 'Pinakamababang interes',
    resetFilters: 'I-reset',
    rateLabel: 'APR',
    termLabel: 'Haba',
    days: 'araw',
    learnTitle: 'Paano Gumagana ang Trust-Based Matching',
    learnItem1: 'Ang interes at penalty interest ay limitado sa 6% kada taon (APR) at kailangan ng nakasulat na kasunduan.',
    learnItem2: '1 PHP = 1 Credit. Awtomatikong ibinabawas ang platform fee pagkagawa ng loan at ibinabalik kung nakansela bago ang transfer.',
    learnItem3: 'Maaaring pumili ang lender ng hanggang 14 na dokumento. Makakapag-transfer lang kapag aprubado na ang lahat.',
    learnItem4: 'Kailangan ng pirma at beripikasyon ng dalawang panig bago ang transfer at confirmation ng resibo.',
    close: 'Isara',
    anonymousBorrower: 'Anonymous Borrower',
    anonymousLender: 'Anonymous Lender',
    openingContract: 'Binubuksan ang kontrata para kay',
    noMatchingResults: 'Walang nahanap na katugmang post.',
    offerAmount: 'Halagang Alok',
    docsRequired: 'Dokumento',
    docsUnit: '',
  },
  ko: {
    borrowerRequests: '대출 요청',
    lenderOffers: '대출 제안',
    trustScore: '신용점수',
    pts: '점',
    verified: '신원인증됨',
    myPost: '내 공고',
    managePost: '관리하기',
    applyNow: '신청하기',
    searchPlaceholder: '이름 또는 목적 검색...',
    minAmount: '최소 PHP',
    maxAmount: '최대 PHP',
    verifiedOnly: '신원인증 회원만',
    sortNewest: '최신순',
    sortLowAmount: '금액 낮은순',
    sortHighAmount: '금액 높은순',
    sortLowRate: '금리 낮은순',
    resetFilters: '초기화',
    rateLabel: '연 이율',
    termLabel: '기간',
    days: '일',
    learnTitle: '신뢰 기반 매칭 이용 안내',
    learnItem1: '모든 이자율과 연체이자율은 연 6%(APR) 상한이 적용되며, 서면으로 명시 합의해야 합니다.',
    learnItem2: '크레딧 환산은 1 PHP = 1 Credit 입니다. 대출 생성 시 수수료가 자동 차감되며 송금 전 취소 시 자동 환불됩니다.',
    learnItem3: '채권자는 필요한 서류(최대 14종)를 선택해 요구할 수 있으며, 모든 서류가 승인되어야 송금 단계로 넘어갑니다.',
    learnItem4: '양쪽 모두 전자서명과 신원 확인을 완료한 뒤 송금 확인 및 수령 확인 절차를 진행합니다.',
    close: '닫기',
    anonymousBorrower: '익명 차주',
    anonymousLender: '익명 채권자',
    openingContract: '계약 화면을 엽니다:',
    noMatchingResults: '조건에 맞는 공고가 없습니다.',
    offerAmount: '제안 금액',
    docsRequired: '요구 서류',
    docsUnit: '종',
  },
  zh: {
    borrowerRequests: '借款请求',
    lenderOffers: '出借报价',
    trustScore: '信用分',
    pts: '分',
    verified: '已实名',
    myPost: '我的发布',
    managePost: '管理',
    applyNow: '立即申请',
    searchPlaceholder: '搜索姓名或用途...',
    minAmount: '最低 PHP',
    maxAmount: '最高 PHP',
    verifiedOnly: '仅显示已认证用户',
    sortNewest: '最新',
    sortLowAmount: '金额从低到高',
    sortHighAmount: '金额从高到低',
    sortLowRate: '利率从低到高',
    resetFilters: '重置',
    rateLabel: '年化',
    termLabel: '期限',
    days: '天',
    learnTitle: '信用匹配说明',
    learnItem1: '所有利率和逾期利率上限均为年化 6%(APR)，须经书面明确同意。',
    learnItem2: '积分统一为 1 PHP = 1 Credit。创建贷款时自动扣除手续费，转账前取消自动退还。',
    learnItem3: '出借人可要求最多 14 种文件，全部批准后方可进入转账步骤。',
    learnItem4: '双方完成签名与身份核验后，再进行转账与收款确认。',
    close: '关闭',
    anonymousBorrower: '匿名借款人',
    anonymousLender: '匿名出借人',
    openingContract: '正在打开合同页面：',
    noMatchingResults: '未找到符合条件的帖子。',
    offerAmount: '可借金额',
    docsRequired: '需提交文件',
    docsUnit: '项',
  },
  ja: {
    borrowerRequests: '借入リクエスト',
    lenderOffers: '貸出オファー',
    trustScore: '信用スコア',
    pts: '点',
    verified: '本人確認済',
    myPost: '自分の投稿',
    managePost: '管理',
    applyNow: '申し込む',
    searchPlaceholder: '名前または目的で検索...',
    minAmount: '最小 PHP',
    maxAmount: '最大 PHP',
    verifiedOnly: '本人確認済のみ',
    sortNewest: '新着順',
    sortLowAmount: '金額の安い順',
    sortHighAmount: '金額の高い順',
    sortLowRate: '金利の低い順',
    resetFilters: 'リセット',
    rateLabel: '年利',
    termLabel: '期間',
    days: '日',
    learnTitle: '信頼マッチングのご案内',
    learnItem1: 'すべての利率・延滞利率は年 6%(APR) が上限で、書面での明示的な合意が必要です。',
    learnItem2: 'クレジット換算は 1 PHP = 1 Credit です。ローン作成時に手数料が自動差し引きされ、送金前のキャンセルで自動返金されます。',
    learnItem3: '貸主は最大 14 種類の書類を要求でき、すべて承認されるまで送金ステップへ進めません。',
    learnItem4: '双方の署名と本人確認を終えてから、送金確認および受領確認を行います。',
    close: '閉じる',
    anonymousBorrower: '匿名借り手',
    anonymousLender: '匿名貸し手',
    openingContract: '契約画面を開きます:',
    noMatchingResults: '条件に一致する投稿がありません。',
    offerAmount: '提供金額',
    docsRequired: '必要書類',
    docsUnit: '件',
  },
};

function pickLang(l: string | undefined): Lang {
  return (['en', 'tl', 'ko', 'zh', 'ja'] as string[]).includes(l || '') ? (l as Lang) : 'en';
}

interface MarketItem {
  id: string;
  kind: 'borrower' | 'lender';
  owner_id: string | null;
  name: string;
  amount: number;
  interest_rate: number;
  term_days: number | null;
  due_date: string | null;
  purpose: string;
  tier: string;
  trust_score: number | null;
  is_verified: boolean;
  docs_count: number;
  created_at: string;
}

export default function Marketplace() {
  const { user, t, language } = useAuth();
  const L = DICT[pickLang(language)];
  const router = useRouter();

  const [postKind, setPostKind] = useState<'borrower' | 'lender'>('borrower');
  const [borrowerItems, setBorrowerItems] = useState<MarketItem[]>([]);
  const [lenderItems, setLenderItems] = useState<MarketItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Filter state
  const [showFilters, setShowFilters] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [minAmount, setMinAmount] = useState('');
  const [maxAmount, setMaxAmount] = useState('');
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [sortBy, setSortBy] = useState<'newest' | 'amount_asc' | 'amount_desc' | 'rate_asc'>('newest');

  // Learn more modal
  const [isLearnOpen, setIsLearnOpen] = useState(false);

  const mapPost = useCallback(
    (req: any, kind: 'borrower' | 'lender'): MarketItem => {
      let cleanDesc = req.description || '';
      const prefixMatch = cleanDesc.match(/^(\[[^\]]+\])\s*(.*)$/);
      if (prefixMatch) {
        cleanDesc = prefixMatch[2] || '';
      }
      const profile = req.poster_profile || null;
      const rawScore = profile?.trust_score;
      const trustScore = rawScore !== undefined && rawScore !== null && !isNaN(Number(rawScore))
        ? Number(rawScore)
        : null;
      return {
        id: req.id,
        kind,
        owner_id: kind === 'borrower' ? req.borrower_id : req.lender_id,
        name: profile?.full_name || (kind === 'borrower' ? L.anonymousBorrower : L.anonymousLender),
        amount: Number(req.amount || 0),
        interest_rate: Number(req.interest_rate || 0),
        term_days: req.term_days ? Number(req.term_days) : null,
        due_date: req.due_date || null,
        purpose: cleanDesc || 'Business Funding',
        tier: profile?.tier || profile?.trust_tier || 'Bronze',
        trust_score: trustScore,
        is_verified: Boolean(profile?.is_id_verified ?? profile?.is_verified),
        docs_count: Array.isArray(req.required_documents) ? req.required_documents.length : 0,
        created_at: req.created_at,
      };
    },
    [L.anonymousBorrower, L.anonymousLender]
  );

  const fetchRequests = useCallback(async () => {
    try {
      const data = await bffGet<{ borrowerPosts?: any[]; lenderPosts?: any[] }>('/api/bff/marketplace');
      setBorrowerItems((data.borrowerPosts || []).map((r) => mapPost(r, 'borrower')));
      setLenderItems((data.lenderPosts || []).map((r) => mapPost(r, 'lender')));
    } catch (e) {
      console.error('Failed to fetch active requests:', e);
      toast.error(t('error_occurred') || 'Failed to fetch active requests');
    } finally {
      setLoading(false);
    }
  }, [mapPost, t]);

  useEffect(() => {
    fetchRequests();

    const channel = supabase
      .channel('marketplace_matching_requests')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'matching_requests' },
        () => {
          fetchRequests();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [fetchRequests]);

  const filteredItems = useMemo(() => {
    const source = postKind === 'borrower' ? borrowerItems : lenderItems;
    const q = searchQuery.trim().toLowerCase();
    const min = minAmount ? Number(minAmount) : null;
    const max = maxAmount ? Number(maxAmount) : null;

    return source
      .filter((item) => {
        if (q && !item.name.toLowerCase().includes(q) && !item.purpose.toLowerCase().includes(q)) return false;
        if (min !== null && !isNaN(min) && item.amount < min) return false;
        if (max !== null && !isNaN(max) && item.amount > max) return false;
        if (verifiedOnly && !item.is_verified) return false;
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'amount_asc') return a.amount - b.amount;
        if (sortBy === 'amount_desc') return b.amount - a.amount;
        if (sortBy === 'rate_asc') return a.interest_rate - b.interest_rate;
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      });
  }, [postKind, borrowerItems, lenderItems, searchQuery, minAmount, maxAmount, verifiedOnly, sortBy]);

  const handleOpenContract = (item: MarketItem) => {
    const isMine = user?.id && item.owner_id === user.id;
    if (isMine) {
      router.push('/debts?tab=marketplace');
      return;
    }
    const targetRole = item.kind === 'borrower' ? 'lender' : 'borrower';
    toast.info(`${L.openingContract} ${item.name}`);
    router.push(`/debts?tab=marketplace&requestId=${encodeURIComponent(item.id)}&role=${targetRole}`);
  };

  const resetFilters = () => {
    setSearchQuery('');
    setMinAmount('');
    setMaxAmount('');
    setVerifiedOnly(false);
    setSortBy('newest');
  };

  return (
    <div className="space-y-6 pb-24">
      <header className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white">{t('marketplace')}</h1>
          <Button
            type="button"
            variant={showFilters ? 'default' : 'outline'}
            onClick={() => setShowFilters((v) => !v)}
            className="h-11 px-4 rounded-2xl border-slate-200 dark:border-white/10 font-bold"
          >
            <Filter className="w-4 h-4 mr-2" /> {t('filter')}
          </Button>
        </div>
        <p className="text-sm text-slate-500 dark:text-slate-400 font-medium">
          {t('marketplace_subtitle')}
        </p>

        {/* Borrower Requests / Lender Offers Tabs */}
        <div className="flex bg-slate-100 dark:bg-white/5 p-1 rounded-2xl">
          <button
            type="button"
            onClick={() => setPostKind('borrower')}
            className={`flex-1 h-11 rounded-xl text-xs font-black transition-all ${
              postKind === 'borrower'
                ? 'bg-white dark:bg-blue-600 text-blue-600 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            {L.borrowerRequests} ({borrowerItems.length})
          </button>
          <button
            type="button"
            onClick={() => setPostKind('lender')}
            className={`flex-1 h-11 rounded-xl text-xs font-black transition-all ${
              postKind === 'lender'
                ? 'bg-white dark:bg-blue-600 text-blue-600 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            {L.lenderOffers} ({lenderItems.length})
          </button>
        </div>

        {/* Collapsible Filter Panel */}
        {showFilters && (
          <Card className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl space-y-3">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={L.searchPlaceholder}
                className="pl-9 h-11 rounded-xl bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <Input
                type="number"
                min="0"
                value={minAmount}
                onChange={(e) => setMinAmount(e.target.value)}
                placeholder={L.minAmount}
                className="h-11 rounded-xl bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700"
              />
              <Input
                type="number"
                min="0"
                value={maxAmount}
                onChange={(e) => setMaxAmount(e.target.value)}
                placeholder={L.maxAmount}
                className="h-11 rounded-xl bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  ['newest', L.sortNewest],
                  ['amount_asc', L.sortLowAmount],
                  ['amount_desc', L.sortHighAmount],
                  ['rate_asc', L.sortLowRate],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSortBy(key)}
                  className={`min-h-[44px] px-3 rounded-xl text-xs font-bold border transition ${
                    sortBy === key
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <label className="flex min-h-[44px] items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={verifiedOnly}
                  onChange={(e) => setVerifiedOnly(e.target.checked)}
                  className="h-5 w-5 rounded border-slate-300"
                />
                <span>{L.verifiedOnly}</span>
              </label>
              <Button
                type="button"
                variant="outline"
                onClick={resetFilters}
                className="h-11 px-4 rounded-xl text-xs font-bold border-slate-200 dark:border-slate-700"
              >
                {L.resetFilters}
              </Button>
            </div>
          </Card>
        )}
      </header>

      {/* Featured Insights */}
      <section className="grid md:grid-cols-2 gap-4">
        <Card className="p-6 bg-[#0A0F1E] border-none text-white overflow-hidden relative group">
          <div className="absolute top-0 right-0 w-32 h-32 bg-blue-600/20 blur-3xl rounded-full -mr-16 -mt-16 group-hover:bg-blue-600/30 transition-all"></div>
          <div className="relative space-y-4">
            <div className="w-10 h-10 rounded-xl bg-blue-500/20 flex items-center justify-center text-blue-400">
              <TrendingUp className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-lg font-bold">{t('trust_investing')}</h3>
              <p className="text-xs text-slate-400 mt-1">{t('trust_investing_desc')}</p>
            </div>
            <Button
              type="button"
              onClick={() => setIsLearnOpen(true)}
              className="h-11 bg-white text-slate-950 hover:bg-slate-200 rounded-xl font-bold px-5"
            >
              {t('learn_more')}
            </Button>
          </div>
        </Card>

        <Card className="p-6 bg-emerald-950 border-none text-emerald-100 overflow-hidden relative group">
          <div className="absolute top-0 right-0 w-32 h-32 bg-emerald-500/20 blur-3xl rounded-full -mr-16 -mt-16 group-hover:bg-emerald-500/30 transition-all"></div>
          <div className="relative space-y-4">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/20 flex items-center justify-center text-emerald-400">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-white">{t('secure_matches')}</h3>
              <p className="text-xs text-emerald-400/80 mt-1">{t('secure_matches_desc')}</p>
            </div>
            <div className="flex items-center gap-2 text-xs font-bold text-white bg-emerald-900/50 w-fit px-3 py-1.5 rounded-full border border-emerald-500/20">
              <Info className="w-3.5 h-3.5" /> {t('rls_protected')}
            </div>
          </div>
        </Card>
      </section>

      {/* Requests List */}
      <section className="space-y-4">
        <h2 className="text-xl font-black text-slate-900 dark:text-white px-1">{t('active_requests')}</h2>
        <div className="space-y-4">
          {loading ? (
            <div className="text-center py-10 text-slate-400 animate-pulse">{t('loading')}</div>
          ) : filteredItems.length > 0 ? (
            filteredItems.map((item) => {
              const isMine = !!(user?.id && item.owner_id === user.id);
              return (
                <Card
                  key={item.id}
                  className="p-5 sm:p-6 bg-white dark:bg-slate-900/60 border-slate-100 dark:border-white/10 rounded-[28px] shadow-sm hover:shadow-md transition-all"
                >
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="flex items-center gap-4">
                      <div className="w-14 h-14 rounded-2xl bg-slate-100 dark:bg-white/10 flex items-center justify-center text-xl font-black text-slate-900 dark:text-white shrink-0">
                        {item.name.charAt(0)}
                      </div>
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-bold text-base sm:text-lg text-slate-900 dark:text-white truncate">
                            {item.name}
                          </h3>
                          <TierBadge tier={item.tier} />
                          {isMine && (
                            <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200">
                              {L.myPost}
                            </span>
                          )}
                        </div>
                        <p className="text-sm text-slate-500 dark:text-slate-400 font-medium break-words">
                          {item.purpose}
                        </p>
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {item.trust_score !== null && (
                            <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-500/15 px-2.5 py-0.5 rounded-full">
                              {L.trustScore} {item.trust_score} {L.pts}
                            </span>
                          )}
                          {item.is_verified && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-500/15 px-2.5 py-0.5 rounded-full">
                              <CheckCircle2 className="w-3 h-3" /> {L.verified}
                            </span>
                          )}
                          <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-white/10 px-2.5 py-0.5 rounded-full">
                            {L.rateLabel} {item.interest_rate}%
                          </span>
                          {item.term_days && (
                            <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-white/10 px-2.5 py-0.5 rounded-full">
                              {L.termLabel} {item.term_days} {L.days}
                            </span>
                          )}
                          {item.docs_count > 0 && (
                            <span className="text-[11px] font-bold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-500/15 px-2.5 py-0.5 rounded-full">
                              {L.docsRequired} {item.docs_count}{L.docsUnit}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between md:flex-col md:items-end gap-2 border-t md:border-t-0 pt-3 md:pt-0 border-slate-100 dark:border-white/10 shrink-0">
                      <div className="md:text-right">
                        <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest">
                          {item.kind === 'borrower' ? t('funding_needed') : L.offerAmount}
                        </p>
                        <div className="text-2xl font-black text-slate-900 dark:text-white">
                          ₱{item.amount.toLocaleString()}
                        </div>
                      </div>
                      <Button
                        type="button"
                        onClick={() => handleOpenContract(item)}
                        className={`rounded-2xl px-6 h-11 font-black ${
                          isMine
                            ? 'bg-slate-200 dark:bg-slate-700 text-slate-900 dark:text-white hover:bg-slate-300 dark:hover:bg-slate-600'
                            : 'bg-blue-600 hover:bg-blue-700 text-white shadow-lg shadow-blue-500/20'
                        }`}
                      >
                        {isMine ? L.managePost : item.kind === 'borrower' ? t('fund_now') : L.applyNow}
                      </Button>
                    </div>
                  </div>
                </Card>
              );
            })
          ) : (
            <div className="text-center py-16 text-slate-400 text-sm font-medium">
              {L.noMatchingResults}
            </div>
          )}
        </div>
      </section>

      {/* Learn More Modal */}
      {isLearnOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            onClick={() => setIsLearnOpen(false)}
            className="absolute inset-0 bg-slate-900/70 backdrop-blur-sm"
          />
          <div className="relative w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-3xl p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-black text-slate-900 dark:text-white">{L.learnTitle}</h3>
              <button
                type="button"
                onClick={() => setIsLearnOpen(false)}
                aria-label={L.close}
                className="w-11 h-11 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <ul className="space-y-3 text-xs leading-relaxed text-slate-700 dark:text-slate-200">
              <li className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70">{L.learnItem1}</li>
              <li className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70">{L.learnItem2}</li>
              <li className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70">{L.learnItem3}</li>
              <li className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70">{L.learnItem4}</li>
            </ul>
            <Button
              type="button"
              onClick={() => setIsLearnOpen(false)}
              className="w-full h-11 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-bold"
            >
              {L.close}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
