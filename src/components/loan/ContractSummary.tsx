'use client';

import { useAuth } from '@/contexts/AuthContext';

type Lang = 'en' | 'tl' | 'ko' | 'zh' | 'ja';

const KEYS = [
  'principal_amount', 'net_proceeds', 'interest_rate', 'total_interest', 'term_days', 'installment',
  'due_date', 'penalty_interest_rate', 'late_fee', 'prepayment_terms', 'default_terms', 'collection_terms', 'signatures',
] as const;

// 영문 용어 + 현지어 병기
const LABELS: Record<Lang, Record<string, string>> = {
  en: {
    principal_amount: 'Principal Amount', net_proceeds: 'Net Loan Proceeds', interest_rate: 'Interest Rate (per year)', total_interest: 'Total Interest',
    term_days: 'Loan Term (days)', installment: 'Installments', due_date: 'Payment Due Date', penalty_interest_rate: 'Penalty Interest (per year)',
    late_fee: 'Late Payment Fee', prepayment_terms: 'Prepayment Terms', default_terms: 'Default Terms', collection_terms: 'Collection Terms',
    signatures: 'Lender & Borrower Signatures', schedule: 'Payment Schedule', no: 'No.', due: 'Due Date', pr: 'Principal', it: 'Interest', tot: 'Total',
    lender: 'Lender', borrower: 'Borrower', signed: 'Signed', unsigned: 'Not signed', days: 'days', times: 'times',
  },
  tl: {
    principal_amount: 'Principal Amount (Halaga ng Utang)', net_proceeds: 'Net Loan Proceeds (Aktwal na Matatanggap)', interest_rate: 'Interest Rate (Tubo kada taon)', total_interest: 'Total Interest (Kabuuang Tubo)',
    term_days: 'Loan Term (Haba, araw)', installment: 'Installments (Hulog)', due_date: 'Payment Due Date (Petsa ng Bayad)', penalty_interest_rate: 'Penalty Interest (Tubo sa Atraso)',
    late_fee: 'Late Payment Fee (Multa)', prepayment_terms: 'Prepayment Terms (Maagang Bayad)', default_terms: 'Default Terms (Hindi Pagbabayad)', collection_terms: 'Collection Terms (Paniningil)',
    signatures: 'Lender & Borrower Signatures (Pirma)', schedule: 'Payment Schedule (Iskedyul)', no: 'Blg.', due: 'Due Date', pr: 'Principal', it: 'Interest', tot: 'Total',
    lender: 'Lender', borrower: 'Borrower', signed: 'Pumirma', unsigned: 'Hindi pa pumirma', days: 'araw', times: 'beses',
  },
  ko: {
    principal_amount: 'Principal Amount (대출 원금)', net_proceeds: 'Net Loan Proceeds (실지급액)', interest_rate: 'Interest Rate (이자율, 연)', total_interest: 'Total Interest (총 이자액)',
    term_days: 'Loan Term (대출 기간, 일)', installment: 'Installments (상환 횟수 및 금액)', due_date: 'Payment Due Date (상환 날짜)', penalty_interest_rate: 'Penalty Interest (연체이자, 연)',
    late_fee: 'Late Payment Fee (연체료)', prepayment_terms: 'Prepayment Terms (중도상환 조건)', default_terms: 'Default Terms (채무불이행 조건)', collection_terms: 'Collection Terms (채권 회수 조건)',
    signatures: 'Lender & Borrower Signatures (대출자 및 채무자 서명)', schedule: 'Payment Schedule (상환 일정표)', no: '회차', due: '납부일', pr: '원금', it: '이자', tot: '합계',
    lender: '대출자', borrower: '채무자', signed: '서명 완료', unsigned: '미서명', days: '일', times: '회',
  },
  zh: {
    principal_amount: 'Principal Amount (贷款本金)', net_proceeds: 'Net Loan Proceeds (实际到账金额)', interest_rate: 'Interest Rate (年利率)', total_interest: 'Total Interest (利息总额)',
    term_days: 'Loan Term (贷款期限，天)', installment: 'Installments (还款次数及金额)', due_date: 'Payment Due Date (还款日期)', penalty_interest_rate: 'Penalty Interest (逾期年利率)',
    late_fee: 'Late Payment Fee (滞纳金)', prepayment_terms: 'Prepayment Terms (提前还款条款)', default_terms: 'Default Terms (违约条款)', collection_terms: 'Collection Terms (债权追收条款)',
    signatures: 'Lender & Borrower Signatures (出借人及借款人签名)', schedule: 'Payment Schedule (还款计划表)', no: '期数', due: '到期日', pr: '本金', it: '利息', tot: '合计',
    lender: '出借人', borrower: '借款人', signed: '已签名', unsigned: '未签名', days: '天', times: '次',
  },
  ja: {
    principal_amount: 'Principal Amount (貸付元本)', net_proceeds: 'Net Loan Proceeds (実際の支払額)', interest_rate: 'Interest Rate (年利)', total_interest: 'Total Interest (利息総額)',
    term_days: 'Loan Term (貸付期間、日)', installment: 'Installments (返済回数と金額)', due_date: 'Payment Due Date (返済期日)', penalty_interest_rate: 'Penalty Interest (延滞年利)',
    late_fee: 'Late Payment Fee (延滞料)', prepayment_terms: 'Prepayment Terms (期限前返済条件)', default_terms: 'Default Terms (債務不履行条件)', collection_terms: 'Collection Terms (債権回収条件)',
    signatures: 'Lender & Borrower Signatures (貸主・借主の署名)', schedule: 'Payment Schedule (返済予定表)', no: '回', due: '期日', pr: '元本', it: '利息', tot: '合計',
    lender: '貸主', borrower: '借主', signed: '署名済み', unsigned: '未署名', days: '日', times: '回',
  },
};

