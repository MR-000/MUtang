"use client";

import { useState, useEffect, useRef, useCallback } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { bffGet, bffPost } from '@/lib/bff-client';
import { supabase } from '@/lib/supabase';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  AlertCircle,
  Coins,
  ArrowLeft,
  Smartphone,
  Info,
  Plus,
  Camera,
  Copy,
  X,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { compressImage } from '@/lib/kyc';

type Lang = 'en' | 'tl' | 'ko' | 'zh' | 'ja';

interface DepositRequest {
  id: string;
  amount: number;
  unique_amount: number;
  method: string;
  from_wallet: string | null;
  status: string;
  expires_at: string;
  proof_image_url?: string | null;
  exchange_rate?: number | null;
  receiver_gcash?: string | null;
  receiver_wallet?: string | null;
}

const DEFAULT_GCASH_RECEIVER = '0927-588-4114';
const DEFAULT_SOLANA_RECEIVER = 'DtU5yJp3aK7wPqS9dMef';
const DEFAULT_EXPIRE_SECONDS = 600; // 서버 기본 10분

function pickLang(l: string | undefined): Lang {
  return (['en', 'tl', 'ko', 'zh', 'ja'] as string[]).includes(l || '') ? (l as Lang) : 'en';
}

function secondsUntil(expiresAt: string | undefined | null): number {
  if (!expiresAt) return DEFAULT_EXPIRE_SECONDS;
  const ms = new Date(expiresAt).getTime();
  if (isNaN(ms)) return DEFAULT_EXPIRE_SECONDS;
  return Math.max(0, Math.floor((ms - Date.now()) / 1000));
}

