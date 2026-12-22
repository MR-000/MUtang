"use client";

import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { bffPatch } from '@/lib/bff-client';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { toast } from 'sonner';
import {
  ChevronLeft,
  Camera,
  ShieldCheck,
  AlertTriangle,
  Loader2,
  Smartphone,
  Info,
  ArrowRight,
  RefreshCcw,
  Share,
  MoreVertical,
  UserCheck,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  compressImage,
  verifyIDDocument,
  checkImageQuality,
  analyzeWithOCR,
  compareFaces,
  type ImageQualityErrorCode,
} from '@/lib/kyc';
import dynamic from 'next/dynamic';

const QRCodeSVG = dynamic(
  () => import('qrcode.react').then((m) => m.QRCodeSVG),
  { ssr: false }
);
const MLIDCamera = dynamic(
  () => import('@/components/ui/MLIDCamera'),
  { ssr: false }
);

type Lang = 'en' | 'tl' | 'ko' | 'zh' | 'ja';

const PRIMARY_IDS = [
  'Passport',
  "Driver's License",
  'UMID',
  'SSS ID',
  'PhilID',
  'National ID',
  'iDOLE Card',
  'School ID',
];

const SECONDARY_IDS = [
  'TIN ID',
  'Postal ID',
  'Police Clearance',
  'Barangay Clearance',
  'GSIS',
];

