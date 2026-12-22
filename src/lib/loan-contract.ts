/**
 * 대출 계약 공통 모듈 (프론트엔드와 서버 API가 같이 사용)
 * - 필리핀 대출 계약서 필수 14개 항목 계산/검증
 * - 대출자가 선택해서 요구하는 서류 14종 정의
 * 금리는 모두 연이율(APR, %) 기준이며 법정 상한은 연 6%입니다.
 */

export const MAX_ANNUAL_RATE = 6; // 연 6% 상한 (이자, 연체이자 모두 적용)
export const MAX_LATE_FEE_RATE_OF_PRINCIPAL = 0.05; // 연체료 상한: 원금의 5%

export type DocType =
  | 'valid_government_id'
  | 'loan_application_form'
  | 'data_privacy_consent'
  | 'proof_of_address'
  | 'proof_of_income'
  | 'certificate_of_employment'
  | 'payslip'
  | 'bank_statement'
  | 'loan_agreement'
  | 'promissory_note'
  | 'repayment_schedule'
  | 'acknowledgment_of_receipt'
  | 'guarantor_documents'
  | 'collateral_documents';

export interface DocDefinition {
  type: DocType;
  en: string;
  ko: string;
  purposeEn: string;
  purposeKo: string;
  /** 앱이 자동 생성(PDF)하는 서류 여부. true여도 대출자가 서명본 업로드를 요구할 수 있음 */
  systemGenerated: boolean;
}

export const DOC_DEFINITIONS: DocDefinition[] = [
  { type: 'valid_government_id', en: 'Valid Government ID', ko: '신분증 사본', purposeEn: 'Identity verification', purposeKo: '본인 확인', systemGenerated: false },
  { type: 'loan_application_form', en: 'Loan Application Form', ko: '대출 신청서', purposeEn: 'Loan application and personal information', purposeKo: '대출 신청 및 개인정보', systemGenerated: false },
  { type: 'data_privacy_consent', en: 'Data Privacy Consent', ko: '개인정보 동의서', purposeEn: 'Consent to collect and process personal data', purposeKo: '개인정보 수집 및 처리 동의', systemGenerated: false },
  { type: 'proof_of_address', en: 'Proof of Address', ko: '주소 증명', purposeEn: 'Confirm actual residence', purposeKo: '실제 거주지 확인', systemGenerated: false },
  { type: 'proof_of_income', en: 'Proof of Income', ko: '소득 증명', purposeEn: 'Confirm repayment capacity', purposeKo: '상환능력 확인', systemGenerated: false },
  { type: 'certificate_of_employment', en: 'Certificate of Employment', ko: '재직증명서', purposeEn: 'Confirm workplace and employment', purposeKo: '직장 및 고용 확인', systemGenerated: false },
  { type: 'payslip', en: 'Payslip', ko: '급여명세서', purposeEn: 'Confirm monthly income', purposeKo: '월 소득 확인', systemGenerated: false },
  { type: 'bank_statement', en: 'Bank Statement', ko: '은행 거래내역', purposeEn: 'Confirm cash flow', purposeKo: '자금 흐름 확인', systemGenerated: false },
  { type: 'loan_agreement', en: 'Loan Agreement', ko: '대출 계약서', purposeEn: 'Loan terms, rights and obligations', purposeKo: '대출 조건과 권리·의무', systemGenerated: true },
  { type: 'promissory_note', en: 'Promissory Note', ko: '차용증', purposeEn: 'Promise to owe and repay', purposeKo: '채무 및 상환 약속', systemGenerated: true },
  { type: 'repayment_schedule', en: 'Repayment Schedule', ko: '상환 일정표', purposeEn: 'Principal, interest and due dates', purposeKo: '원금·이자·납부일', systemGenerated: true },
  { type: 'acknowledgment_of_receipt', en: 'Acknowledgment of Receipt', ko: '대출금 수령 확인서', purposeEn: 'Proof the loan proceeds were paid', purposeKo: '대출금 지급 증거', systemGenerated: true },
  { type: 'guarantor_documents', en: 'Guarantor Documents', ko: '보증인 서류', purposeEn: 'When a guarantor is involved', purposeKo: '보증인이 있는 경우', systemGenerated: false },
  { type: 'collateral_documents', en: 'Collateral Documents', ko: '담보 서류', purposeEn: 'When collateral is pledged', purposeKo: '담보 설정 시', systemGenerated: false },
];

export const DOC_TYPES: DocType[] = DOC_DEFINITIONS.map((d) => d.type);

export function isDocType(value: unknown): value is DocType {
  return typeof value === 'string' && (DOC_TYPES as string[]).includes(value);
}

/** 요청으로 들어온 서류 목록을 검증하고 중복을 제거합니다. */
export function sanitizeRequiredDocuments(input: unknown): DocType[] {
  if (!Array.isArray(input)) return [];
  const result: DocType[] = [];
  for (const item of input) {
    if (isDocType(item) && !result.includes(item)) result.push(item);
  }
  return result;
}

export interface ContractInput {
  principal: number;
  /** 연이율 % (0 ~ 6) */
  annualRate: number;
  termDays: number;
  installmentCount: number;
  /** 대출 실행 시 선공제되는 수수료(처리비). 실제 지급액 = 원금 - 처리비 */
  processingFee?: number;
  /** 연체이자 연이율 % (0 ~ 6) */
  penaltyRate?: number;
  /** 연체료(1회 정액) */
  lateFee?: number;
  /** 첫 납부일(없으면 오늘 + 기간/횟수) */
  startDate?: Date;
}

export interface ScheduleItem {
  no: number;
  dueDate: string; // YYYY-MM-DD
  principal: number;
  interest: number;
  total: number;
}