const DICT: Record<Lang, Record<string, string>> = {
  en: {
    title: 'Deposit Balance',
    subtitle: 'Top up your credits safely using GCash or Solana (1 PHP = 1 Credit).',
    methodSelect: 'Choose Payment Method',
    amountInput: 'Enter Amount (PHP)',
    creditHint: '1 PHP = 1 Credit',
    solanaHint: 'Enter the credit amount in PHP. The exact USDT/USDC amount to send will be calculated using the current rate.',
    solanaWalletInput: 'Your Solana Wallet Address',
    solanaWalletPlaceholder: 'Enter your Phantom / Trust wallet address',
    solanaWalletHint: 'Enter the wallet address you will send from so we can match your deposit.',
    submitBtn: 'Generate Charge Request',
    processing: 'Creating request...',
    step1Title: 'Step 1: Charge Request Registered',
    step1Desc: 'Your payment session is active for 10 minutes.',
    step2Title: 'Step 2: Awaiting Your Deposit',
    step2DescGcash: 'Send the EXACT amount (including decimals) to the GCash number below.',
    step2DescSolana: 'Send the EXACT token amount below on the Solana (SPL) network.',
    step3Title: 'Step 3: Verification & Credit Update',
    step3Desc: 'Credits are added once payment is verified automatically or by an admin.',
    awaitingTransfer: 'Awaiting transfer',
    requestedPhp: 'Requested Credit (PHP)',
    requiredToken: 'Exact Token Amount to Send',
    appliedRate: 'Applied Rate',
    copyBtn: 'Copy',
    copied: 'Copied.',
    restoredToast: 'Restored your active deposit request.',
    infoTitle: 'About Unique Decimal Amounts',
    infoContent: 'The random cents (e.g. .37 PHP) added to your request act like a unique ticket number so the system can match your transfer accurately. Do not round up or down.',
    expired: 'Request Expired',
    expiredDesc: 'The 10-minute window has closed. Please generate a new deposit request.',
    newRequest: 'Create New Request',
    successTitle: 'Charge Successful!',
    successDesc: 'Your credits have been updated and are ready to use.',
    goBack: 'Go to Settings',
    gcash_screenshot_desc: 'Upload a clear screenshot of your GCash receipt showing the amount, date, and reference number.',
    select_image_btn: 'Select Receipt Image',
    upload_submit_btn: 'Submit Receipt',
    cancel_select: 'Cancel',
    uploading_proof: 'Uploading...',
    upload_done_manual: 'Receipt uploaded. It is now awaiting manual admin verification.',
    upload_need_file: 'Please select a file to upload.',
    file_too_big: 'File must be 10MB or smaller.',
    file_bad_type: 'Only JPEG, PNG, or WebP images are allowed.',
    view_proof: 'View Submitted Receipt',
    upload_proof_title: 'GCash Payment Receipt (Manual Verification)',
    upload_proof_preview_title: 'Selected Receipt Preview',
    submitted_receipt_modal: 'Submitted Deposit Receipt',
    pending_admin_badge: 'Awaiting manual admin approval',
    close: 'Close',
    solana_warn_title: 'Solana Network Required (Solana / SPL Only)',
    solana_warn_desc: 'When sending from a wallet or exchange, make sure to select the Solana (SPL) network. Funds sent on other networks may be lost.',
    guide_title: 'How Credit Deposits Work',
    guide_step1: '1. Enter Amount in PHP: 1 PHP equals 1 Credit. For GCash, a unique decimal (e.g. .37 PHP) is added to identify your transfer.',
    guide_step2: '2. Exact Transfer: Send the exact amount shown (GCash PHP decimals or exact Solana USDT/USDC amount) within 10 minutes.',
    guide_step3: '3. Submit Receipt (GCash): Upload your GCash receipt screenshot so our admin can verify it if automatic matching is delayed.',
    guide_step4: '4. Admin Review Backup: Unmatched receipts are reviewed and credited manually by an administrator.',
  },
  tl: {
    title: 'Mag-deposit ng Balance',
    subtitle: 'Mag-top up ng credits nang ligtas gamit ang GCash o Solana (1 PHP = 1 Credit).',
    methodSelect: 'Pumili ng Paraan ng Pagbabayad',
    amountInput: 'Ilagay ang Halaga (PHP)',
    creditHint: '1 PHP = 1 Credit',
    solanaHint: 'Ilagay ang halaga sa PHP. Kuwentahin ng server ang eksaktong USDT/USDC na ipapadala gamit ang kasalukuyang palitan.',
    solanaWalletInput: 'Iyong Solana Wallet Address',
    solanaWalletPlaceholder: 'Ilagay ang iyong Phantom / Trust wallet address',
    solanaWalletHint: 'Ilagay ang wallet address na pagmumulan ng padala para ma-match ang deposit.',
    submitBtn: 'Gumawa ng Charge Request',
    processing: 'Gumagawa ng request...',
    step1Title: 'Hakbang 1: Narehistro ang Request',
    step1Desc: 'Aktibo ang session nang 10 minuto.',
    step2Title: 'Hakbang 2: Naghihintay sa Deposit',
    step2DescGcash: 'Ipadala ang EKSAKTONG halaga (kasama ang decimal) sa GCash number sa ibaba.',
    step2DescSolana: 'Ipadala ang EKSAKTONG token amount sa ibaba gamit ang Solana (SPL) network.',
    step3Title: 'Hakbang 3: Beripikasyon at Credit',
    step3Desc: 'Idaragdag ang credit kapag na-verify na ang bayad ng system o admin.',
    awaitingTransfer: 'Naghihintay ng padala',
    requestedPhp: 'Hiniling na Credit (PHP)',
    requiredToken: 'Eksaktong Token na Ipapadala',
    appliedRate: 'Ginamit na Palitan',
    copyBtn: 'Kopyahin',
    copied: 'Nakopya na.',
    restoredToast: 'Naibalik ang aktibong deposit request mo.',
    infoTitle: 'Tungkol sa Unique Decimal Amount',
    infoContent: 'Ang random cents (hal. .37 PHP) ay nagsisilbing ticket number para tumpak na maitugma ang iyong bayad. Huwag itong i-round up o down.',
    expired: 'Expired na ang Request',
    expiredDesc: 'Tapos na ang 10-minute window. Gumawa ng bagong request.',
    newRequest: 'Gumawa ng Bagong Request',
    successTitle: 'Matagumpay ang Pag-charge!',
    successDesc: 'Na-update na ang iyong credits at handa nang gamitin.',
    goBack: 'Bumalik sa Settings',
    gcash_screenshot_desc: 'Mag-upload ng malinaw na screenshot ng GCash receipt na kita ang halaga, petsa, at reference number.',
    select_image_btn: 'Pumili ng Larawan ng Resibo',
    upload_submit_btn: 'I-submit ang Resibo',
    cancel_select: 'Kanselahin',
    uploading_proof: 'Ina-upload...',
    upload_done_manual: 'Na-upload ang resibo. Naghihintay ito ng manual na pag-apruba ng admin.',
    upload_need_file: 'Pumili ng file na ia-upload.',
    file_too_big: 'Hindi dapat lumampas sa 10MB ang file.',
    file_bad_type: 'JPEG, PNG, o WebP lamang ang tinatanggap.',
    view_proof: 'Tingnan ang Isinumiteng Resibo',
    upload_proof_title: 'GCash Payment Receipt (Manual Verification)',
    upload_proof_preview_title: 'Preview ng Napiling Resibo',
    submitted_receipt_modal: 'Isinumiteng Resibo ng Deposit',
    pending_admin_badge: 'Naghihintay ng approval ng admin',
    close: 'Isara',
    solana_warn_title: 'Solana Network Lang (Solana / SPL Only)',
    solana_warn_desc: 'Siguraduhing piliin ang Solana (SPL) network sa pagpapadala. Maaaring mawala ang pondo kung maling network ang nagamit.',
    guide_title: 'Paano Gumagana ang Credit Deposit',
    guide_step1: '1. Ilagay ang Halaga sa PHP: 1 PHP = 1 Credit. Sa GCash, may idinaragdag na unique decimal (hal. .37 PHP).',
    guide_step2: '2. Eksaktong Transfer: Ipadala ang eksaktong halaga sa loob ng 10 minuto.',
    guide_step3: '3. I-upload ang Resibo (GCash): I-upload ang GCash screenshot para ma-verify ng admin kung kailangan.',
    guide_step4: '4. Manual Backup Approval: Susuriin at iaapruba nang manu-mano ng admin ang mga resibong hindi pa tugma.',
  },
  ko: {
    title: '크레딧 충전하기',
    subtitle: 'GCash 또는 솔라나로 안전하게 크레딧을 충전하세요 (1 PHP = 1 Credit).',
    methodSelect: '충전 수단 선택',
    amountInput: '충전할 금액 입력 (PHP)',
    creditHint: '1 PHP = 1 Credit',
    solanaHint: '충전할 크레딧 금액을 PHP 단위로 입력하세요. 현재 환율 기준으로 보내실 USDT/USDC 금액이 자동 계산됩니다.',
    solanaWalletInput: '본인의 솔라나 지갑 주소',
    solanaWalletPlaceholder: 'Phantom / Trust 지갑 주소 입력',
    solanaWalletHint: '입금을 확인하고 매칭할 송금 지갑 주소를 입력하세요.',
    submitBtn: '충전 요청 생성하기',
    processing: '요청서 생성 중...',
    step1Title: '1단계: 충전 요청서 등록 완료',
    step1Desc: '결제 세션은 10분간 유효합니다.',
    step2Title: '2단계: 지정 금액 입금 대기 중',
    step2DescGcash: '아래 GCash 번호로 소수점까지 정확한 금액을 송금해주세요.',
    step2DescSolana: '솔라나(SPL) 네트워크로 아래 정확한 코인 수량을 전송해주세요.',
    step3Title: '3단계: 입금 확인 및 크레딧 적립',
    step3Desc: '자동 매칭 또는 관리자 확인 완료 시 크레딧이 즉시 적립됩니다.',
    awaitingTransfer: '송금 대기',
    requestedPhp: '요청 크레딧 (PHP)',
    requiredToken: '송금할 정확한 토큰 수량',
    appliedRate: '적용 환율',
    copyBtn: '복사',
    copied: '복사되었습니다.',
    restoredToast: '진행 중인 이전 충전 요청을 복원했습니다.',
    infoTitle: '고유 소수점 금액 안내',
    infoContent: 'GCash 충전 시 붙는 소수점(예: .37 PHP)은 여러 입금자를 구분하기 위한 고유 번호표입니다. 반올림하지 말고 소수점까지 그대로 송금해주세요.',
    expired: '충전 요청 만료',
    expiredDesc: '10분 유효 시간이 종료되었습니다. 새 요청서를 생성해주세요.',
    newRequest: '새 요청서 만들기',
    successTitle: '크레딧 충전 성공!',
    successDesc: '크레딧이 안전하게 적립되어 바로 사용하실 수 있습니다.',
    goBack: '설정으로 돌아가기',
    gcash_screenshot_desc: '송금 금액, 날짜, 참조 번호(Reference No.)가 선명하게 보이도록 GCash 영수증 스크린샷을 올려주세요.',
    select_image_btn: '영수증 스크린샷 선택하기',
    upload_submit_btn: '입금 영수증 제출하기',
    cancel_select: '선택 취소',
    uploading_proof: '영수증 업로드 중...',
    upload_done_manual: '영수증이 안전하게 저장되었습니다. 관리자 수동 승인 대기 중입니다.',
    upload_need_file: '업로드할 파일을 선택해주세요.',
    file_too_big: '10MB 이하의 이미지만 선택할 수 있습니다.',
    file_bad_type: 'JPEG, PNG, WebP 형식의 이미지만 업로드 가능합니다.',
    view_proof: '제출한 입금증 보기',
    upload_proof_title: 'GCash 송금 영수증 제출 (관리자 수동 확인)',
    upload_proof_preview_title: '선택된 영수증 미리보기',
    submitted_receipt_modal: '제출된 입금증 영수증',
    pending_admin_badge: '관리자 수동 승인 대기 중',
    close: '닫기',
    solana_warn_title: '네트워크 선택 필수 안내 (Solana / SPL 전용)',
    solana_warn_desc: '개인 지갑이나 거래소에서 전송 시 반드시 솔라나(Solana / SPL) 네트워크를 선택하세요. 타 네트워크로 송금하면 자산을 분실할 수 있습니다.',
    guide_title: '크레딧 충전 안내',
    guide_step1: '1. PHP 금액 입력: 1 PHP = 1 Credit 기준입니다. GCash는 구분을 위해 고유 소수점(예: .37 PHP)이 부여됩니다.',
    guide_step2: '2. 정확한 송금: 10분 이내에 표시된 정확한 금액(GCash PHP 또는 솔라나 USDT/USDC)을 전송하세요.',
    guide_step3: '3. 영수증 업로드 (GCash): 송금 영수증을 업로드하면 관리자가 확인하여 안전하게 승인해드립니다.',
    guide_step4: '4. 관리자 수동 승인: 자동 매칭되지 않은 입금 건도 관리자가 영수증을 확인해 수동으로 적립합니다.',
  },
  zh: {
    title: '积分充值',
    subtitle: '使用 GCash 或 Solana 安全充值积分（1 PHP = 1 Credit）。',
    methodSelect: '选择支付方式',
    amountInput: '输入充值金额 (PHP)',
    creditHint: '1 PHP = 1 Credit',
    solanaHint: '请以 PHP 输入充值积分金额，系统将按当前汇率计算实际需转入的 USDT/USDC 数量。',
    solanaWalletInput: '您的 Solana 钱包地址',
    solanaWalletPlaceholder: '输入 Phantom / Trust 钱包地址',
    solanaWalletHint: '请输入转出钱包地址以便系统匹配充值。',
    submitBtn: '生成充值请求',
    processing: '正在创建请求...',
    step1Title: '第1步：充值请求已登记',
    step1Desc: '支付会话有效期为 10 分钟。',
    step2Title: '第2步：等待转账',
    step2DescGcash: '请向下方 GCash 号码转账完全一致的金额（含小数）。',
    step2DescSolana: '请通过 Solana (SPL) 网络转入下方精确代币数量。',
    step3Title: '第3步：核验并到账',
    step3Desc: '自动匹配或管理员确认后积分将立即到账。',
    awaitingTransfer: '等待转账',
    requestedPhp: '申请积分 (PHP)',
    requiredToken: '需转入的精确代币数量',
    appliedRate: '参考汇率',
    copyBtn: '复制',
    copied: '已复制。',
    restoredToast: '已恢复您进行中的充值请求。',
    infoTitle: '关于唯一小数金额',
    infoContent: 'GCash 充值随机附加的小数（如 .37 PHP）用于区分不同用户转账，请勿四舍五入。',
    expired: '请求已过期',
    expiredDesc: '10 分钟有效期已过，请重新创建充值请求。',
    newRequest: '创建新请求',
    successTitle: '充值成功！',
    successDesc: '您的积分余额已更新，可立即使用。',
    goBack: '返回设置',
    gcash_screenshot_desc: '请上传清晰显示金额、日期和参考号的 GCash 回执截图。',
    select_image_btn: '选择回执图片',
    upload_submit_btn: '提交回执',
    cancel_select: '取消',
    uploading_proof: '正在上传...',
    upload_done_manual: '回执已上传，正在等待管理员人工审核确认。',
    upload_need_file: '请选择要上传的文件。',
    file_too_big: '文件大小不得超过 10MB。',
    file_bad_type: '仅支持 JPEG、PNG 或 WebP 图片。',
    view_proof: '查看已提交回执',
    upload_proof_title: 'GCash 付款回执（人工审核）',
    upload_proof_preview_title: '已选回执预览',
    submitted_receipt_modal: '已提交的充值回执',
    pending_admin_badge: '等待管理员人工审核',
    close: '关闭',
    solana_warn_title: '必须使用 Solana 网络 (Solana / SPL)',
    solana_warn_desc: '转账时请务必选择 Solana (SPL) 网络，使用其他网络可能导致资产丢失。',
    guide_title: '充值说明',
    guide_step1: '1. 输入 PHP 金额：1 PHP = 1 Credit。GCash 会附加唯一小数以区分转账。',
    guide_step2: '2. 精确转账：请在 10 分钟内按显示的精确金额完成转账。',
    guide_step3: '3. 上传回执 (GCash)：上传截图以便管理员人工核对确认。',
    guide_step4: '4. 人工审核保障：未自动匹配的充值将由管理员核实后手动入账。',
  },
  ja: {
    title: 'クレジットチャージ',
    subtitle: 'GCash または Solana で安全にチャージできます（1 PHP = 1 Credit）。',
    methodSelect: '支払い方法を選択',
    amountInput: 'チャージ金額を入力 (PHP)',
    creditHint: '1 PHP = 1 Credit',
    solanaHint: 'チャージ額を PHP 単位で入力してください。現在レートで送金が必要な USDT/USDC 数量が自動計算されます。',
    solanaWalletInput: 'ご自身の Solana ウォレットアドレス',
    solanaWalletPlaceholder: 'Phantom / Trust ウォレットアドレスを入力',
    solanaWalletHint: '入金照合に使用する送金元ウォレットアドレスを入力してください。',
    submitBtn: 'チャージリクエスト作成',
    processing: 'リクエスト作成中...',
    step1Title: 'ステップ1：リクエスト登録完了',
    step1Desc: '有効期限は 10 分間です。',
    step2Title: 'ステップ2：入金待ち',
    step2DescGcash: '下の GCash 番号へ小数点まで正確な金額を送金してください。',
    step2DescSolana: 'Solana (SPL) ネットワークで下の正確な数量を送金してください。',
    step3Title: 'ステップ3：確認とクレジット反映',
    step3Desc: '自動照合または管理者の確認完了後にクレジットが反映されます。',
    awaitingTransfer: '送金待ち',
    requestedPhp: '申請クレジット (PHP)',
    requiredToken: '送金が必要な正確な数量',
    appliedRate: '適用レート',
    copyBtn: 'コピー',
    copied: 'コピーしました。',
    restoredToast: '進行中のチャージリクエストを復元しました。',
    infoTitle: '固有の小数金額について',
    infoContent: 'GCash で付与される小数（例：.37 PHP）は送金者を識別するための番号です。四捨五入せずそのまま送金してください。',
    expired: 'リクエスト期限切れ',
    expiredDesc: '10 分の有効時間が終了しました。新しいリクエストを作成してください。',
    newRequest: '新しいリクエストを作成',
    successTitle: 'チャージ完了！',
    successDesc: 'クレジットが更新され、すぐにご利用いただけます。',
    goBack: '設定に戻る',
    gcash_screenshot_desc: '金額・日時・参照番号がはっきり見える GCash 領収書のスクリーンショットをアップロードしてください。',
    select_image_btn: '領収書画像を選択',
    upload_submit_btn: '領収書を提出',
    cancel_select: 'キャンセル',
    uploading_proof: 'アップロード中...',
    upload_done_manual: '領収書を保存しました。管理者の手動承認をお待ちください。',
    upload_need_file: 'アップロードするファイルを選択してください。',
    file_too_big: 'ファイルサイズは 10MB 以下にしてください。',
    file_bad_type: 'JPEG、PNG、WebP 形式のみ対応しています。',
    view_proof: '提出済みの領収書を見る',
    upload_proof_title: 'GCash 送金領収書（管理者手動確認）',
    upload_proof_preview_title: '選択した領収書のプレビュー',
    submitted_receipt_modal: '提出済みの入金領収書',
    pending_admin_badge: '管理者の手動承認待ち',
    close: '閉じる',
    solana_warn_title: 'Solana ネットワーク必須 (Solana / SPL 専用)',
    solana_warn_desc: '送金時は必ず Solana (SPL) ネットワークを選択してください。別ネットワークでの送金は資産を失う恐れがあります。',
    guide_title: 'チャージ手順',
    guide_step1: '1. PHP 金額を入力：1 PHP = 1 Credit。GCash は識別用の小数が付与されます。',
    guide_step2: '2. 正確に送金：10 分以内に表示された正確な金額を送金してください。',
    guide_step3: '3. 領収書アップロード (GCash)：スクリーンショットを提出すると管理者が確認できます。',
    guide_step4: '4. 管理者による手動承認：自動照合されない場合でも管理者が領収書を確認して反映します。',
  },
};

