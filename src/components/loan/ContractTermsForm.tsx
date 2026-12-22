'use client';

import { useMemo } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import {
  computeContract,
  validateContractInput,
  MAX_ANNUAL_RATE,
  type ContractInput,
} from '@/lib/loan-contract';

// 대출 계약 14개 항목 입력 폼 (값은 모두 문자열로 보관)
export interface ContractFormValue {
  principal: string;
  annualRate: string;
  termDays: string;
  installmentCount: string;
  processingFee: string;
  penaltyRate: string;
  lateFee: string;
  prepaymentTerms: string;
  defaultTerms: string;
  collectionTerms: string;
}

export const EMPTY_CONTRACT_FORM: ContractFormValue = {
  principal: '',
  annualRate: '0',
  termDays: '',
  installmentCount: '1',
  processingFee: '0',
  penaltyRate: '0',
  lateFee: '0',
  prepaymentTerms:
    'The borrower may repay early at any time without penalty; interest is charged only up to the repayment date. / 채무자는 언제든 위약금 없이 조기 상환할 수 있으며, 이자는 상환일까지만 계산합니다.',
  defaultTerms:
    'Failure to pay any installment within the grace period set by the parties is a default, and the lender may demand the full balance. / 약정한 유예기간 내 상환하지 못하면 채무불이행이며, 채권자는 잔액 전액을 청구할 수 있습니다.',
  collectionTerms:
    'The lender may send reminders and pursue lawful collection, including barangay conciliation and small claims court. No harassment or threats are allowed. / 채권자는 독촉 및 바랑가이 조정, 소액재판 등 합법적 방법으로 회수할 수 있으며 협박이나 괴롭힘은 금지됩니다.',
};

export function contractFormToInput(v: ContractFormValue): ContractInput {
  return {
    principal: Number(v.principal),
    annualRate: Number(v.annualRate),
    termDays: Number(v.termDays),
    installmentCount: Number(v.installmentCount),
    processingFee: Number(v.processingFee || 0),
    penaltyRate: Number(v.penaltyRate || 0),
    lateFee: Number(v.lateFee || 0),
  };
}

type Lang = 'en' | 'tl' | 'ko' | 'zh' | 'ja';