function pickLang(l: string | undefined): Lang {
  return (['en', 'tl', 'ko', 'zh', 'ja'] as string[]).includes(l || '') ? (l as Lang) : 'en';
}

const has = (v: any) => v !== null && v !== undefined && v !== '';
const money = (v: any) => (has(v) && !isNaN(Number(v)) ? Number(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '-');

export default function ContractSummary({ loan }: { loan: any }) {
  const { language } = useAuth();
  const L = LABELS[pickLang(language)];
  if (!loan) return <></>;

  const rawSig = loan.signature_data;
  const sig =
    typeof rawSig === 'string'
      ? (() => {
          try {
            return JSON.parse(rawSig);
          } catch {
            return rawSig;
          }
        })()
      : rawSig;
  // signature_data 구조를 방어적으로 읽음 (JSON 문자열/객체 모두 지원)
  const sigPresent = (who: 'lender' | 'borrower'): boolean => {
    if (!sig) return false;
    if (typeof sig === 'string') return sig.length > 0;
    if (typeof sig !== 'object') return false;
    const keys = Object.keys(sig);
    return keys.some((k) => k.toLowerCase().includes(who) && has((sig as any)[k]));
  };

  const schedule: any[] = Array.isArray(loan.repayment_schedule) ? loan.repayment_schedule : [];

  const values: Record<string, string> = {
    principal_amount: money(loan.principal_amount ?? loan.amount),
    net_proceeds: money(loan.net_proceeds),
    interest_rate: has(loan.interest_rate) ? `${loan.interest_rate}%` : '-',
    total_interest: money(loan.total_interest),
    term_days: has(loan.term_days) ? `${loan.term_days} ${L.days}` : '-',
    installment: has(loan.installment_count)
      ? `${loan.installment_count} ${L.times} x ${money(loan.installment_amount)}`
      : '-',
    due_date: has(loan.due_date) ? String(loan.due_date).slice(0, 10) : '-',
    penalty_interest_rate: has(loan.penalty_interest_rate) ? `${loan.penalty_interest_rate}%` : '-',
    late_fee: money(loan.late_fee),
    prepayment_terms: has(loan.prepayment_terms) ? loan.prepayment_terms : '-',
    default_terms: has(loan.default_terms) ? loan.default_terms : '-',
    collection_terms: has(loan.collection_terms) ? loan.collection_terms : '-',
    signatures: `${L.lender}: ${sigPresent('lender') ? L.signed : L.unsigned} / ${L.borrower}: ${sigPresent('borrower') ? L.signed : L.unsigned}`,
  };

  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {KEYS.map((k) => (
          <div key={k} className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
            <dt className="text-xs text-slate-500 dark:text-slate-400">{L[k]}</dt>
            <dd className="mt-1 whitespace-pre-wrap break-words text-sm font-medium text-slate-900 dark:text-slate-100">{values[k]}</dd>
          </div>
        ))}
      </dl>

      {schedule.length > 0 && (
        <div className="overflow-x-auto">
          <p className="mb-1 text-sm font-semibold text-slate-800 dark:text-slate-100">{L.schedule}</p>
          <table className="w-full text-left text-sm text-slate-800 dark:text-slate-100">
            <thead>
              <tr className="border-b border-slate-300 dark:border-slate-600">
                <th className="py-1 pr-2">{L.no}</th>
                <th className="py-1 pr-2">{L.due}</th>
                <th className="py-1 pr-2 text-right">{L.pr}</th>
                <th className="py-1 pr-2 text-right">{L.it}</th>
                <th className="py-1 text-right">{L.tot}</th>
              </tr>
            </thead>
            <tbody>
              {schedule.map((s, i) => (
                <tr key={s?.no ?? i} className="border-b border-slate-200 dark:border-slate-700">
                  <td className="py-1 pr-2">{s?.no ?? i + 1}</td>
                  <td className="py-1 pr-2">{s?.dueDate ?? '-'}</td>
                  <td className="py-1 pr-2 text-right">{money(s?.principal)}</td>
                  <td className="py-1 pr-2 text-right">{money(s?.interest)}</td>
                  <td className="py-1 text-right">{money(s?.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