export default function DepositPage() {
  const { user, language } = useAuth();
  const L = DICT[pickLang(language)];
  const router = useRouter();

  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<'gcash' | 'solana_usdt' | 'solana_usdc'>('gcash');
  const [solanaWallet, setSolanaWallet] = useState('');
  const [loading, setLoading] = useState(false);
  const [activeRequest, setActiveRequest] = useState<DepositRequest | null>(null);
  const [timeLeft, setTimeLeft] = useState(DEFAULT_EXPIRE_SECONDS);
  const [errorMsg, setErrorMsg] = useState('');
  const [success, setSuccess] = useState(false);

  const [uploadingProof, setUploadingProof] = useState(false);
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [proofPreview, setProofPreview] = useState<string | null>(null);
  const [signedProofUrl, setSignedProofUrl] = useState<string | null>(null);
  const [isProofModalOpen, setIsProofModalOpen] = useState(false);

  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pollingRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const expiringRef = useRef(false);

  // 비공개 버킷(payment-proofs) 이미지 서명 URL 발급 헬퍼
  const resolveProofSignedUrl = useCallback(async (pathOrUrl: string | null | undefined) => {
    if (!pathOrUrl) {
      setSignedProofUrl(null);
      return;
    }
    // 레거시 public 버킷(profile-assets) URL 호환
    if (pathOrUrl.startsWith('http') && pathOrUrl.includes('/object/public/profile-assets/')) {
      setSignedProofUrl(pathOrUrl);
      return;
    }
    let path = pathOrUrl;
    const marker = '/payment-proofs/';
    if (pathOrUrl.includes(marker)) {
      path = pathOrUrl.split(marker)[1]?.split('?')[0] || pathOrUrl;
    }
    try {
      const res = await bffPost<{ url?: string }>('/api/bff/storage/sign', {
        bucket: 'payment-proofs',
        path,
      });
      if (res?.url) {
        setSignedProofUrl(res.url);
        return;
      }
    } catch {
      // 전환기 폴백: 본인 폴더 직접 서명 시도
      try {
        const { data } = await supabase.storage
          .from('payment-proofs')
          .createSignedUrl(path, 600);
        if (data?.signedUrl) {
          setSignedProofUrl(data.signedUrl);
          return;
        }
      } catch (err) {
        console.warn('Failed to sign deposit proof URL:', err);
      }
    }
    setSignedProofUrl(null);
  }, []);

  // 진행 중인 미완료(pending) 충전 요청 복원
  useEffect(() => {
    if (!user?.id) return;

    const restoreActiveRequest = async () => {
      try {
        const data = await bffGet<DepositRequest[]>('/api/bff/deposit');
        if (Array.isArray(data) && data.length > 0) {
          const active = data[0]!;
          setActiveRequest(active);
          setTimeLeft(secondsUntil(active.expires_at));
          if (active.method === 'gcash' || active.method === 'solana_usdt' || active.method === 'solana_usdc') {
            setMethod(active.method);
          }
          setAmount(String(active.amount));
          if (active.from_wallet) {
            setSolanaWallet(active.from_wallet);
          }
          if (active.proof_image_url) {
            resolveProofSignedUrl(active.proof_image_url);
          }
          toast.success(L.restoredToast);
        }
      } catch (err) {
        console.error('Failed to restore active request:', err);
      }
    };

    restoreActiveRequest();
  }, [user?.id, resolveProofSignedUrl, L.restoredToast]);

  useEffect(() => {
    if (activeRequest?.proof_image_url) {
      resolveProofSignedUrl(activeRequest.proof_image_url);
    } else {
      setSignedProofUrl(null);
    }
  }, [activeRequest?.proof_image_url, resolveProofSignedUrl]);

  const handleCopyText = (text: string) => {
    navigator.clipboard.writeText(text);
    toast.success(L.copied);
  };

  // 입금증 스크린샷 파일 선택
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 10 * 1024 * 1024) {
      toast.error(L.file_too_big);
      e.target.value = '';
      return;
    }

    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowedTypes.includes(file.type)) {
      toast.error(L.file_bad_type);
      e.target.value = '';
      return;
    }

    setProofFile(file);
    const reader = new FileReader();
    reader.onloadend = () => {
      setProofPreview(reader.result as string);
    };
    reader.readAsDataURL(file);
  };

  // 입금증 비공개 버킷(payment-proofs) 업로드 후 update_proof 저장 (관리자 수동 승인)
  const handleActualUpload = async () => {
    if (!proofFile || !activeRequest?.id || !user?.id) {
      toast.error(L.upload_need_file);
      return;
    }

    setUploadingProof(true);
    try {
      const compressedBlob = await compressImage(proofFile, 1000, 0.8);
      const filePath = `${user.id}/proofs/${activeRequest.id}_proof.jpg`;

      const { error: uploadError } = await supabase.storage
        .from('payment-proofs')
        .upload(filePath, compressedBlob, { upsert: true, contentType: 'image/jpeg' });

      if (uploadError) {
        throw uploadError;
      }

      await bffPost('/api/bff/deposit', {
        action: 'update_proof',
        id: activeRequest.id,
        proof_image_url: filePath,
      });

      setActiveRequest((prev) => (prev ? { ...prev, proof_image_url: filePath } : null));
      setProofFile(null);
      setProofPreview(null);
      await resolveProofSignedUrl(filePath);
      toast.success(L.upload_done_manual);
    } catch (err: any) {
      toast.error(err?.message || 'Upload failed');
    } finally {
      setUploadingProof(false);
    }
  };

  const handleExpire = useCallback(async (requestId: string) => {
    if (expiringRef.current) return;
    expiringRef.current = true;
    try {
      await bffPost('/api/bff/deposit', { action: 'expire', id: requestId });
      setActiveRequest((prev) => (prev && prev.id === requestId ? { ...prev, status: 'expired' } : prev));
    } catch (e) {
      console.error(e);
    } finally {
      expiringRef.current = false;
    }
  }, []);

  // 서버 expires_at 기반 정확한 카운트다운 (탭 전환 드리프트 방지)
  useEffect(() => {
    if (!activeRequest || success || activeRequest.status !== 'pending') {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      return;
    }

    const tick = () => {
      const left = secondsUntil(activeRequest.expires_at);
      setTimeLeft(left);
      if (left <= 0) {
        if (timerRef.current) {
          clearInterval(timerRef.current);
          timerRef.current = null;
        }
        handleExpire(activeRequest.id);
      }
    };

    tick();
    timerRef.current = setInterval(tick, 1000);

    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [activeRequest, success, handleExpire]);

  const triggerSuccess = useCallback(() => {
    setSuccess(true);
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (pollingRef.current) {
      clearInterval(pollingRef.current);
      pollingRef.current = null;
    }
  }, []);

  // 실시간 동기화 (Realtime 우선, 지연 시 Polling 폴백)
  useEffect(() => {
    if (!activeRequest || success || activeRequest.status !== 'pending') return;

    let isRealtimeSubscribed = false;
    let fallbackTimeout: ReturnType<typeof setTimeout> | null = null;

    const startPollingFallback = () => {
      if (pollingRef.current) return;
      pollingRef.current = setInterval(async () => {
        try {
          const deposit = await bffGet<any>(`/api/bff/deposit?id=${encodeURIComponent(activeRequest.id)}`);
          if (deposit?.status === 'completed') {
            triggerSuccess();
          }
        } catch (err) {
          console.error('Polling deposit status failed:', err);
        }
      }, 3000);
    };

    const channel = supabase
      .channel(`deposit_${activeRequest.id}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'deposit_requests',
          filter: `id=eq.${activeRequest.id}`,
        },
        (payload: any) => {
          if (payload.new?.status === 'completed') {
            triggerSuccess();
          }
        }
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          isRealtimeSubscribed = true;
          if (fallbackTimeout) {
            clearTimeout(fallbackTimeout);
            fallbackTimeout = null;
          }
          if (pollingRef.current) {
            clearInterval(pollingRef.current);
            pollingRef.current = null;
          }
        }
      });

    fallbackTimeout = setTimeout(() => {
      if (!isRealtimeSubscribed) {
        startPollingFallback();
      }
    }, 3000);

    return () => {
      supabase.removeChannel(channel);
      if (fallbackTimeout) clearTimeout(fallbackTimeout);
      if (pollingRef.current) {
        clearInterval(pollingRef.current);
        pollingRef.current = null;
      }
    };
  }, [activeRequest, success, triggerSuccess]);

  const handleCreateCharge = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setErrorMsg('');

    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token;

      const response = await fetch('/api/payments/charge', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: token ? `Bearer ${token}` : '',
        },
        body: JSON.stringify({
          amount: parseFloat(amount),
          method,
          fromWallet: method !== 'gcash' ? solanaWallet.trim() : null,
        }),
      });

      const resData = await response.json();
      if (!response.ok) {
        throw new Error(resData.error || 'Failed to create request');
      }

      const created: DepositRequest = {
        ...resData.data,
        exchange_rate: resData.exchangeRate ?? resData.exchange_rate ?? resData.rate ?? resData.data?.exchange_rate ?? null,
        receiver_gcash: resData.receiver_gcash ?? resData.data?.receiver_gcash ?? null,
        receiver_wallet: resData.receiver_wallet ?? resData.data?.receiver_wallet ?? null,
      };
      setActiveRequest(created);
      setTimeLeft(secondsUntil(created.expires_at));
      setSuccess(false);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error occurred');
    } finally {
      setLoading(false);
    }
  };

  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  const isSolanaActive = activeRequest && activeRequest.method !== 'gcash';
  const tokenSymbol = activeRequest?.method === 'solana_usdc' ? 'USDC' : 'USDT';
  const gcashReceiver = activeRequest?.receiver_gcash || DEFAULT_GCASH_RECEIVER;
  const solanaReceiver = activeRequest?.receiver_wallet || DEFAULT_SOLANA_RECEIVER;
  const appliedPhpRate = isSolanaActive && activeRequest
    ? (activeRequest.exchange_rate && Number(activeRequest.exchange_rate) > 0
        ? Number(activeRequest.exchange_rate)
        : activeRequest.unique_amount > 0
          ? Number(activeRequest.amount) / Number(activeRequest.unique_amount)
          : null)
    : null;

  return (
    <div className="p-4 max-w-md mx-auto space-y-6 pb-24">
      <header className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => {
            if (activeRequest) {
              setActiveRequest(null);
              setSuccess(false);
            } else {
              router.push('/settings');
            }
          }}
          className="w-11 h-11 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-100 flex items-center justify-center transition shrink-0"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div>
          <h1 className="text-xl font-black text-slate-900 dark:text-white">{L.title}</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">{L.subtitle}</p>
        </div>
      </header>

      {!activeRequest ? (
        <div className="space-y-6">
          <form
            onSubmit={handleCreateCharge}
            className="space-y-5 bg-white dark:bg-slate-900 p-5 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-sm"
          >
            {errorMsg && (
              <div className="p-3 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800 rounded-2xl flex items-center gap-2 text-xs font-semibold">
                <AlertCircle className="w-4 h-4 flex-shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="space-y-2">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-200">{L.methodSelect}</label>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => setMethod('gcash')}
                  className={`min-h-[68px] p-3 rounded-2xl border text-center font-bold text-xs flex flex-col items-center justify-center gap-1.5 transition ${
                    method === 'gcash'
                      ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                  }`}
                >
                  <Smartphone className="w-5 h-5" />
                  <span>GCash</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMethod('solana_usdt')}
                  className={`min-h-[68px] p-3 rounded-2xl border text-center font-bold text-xs flex flex-col items-center justify-center gap-1.5 transition ${
                    method === 'solana_usdt'
                      ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                  }`}
                >
                  <Coins className="w-5 h-5" />
                  <span>USDT</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMethod('solana_usdc')}
                  className={`min-h-[68px] p-3 rounded-2xl border text-center font-bold text-xs flex flex-col items-center justify-center gap-1.5 transition ${
                    method === 'solana_usdc'
                      ? 'border-cyan-600 bg-cyan-50 dark:bg-cyan-950/50 text-cyan-700 dark:text-cyan-300'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                  }`}
                >
                  <Coins className="w-5 h-5" />
                  <span>USDC</span>
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-200">{L.amountInput}</label>
                <span className="text-[11px] font-bold text-blue-600 dark:text-blue-400">{L.creditHint}</span>
              </div>
              <div className="relative">
                <span className="absolute left-4 top-1/2 -translate-y-1/2 font-black text-slate-400 text-lg">
                  ₱
                </span>
                <input
                  type="number"
                  min="1"
                  step="any"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="0.00"
                  required
                  className="w-full h-12 pl-10 pr-14 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl focus:border-blue-500 outline-none text-slate-900 dark:text-white font-black text-lg transition"
                />
                <span className="absolute right-4 top-1/2 -translate-y-1/2 text-xs font-black text-slate-400">
                  PHP
                </span>
              </div>
              {method !== 'gcash' && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium leading-relaxed">
                  {L.solanaHint}
                </p>
              )}
            </div>

            {method !== 'gcash' && (
              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-200">{L.solanaWalletInput}</label>
                <input
                  type="text"
                  value={solanaWallet}
                  onChange={(e) => setSolanaWallet(e.target.value)}
                  placeholder={L.solanaWalletPlaceholder}
                  required
                  className="w-full h-12 px-4 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl focus:border-blue-500 outline-none text-xs text-slate-900 dark:text-white font-mono transition"
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium leading-normal">
                  {L.solanaWalletHint}
                </p>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full h-12 bg-slate-900 dark:bg-blue-600 text-white rounded-2xl font-black text-sm flex items-center justify-center gap-2 hover:bg-slate-800 dark:hover:bg-blue-700 transition disabled:opacity-50 cursor-pointer"
            >
              <span>{loading ? L.processing : L.submitBtn}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          <div className="p-5 bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 rounded-[28px] space-y-3">
            <div className="flex items-center gap-2 text-slate-800 dark:text-slate-100 font-black text-xs uppercase tracking-wider">
              <Info className="w-4 h-4 text-blue-500" />
              <span>{L.guide_title}</span>
            </div>
            <div className="space-y-2.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300 font-medium">
              <p className="p-3 bg-white dark:bg-slate-800/80 border border-slate-100 dark:border-slate-700 rounded-xl">{L.guide_step1}</p>
              <p className="p-3 bg-white dark:bg-slate-800/80 border border-slate-100 dark:border-slate-700 rounded-xl">{L.guide_step2}</p>
              <p className="p-3 bg-white dark:bg-slate-800/80 border border-slate-100 dark:border-slate-700 rounded-xl">{L.guide_step3}</p>
              <p className="p-3 bg-white dark:bg-slate-800/80 border border-slate-100 dark:border-slate-700 rounded-xl">{L.guide_step4}</p>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Timer & Amount Banner */}
          <div
            className={`p-5 rounded-3xl border text-center transition ${
              success
                ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                : activeRequest.status === 'expired'
                  ? 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-800 text-red-900 dark:text-red-200'
                  : 'bg-slate-900 dark:bg-slate-950 border-slate-800 text-white shadow-lg'
            }`}
          >
            {success ? (
              <div className="space-y-1">
                <h3 className="font-black text-lg">{L.successTitle}</h3>
                <p className="text-xs opacity-90">{L.successDesc}</p>
              </div>
            ) : activeRequest.status === 'expired' ? (
              <div className="space-y-3">
                <div className="space-y-1">
                  <h3 className="font-black text-lg">{L.expired}</h3>
                  <p className="text-xs opacity-90">{L.expiredDesc}</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setActiveRequest(null);
                    setSuccess(false);
                  }}
                  className="w-full h-11 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-xs"
                >
                  {L.newRequest}
                </button>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center gap-2.5">
                <div className="flex items-center gap-2 text-xs font-bold bg-slate-800 px-3 py-1.5 rounded-full">
                  <Clock className="w-4 h-4" />
                  <span>{formatTime(timeLeft)}</span>
                </div>

                {isSolanaActive ? (
                  <div className="space-y-1.5 w-full">
                    <p className="text-[11px] text-slate-300 font-bold">
                      {L.requestedPhp}: ₱{Number(activeRequest.amount).toLocaleString()} ({Number(activeRequest.amount).toLocaleString()} Credit)
                    </p>
                    <p className="text-[11px] text-slate-400">{L.requiredToken}</p>
                    <div className="text-2xl font-black text-emerald-400">
                      {Number(activeRequest.unique_amount).toFixed(4)} {tokenSymbol}
                    </div>
                    {appliedPhpRate && (
                      <p className="text-[11px] text-slate-300 font-medium">
                        {L.appliedRate}: 1 {tokenSymbol} ≈ ₱{appliedPhpRate.toFixed(2)}
                      </p>
                    )}
                    <button
                      type="button"
                      onClick={() => handleCopyText(Number(activeRequest.unique_amount).toFixed(4))}
                      className="inline-flex min-h-[44px] items-center gap-1.5 px-4 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>{L.copyBtn}</span>
                    </button>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <div className="text-2xl font-black">
                      ₱{Number(activeRequest.unique_amount).toFixed(2)}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopyText(Number(activeRequest.unique_amount).toFixed(2))}
                      className="inline-flex min-h-[44px] items-center gap-1.5 px-4 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>{L.copyBtn}</span>
                    </button>
                  </div>
                )}

                <div className="text-[11px] opacity-85 leading-normal max-w-xs">
                  {isSolanaActive ? L.step2DescSolana : L.step2DescGcash}
                </div>
              </div>
            )}
          </div>

          {/* 3-Step Progress List */}
          <div className="bg-white dark:bg-slate-900 p-5 border border-slate-200 dark:border-slate-800 rounded-3xl space-y-4 shadow-sm">
            <div className="flex gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-500 flex-shrink-0 mt-0.5" />
              <div>
                <h4 className="text-xs font-bold text-slate-900 dark:text-white">{L.step1Title}</h4>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium mt-0.5">{L.step1Desc}</p>
              </div>
            </div>

            <div className="flex gap-3 border-t border-slate-100 dark:border-slate-800 pt-4">
              {success ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-500 flex-shrink-0 mt-0.5" />
              ) : activeRequest.status === 'expired' ? (
                <AlertCircle className="w-5 h-5 text-red-500 flex-shrink-0 mt-0.5" />
              ) : (
                <div className="w-5 h-5 rounded-full border-2 border-slate-300 dark:border-slate-600 border-t-blue-600 animate-spin flex-shrink-0 mt-0.5" />
              )}
              <div className="min-w-0 flex-1 space-y-1.5">
                <h4 className="text-xs font-bold text-slate-900 dark:text-white">{L.step2Title}</h4>
                <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                  <span className="text-[11px] font-mono text-slate-800 dark:text-slate-100 break-all">
                    {isSolanaActive ? solanaReceiver : gcashReceiver}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopyText(isSolanaActive ? solanaReceiver : gcashReceiver)}
                    className="min-h-[44px] px-3 rounded-lg text-xs font-bold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 shrink-0"
                  >
                    {L.copyBtn}
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                  {isSolanaActive
                    ? `${Number(activeRequest.unique_amount).toFixed(4)} ${tokenSymbol} • ${L.awaitingTransfer}`
                    : `₱${Number(activeRequest.unique_amount).toFixed(2)} • ${L.awaitingTransfer}`}
                </p>
              </div>
            </div>

            <div className="flex gap-3 border-t border-slate-100 dark:border-slate-800 pt-4">
              {success ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-500 flex-shrink-0 mt-0.5" />
              ) : (
                <div className="w-5 h-5 rounded-full border-2 border-slate-300 dark:border-slate-600 flex-shrink-0 mt-0.5" />
              )}
              <div>
                <h4 className="text-xs font-bold text-slate-900 dark:text-white">{L.step3Title}</h4>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium mt-0.5">{L.step3Desc}</p>
              </div>
            </div>
          </div>

          {/* Proof Upload (GCash) or Solana Network Warning */}
          {!success && activeRequest.status !== 'expired' && (
            !isSolanaActive ? (
              <div className="bg-white dark:bg-slate-900 p-5 border border-slate-200 dark:border-slate-800 rounded-3xl space-y-4 shadow-sm">
                <div className="flex items-center gap-2 text-slate-900 dark:text-white font-bold text-xs">
                  <Camera className="w-4 h-4 text-blue-500" />
                  <span>{L.upload_proof_title}</span>
                </div>

                <p className="text-[11px] text-slate-600 dark:text-slate-300 font-medium leading-relaxed bg-blue-50 dark:bg-blue-950/40 p-3 rounded-2xl border border-blue-100 dark:border-blue-900/60">
                  {L.gcash_screenshot_desc}
                </p>

                <div className="space-y-3 pt-1">
                  {activeRequest.proof_image_url ? (
                    <div className="space-y-2">
                      <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 text-xs font-bold text-center">
                        {L.pending_admin_badge}
                      </div>
                      {signedProofUrl && (
                        <div className="relative aspect-video rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950">
                          <img
                            src={signedProofUrl}
                            alt="GCash Proof"
                            className="w-full h-full object-contain"
                          />
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => setIsProofModalOpen(true)}
                        className="flex items-center justify-center gap-1.5 w-full h-11 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 rounded-2xl font-bold text-xs transition border border-slate-200 dark:border-slate-700 cursor-pointer"
                      >
                        <Camera className="w-4 h-4" />
                        <span>{L.view_proof}</span>
                      </button>
                    </div>
                  ) : proofPreview ? (
                    <div className="space-y-3 p-3 rounded-2xl border border-blue-500/20 bg-blue-500/5">
                      <p className="text-[11px] font-bold text-blue-600 dark:text-blue-400 text-center">
                        {L.upload_proof_preview_title}
                      </p>
                      <div className="relative aspect-video rounded-xl overflow-hidden border border-blue-500/20 bg-slate-100 dark:bg-slate-950">
                        <img
                          src={proofPreview}
                          alt="Proof Preview"
                          className="w-full h-full object-contain"
                        />
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setProofFile(null);
                            setProofPreview(null);
                          }}
                          className="flex-1 h-11 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold rounded-2xl transition"
                          disabled={uploadingProof}
                        >
                          {L.cancel_select}
                        </button>
                        <button
                          type="button"
                          onClick={handleActualUpload}
                          className="flex-1 h-11 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-2xl flex items-center justify-center gap-1.5 transition disabled:opacity-50"
                          disabled={uploadingProof}
                        >
                          {uploadingProof ? (
                            <>
                              <Clock className="w-3.5 h-3.5 animate-spin" />
                              <span>{L.uploading_proof}</span>
                            </>
                          ) : (
                            <>
                              <Plus className="w-3.5 h-3.5" />
                              <span>{L.upload_submit_btn}</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <label className="flex flex-col items-center justify-center gap-2 w-full h-28 border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-500 hover:bg-blue-500/5 rounded-2xl cursor-pointer transition bg-slate-50 dark:bg-slate-800/50">
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="hidden"
                        onChange={handleFileChange}
                      />
                      <Plus className="w-6 h-6 text-slate-400" />
                      <span className="text-xs text-slate-600 dark:text-slate-300 font-bold">{L.select_image_btn}</span>
                    </label>
                  )}
                </div>
              </div>
            ) : (
              <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 p-5 rounded-3xl space-y-2">
                <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200 font-bold text-xs">
                  <AlertCircle className="w-4 h-4 flex-shrink-0" />
                  <span>{L.solana_warn_title}</span>
                </div>
                <p className="text-[11px] text-amber-800 dark:text-amber-300 font-medium leading-relaxed">
                  {L.solana_warn_desc}
                </p>
              </div>
            )
          )}

          {/* Guide Card */}
          <div className="bg-slate-50 dark:bg-slate-900/70 p-5 rounded-3xl border border-slate-200 dark:border-slate-800 space-y-2">
            <div className="flex items-center gap-2 text-slate-800 dark:text-slate-100 font-bold text-xs">
              <Info className="w-4 h-4 flex-shrink-0" />
              <span>{L.infoTitle}</span>
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-300 font-medium leading-relaxed">{L.infoContent}</p>
          </div>

          {success && (
            <button
              type="button"
              onClick={() => {
                setActiveRequest(null);
                setSuccess(false);
                router.push('/settings');
              }}
              className="w-full h-12 bg-slate-900 dark:bg-blue-600 text-white rounded-2xl font-black text-sm text-center hover:bg-slate-800 dark:hover:bg-blue-700 transition"
            >
              {L.goBack}
            </button>
          )}
        </div>
      )}

      {/* Receipt Preview Modal */}
      {isProofModalOpen && signedProofUrl && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
          <div
            onClick={() => setIsProofModalOpen(false)}
            className="absolute inset-0 bg-slate-900/80 backdrop-blur-sm"
          />
          <div className="relative w-full max-w-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-[32px] shadow-2xl p-6 flex flex-col gap-4">
            <div className="flex justify-between items-center">
              <h3 className="text-sm font-black text-slate-900 dark:text-white">{L.submitted_receipt_modal}</h3>
              <button
                type="button"
                onClick={() => setIsProofModalOpen(false)}
                aria-label={L.close}
                className="w-11 h-11 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="relative aspect-[3/4] w-full rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 flex items-center justify-center">
              <img
                src={signedProofUrl}
                alt="Submitted Receipt"
                className="w-full h-full object-contain"
              />
            </div>
            <button
              type="button"
              onClick={() => setIsProofModalOpen(false)}
              className="w-full h-12 bg-slate-900 dark:bg-slate-100 hover:bg-slate-800 dark:hover:bg-slate-200 text-white dark:text-slate-900 rounded-2xl font-bold text-xs transition cursor-pointer"
            >
              {L.close}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