export interface ContractResult {
  principalAmount: number;
  processingFee: number;
  netProceeds: number;
  interestRate: number;
  totalInterest: number;
  totalRepayment: number;
  termDays: number;
  installmentCount: number;
  installmentAmount: number;
  penaltyInterestRate: number;
  lateFee: number;
  dueDate: string;
  schedule: ScheduleItem[];
}

const round2 = (n: number) => Math.round(n * 100) / 100;

function toIso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** 검증 오류 메시지를 반환(문제 없으면 null). 서버와 화면이 같은 규칙을 씁니다. */
export function validateContractInput(input: ContractInput): string | null {
  const { principal, annualRate, termDays, installmentCount } = input;
  const penaltyRate = input.penaltyRate ?? 0;
  const lateFee = input.lateFee ?? 0;
  const processingFee = input.processingFee ?? 0;

  if (!Number.isFinite(principal) || principal <= 0) return 'INVALID_PRINCIPAL';
  if (!Number.isFinite(annualRate) || annualRate < 0 || annualRate > MAX_ANNUAL_RATE) return 'INTEREST_RATE_EXCEEDS_LIMIT';
  if (!Number.isFinite(penaltyRate) || penaltyRate < 0 || penaltyRate > MAX_ANNUAL_RATE) return 'PENALTY_RATE_EXCEEDS_LIMIT';
  if (!Number.isInteger(termDays) || termDays <= 0 || termDays > 3650) return 'INVALID_TERM';
  if (!Number.isInteger(installmentCount) || installmentCount <= 0 || installmentCount > termDays || installmentCount > 120) return 'INVALID_INSTALLMENT_COUNT';
  if (!Number.isFinite(lateFee) || lateFee < 0 || lateFee > principal * MAX_LATE_FEE_RATE_OF_PRINCIPAL) return 'LATE_FEE_EXCEEDS_LIMIT';
  if (!Number.isFinite(processingFee) || processingFee < 0 || processingFee >= principal) return 'INVALID_PROCESSING_FEE';
  return null;
}

/**
 * 단리(원금 기준) 방식으로 계산합니다.
 * 총 이자 = 원금 x 연이율 x 기간(일) / 365
 * 균등 원금 상환 + 이자는 기간 비례 배분.
 */
export function computeContract(input: ContractInput): ContractResult {
  const error = validateContractInput(input);
  if (error) throw new Error(error);

  const processingFee = round2(input.processingFee ?? 0);
  const penaltyRate = input.penaltyRate ?? 0;
  const lateFee = round2(input.lateFee ?? 0);
  const principal = round2(input.principal);
  const totalInterest = round2((principal * input.annualRate * input.termDays) / 100 / 365);
  const totalRepayment = round2(principal + totalInterest);
  const n = input.installmentCount;
  const start = input.startDate ?? new Date();
  const interval = input.termDays / n;

  const schedule: ScheduleItem[] = [];
  let principalLeft = principal;
  let interestLeft = totalInterest;
  for (let i = 1; i <= n; i++) {
    const isLast = i === n;
    const p = isLast ? principalLeft : round2(principal / n);
    const it = isLast ? interestLeft : round2(totalInterest / n);
    principalLeft = round2(principalLeft - p);
    interestLeft = round2(interestLeft - it);
    const due = new Date(start.getTime() + Math.round(interval * i) * 86400000);
    schedule.push({ no: i, dueDate: toIso(due), principal: p, interest: it, total: round2(p + it) });
  }

  return {
    principalAmount: principal,
    processingFee,
    netProceeds: round2(principal - processingFee),
    interestRate: input.annualRate,
    totalInterest,
    totalRepayment,
    termDays: input.termDays,
    installmentCount: n,
    installmentAmount: schedule[0]?.total ?? totalRepayment,
    penaltyInterestRate: penaltyRate,
    lateFee,
    dueDate: schedule[schedule.length - 1]?.dueDate ?? toIso(start),
    schedule,
  };
}

/** 연체 발생 시 연체이자 계산 (연체일수, 미납 원금 기준) */
export function computePenalty(unpaidAmount: number, penaltyRate: number, overdueDays: number, lateFee: number): number {
  if (overdueDays <= 0) return 0;
  const interest = (unpaidAmount * penaltyRate * overdueDays) / 100 / 365;
  return round2(interest + lateFee);
}

export const CONTRACT_ERROR_MESSAGES: Record<string, { en: string; ko: string }> = {
  INVALID_PRINCIPAL: { en: 'Principal amount must be greater than zero.', ko: '대출 원금은 0보다 커야 합니다.' },
  INTEREST_RATE_EXCEEDS_LIMIT: { en: 'Interest rate cannot exceed 6% per annum.', ko: '이자율은 연 6%를 초과할 수 없습니다.' },
  PENALTY_RATE_EXCEEDS_LIMIT: { en: 'Penalty interest cannot exceed 6% per annum.', ko: '연체이자율은 연 6%를 초과할 수 없습니다.' },
  INVALID_TERM: { en: 'Loan term must be 1 to 3650 days.', ko: '대출 기간은 1일~3650일이어야 합니다.' },
  INVALID_INSTALLMENT_COUNT: { en: 'Invalid number of installments.', ko: '상환 횟수가 올바르지 않습니다.' },
  LATE_FEE_EXCEEDS_LIMIT: { en: 'Late payment fee cannot exceed 5% of principal.', ko: '연체료는 원금의 5%를 초과할 수 없습니다.' },
  INVALID_PROCESSING_FEE: { en: 'Processing fee must be lower than principal.', ko: '처리 수수료는 원금보다 작아야 합니다.' },
};