const T: Record<Lang, Record<string, string>> = {
  en: {
    notice: 'Interest requires an express written agreement, and excessive rates may be void (Philippine SEC guidance). Annual rate cap: 6%.',
    principal: 'Principal Amount', rate: 'Interest Rate (% per year, max 6)', term: 'Loan Term (days)',
    count: 'Number of Installments', fee: 'Processing Fee', penalty: 'Penalty Interest (% per year, max 6)',
    late: 'Late Payment Fee', prepay: 'Prepayment Terms', def: 'Default Terms', coll: 'Collection Terms',
    rateWarn: 'Cannot exceed 6% per year.', preview: 'Preview', net: 'Net Loan Proceeds', totalInt: 'Total Interest',
    perInst: 'Installment Amount', schedule: 'Payment Schedule', no: 'No.', due: 'Due Date', pr: 'Principal', it: 'Interest', tot: 'Total',
    INVALID_PRINCIPAL: 'Principal amount must be greater than zero.',
    INTEREST_RATE_EXCEEDS_LIMIT: 'Interest rate cannot exceed 6% per annum.',
    PENALTY_RATE_EXCEEDS_LIMIT: 'Penalty interest cannot exceed 6% per annum.',
    INVALID_TERM: 'Loan term must be 1 to 3650 days.',
    INVALID_INSTALLMENT_COUNT: 'Invalid number of installments.',
    LATE_FEE_EXCEEDS_LIMIT: 'Late payment fee cannot exceed 5% of principal.',
    INVALID_PROCESSING_FEE: 'Processing fee must be lower than principal.',
  },
  tl: {
    notice: 'Kailangan ng malinaw na nakasulat na kasunduan para sa interes, at maaaring mapawalang-bisa ang labis na rate (gabay ng Philippine SEC). Limitasyon: 6% kada taon.',
    principal: 'Principal Amount (Halaga ng Utang)', rate: 'Interest Rate (Tubo, % kada taon, max 6)', term: 'Loan Term (Haba, araw)',
    count: 'Installments (Bilang ng Hulog)', fee: 'Processing Fee (Bayad sa Proseso)', penalty: 'Penalty Interest (Tubo sa Atraso, % kada taon, max 6)',
    late: 'Late Payment Fee (Multa sa Atraso)', prepay: 'Prepayment Terms (Maagang Bayad)', def: 'Default Terms (Hindi Pagbabayad)', coll: 'Collection Terms (Paniningil)',
    rateWarn: 'Hindi maaaring lampas sa 6% kada taon.', preview: 'Preview', net: 'Net Loan Proceeds (Aktwal na Matatanggap)', totalInt: 'Total Interest (Kabuuang Tubo)',
    perInst: 'Installment Amount (Bawat Hulog)', schedule: 'Payment Schedule (Iskedyul)', no: 'Blg.', due: 'Due Date', pr: 'Principal', it: 'Interest', tot: 'Total',
    INVALID_PRINCIPAL: 'Dapat higit sa zero ang halaga ng utang.',
    INTEREST_RATE_EXCEEDS_LIMIT: 'Hindi maaaring lampas sa 6% kada taon ang interes.',
    PENALTY_RATE_EXCEEDS_LIMIT: 'Hindi maaaring lampas sa 6% kada taon ang penalty interest.',
    INVALID_TERM: 'Dapat 1 hanggang 3650 araw ang haba ng utang.',
    INVALID_INSTALLMENT_COUNT: 'Mali ang bilang ng hulog.',
    LATE_FEE_EXCEEDS_LIMIT: 'Hindi maaaring lampas sa 5% ng principal ang multa.',
    INVALID_PROCESSING_FEE: 'Dapat mas mababa sa principal ang processing fee.',
  },
  ko: {
    notice: '이자 지급은 서면으로 명시한 합의가 있어야 하며, 과도한 이율은 무효가 될 수 있습니다(필리핀 SEC 안내). 연 이율 상한은 6%입니다.',
    principal: 'Principal Amount (대출 원금)', rate: 'Interest Rate (이자율, 연 %, 최대 6)', term: 'Loan Term (대출 기간, 일)',
    count: 'Installments (상환 횟수)', fee: 'Processing Fee (처리 수수료)', penalty: 'Penalty Interest (연체이자율, 연 %, 최대 6)',
    late: 'Late Payment Fee (연체료)', prepay: 'Prepayment Terms (중도상환 조건)', def: 'Default Terms (채무불이행 조건)', coll: 'Collection Terms (채권 회수 조건)',
    rateWarn: '연 6%를 초과할 수 없습니다.', preview: '미리보기', net: 'Net Loan Proceeds (실지급액)', totalInt: 'Total Interest (총 이자액)',
    perInst: 'Installment Amount (회당 상환액)', schedule: 'Payment Schedule (상환 일정표)', no: '회차', due: '납부일', pr: '원금', it: '이자', tot: '합계',
    INVALID_PRINCIPAL: '대출 원금은 0보다 커야 합니다.',
    INTEREST_RATE_EXCEEDS_LIMIT: '이자율은 연 6%를 초과할 수 없습니다.',
    PENALTY_RATE_EXCEEDS_LIMIT: '연체이자율은 연 6%를 초과할 수 없습니다.',
    INVALID_TERM: '대출 기간은 1일~3650일이어야 합니다.',
    INVALID_INSTALLMENT_COUNT: '상환 횟수가 올바르지 않습니다.',
    LATE_FEE_EXCEEDS_LIMIT: '연체료는 원금의 5%를 초과할 수 없습니다.',
    INVALID_PROCESSING_FEE: '처리 수수료는 원금보다 작아야 합니다.',
  },
  zh: {
    notice: '利息须有明确的书面约定，过高利率可能无效（菲律宾SEC指引）。年利率上限为6%。',
    principal: 'Principal Amount (贷款本金)', rate: 'Interest Rate (利率，年%，最高6)', term: 'Loan Term (贷款期限，天)',
    count: 'Installments (还款次数)', fee: 'Processing Fee (手续费)', penalty: 'Penalty Interest (逾期利率，年%，最高6)',
    late: 'Late Payment Fee (滞纳金)', prepay: 'Prepayment Terms (提前还款条款)', def: 'Default Terms (违约条款)', coll: 'Collection Terms (债权追收条款)',
    rateWarn: '不得超过每年6%。', preview: '预览', net: 'Net Loan Proceeds (实际到账金额)', totalInt: 'Total Interest (利息总额)',
    perInst: 'Installment Amount (每期还款额)', schedule: 'Payment Schedule (还款计划表)', no: '期数', due: '到期日', pr: '本金', it: '利息', tot: '合计',
    INVALID_PRINCIPAL: '贷款本金必须大于0。',
    INTEREST_RATE_EXCEEDS_LIMIT: '利率不得超过年6%。',
    PENALTY_RATE_EXCEEDS_LIMIT: '逾期利率不得超过年6%。',
    INVALID_TERM: '贷款期限须为1至3650天。',
    INVALID_INSTALLMENT_COUNT: '还款次数不正确。',
    LATE_FEE_EXCEEDS_LIMIT: '滞纳金不得超过本金的5%。',
    INVALID_PROCESSING_FEE: '手续费必须低于本金。',
  },
  ja: {
    notice: '利息の支払いには明示的な書面合意が必要で、過度な利率は無効になる場合があります（フィリピンSEC指針）。年利上限は6%です。',
    principal: 'Principal Amount (貸付元本)', rate: 'Interest Rate (利率、年%、最大6)', term: 'Loan Term (貸付期間、日)',
    count: 'Installments (返済回数)', fee: 'Processing Fee (事務手数料)', penalty: 'Penalty Interest (延滞利率、年%、最大6)',
    late: 'Late Payment Fee (延滞料)', prepay: 'Prepayment Terms (期限前返済条件)', def: 'Default Terms (債務不履行条件)', coll: 'Collection Terms (債権回収条件)',
    rateWarn: '年6%を超えることはできません。', preview: 'プレビュー', net: 'Net Loan Proceeds (実際の支払額)', totalInt: 'Total Interest (利息総額)',
    perInst: 'Installment Amount (1回の返済額)', schedule: 'Payment Schedule (返済予定表)', no: '回', due: '期日', pr: '元本', it: '利息', tot: '合計',
    INVALID_PRINCIPAL: '貸付元本は0より大きくなければなりません。',
    INTEREST_RATE_EXCEEDS_LIMIT: '利率は年6%を超えられません。',
    PENALTY_RATE_EXCEEDS_LIMIT: '延滞利率は年6%を超えられません。',
    INVALID_TERM: '貸付期間は1〜3650日でなければなりません。',
    INVALID_INSTALLMENT_COUNT: '返済回数が正しくありません。',
    LATE_FEE_EXCEEDS_LIMIT: '延滞料は元本の5%を超えられません。',
    INVALID_PROCESSING_FEE: '事務手数料は元本より小さくなければなりません。',
  },
};