const KYC_COPY: Record<Lang, {
  fileTooLarge: string;
  unsupportedFormat: string;
  glareError: string;
  blurError: string;
  darkError: string;
  ocrAnalyzing: string;
  ocrUnreadable: string;
  ocrSuspicionWarn: string;
  ocrExpiredId: string;
  ocrExtractedSaved: string;
  ocrSaveWarn: string;
  stepUploaded: string;
  uploadFailed: string;
  allStepsRequired: string;
  expiryRequired: string;
  expiryExpired: string;
  faceComparing: string;
  faceRetryRequired: string;
  faceManualReview: string;
  faceAutoPass: string;
  faceCompareError: string;
  submitSuccess: string;
  submitFailed: string;
  backToSettings: string;
  expiryLabel: string;
  expiryHint: string;
  detectedIdNumber: string;
  suspicionTitle: string;
  step1Front: string;
  step1Back: string;
  step2Front: string;
  step2Back: string;
  step5Selfie: string;
  selfieHint: string;
  idHint: string;
  aiChecking: string;
  tapSelfieCamera: string;
  tapIdCamera: string;
  selfiePrivacyNote: string;
  idQualityGuide: string;
  reviewTitle: string;
  stepPhotoLabel: string;
  selfiePhotoLabel: string;
  retakeSelfie: string;
  submitBtn: string;
  startOverBtn: string;
  pcBlockTitle: string;
  pcBlockDesc: string;
  qrScanGuide: string;
  pwaInstallTitle: string;
  iosPwaGuide: string;
  androidPwaGuide: string;
  identityVerification: string;
  idUploadRule: string;
  primaryIdLabel: string;
  secondaryIdLabel: string;
  selectPrimaryId: string;
  selectSecondaryId: string;
  startVerification: string;
  kycVerificationTitle: string;
  stepWord: string;
  dashboardWord: string;
  backAria: string;
}> = {
  en: {
    fileTooLarge: 'Image file is too large. Please capture an image under 10MB.',
    unsupportedFormat: 'Unsupported image format.',
    glareError: 'Strong glare detected. Please avoid direct light and retake the photo.',
    blurError: 'Photo is blurry or out of focus. Hold your phone steady and retake.',
    darkError: 'Photo is too dark. Move to a brighter area and retake.',
    ocrAnalyzing: 'Reading ID details with AI OCR...',
    ocrUnreadable: 'Unable to read ID clearly. Please avoid glare/blur and retake the photo.',
    ocrSuspicionWarn: 'Document warning detected',
    ocrExpiredId: 'This ID appears to be expired. Please use a valid unexpired ID.',
    ocrExtractedSaved: 'ID details extracted and saved.',
    ocrSaveWarn: 'Could not save extracted ID details automatically.',
    stepUploaded: 'Step verified and uploaded securely.',
    uploadFailed: 'Image upload failed. Please retake the photo.',
    allStepsRequired: 'Please complete all 5 photo steps before submitting.',
    expiryRequired: 'Please enter or verify the ID expiry date.',
    expiryExpired: 'The selected ID expiry date has already passed. Please use a valid ID.',
    faceComparing: 'Comparing ID photo and selfie...',
    faceRetryRequired: 'Face match confidence is too low. Please retake your selfie clearly facing the camera.',
    faceManualReview: 'Your face verification requires manual admin review. Submitting as pending.',
    faceAutoPass: 'Face check looks good! Final approval will be completed by an administrator.',
    faceCompareError: 'Face comparison failed. Please check your connection and try again.',
    submitSuccess: 'Verification documents submitted! Pending administrator approval.',
    submitFailed: 'Failed to submit verification documents.',
    backToSettings: 'Back to Settings',
    expiryLabel: 'ID Expiry Date',
    expiryHint: 'Enter manually or let AI OCR auto-fill it from your ID front photo.',
    detectedIdNumber: 'Detected ID Number',
    suspicionTitle: 'Document Check Warnings',
    step1Front: 'Primary ID (Front)',
    step1Back: 'Primary ID (Back)',
    step2Front: 'Secondary ID (Front)',
    step2Back: 'Secondary ID (Back)',
    step5Selfie: 'Live Selfie',
    selfieHint: 'Front camera will open. Center your face inside the oval guide.',
    idHint: 'Align the ID flat inside the frame without glare or blur.',
    aiChecking: 'Analyzing image quality & uploading...',
    tapSelfieCamera: 'Tap to open selfie camera',
    tapIdCamera: 'Tap to open ID camera',
    selfiePrivacyNote: 'Your selfie is encrypted and used strictly for identity verification.',
    idQualityGuide: 'AI checks glare and blur immediately after capture. Take the photo on a flat, well-lit surface.',
    reviewTitle: 'Review & Submit Documents',
    stepPhotoLabel: 'Step',
    selfiePhotoLabel: 'Selfie',
    retakeSelfie: 'Retake Selfie',
    submitBtn: 'Submit All Documents',
    startOverBtn: 'Start Over',
    pcBlockTitle: 'Use a Mobile Device',
    pcBlockDesc: 'Identity verification requires your phone camera. Scan this QR code with your mobile phone to continue.',
    qrScanGuide: 'Scan QR Code to Open on Mobile',
    pwaInstallTitle: 'Add to Home Screen',
    iosPwaGuide: 'Tap Share and select "Add to Home Screen".',
    androidPwaGuide: 'Tap the menu icon and select "Add to Home Screen".',
    identityVerification: 'Identity Verification',
    idUploadRule: 'Prepare 2 valid IDs (front & back) and a live selfie.',
    primaryIdLabel: 'Primary ID Type',
    secondaryIdLabel: 'Secondary ID Type',
    selectPrimaryId: 'Select Primary ID',
    selectSecondaryId: 'Select Secondary ID',
    startVerification: 'Start Verification',
    kycVerificationTitle: 'KYC Verification',
    stepWord: 'Step',
    dashboardWord: 'Dashboard',
    backAria: 'Go back',
  },
  tl: {
    fileTooLarge: 'Masyadong malaki ang file. Mangyaring kumuha ng larawang wala pang 10MB.',
    unsupportedFormat: 'Hindi sinusuportahang format ng larawan.',
    glareError: 'May malakas na silaw. Iwasan ang direktang ilaw at kunan muli.',
    blurError: 'Malabo ang larawan. Hawakan nang matatag ang telepono at kunan muli.',
    darkError: 'Masyadong madilim ang larawan. Lumipat sa maliwanag na lugar at kunan muli.',
    ocrAnalyzing: 'Binabasa ang detalye ng ID gamit ang AI OCR...',
    ocrUnreadable: 'Hindi mabasa nang malinaw ang ID. Iwasan ang silaw o labo at kunan muli.',
    ocrSuspicionWarn: 'May babala sa dokumento',
    ocrExpiredId: 'Mukhang expired na ang ID na ito. Gumamit ng valid na ID.',
    ocrExtractedSaved: 'Nakuha at nai-save ang detalye ng ID.',
    ocrSaveWarn: 'Hindi awtomatikong nai-save ang detalye ng ID.',
    stepUploaded: 'Na-verify at na-upload ang hakbang na ito.',
    uploadFailed: 'Nabigo ang pag-upload. Pakikunan muli ang larawan.',
    allStepsRequired: 'Kumpletuhin ang lahat ng 5 hakbang bago magsumite.',
    expiryRequired: 'Ilagay o kumpirmahin ang petsa ng pag-expire ng ID.',
    expiryExpired: 'Expired na ang napiling petsa ng ID. Gumamit ng valid na ID.',
    faceComparing: 'Ikinukumpara ang larawan sa ID at selfie...',
    faceRetryRequired: 'Mababa ang tugma ng mukha. Pakikunan muli ang selfie na malinaw at nakaharap.',
    faceManualReview: 'Kailangan ng manual na pagsusuri ng admin ang iyong mukha. Isusumite bilang pending.',
    faceAutoPass: 'Maganda ang resulta ng face check! Ang huling pag-apruba ay gagawin ng administrator.',
    faceCompareError: 'Nabigo ang pagkumpara ng mukha. Pakitingnan ang koneksyon at subukan muli.',
    submitSuccess: 'Matagumpay na naisumite! Naghihintay ng pag-apruba ng administrador.',
    submitFailed: 'Nabigo ang pagsusumite ng mga dokumento.',
    backToSettings: 'Bumalik sa Settings',
    expiryLabel: 'Petsa ng Pag-expire ng ID',
    expiryHint: 'Ilagay nang manu-mano o hayaang punan ng AI OCR mula sa harap ng ID.',
    detectedIdNumber: 'Nakuhang Numero ng ID',
    suspicionTitle: 'Mga Babala sa Pagsusuri',
    step1Front: 'Pangunahing ID (Harap)',
    step1Back: 'Pangunahing ID (Likod)',
    step2Front: 'Pangalawang ID (Harap)',
    step2Back: 'Pangalawang ID (Likod)',
    step5Selfie: 'Live na Selfie',
    selfieHint: 'Bubukas ang front camera. Igitna ang mukha sa gabay na bilog.',
    idHint: 'Ihanay nang patag ang ID sa loob ng frame nang walang silaw.',
    aiChecking: 'Sinusuri ang kalidad at ina-upload...',
    tapSelfieCamera: 'Pindutin upang buksan ang selfie camera',
    tapIdCamera: 'Pindutin upang buksan ang ID camera',
    selfiePrivacyNote: 'Naka-encrypt ang iyong selfie at ginagamit lamang para sa verification.',
    idQualityGuide: 'Agad na sinusuri ng AI ang silaw at labo. Kunan sa patag at maliwanag na lugar.',
    reviewTitle: 'Suriin at Isumite',
    stepPhotoLabel: 'Hakbang',
    selfiePhotoLabel: 'Selfie',
    retakeSelfie: 'Kunan Muli ang Selfie',
    submitBtn: 'Isumite Lahat ng Dokumento',
    startOverBtn: 'Magsimula Muli',
    pcBlockTitle: 'Gumamit ng Mobile Device',
    pcBlockDesc: 'Kailangan ang camera ng telepono para sa verification. I-scan ang QR code upang magpatuloy.',
    qrScanGuide: 'I-scan ang QR Code sa Mobile',
    pwaInstallTitle: 'Idagdag sa Home Screen',
    iosPwaGuide: 'Pindutin ang Share at piliin ang "Add to Home Screen".',
    androidPwaGuide: 'Pindutin ang menu icon at piliin ang "Add to Home Screen".',
    identityVerification: 'Pagpapatunay ng Pagkakakilanlan',
    idUploadRule: 'Maghanda ng 2 valid ID (harap at likod) at live na selfie.',
    primaryIdLabel: 'Uri ng Pangunahing ID',
    secondaryIdLabel: 'Uri ng Pangalawang ID',
    selectPrimaryId: 'Pumili ng Pangunahing ID',
    selectSecondaryId: 'Pumili ng Pangalawang ID',
    startVerification: 'Simulan ang Verification',
    kycVerificationTitle: 'KYC Verification',
    stepWord: 'Hakbang',
    dashboardWord: 'Dashboard',
    backAria: 'Bumalik',
  },
  ko: {
    fileTooLarge: '파일 크기가 너무 큽니다. 10MB 이하로 촬영해 주세요.',
    unsupportedFormat: '지원하지 않는 이미지 형식입니다.',
    glareError: '신분증 표면에 강한 빛반사가 감지되었습니다. 조명을 피해 다시 촬영해 주세요.',
    blurError: '사진이 흔들렸거나 초점이 흐릿합니다. 휴대폰을 고정하고 다시 촬영해 주세요.',
    darkError: '촬영된 화면이 너무 어둡습니다. 밝은 곳에서 다시 촬영해 주세요.',
    ocrAnalyzing: 'AI OCR로 신분증 정보를 판독 중입니다...',
    ocrUnreadable: '신분증 정보를 정확히 읽을 수 없습니다. 빛반사와 흔들림을 피해 다시 촬영해 주세요.',
    ocrSuspicionWarn: '신분증 주의 사항 감지',
    ocrExpiredId: '만료된 신분증으로 확인됩니다. 유효기간이 남은 신분증으로 촬영해 주세요.',
    ocrExtractedSaved: '신분증 정보가 추출되어 저장되었습니다.',
    ocrSaveWarn: '추출된 신분증 정보 자동 저장에 실패했습니다.',
    stepUploaded: '단계 검수 및 실시간 업로드가 완료되었습니다.',
    uploadFailed: '이미지 업로드에 실패했습니다. 다시 촬영해 주세요.',
    allStepsRequired: '모든 5단계 촬영을 완료해야 인증 제출이 가능합니다.',
    expiryRequired: '신분증 유효기간 만료일을 입력하거나 확인해 주세요.',
    expiryExpired: '선택하신 신분증 유효기간이 이미 만료되었습니다. 유효한 신분증으로 촬영해 주세요.',
    faceComparing: '신분증 사진과 셀피를 대조 중입니다...',
    faceRetryRequired: '얼굴 일치 신뢰도가 낮습니다. 밝은 곳에서 정면을 보고 셀피를 다시 촬영해 주세요.',
    faceManualReview: '얼굴 대조 결과 관리자 수동 검토가 필요합니다. 승인 대기로 제출됩니다.',
    faceAutoPass: '얼굴 대조 기준을 통과했습니다! 최종 승인은 관리자가 진행합니다.',
    faceCompareError: '얼굴 대조 중 오류가 발생했습니다. 네트워크를 확인하고 다시 시도해 주세요.',
    submitSuccess: '신분증 및 셀피 인증 서류가 제출되었습니다. 관리자 승인을 기다려 주세요.',
    submitFailed: '인증 서류 제출에 실패했습니다.',
    backToSettings: '설정 화면으로 돌아가기',
    expiryLabel: '신분증 유효기간 만료일',
    expiryHint: '직접 입력하거나 신분증 앞면 촬영 시 AI OCR이 자동으로 채워줍니다.',
    detectedIdNumber: '인식된 신분증 번호',
    suspicionTitle: '신분증 검수 경고',
    step1Front: '1차 주요 신분증 앞면',
    step1Back: '1차 주요 신분증 뒷면',
    step2Front: '2차 증빙 신분증 앞면',
    step2Back: '2차 증빙 신분증 뒷면',
    step5Selfie: '5단계 본인 실물 셀피',
    selfieHint: '전면 카메라가 켜집니다. 얼굴 가이드선에 맞춰 정면을 바라봐 주세요.',
    idHint: '빛반사 없이 신분증이 가이드 영역에 가득 차도록 수평을 맞춰 주세요.',
    aiChecking: 'AI 화질 분석 및 업로드 중...',
    tapSelfieCamera: '여기를 눌러 셀피 카메라 켜기',
    tapIdCamera: '여기를 눌러 신분증 카메라 켜기',
    selfiePrivacyNote: '셀피 이미지는 본인 확인 목적 외에는 사용되지 않으며 암호화 저장됩니다.',
    idQualityGuide: '촬영 즉시 빛반사와 흐릿함을 분석합니다. 평평하고 밝은 곳에서 촬영하세요.',
    reviewTitle: '인증 자료 최종 검토 및 제출',
    stepPhotoLabel: '단계 사진',
    selfiePhotoLabel: '5단계 셀피',
    retakeSelfie: '셀피 다시 촬영하기',
    submitBtn: '모든 서류 제출 및 완료',
    startOverBtn: '처음부터 다시하기',
    pcBlockTitle: '모바일 기기에서 진행해 주세요',
    pcBlockDesc: '신원 인증은 휴대폰 카메라가 필요합니다. 아래 QR 코드를 스캔해 모바일에서 계속하세요.',
    qrScanGuide: 'QR 코드를 스캔해 모바일로 열기',
    pwaInstallTitle: '홈 화면에 추가하기',
    iosPwaGuide: '공유 버튼을 누른 뒤 "홈 화면에 추가"를 선택하세요.',
    androidPwaGuide: '메뉴 아이콘을 누른 뒤 "홈 화면에 추가"를 선택하세요.',
    identityVerification: '신원 인증',
    idUploadRule: '유효한 신분증 2종(앞면·뒷면)과 본인 실물 셀피를 준비해 주세요.',
    primaryIdLabel: '1차 주요 신분증 종류',
    secondaryIdLabel: '2차 증빙 신분증 종류',
    selectPrimaryId: '1차 신분증을 선택하세요',
    selectSecondaryId: '2차 신분증을 선택하세요',
    startVerification: '인증 촬영 시작하기',
    kycVerificationTitle: '신원 인증(KYC)',
    stepWord: '단계',
    dashboardWord: '대시보드',
    backAria: '뒤로 가기',
  },
  zh: {
    fileTooLarge: '图片文件过大，请拍摄小于 10MB 的照片。',
    unsupportedFormat: '不支持的图片格式。',
    glareError: '检测到强烈反光，请避开直射光源后重新拍摄。',
    blurError: '照片模糊或失焦，请握稳手机后重新拍摄。',
    darkError: '照片过暗，请在光线充足处重新拍摄。',
    ocrAnalyzing: '正在使用 AI OCR 识别证件信息...',
    ocrUnreadable: '无法清晰识别证件信息，请避开反光或模糊后重拍。',
    ocrSuspicionWarn: '检测到证件异常提示',
    ocrExpiredId: '该证件已过期，请使用有效证件重新拍摄。',
    ocrExtractedSaved: '已提取并保存证件信息。',
    ocrSaveWarn: '自动保存证件信息失败。',
    stepUploaded: '步骤校验并上传完成。',
    uploadFailed: '图片上传失败，请重新拍摄。',
    allStepsRequired: '请完成全部 5 个拍摄步骤后再提交。',
    expiryRequired: '请输入或确认证件有效期。',
    expiryExpired: '所选证件有效期已过，请使用有效证件。',
    faceComparing: '正在比对证件照片与自拍...',
    faceRetryRequired: '人脸匹配度过低，请正视镜头重新拍摄清晰自拍。',
    faceManualReview: '人脸比对需要管理员人工审核，将以待审核状态提交。',
    faceAutoPass: '人脸比对通过！最终审核将由管理员完成。',
    faceCompareError: '人脸比对失败，请检查网络后重试。',
    submitSuccess: '认证资料已提交，等待管理员审核。',
    submitFailed: '提交认证资料失败。',
    backToSettings: '返回设置',
    expiryLabel: '证件有效期',
    expiryHint: '可手动输入，或在拍摄证件正面时由 AI OCR 自动填充。',
    detectedIdNumber: '识别到的证件号',
    suspicionTitle: '证件检查提示',
    step1Front: '主证件（正面）',
    step1Back: '主证件（背面）',
    step2Front: '辅助证件（正面）',
    step2Back: '辅助证件（背面）',
    step5Selfie: '实时自拍',
    selfieHint: '将打开前置摄像头，请将面部置于椭圆框中央。',
    idHint: '请将证件平放并对齐边框，避免反光。',
    aiChecking: '正在检测画质并上传...',
    tapSelfieCamera: '点击打开自拍相机',
    tapIdCamera: '点击打开证件相机',
    selfiePrivacyNote: '您的自拍仅用于身份核验并加密保存。',
    idQualityGuide: '拍摄后会立即检测反光与模糊，请在平坦明亮处拍摄。',
    reviewTitle: '核对并提交资料',
    stepPhotoLabel: '步骤',
    selfiePhotoLabel: '自拍',
    retakeSelfie: '重拍自拍',
    submitBtn: '提交全部资料',
    startOverBtn: '重新开始',
    pcBlockTitle: '请使用移动设备',
    pcBlockDesc: '身份认证需要使用手机摄像头，请扫描二维码在手机上继续。',
    qrScanGuide: '扫码在手机上打开',
    pwaInstallTitle: '添加到主屏幕',
    iosPwaGuide: '点击分享按钮并选择“添加到主屏幕”。',
    androidPwaGuide: '点击菜单图标并选择“添加到主屏幕”。',
    identityVerification: '身份认证',
    idUploadRule: '请准备 2 种有效证件（正反面）及实时自拍。',
    primaryIdLabel: '主证件类型',
    secondaryIdLabel: '辅助证件类型',
    selectPrimaryId: '请选择主证件',
    selectSecondaryId: '请选择辅助证件',
    startVerification: '开始认证',
    kycVerificationTitle: 'KYC 认证',
    stepWord: '步骤',
    dashboardWord: '仪表盘',
    backAria: '返回',
  },
  ja: {
    fileTooLarge: 'ファイルサイズが大きすぎます。10MB以下で撮影してください。',
    unsupportedFormat: 'サポートされていない画像形式です。',
    glareError: '強い反射が検出されました。直射光を避けて再撮影してください。',
    blurError: '写真がぶれているかピントが合っていません。固定して再撮影してください。',
    darkError: '画面が暗すぎます。明るい場所で再撮影してください。',
    ocrAnalyzing: 'AI OCRで書類情報を読み取り中です...',
    ocrUnreadable: '書類を正確に読み取れませんでした。反射やブレを避けて再撮影してください。',
    ocrSuspicionWarn: '書類に関する警告が検出されました',
    ocrExpiredId: '有効期限切れの書類です。有効な書類で撮影してください。',
    ocrExtractedSaved: '書類情報を抽出して保存しました。',
    ocrSaveWarn: '書類情報の自動保存に失敗しました。',
    stepUploaded: '確認およびアップロードが完了しました。',
    uploadFailed: 'アップロードに失敗しました。再撮影してください。',
    allStepsRequired: '提出するには5ステップすべての撮影が必要です。',
    expiryRequired: '有効期限を入力または確認してください。',
    expiryExpired: '入力された有効期限はすでに切れています。有効な書類をご利用ください。',
    faceComparing: '本人確認書類とセルフィーを照合中です...',
    faceRetryRequired: '顔の一致度が低いため、正面を向いて明るくセルフィーを再撮影してください。',
    faceManualReview: '顔照合は管理者の手動確認が必要です。審査待ちとして提出します。',
    faceAutoPass: '顔照合基準を満たしました！最終承認は管理者が行います。',
    faceCompareError: '顔照合に失敗しました。通信環境を確認し再度お試しください。',
    submitSuccess: '本人確認書類を提出しました。管理者の承認をお待ちください。',
    submitFailed: '書類の提出に失敗しました。',
    backToSettings: '設定へ戻る',
    expiryLabel: '本人確認書類の有効期限',
    expiryHint: '手入力するか、書類表面の撮影時にAI OCRが自動入力します。',
    detectedIdNumber: '読み取った書類番号',
    suspicionTitle: '書類チェック警告',
    step1Front: '主要書類（表面）',
    step1Back: '主要書類（裏面）',
    step2Front: '補助書類（表面）',
    step2Back: '補助書類（裏面）',
    step5Selfie: '本人セルフィー',
    selfieHint: '前面カメラが起動します。ガイド枠の中央に顔を合わせてください。',
    idHint: '反射を避け、枠内に書類を水平に合わせてください。',
    aiChecking: '画質分析とアップロード中...',
    tapSelfieCamera: 'タップしてセルフィーカメラを起動',
    tapIdCamera: 'タップして書類カメラを起動',
    selfiePrivacyNote: 'セルフィーは本人確認のみに使用され、暗号化して保存されます。',
    idQualityGuide: '撮影直後に反射とブレを判定します。平らで明るい場所で撮影してください。',
    reviewTitle: '提出内容の確認',
    stepPhotoLabel: 'ステップ',
    selfiePhotoLabel: 'セルフィー',
    retakeSelfie: 'セルフィーを撮り直す',
    submitBtn: 'すべての書類を提出',
    startOverBtn: '最初からやり直す',
    pcBlockTitle: 'モバイル端末でご利用ください',
    pcBlockDesc: '本人確認にはスマホのカメラが必要です。QRコードをスキャンしてください。',
    qrScanGuide: 'QRコードをスキャンして開く',
    pwaInstallTitle: 'ホーム画面に追加',
    iosPwaGuide: '共有ボタンから「ホーム画面に追加」を選択してください。',
    androidPwaGuide: 'メニューから「ホーム画面に追加」を選択してください。',
    identityVerification: '本人確認',
    idUploadRule: '有効な書類2点（表裏）と本人セルフィーをご用意ください。',
    primaryIdLabel: '主要書類の種類',
    secondaryIdLabel: '補助書類の種類',
    selectPrimaryId: '主要書類を選択',
    selectSecondaryId: '補助書類を選択',
    startVerification: '本人確認を開始',
    kycVerificationTitle: 'KYC 本人確認',
    stepWord: 'ステップ',
    dashboardWord: 'ダッシュボード',
    backAria: '戻る',
  },
};

