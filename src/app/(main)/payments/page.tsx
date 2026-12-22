"use client";

import Link from 'next/link';
import { ArrowRight, Receipt, Wallet } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

type Lang = 'en' | 'tl' | 'ko' | 'zh' | 'ja';

const DICT: Record<Lang, {
  title: string;
  subtitle: string;
  heading: string;
  desc: string;
  goDebts: string;
  goDeposit: string;
}> = {
  en: {
    title: 'Payments Moved',
    subtitle: 'All repayment records and receipts are now unified in Transactions.',
    heading: 'Manage repayments in Transactions',
    desc: 'To check loan repayment proofs, confirm GCash or crypto transfers, and view completed contracts, please open your Transaction History.',
    goDebts: 'Go to Transaction History',
    goDeposit: 'Top Up Credits',
  },
  tl: {
    title: 'Inilipat ang Payments',
    subtitle: 'Pinagsama na ang lahat ng tala at resibo ng bayad sa Transactions.',
    heading: 'Pamahalaan ang bayad sa Transactions',
    desc: 'Para tingnan ang repayment proof, kumpirmahin ang GCash o crypto transfer, at makita ang mga kontrata, pumunta sa Transaction History.',
    goDebts: 'Pumunta sa Transaction History',
    goDeposit: 'Mag-top Up ng Credit',
  },
  ko: {
    title: '상환 내역 통합 안내',
    subtitle: '모든 상환 기록과 영수증 확인 기능이 거래(외상/대출) 화면으로 통합되었습니다.',
    heading: '거래 내역에서 상환을 관리하세요',
    desc: '대출 상환 영수증 제출, GCash 및 코인 송금 확인, 채권자 승인/반려, 계약서 PDF 확인은 이제 거래 내역 화면에서 한 번에 처리할 수 있습니다.',
    goDebts: '거래 내역으로 이동',
    goDeposit: '크레딧 충전하러 가기',
  },
  zh: {
    title: '还款记录已整合',
    subtitle: '所有还款记录和回执功能已统一迁移至交易页面。',
    heading: '请在交易记录中管理还款',
    desc: '如需查看还款凭证、确认 GCash 或加密货币转账、以及查看已完成的合同，请前往交易记录页面。',
    goDebts: '前往交易记录',
    goDeposit: '充值积分',
  },
  ja: {
    title: '支払い履歴の統合案内',
    subtitle: 'すべての返済記録と領収書確認は取引画面に統合されました。',
    heading: '取引履歴から返済を管理してください',
    desc: '返済領収書の提出、GCashや暗号資産送金の確認、承認・差し戻し、契約書PDFの確認は取引履歴画面でまとめて行えます。',
    goDebts: '取引履歴へ移動',
    goDeposit: 'クレジットをチャージ',
  },
};

function pickLang(l: string | undefined): Lang {
  return (['en', 'tl', 'ko', 'zh', 'ja'] as string[]).includes(l || '') ? (l as Lang) : 'en';
}

export default function Payments() {
  const { language } = useAuth();
  const L = DICT[pickLang(language)];

  return (
    <div className="p-4 max-w-md mx-auto space-y-6 pb-24">
      <header className="space-y-1">
        <h1 className="text-xl font-black text-slate-900 dark:text-white">{L.title}</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 font-medium">{L.subtitle}</p>
      </header>

      <Card className="p-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-sm text-center space-y-5">
        <div className="mx-auto w-14 h-14 rounded-2xl bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 flex items-center justify-center">
          <Receipt className="w-7 h-7" />
        </div>

        <div className="space-y-2">
          <h2 className="text-lg font-black text-slate-900 dark:text-white">{L.heading}</h2>
          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300 font-medium">{L.desc}</p>
        </div>

        <div className="space-y-2.5 pt-2">
          <Link href="/debts?tab=history" className="block">
            <Button className="w-full h-12 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-black text-sm flex items-center justify-center gap-2">
              <span>{L.goDebts}</span>
              <ArrowRight className="w-4 h-4" />
            </Button>
          </Link>
          <Link href="/deposit" className="block">
            <Button
              variant="outline"
              className="w-full h-12 rounded-2xl border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 font-bold text-sm flex items-center justify-center gap-2"
            >
              <Wallet className="w-4 h-4" />
              <span>{L.goDeposit}</span>
            </Button>
          </Link>
        </div>
      </Card>
    </div>
  );
}