function pickLang(l: string | undefined): Lang {
  return (['en', 'tl', 'ko', 'zh', 'ja'] as string[]).includes(l || '') ? (l as Lang) : 'en';
}

/** 입력값 검증 (메시지는 현재 화면 언어가 아닌 지정 언어, 기본 en) */
export function validateContractForm(
  v: ContractFormValue,
  lang: string = 'en'
): { ok: boolean; errorKey?: string; message?: string } {
  const key = validateContractInput(contractFormToInput(v));
  if (!key) return { ok: true };
  return { ok: false, errorKey: key, message: T[pickLang(lang)][key] ?? key };
}

const inputCls =
  'w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 outline-none focus:ring-2 focus:ring-blue-500 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 disabled:opacity-60';
const labelCls = 'mb-1 block text-sm font-medium text-slate-700 dark:text-slate-200';
const money = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function ContractTermsForm({
  value,
  onChange,
  readOnlyPrincipal,
}: {
  value: ContractFormValue;
  onChange: (v: ContractFormValue) => void;
  readOnlyPrincipal?: boolean;
}) {
  const { language } = useAuth();
  const L = T[pickLang(language)];
  const set = (k: keyof ContractFormValue, val: string) => onChange({ ...value, [k]: val });

  const rateOver = Number(value.annualRate) > MAX_ANNUAL_RATE;
  const penOver = Number(value.penaltyRate) > MAX_ANNUAL_RATE;

  const preview = useMemo(() => {
    const input = contractFormToInput(value);
    if (validateContractInput(input)) return null;
    try {
      return computeContract(input);
    } catch {
      return null;
    }
  }, [value]);

  const num = (k: keyof ContractFormValue, label: string, step = '0.01', disabled = false, warn = false) => (
    <div>
      <label className={labelCls}>{label}</label>
      <input
        type="number"
        inputMode="decimal"
        min="0"
        step={step}
        value={value[k]}
        disabled={disabled}
        onChange={(e) => set(k, e.target.value)}
        className={`${inputCls} ${warn ? 'border-red-500 dark:border-red-500' : ''}`}
      />
      {warn && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{L.rateWarn}</p>}
    </div>
  );

  const area = (k: keyof ContractFormValue, label: string) => (
    <div>
      <label className={labelCls}>{label}</label>
      <textarea
        rows={3}
        value={value[k]}
        onChange={(e) => set(k, e.target.value)}
        className={`${inputCls} resize-y`}
      />
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200">
        {L.notice}
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {num('principal', L.principal ?? '', '0.01', !!readOnlyPrincipal)}
        {num('annualRate', L.rate ?? '', '0.01', false, rateOver)}
        {num('termDays', L.term ?? '', '1')}
        {num('installmentCount', L.count ?? '', '1')}
        {num('processingFee', L.fee ?? '')}
        {num('penaltyRate', L.penalty ?? '', '0.01', false, penOver)}
        {num('lateFee', L.late ?? '')}
      </div>

      {area('prepaymentTerms', L.prepay ?? '')}
      {area('defaultTerms', L.def ?? '')}
      {area('collectionTerms', L.coll ?? '')}

      {preview && (
        <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-900">
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">{L.preview}</p>
          <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-slate-500 dark:text-slate-400">{L.net}</dt>
              <dd className="font-semibold text-slate-900 dark:text-slate-100">{money(preview.netProceeds)}</dd>
            </div>
            <div>
              <dt className="text-slate-500 dark:text-slate-400">{L.totalInt}</dt>
              <dd className="font-semibold text-slate-900 dark:text-slate-100">{money(preview.totalInterest)}</dd>
            </div>
            <div>
              <dt className="text-slate-500 dark:text-slate-400">{L.perInst}</dt>
              <dd className="font-semibold text-slate-900 dark:text-slate-100">{money(preview.installmentAmount)}</dd>
            </div>
          </dl>
          <div className="overflow-x-auto">
            <p className="mb-1 text-sm font-medium text-slate-700 dark:text-slate-200">{L.schedule}</p>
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
                {preview.schedule.map((s) => (
                  <tr key={s.no} className="border-b border-slate-200 dark:border-slate-700">
                    <td className="py-1 pr-2">{s.no}</td>
                    <td className="py-1 pr-2">{s.dueDate}</td>
                    <td className="py-1 pr-2 text-right">{money(s.principal)}</td>
                    <td className="py-1 pr-2 text-right">{money(s.interest)}</td>
                    <td className="py-1 text-right">{money(s.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