function isValidIsoDate(val: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) return false;
  const d = new Date(`${val}T00:00:00`);
  return !Number.isNaN(d.getTime());
}

function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function isExpiredDate(isoDate: string): boolean {
  const entered = new Date(`${isoDate}T00:00:00`);
  const today = new Date(`${getTodayIsoDate()}T00:00:00`);
  return entered <= today;
}

export default function VerificationPage() {
  const { user, language, t, refreshProfile } = useAuth();
  const router = useRouter();
  const copy = KYC_COPY[(language as Lang) in KYC_COPY ? (language as Lang) : 'en'];

  const [loading, setLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [isMobile, setIsMobile] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);
  const [currentUrl, setCurrentUrl] = useState('');
  const [step, setStep] = useState(0); // 0: Guide, 1: ID1-Front, 2: ID1-Back, 3: ID2-Front, 4: ID2-Back, 5: Selfie, 6: Review

  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [cameraMode, setCameraMode] = useState<'id' | 'selfie'>('id');

  const [verificationData, setVerificationData] = useState({
    id1Type: '',
    id2Type: '',
    expiryDate: '',
    idNumber: '',
    suspicionFlags: [] as string[],
    photos: [] as { path: string; preview: string; blob: Blob }[],
  });
  const [faceRetryPrompt, setFaceRetryPrompt] = useState<string | null>(null);

  // Blob URL 메모리 누수 방지를 위한 최신 목록 추적 ref
  const previewUrlsRef = useRef<string[]>([]);

  useEffect(() => {
    const ua = navigator.userAgent;
    const mobile = /Android|iPhone|iPad|iPod/i.test(ua);
    setIsMobile(mobile);
    setCurrentUrl(window.location.href);

    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsStandalone(standalone);
  }, []);

  useEffect(() => {
    previewUrlsRef.current = verificationData.photos.map((p) => p.preview);
  }, [verificationData.photos]);

  useEffect(() => {
    // 페이지 언마운트 시 남아 있는 모든 Blob URL 해제
    return () => {
      previewUrlsRef.current.forEach((url) => {
        if (url.startsWith('blob:')) URL.revokeObjectURL(url);
      });
    };
  }, []);

  const revokeUrlSafe = (url?: string) => {
    if (url && url.startsWith('blob:')) {
      URL.revokeObjectURL(url);
    }
  };

  const resetAllPhotos = () => {
    verificationData.photos.forEach((p) => revokeUrlSafe(p.preview));
    setVerificationData((d) => ({
      ...d,
      photos: [],
      suspicionFlags: [],
    }));
    setFaceRetryPrompt(null);
  };

  const translateOrFallback = (key: string, fallback: string) => {
    const val = t(key);
    return !val || val === key ? fallback : val;
  };

  const getQualityErrorMessage = (code?: ImageQualityErrorCode, fallback?: string): string => {
    if (code === 'GLARE') return copy.glareError;
    if (code === 'BLUR') return copy.blurError;
    if (code === 'DARK') return copy.darkError;
    return fallback || copy.ocrUnreadable;
  };

  const processCapturedPhoto = async (file: File) => {
    const maxSize = 10 * 1024 * 1024;
    if (file.size > maxSize) {
      toast.error(copy.fileTooLarge);
      return;
    }

    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowedTypes.includes(file.type)) {
      toast.error(copy.unsupportedFormat);
      return;
    }

    setLoading(true);
    setStatusMessage(copy.aiChecking);
    setFaceRetryPrompt(null);

    try {
      // 1. 이미지 압축
      const compressedBlob = await compressImage(file);

      // 2. 로컬 화질 분석 (빛반사, 흐릿함, 어두움)
      const qualityCheck = await checkImageQuality(compressedBlob);
      if (!qualityCheck.success) {
        toast.error(getQualityErrorMessage(qualityCheck.code, qualityCheck.message), { duration: 6000 });
        return;
      }

      // 3. 신분증 앞면(1단계, 3단계) 촬영 직후 AI OCR 호출
      const isIdFrontStep = step === 1 || step === 3;
      let extractedIdNumber = '';
      let extractedExpiry = '';
      let newFlags: string[] = [];

      if (isIdFrontStep) {
        setStatusMessage(copy.ocrAnalyzing);
        const ocrResult = await analyzeWithOCR(compressedBlob, (msg) => setStatusMessage(msg));

        if (!ocrResult.success) {
          if (ocrResult.manual_fallback) {
            // 로컬 OCR이 글자를 못 읽은 경우(저사양 기기 등) 화질 검사는 통과했으므로 수동 입력 허용
            toast.warning(ocrResult.message || copy.ocrUnreadable, { duration: 6000 });
          } else if (ocrResult.data?.is_readable === false) {
            toast.error(ocrResult.message || copy.ocrUnreadable, { duration: 7000 });
            return;
          } else {
            toast.warning(ocrResult.message || copy.ocrUnreadable, { duration: 6000 });
          }
        } else {
          const flags = ocrResult.data?.suspicion_flags ?? [];
          if (flags.length > 0) {
            newFlags = flags;
            toast.warning(`${copy.ocrSuspicionWarn}: ${flags.join(', ')}`, { duration: 7000 });
          }

          const ocrExpiry = (ocrResult.data?.expiry_date || '').trim();
          if (ocrExpiry && isValidIsoDate(ocrExpiry)) {
            if (isExpiredDate(ocrExpiry)) {
              toast.error(copy.ocrExpiredId, { duration: 7000 });
              return;
            }
            extractedExpiry = ocrExpiry;
          }

          extractedIdNumber = (ocrResult.data?.id_number || '').trim();

          // 추출된 id_number / id_expiry 즉시 저장 (verification_status 절대 포함 금지)
          const patchPayload: Record<string, string> = {};
          if (extractedIdNumber && (step === 1 || !verificationData.idNumber)) {
            patchPayload.id_number = extractedIdNumber;
          }
          if (extractedExpiry && (step === 1 || !verificationData.expiryDate)) {
            patchPayload.id_expiry = extractedExpiry;
          }

          if (Object.keys(patchPayload).length > 0) {
            try {
              await bffPatch('/api/bff/me', patchPayload);
              toast.info(copy.ocrExtractedSaved);
            } catch (saveErr) {
              console.warn('[KYC OCR] Failed to persist extracted metadata:', saveErr);
              toast.warning(copy.ocrSaveWarn);
            }
          }
        }
      }

      // 4. 비공개 스토리지(user-ids) 실시간 업로드
      const stepNames = ['id1_front', 'id1_back', 'id2_front', 'id2_back', 'selfie'];
      const targetIndex = step - 1;
      const currentStepName = stepNames[targetIndex] ?? `step_${step}`;
      const filePath = `${user?.id}/${currentStepName}_${Date.now()}.jpg`;

      if (user?.id) {
        try {
          const { data: fileList, error: listError } = await supabase.storage
            .from('user-ids')
            .list(user.id);

          if (!listError && fileList) {
            const filesToDelete = fileList
              .filter((f) => f.name.startsWith(currentStepName))
              .map((f) => `${user.id}/${f.name}`);

            if (filesToDelete.length > 0) {
              await supabase.storage.from('user-ids').remove(filesToDelete);
            }
          }
        } catch (cleanupError) {
          console.warn('[Storage Cleanup Warning]:', cleanupError);
        }
      }

      const { error: uploadError } = await supabase.storage
        .from('user-ids')
        .upload(filePath, compressedBlob, { upsert: true, contentType: 'image/jpeg' });

      if (uploadError) throw uploadError;

      // 5. 기존 해당 단계 프리뷰 해제 후 새 프리뷰 등록 (중복/누수 방지)
      const preview = URL.createObjectURL(compressedBlob);
      setVerificationData((prev) => {
        const nextPhotos = prev.photos.slice();
        if (nextPhotos[targetIndex]) {
          revokeUrlSafe(nextPhotos[targetIndex]!.preview);
          nextPhotos[targetIndex] = { path: filePath, preview, blob: compressedBlob };
        } else {
          nextPhotos.push({ path: filePath, preview, blob: compressedBlob });
        }

        const mergedFlags = newFlags.length > 0
          ? Array.from(new Set([...prev.suspicionFlags, ...newFlags]))
          : prev.suspicionFlags;

        return {
          ...prev,
          photos: nextPhotos,
          idNumber: extractedIdNumber && (step === 1 || !prev.idNumber) ? extractedIdNumber : prev.idNumber,
          expiryDate: extractedExpiry && (step === 1 || !prev.expiryDate) ? extractedExpiry : prev.expiryDate,
          suspicionFlags: mergedFlags,
        };
      });

      toast.success(`${step}. ${copy.stepUploaded}`);
      setStep((prev) => prev + 1);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : copy.uploadFailed;
      toast.error(msg || copy.uploadFailed);
    } finally {
      setLoading(false);
      setStatusMessage('');
    }
  };

  const handleSubmit = async () => {
    setLoading(true);
    setFaceRetryPrompt(null);
    try {
      const paths = verificationData.photos.map((p) => p.path);

      if (paths.length < 5) {
        throw new Error(copy.allStepsRequired);
      }

      if (!user?.id) {
        throw new Error(copy.submitFailed);
      }

      // 1. 만료일 필수 및 과거 날짜 차단
      if (!verificationData.expiryDate || !isValidIsoDate(verificationData.expiryDate)) {
        throw new Error(copy.expiryRequired);
      }

      if (isExpiredDate(verificationData.expiryDate)) {
        throw new Error(copy.expiryExpired);
      }

      // 2. 로컬 InsightFace ONNX로 1차 신분증 앞면(photos[0])과 셀피(photos[4]) 동일인 비교 (구글 API 미사용)
      setStatusMessage(copy.faceComparing);
      const idPhoto = verificationData.photos[0];
      const selfiePhoto = verificationData.photos[4];
      if (!idPhoto?.blob || !selfiePhoto?.blob) {
        throw new Error(copy.allStepsRequired);
      }

      const faceResult = await compareFaces(idPhoto.blob, selfiePhoto.blob, (msg) => setStatusMessage(msg));

      if (faceResult.decision === 'retry') {
        setFaceRetryPrompt(copy.faceRetryRequired);
        toast.error(copy.faceRetryRequired, { duration: 8000 });
        return;
      } else if (faceResult.decision === 'manual_review') {
        toast.warning(copy.faceManualReview, { duration: 7000 });
      } else if (faceResult.decision === 'auto_pass') {
        toast.info(copy.faceAutoPass, { duration: 5000 });
      }

      // 3. 만료일/신분증번호 최신화 (verification_status 절대 포함하지 않음)
      const metaPatch: Record<string, string> = {
        id_expiry: verificationData.expiryDate,
      };
      if (verificationData.idNumber) {
        metaPatch.id_number = verificationData.idNumber;
      }
      await bffPatch('/api/bff/me', metaPatch);

      // 4. 최종 제출은 항상 verifyIDDocument (항상 'pending', 최종 승인은 관리자)
      const submitResult = await verifyIDDocument(user.id, paths);
      if (!submitResult.success) {
        throw new Error(submitResult.message || copy.submitFailed);
      }

      toast.success(copy.submitSuccess);
      await refreshProfile();
      router.push('/settings');
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : copy.submitFailed;
      toast.error(msg || copy.submitFailed);
    } finally {
      setLoading(false);
      setStatusMessage('');
    }
  };

  const handleRetakeSelfie = () => {
    setFaceRetryPrompt(null);
    setVerificationData((prev) => {
      const next = prev.photos.slice(0, 4);
      if (prev.photos[4]) revokeUrlSafe(prev.photos[4].preview);
      return { ...prev, photos: next };
    });
    setStep(5);
  };

  // PC 차단 화면
  if (!isMobile) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-6 bg-slate-50 dark:bg-slate-950 text-center">
        <div className="w-24 h-24 bg-blue-600/10 rounded-[40px] flex items-center justify-center text-blue-600 mb-8">
          <Smartphone className="w-12 h-12" />
        </div>
        <h1 className="text-3xl font-black mb-4 dark:text-white">
          {translateOrFallback('pc_block_title', copy.pcBlockTitle)}
        </h1>
        <p className="text-slate-500 dark:text-slate-400 font-bold max-w-xs mb-10 leading-relaxed">
          {translateOrFallback('pc_block_desc', copy.pcBlockDesc)}
        </p>

        <div className="bg-white p-6 rounded-[48px] shadow-2xl shadow-blue-500/20 mb-8">
          {currentUrl ? <QRCodeSVG value={currentUrl} size={200} /> : <div className="w-[200px] h-[200px]" />}
        </div>

        <p className="text-sm font-black text-blue-600 uppercase tracking-widest mb-10">
          {translateOrFallback('qr_scan_guide', copy.qrScanGuide)}
        </p>

        <Link
          href="/settings"
          className="min-h-[48px] h-14 px-8 flex items-center justify-center bg-slate-200 dark:bg-white/10 hover:bg-slate-300 dark:hover:bg-white/20 text-slate-800 dark:text-slate-200 font-black rounded-2xl transition-all duration-300"
        >
          {translateOrFallback('back_to_settings', copy.backToSettings)}
        </Link>
      </div>
    );
  }

  const PWAInstructions = () => {
    const isIOS = typeof navigator !== 'undefined' && /iPhone|iPad|iPod/.test(navigator.userAgent);
    return (
      <Card className="p-8 bg-slate-900 text-white rounded-[40px] border-none shadow-2xl mb-8 overflow-hidden relative">
        <div className="absolute top-0 right-0 w-32 h-32 bg-blue-600/20 blur-3xl -mr-16 -mt-16" />
        <div className="relative flex items-center gap-3 mb-6">
          <div className="w-10 h-10 rounded-2xl bg-blue-600 flex items-center justify-center">
            <Info className="w-6 h-6" />
          </div>
          <h3 className="font-black text-lg">{translateOrFallback('pwa_install_title', copy.pwaInstallTitle)}</h3>
        </div>

        <div className="space-y-4 relative">
          <div className="flex items-center gap-4 bg-white/5 p-4 rounded-2xl">
            <div className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center font-black">1</div>
            <p className="text-sm font-bold leading-snug">
              {isIOS
                ? translateOrFallback('ios_pwa_guide', copy.iosPwaGuide)
                : translateOrFallback('android_pwa_guide', copy.androidPwaGuide)}
            </p>
            {isIOS ? (
              <Share className="w-5 h-5 text-blue-400 ml-auto shrink-0" />
            ) : (
              <MoreVertical className="w-5 h-5 text-blue-400 ml-auto shrink-0" />
            )}
          </div>
          <div className="flex items-center gap-4 bg-white/5 p-4 rounded-2xl">
            <div className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center font-black">2</div>
            <p className="text-sm font-bold leading-snug">
              MUtang {translateOrFallback('dashboard', copy.dashboardWord)}
            </p>
            <ArrowRight className="w-5 h-5 text-blue-400 ml-auto shrink-0" />
          </div>
        </div>
      </Card>
    );
  };

  const renderStep = () => {
    switch (step) {
      case 0:
        return (
          <div className="space-y-8 animate-in fade-in slide-in-from-bottom-5 duration-300">
            <section className="text-center space-y-4">
              <div className="w-20 h-20 bg-blue-600/10 rounded-3xl flex items-center justify-center text-blue-600 mx-auto">
                <ShieldCheck className="w-10 h-10" />
              </div>
              <h2 className="text-2xl font-black dark:text-white">
                {translateOrFallback('identity_verification', copy.identityVerification)}
              </h2>
              <p className="text-slate-500 font-bold text-sm max-w-xs mx-auto">
                {translateOrFallback('id_upload_rule', copy.idUploadRule)}
              </p>
            </section>

            <div className="space-y-6">
              <div className="space-y-2">
                <label className="text-xs font-black uppercase tracking-widest text-slate-500 pl-4">
                  {translateOrFallback('primary_id_label', copy.primaryIdLabel)}
                </label>
                <select
                  value={verificationData.id1Type}
                  className="w-full min-h-[48px] bg-slate-100 dark:bg-slate-900 border-none rounded-3xl p-5 font-black outline-none focus:ring-2 focus:ring-blue-500"
                  onChange={(e) => setVerificationData((d) => ({ ...d, id1Type: e.target.value }))}
                >
                  <option value="">{translateOrFallback('select_primary_id', copy.selectPrimaryId)}</option>
                  {PRIMARY_IDS.map((id) => (
                    <option key={id} value={id}>{id}</option>
                  ))}
                </select>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-black uppercase tracking-widest text-slate-500 pl-4">
                  {translateOrFallback('secondary_id_label', copy.secondaryIdLabel)}
                </label>
                <select
                  value={verificationData.id2Type}
                  className="w-full min-h-[48px] bg-slate-100 dark:bg-slate-900 border-none rounded-3xl p-5 font-black outline-none focus:ring-2 focus:ring-blue-500"
                  onChange={(e) => setVerificationData((d) => ({ ...d, id2Type: e.target.value }))}
                >
                  <option value="">{translateOrFallback('select_secondary_id', copy.selectSecondaryId)}</option>
                  {PRIMARY_IDS.concat(SECONDARY_IDS).map((id) => (
                    <option key={id} value={id}>{id}</option>
                  ))}
                </select>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-black uppercase tracking-widest text-slate-500 pl-4">
                  {copy.expiryLabel}
                </label>
                <input
                  type="date"
                  min={getTodayIsoDate()}
                  value={verificationData.expiryDate}
                  className="w-full min-h-[48px] bg-slate-100 dark:bg-slate-900 border-none rounded-3xl p-5 font-black outline-none focus:ring-2 focus:ring-blue-500"
                  onChange={(e) => setVerificationData((d) => ({ ...d, expiryDate: e.target.value }))}
                />
                <span className="text-[11px] text-slate-400 pl-4 font-bold block">{copy.expiryHint}</span>
              </div>
            </div>

            <Button
              className="w-full min-h-[48px] h-16 bg-blue-600 text-white rounded-3xl font-black text-lg"
              disabled={!verificationData.id1Type || !verificationData.id2Type}
              onClick={() => {
                if (verificationData.expiryDate && isExpiredDate(verificationData.expiryDate)) {
                  toast.error(copy.expiryExpired);
                  return;
                }
                setStep(1);
              }}
            >
              {translateOrFallback('start_verification', copy.startVerification)} <ArrowRight className="ml-2" />
            </Button>

            {!isStandalone && <PWAInstructions />}
          </div>
        );

      case 1:
      case 2:
      case 3:
      case 4:
      case 5: {
        const stepLabels = [
          '',
          translateOrFallback('kyc_step_1_front', copy.step1Front),
          translateOrFallback('kyc_step_1_back', copy.step1Back),
          translateOrFallback('kyc_step_2_front', copy.step2Front),
          translateOrFallback('kyc_step_2_back', copy.step2Back),
          copy.step5Selfie,
        ];
        const isSelfieStep = step === 5;

        return (
          <div className="space-y-8 animate-in fade-in duration-300">
            <div className="flex items-center justify-between">
              <span className="text-sm font-black text-blue-600">
                {translateOrFallback('step', copy.stepWord)} {step} / 5
              </span>
              <div className="flex gap-1">
                {[1, 2, 3, 4, 5].map((s) => (
                  <div
                    key={s}
                    className={`h-1.5 w-6 rounded-full ${s <= step ? 'bg-blue-600' : 'bg-slate-200 dark:bg-slate-800'}`}
                  />
                ))}
              </div>
            </div>

            <div className="text-center space-y-2">
              <h3 className="text-2xl font-black dark:text-white flex items-center justify-center gap-2">
                {isSelfieStep && <UserCheck className="w-6 h-6 text-blue-600" />}
                {stepLabels[step]}
              </h3>
              <p className="text-xs font-bold text-slate-400">
                {isSelfieStep ? copy.selfieHint : copy.idHint}
              </p>
            </div>

            <button
              type="button"
              disabled={loading}
              onClick={() => {
                if (loading) return;
                setCameraMode(isSelfieStep ? 'selfie' : 'id');
                setIsCameraOpen(true);
              }}
              className="relative aspect-[1.58/1] w-full bg-slate-100 dark:bg-slate-900 rounded-[40px] border-4 border-dashed border-slate-200 dark:border-white/10 overflow-hidden group cursor-pointer hover:bg-slate-200/50 dark:hover:bg-white/5 transition-all flex flex-col items-center justify-center"
            >
              {loading && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-white/85 dark:bg-slate-900/85 backdrop-blur-sm z-20 px-4">
                  <Loader2 className="w-12 h-12 text-blue-600 animate-spin mb-4" />
                  <span className="font-black text-sm text-slate-800 dark:text-slate-200 text-center">
                    {statusMessage || copy.aiChecking}
                  </span>
                </div>
              )}

              <div className="flex flex-col items-center justify-center text-slate-400 gap-3">
                <div className="w-16 h-16 rounded-full bg-white dark:bg-slate-800 shadow-sm flex items-center justify-center group-hover:scale-110 transition-transform">
                  <Camera className="w-8 h-8 text-blue-600" />
                </div>
                <span className="text-xs font-black text-slate-500">
                  {isSelfieStep ? copy.tapSelfieCamera : copy.tapIdCamera}
                </span>
              </div>
            </button>

            <div className="bg-slate-50 dark:bg-slate-900/40 p-4 rounded-3xl flex items-start gap-3">
              <Info className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
              <p className="text-xs font-bold text-slate-500 dark:text-slate-400 leading-relaxed">
                {isSelfieStep
                  ? copy.selfiePrivacyNote
                  : translateOrFallback('kyc_guide', copy.idQualityGuide)}
              </p>
            </div>
          </div>
        );
      }

      case 6:
        return (
          <div className="space-y-6 animate-in fade-in zoom-in-95 duration-300">
            <h3 className="text-2xl font-black dark:text-white text-center">
              {translateOrFallback('review_submit', copy.reviewTitle)}
            </h3>

            {verificationData.suspicionFlags.length > 0 && (
              <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700 rounded-2xl p-4 flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                <div className="text-xs text-amber-800 dark:text-amber-200 space-y-1">
                  <p className="font-black">{copy.suspicionTitle}</p>
                  <ul className="list-disc pl-4 space-y-0.5">
                    {verificationData.suspicionFlags.map((flag, idx) => (
                      <li key={idx}>{flag}</li>
                    ))}
                  </ul>
                </div>
              </div>
            )}

            {faceRetryPrompt && (
              <div className="bg-red-50 dark:bg-red-950/30 border border-red-300 dark:border-red-700 rounded-2xl p-4 space-y-3">
                <p className="text-xs font-bold text-red-700 dark:text-red-300">{faceRetryPrompt}</p>
                <Button
                  type="button"
                  variant="outline"
                  className="w-full min-h-[44px] rounded-xl font-bold border-red-400 text-red-700 dark:text-red-300"
                  onClick={handleRetakeSelfie}
                >
                  <Camera className="w-4 h-4 mr-2" />
                  {copy.retakeSelfie}
                </Button>
              </div>
            )}

            <div className="grid grid-cols-2 gap-4">
              {verificationData.photos.map((p, i) => (
                <div key={i} className="space-y-2">
                  <span className="text-[11px] font-black text-slate-500 pl-2">
                    {i === 4 ? copy.selfiePhotoLabel : `${copy.stepPhotoLabel} ${i + 1}`}
                  </span>
                  <div className="aspect-[1.58/1] rounded-2xl overflow-hidden border border-slate-200 dark:border-white/10">
                    <img src={p.preview} alt={`KYC ${i + 1}`} className="w-full h-full object-cover" />
                  </div>
                </div>
              ))}
            </div>

            <div className="bg-slate-50 dark:bg-slate-900 rounded-3xl p-4 space-y-3">
              {verificationData.idNumber && (
                <div className="flex items-center justify-between text-xs px-1">
                  <span className="font-bold text-slate-500">{copy.detectedIdNumber}</span>
                  <span className="font-black dark:text-white font-mono">{verificationData.idNumber}</span>
                </div>
              )}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-500 pl-1">{copy.expiryLabel}</label>
                <input
                  type="date"
                  min={getTodayIsoDate()}
                  value={verificationData.expiryDate}
                  onChange={(e) => setVerificationData((d) => ({ ...d, expiryDate: e.target.value }))}
                  className="w-full min-h-[44px] bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-2xl px-4 py-2.5 text-sm font-bold outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>

            <div className="space-y-3 pt-2">
              <Button
                className="w-full min-h-[48px] h-16 bg-blue-600 text-white rounded-[24px] font-black text-lg"
                onClick={handleSubmit}
                disabled={loading}
              >
                {loading ? (
                  <span className="flex items-center gap-2 text-sm">
                    <Loader2 className="w-5 h-5 animate-spin" />
                    {statusMessage || copy.faceComparing}
                  </span>
                ) : (
                  translateOrFallback('confirm_upload', copy.submitBtn)
                )}
              </Button>
              <Button
                variant="ghost"
                className="w-full min-h-[44px] py-3 text-slate-500 font-bold"
                disabled={loading}
                onClick={() => {
                  setStep(0);
                  resetAllPhotos();
                }}
              >
                <RefreshCcw className="w-4 h-4 mr-2" />
                {translateOrFallback('start_over', copy.startOverBtn)}
              </Button>
            </div>
          </div>
        );
    }
  };

  return (
    <div className="max-w-md mx-auto min-h-screen bg-white dark:bg-slate-950 px-6 py-8 pb-32">
      {!isCameraOpen && (
        <>
          <header className="flex items-center justify-between mb-10">
            <Button
              variant="ghost"
              size="icon"
              aria-label={copy.backAria}
              className="min-w-[44px] min-h-[44px] w-11 h-11 rounded-full"
              onClick={() => {
                if (step > 0) {
                  if (step === 6) {
                    setStep(0);
                    resetAllPhotos();
                  } else {
                    setStep((prev) => prev - 1);
                    setVerificationData((prev) => {
                      const last = prev.photos[prev.photos.length - 1];
                      if (last) revokeUrlSafe(last.preview);
                      return {
                        ...prev,
                        photos: prev.photos.slice(0, -1),
                      };
                    });
                  }
                } else {
                  if (window.history.length > 1) {
                    router.back();
                  } else {
                    router.push('/settings');
                  }
                }
              }}
            >
              <ChevronLeft className="w-7 h-7" />
            </Button>
            <span className="font-black uppercase tracking-widest text-xs opacity-60">
              {translateOrFallback('kyc_verification_title', copy.kycVerificationTitle)}
            </span>
            <div className="w-11" />
          </header>

          <div className="transition-all duration-300">{renderStep()}</div>
        </>
      )}

      {isCameraOpen && (
        <MLIDCamera
          mode={cameraMode}
          createPreview={false}
          onCapture={(file, cameraPreview) => {
            if (cameraPreview) revokeUrlSafe(cameraPreview);
            setIsCameraOpen(false);
            processCapturedPhoto(file);
          }}
          onClose={() => setIsCameraOpen(false)}
          t={t}
        />
      )}
    </div>
  );
}
