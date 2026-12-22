"use client";

import { useEffect, useState, useCallback } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { bffGet, bffPost } from "@/lib/bff-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { TierBadge } from "@/components/ui/tier-badge";
import { toast } from "sonner";
import {
  Users,
  Settings,
  Bell,
  History,
  Search,
  Loader2,
  Coins,
  ShieldCheck,
  UserCheck,
  X,
  FileText,
  ChevronRight,
  AlertTriangle,
  Send,
  Check,
  XCircle,
  Clock,
  Sparkles,
  LayoutDashboard,
  Server,
  Activity,
  CreditCard,
  Database,
  RefreshCw,
} from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { format } from "date-fns";

interface UserProfile {
  id: string;
  full_name: string | null;
  phone: string | null;
  trust_score: number;
  tier: string;
  is_id_verified: boolean;
  is_verified?: boolean;
  verification_status?: string | null;
  credit: number;
  updated_at?: string;
  id_front_url?: string | null;
  id_back_url?: string | null;
  id_front_url_2?: string | null;
  id_back_url_2?: string | null;
  selfie_url?: string | null;
}

interface LoanRecord {
  id: string;
  amount: number;
  repay_amount: number;
  description: string;
  due_date: string | null;
  status: string;
  created_at: string;
  lender: { full_name: string | null } | null;
  borrower: { full_name: string | null } | null;
}

interface PaymentProof {
  id: string;
  loan_id: string;
  screenshot_url: string;
  status: string;
  gcash_reference: string | null;
  created_at: string;
}

interface DepositRequest {
  id: string;
  user_id: string;
  amount: number;
  unique_amount: number;
  method: string;
  from_wallet: string | null;
  status: string;
  reference_no: string | null;
  proof_image_url?: string | null;
  created_at: string;
  profile?: { full_name: string | null; phone: string | null };
}

type PrivateBucket = "payment-proofs" | "id-verification" | "user-ids" | "loan-documents";

// Supabase 저장소 URL 또는 상대 경로에서 버킷과 파일 경로를 분리
function parseStorageRef(raw: string, fallbackBucket: PrivateBucket): { bucket: string; path: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const marker = "/storage/v1/object/";
  const idx = trimmed.indexOf(marker);
  if (idx !== -1) {
    const after = trimmed.slice(idx + marker.length).split("?")[0] || "";
    const parts = after.split("/").filter(Boolean);
    // public|sign|authenticated/<bucket>/<path...>
    if (parts.length >= 3 && (parts[0] === "public" || parts[0] === "sign" || parts[0] === "authenticated")) {
      return {
        bucket: parts[1]!,
        path: decodeURIComponent(parts.slice(2).join("/")),
      };
    }
    if (parts.length >= 2) {
      return {
        bucket: parts[0]!,
        path: decodeURIComponent(parts.slice(1).join("/")),
      };
    }
  }

  // 이미 외부 https URL(스토리지 경로 아님)인 경우 null 반환
  if (/^https?:\/\//i.test(trimmed)) return null;

  return {
    bucket: fallbackBucket,
    path: trimmed.replace(/^\/+/, "").split("?")[0]!,
  };
}

function getVerificationStatus(u: UserProfile): "verified" | "pending" | "rejected" | "unverified" {
  const raw = (u.verification_status || "").toLowerCase();
  if (raw === "verified" || raw === "pending" || raw === "rejected" || raw === "unverified") {
    return raw;
  }
  return u.is_id_verified || u.is_verified ? "verified" : "unverified";
}

function getLoanStatusStyle(status: string): string {
  switch (status) {
    case "paid":
      return "bg-emerald-500/10 text-emerald-500";
    case "overdue":
      return "bg-rose-500/10 text-rose-500";
    case "canceled":
      return "bg-slate-500/10 text-slate-500";
    case "active":
      return "bg-blue-500/10 text-blue-500";
    default:
      return "bg-amber-500/10 text-amber-500";
  }
}

export default function AdminConsole() {
  const { t } = useAuth();
  const [activeTab, setActiveTab] = useState<
    "dashboard" | "settings" | "users" | "notifications" | "logs" | "system"
  >("dashboard");
  const [loading, setLoading] = useState(true);

  // 대시보드 통계
  const [stats, setStats] = useState<Record<string, any>>({});
  const [ocrHealth, setOcrHealth] = useState<{ status: string; message: string }>({
    status: "checking",
    message: "",
  });

  // 1. 수수료 및 정책 상태
  const [feeRate, setFeeRate] = useState("1");
  const [feeDescription, setFeeDescription] = useState("");
  const [isUpdatingSettings, setIsUpdatingSettings] = useState(false);

  // 2. 회원 정보 상태
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedUser, setSelectedUser] = useState<UserProfile | null>(null);
  const [isUserModalOpen, setIsUserModalOpen] = useState(false);
  const [creditAdjustment, setCreditAdjustment] = useState("");
  const [trustScoreAdjustment, setTrustScoreAdjustment] = useState("");
  const [selectedTier, setSelectedTier] = useState("");
  const [isSavingUserChanges, setIsSavingUserChanges] = useState(false);
  const [signedKycUrls, setSignedKycUrls] = useState<Record<string, string>>({});
  const [kycImagesLoading, setKycImagesLoading] = useState(false);

  // 3. 알림 상태
  const [notificationTitle, setNotificationTitle] = useState("");
  const [notificationMessage, setNotificationMessage] = useState("");
  const [targetUserId, setTargetUserId] = useState("all");
  const [isSendingNotification, setIsSendingNotification] = useState(false);

  // 4. 거래 로그 & 충전 승인 상태
  const [loans, setLoans] = useState<LoanRecord[]>([]);
  const [depositRequests, setDepositRequests] = useState<DepositRequest[]>([]);
  const [selectedDeposit, setSelectedDeposit] = useState<DepositRequest | null>(null);
  const [isRejectModalOpen, setIsRejectModalOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [isProcessingDeposit, setIsProcessingDeposit] = useState(false);

  // 5. 결제 증빙 & 이미지 프리뷰 상태
  const [paymentProofs, setPaymentProofs] = useState<PaymentProof[]>([]);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
  const [previewTitle, setPreviewTitle] = useState<string>("");
  const [previewLoading, setPreviewLoading] = useState(false);
  const [isImagePreviewOpen, setIsImagePreviewOpen] = useState(false);

  const resolveSignedUrl = useCallback(
    async (rawUrlOrPath: string, bucket: PrivateBucket): Promise<string | null> => {
      const ref = parseStorageRef(rawUrlOrPath, bucket);
      if (!ref) {
        return /^https?:\/\//i.test(rawUrlOrPath) ? rawUrlOrPath : null;
      }
      try {
        const res = await bffPost<{ url?: string; signedUrl?: string }>("/api/bff/storage/sign", {
          bucket: ref.bucket,
          path: ref.path,
        });
        return res.url || res.signedUrl || null;
      } catch {
        return null;
      }
    },
    []
  );

  const handleOpenImagePreview = async (
    rawUrlOrPath: string,
    title: string,
    bucket: PrivateBucket = "payment-proofs"
  ) => {
    setPreviewTitle(title);
    setPreviewImageUrl(null);
    setPreviewLoading(true);
    setIsImagePreviewOpen(true);

    const signed = await resolveSignedUrl(rawUrlOrPath, bucket);
    setPreviewImageUrl(signed);
    if (!signed) {
      toast.error(t("admin_signed_url_failed"));
    }
    setPreviewLoading(false);
  };

  const fetchData = async () => {
    setLoading(true);
    try {
      const [settingsData, usersData, loansData, proofsData, depositsData, statsData] =
        await Promise.all([
          bffGet<any>("/api/bff/settings?key=credit_fee_rate"),
          bffGet<any[]>("/api/bff/admin?resource=profiles"),
          bffGet<any[]>("/api/bff/loans?admin=true"),
          bffGet<any[]>("/api/bff/admin?resource=payment_proofs"),
          bffGet<any[]>("/api/bff/admin?resource=deposits"),
          bffGet<any>("/api/bff/admin?resource=stats"),
        ]);

      if (settingsData) {
        setFeeRate((parseFloat(settingsData.value) * 100).toString());
        setFeeDescription(settingsData.description || "");
      }

      if (usersData) setUsers(usersData);
      if (loansData) setLoans(loansData as any);
      if (proofsData) setPaymentProofs(proofsData);
      if (depositsData) setDepositRequests(depositsData as any);
      if (statsData) setStats(statsData);
    } catch {
      toast.error(t("admin_data_load_failed"));
    } finally {
      setLoading(false);
    }
  };

  const checkOcrHealth = async () => {
    setOcrHealth({ status: "checking", message: t("admin_ocr_checking") });
    try {
      const ocrBaseUrl = process.env.NEXT_PUBLIC_OCR_URL || "http://localhost:8000";
      const res = await fetch(`${ocrBaseUrl}/health`, { signal: AbortSignal.timeout(5000) });
      if (res.ok) {
        const data = await res.json();
        setOcrHealth({
          status: "online",
          message: `${data.ocr} / ${data.structure} / ${data.face}`,
        });
      } else {
        setOcrHealth({ status: "error", message: `HTTP ${res.status}` });
      }
    } catch {
      setOcrHealth({ status: "offline", message: t("admin_ocr_offline") });
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  useEffect(() => {
    if (activeTab === "system") {
      checkOcrHealth();
    }
  }, [activeTab]);

  // 1. 수수료 설정 저장
  const handleSaveSettings = async () => {
    setIsUpdatingSettings(true);
    try {
      const parsedRate = parseFloat(feeRate) / 100;
      if (isNaN(parsedRate) || parsedRate < 0 || parsedRate > 0.5) {
        toast.error(t("admin_fee_rate_invalid"));
        setIsUpdatingSettings(false);
        return;
      }

      await bffPost("/api/bff/settings", {
        action: "update",
        key: "credit_fee_rate",
        value: parsedRate.toString(),
        description: `credit_fee_rate (${feeRate}% = ${parsedRate})`,
      });
      toast.success(t("admin_fee_rate_updated").replace("{rate}", feeRate));
      fetchData();
    } catch (err: any) {
      toast.error(err.message || t("admin_settings_save_failed"));
    } finally {
      setIsUpdatingSettings(false);
    }
  };

  // 2. 회원 상세 모달 열기 + 신분증 서명 URL 발급
  const handleOpenUserModal = async (user: UserProfile) => {
    setSelectedUser(user);
    setCreditAdjustment("");
    setTrustScoreAdjustment("");
    setSelectedTier(user.tier || "Bronze");
    setSignedKycUrls({});
    setIsUserModalOpen(true);

    const kycFields: Array<[string, string | null | undefined]> = [
      ["id_front_url", user.id_front_url],
      ["id_back_url", user.id_back_url],
      ["id_front_url_2", user.id_front_url_2],
      ["id_back_url_2", user.id_back_url_2],
      ["selfie_url", user.selfie_url],
    ];
    const present = kycFields.filter(([, val]) => Boolean(val));
    if (present.length === 0) return;

    setKycImagesLoading(true);
    const entries = await Promise.all(
      present.map(async ([key, val]) => {
        const signed = await resolveSignedUrl(val!, "id-verification");
        return [key, signed] as const;
      })
    );
    const map: Record<string, string> = {};
    for (const [key, url] of entries) {
      if (url) map[key] = url;
    }
    setSignedKycUrls(map);
    setKycImagesLoading(false);
  };

  const handleSaveUserChanges = async () => {
    if (!selectedUser) return;
    setIsSavingUserChanges(true);

    try {
      let updatedCredit = selectedUser.credit;
      if (creditAdjustment.trim()) {
        const adjustment = parseFloat(creditAdjustment);
        if (!isNaN(adjustment)) {
          updatedCredit = parseFloat((selectedUser.credit + adjustment).toFixed(2));
        }
      }

      let updatedTrustScore = selectedUser.trust_score;
      if (trustScoreAdjustment.trim()) {
        const adjustment = parseInt(trustScoreAdjustment, 10);
        if (!isNaN(adjustment)) {
          updatedTrustScore = selectedUser.trust_score + adjustment;
        }
      }

      await bffPost("/api/bff/admin", {
        action: "update_user",
        user_id: selectedUser.id,
        credit: updatedCredit,
        trust_score: updatedTrustScore,
        tier: selectedTier,
      });

      if (creditAdjustment.trim()) {
        const adjustment = parseFloat(creditAdjustment);
        if (!isNaN(adjustment)) {
          const changeText =
            adjustment >= 0
              ? t("admin_notif_credit_added").replace("{amount}", String(adjustment))
              : t("admin_notif_credit_deducted").replace("{amount}", String(Math.abs(adjustment)));
          await bffPost("/api/bff/notifications", {
            user_id: selectedUser.id,
            title: t("admin_notif_credit_title"),
            message: t("admin_notif_credit_msg")
              .replace("{change}", changeText)
              .replace("{balance}", String(updatedCredit)),
            type: "deposit",
          });
        }
      }

      toast.success(
        t("admin_user_saved").replace("{name}", selectedUser.full_name || t("admin_unnamed"))
      );
      setIsUserModalOpen(false);
      fetchData();
    } catch (err: any) {
      toast.error(err.message || t("admin_user_save_failed"));
    } finally {
      setIsSavingUserChanges(false);
    }
  };

  const handleToggleVerification = async (user: UserProfile) => {
    try {
      const currentStatus = getVerificationStatus(user);
      const nextVerified = currentStatus !== "verified";
      const nextVerificationStatus = nextVerified ? "verified" : "rejected";

      await bffPost("/api/bff/admin", {
        action: "verify_user",
        user_id: user.id,
        is_id_verified: nextVerified,
      });

      await bffPost("/api/bff/notifications", {
        user_id: user.id,
        title: nextVerified ? t("admin_notif_kyc_approved_title") : t("admin_notif_kyc_pending_title"),
        message: nextVerified ? t("admin_notif_kyc_approved_msg") : t("admin_notif_kyc_rejected_msg"),
        type: "system",
      });

      toast.success(
        t("admin_kyc_verified_updated").replace("{name}", user.full_name || t("admin_unnamed"))
      );

      if (selectedUser && selectedUser.id === user.id) {
        setSelectedUser({
          ...selectedUser,
          is_id_verified: nextVerified,
          is_verified: nextVerified,
          verification_status: nextVerificationStatus,
        });
      }
      fetchData();
    } catch (err: any) {
      toast.error(err.message || t("admin_kyc_verify_failed"));
    }
  };

  // 3. 알림 일괄/개별 전송
  const handleSendNotification = async () => {
    if (!notificationTitle.trim() || !notificationMessage.trim()) {
      toast.error(t("admin_notif_required"));
      return;
    }

    setIsSendingNotification(true);
    try {
      if (targetUserId === "all") {
        await Promise.all(
          users.map((u) =>
            bffPost("/api/bff/notifications", {
              user_id: u.id,
              title: notificationTitle.trim(),
              message: notificationMessage.trim(),
              type: "system",
            })
          )
        );
        toast.success(t("admin_notif_sent_all").replace("{count}", String(users.length)));
      } else {
        await bffPost("/api/bff/notifications", {
          user_id: targetUserId,
          title: notificationTitle.trim(),
          message: notificationMessage.trim(),
          type: "system",
        });
        const targetUser = users.find((u) => u.id === targetUserId);
        toast.success(
          t("admin_notif_sent_one").replace("{name}", targetUser?.full_name || t("admin_unnamed"))
        );
      }

      setNotificationTitle("");
      setNotificationMessage("");
      setTargetUserId("all");
    } catch (err: any) {
      toast.error(err.message || t("admin_notif_send_failed"));
    } finally {
      setIsSendingNotification(false);
    }
  };

  // 4. 충전 승인/반려
  const handleApproveDeposit = async (req: DepositRequest) => {
    setIsProcessingDeposit(true);
    try {
      await bffPost("/api/bff/admin", {
        action: "process_deposit",
        user_id: req.user_id,
        amount: req.amount,
        deposit_id: req.id,
      });

      await bffPost("/api/bff/notifications", {
        user_id: req.user_id,
        title: t("admin_notif_deposit_done_title"),
        message: t("admin_notif_deposit_done_msg").replace(
          "{amount}",
          Number(req.amount).toLocaleString()
        ),
        type: "deposit",
      });

      toast.success(t("admin_deposit_approved"));
      fetchData();
    } catch (err: any) {
      toast.error(err.message || t("admin_deposit_approve_failed"));
    } finally {
      setIsProcessingDeposit(false);
    }
  };

  const handleRejectDeposit = async () => {
    if (!selectedDeposit) return;
    if (!rejectReason.trim()) {
      toast.error(t("admin_reject_reason_required"));
      return;
    }

    setIsProcessingDeposit(true);
    try {
      await bffPost("/api/bff/deposit", { action: "reject", id: selectedDeposit.id });

      await bffPost("/api/bff/notifications", {
        user_id: selectedDeposit.user_id,
        title: t("admin_notif_deposit_reject_title"),
        message: t("admin_notif_deposit_reject_msg").replace("{reason}", rejectReason.trim()),
        type: "deposit",
      });

      toast.success(t("admin_deposit_rejected"));
      setIsRejectModalOpen(false);
      setRejectReason("");
      setSelectedDeposit(null);
      fetchData();
    } catch (err: any) {
      toast.error(err.message || t("admin_deposit_reject_failed"));
    } finally {
      setIsProcessingDeposit(false);
    }
  };

  const filteredUsers = users.filter((u) => {
    const q = searchQuery.toLowerCase();
    if (!q) return true;
    return (
      (u.full_name || "").toLowerCase().includes(q) ||
      (u.phone || "").toLowerCase().includes(q) ||
      (u.tier || "").toLowerCase().includes(q) ||
      getVerificationStatus(u).toLowerCase().includes(q)
    );
  });

  const kycDocLabels: Array<{ key: string; labelKey: string }> = [
    { key: "id_front_url", labelKey: "id_front_1" },
    { key: "id_back_url", labelKey: "id_back_1" },
    { key: "id_front_url_2", labelKey: "id_front_2" },
    { key: "id_back_url_2", labelKey: "id_back_2" },
    { key: "selfie_url", labelKey: "admin_kyc_selfie_label" },
  ];

  const verificationBadgeClass = (status: string) => {
    switch (status) {
      case "verified":
        return "bg-emerald-500/10 text-emerald-500 border-emerald-500/20";
      case "pending":
        return "bg-amber-500/10 text-amber-500 border-amber-500/20";
      case "rejected":
        return "bg-rose-500/10 text-rose-500 border-rose-500/20";
      default:
        return "bg-slate-500/10 text-slate-400 border-slate-500/20";
    }
  };

  return (
    <div className="p-4 space-y-6 max-w-lg mx-auto">
      <header className="space-y-4 pt-4">
        <div className="flex items-center justify-between">
          <div className="space-y-1">
            <h1 className="text-3xl font-black dark:text-white leading-none">
              {t("admin_console")}
            </h1>
            <p className="text-slate-400 font-bold text-xs">
              {t("admin_realtime_control")}
            </p>
          </div>
          <div className="w-10 h-10 rounded-2xl bg-blue-600/10 text-blue-600 flex items-center justify-center shadow-inner">
            <Sparkles className="w-5 h-5 animate-pulse" />
          </div>
        </div>

        {/* 탭 네비게이션 */}
        <div className="grid grid-cols-6 bg-slate-100 dark:bg-white/5 p-1 rounded-[20px] backdrop-blur-sm gap-0.5">
          {[
            { id: "dashboard", icon: LayoutDashboard, label: t("admin_tab_dashboard") },
            { id: "settings", icon: Settings, label: t("admin_tab_settings") },
            { id: "users", icon: Users, label: t("admin_tab_users") },
            { id: "notifications", icon: Bell, label: t("admin_tab_notifications") },
            { id: "logs", icon: History, label: t("admin_tab_logs") },
            { id: "system", icon: Server, label: t("admin_tab_system") },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id as any)}
              className={`min-h-[48px] py-2 rounded-[14px] text-[9px] font-black transition-all duration-300 flex flex-col items-center justify-center gap-0.5 ${
                activeTab === tab.id
                  ? "bg-white dark:bg-blue-600 shadow-md text-blue-600 dark:text-white scale-[1.03]"
                  : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
              }`}
            >
              <tab.icon className="w-3.5 h-3.5" />
              <span className="truncate max-w-full px-0.5">{tab.label}</span>
            </button>
          ))}
        </div>
      </header>

      {loading ? (
        <div className="flex flex-col items-center justify-center py-24 space-y-4">
          <Loader2 className="w-12 h-12 text-blue-600 animate-spin" />
          <p className="text-slate-400 font-bold text-sm">{t("admin_loading_data")}</p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* 탭 1: 대시보드 */}
          {activeTab === "dashboard" && (
            <div className="space-y-4 animate-in fade-in slide-in-from-bottom-3 duration-500">
              <div className="grid grid-cols-2 gap-3">
                <Card className="p-4 rounded-[20px] bg-white dark:bg-slate-900/50 border-slate-100 dark:border-white/5 shadow-sm">
                  <div className="flex items-center gap-2 mb-2">
                    <div className="w-8 h-8 rounded-xl bg-blue-500/10 text-blue-600 flex items-center justify-center">
                      <Users className="w-4 h-4" />
                    </div>
                    <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider">
                      {t("admin_total_users")}
                    </span>
                  </div>
                  <p className="text-3xl font-black text-slate-900 dark:text-white">
                    {stats.totalUsers ?? 0}
                  </p>
                </Card>
                <Card className="p-4 rounded-[20px] bg-white dark:bg-slate-900/50 border-slate-100 dark:border-white/5 shadow-sm">
                  <div className="flex items-center gap-2 mb-2">
                    <div className="w-8 h-8 rounded-xl bg-emerald-500/10 text-emerald-600 flex items-center justify-center">
                      <Activity className="w-4 h-4" />
                    </div>
                    <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider">
                      {t("admin_active_loans")}
                    </span>
                  </div>
                  <p className="text-3xl font-black text-slate-900 dark:text-white">
                    {stats.activeLoans ?? 0}
                  </p>
                </Card>
                <Card className="p-4 rounded-[20px] bg-white dark:bg-slate-900/50 border-slate-100 dark:border-white/5 shadow-sm">
                  <div className="flex items-center gap-2 mb-2">
                    <div className="w-8 h-8 rounded-xl bg-amber-500/10 text-amber-600 flex items-center justify-center">
                      <Clock className="w-4 h-4" />
                    </div>
                    <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider">
                      {t("admin_pending_deposits")}
                    </span>
                  </div>
                  <p className="text-3xl font-black text-amber-600">
                    {stats.pendingDeposits ?? 0}
                  </p>
                </Card>
                <Card className="p-4 rounded-[20px] bg-white dark:bg-slate-900/50 border-slate-100 dark:border-white/5 shadow-sm">
                  <div className="flex items-center gap-2 mb-2">
                    <div className="w-8 h-8 rounded-xl bg-rose-500/10 text-rose-600 flex items-center justify-center">
                      <AlertTriangle className="w-4 h-4" />
                    </div>
                    <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider">
                      {t("admin_overdue_loans")}
                    </span>
                  </div>
                  <p className="text-3xl font-black text-rose-600">
                    {stats.overdueLoans ?? 0}
                  </p>
                </Card>
              </div>

              <Card className="p-5 rounded-[24px] bg-white dark:bg-slate-900/50 border-slate-100 dark:border-white/5 shadow-sm">
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-blue-500/10 text-blue-600 flex items-center justify-center">
                      <CreditCard className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="font-extrabold text-sm dark:text-white">
                        {t("admin_system_overview")}
                      </h3>
                      <p className="text-[9px] text-slate-400 font-bold">
                        {t("admin_realtime_basis")}
                      </p>
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4 text-xs">
                  <div className="p-3 bg-slate-50 dark:bg-white/5 rounded-xl">
                    <span className="text-slate-400 font-bold text-[10px] block">
                      {t("admin_total_credit")}
                    </span>
                    <span className="text-lg font-black text-slate-900 dark:text-white">
                      ₱{Number(stats.totalCredit || 0).toLocaleString()}
                    </span>
                  </div>
                  <div className="p-3 bg-slate-50 dark:bg-white/5 rounded-xl">
                    <span className="text-slate-400 font-bold text-[10px] block">
                      {t("admin_completed_deposits")}
                    </span>
                    <span className="text-lg font-black text-slate-900 dark:text-white">
                      {stats.completedDeposits ?? 0}
                      {t("admin_count_unit")}
                    </span>
                  </div>
                </div>
              </Card>

              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setActiveTab("users")}
                  className="p-4 min-h-[44px] rounded-[20px] bg-white dark:bg-slate-900/50 border border-slate-100 dark:border-white/5 shadow-sm active:scale-95 transition-all text-left"
                >
                  <div className="w-9 h-9 rounded-xl bg-blue-500/10 text-blue-600 flex items-center justify-center mb-2">
                    <Users className="w-4 h-4" />
                  </div>
                  <p className="font-extrabold text-sm dark:text-white">{t("admin_manage_users")}</p>
                  <p className="text-[9px] text-slate-400 font-bold mt-0.5">
                    {t("admin_manage_users_desc")}
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("logs")}
                  className="p-4 min-h-[44px] rounded-[20px] bg-white dark:bg-slate-900/50 border border-slate-100 dark:border-white/5 shadow-sm active:scale-95 transition-all text-left"
                >
                  <div className="w-9 h-9 rounded-xl bg-emerald-500/10 text-emerald-600 flex items-center justify-center mb-2">
                    <Coins className="w-4 h-4" />
                  </div>
                  <p className="font-extrabold text-sm dark:text-white">
                    {t("admin_approve_deposits")}
                  </p>
                  <p className="text-[9px] text-slate-400 font-bold mt-0.5">
                    {t("admin_approve_deposits_desc")}
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("notifications")}
                  className="p-4 min-h-[44px] rounded-[20px] bg-white dark:bg-slate-900/50 border border-slate-100 dark:border-white/5 shadow-sm active:scale-95 transition-all text-left"
                >
                  <div className="w-9 h-9 rounded-xl bg-amber-500/10 text-amber-600 flex items-center justify-center mb-2">
                    <Bell className="w-4 h-4" />
                  </div>
                  <p className="font-extrabold text-sm dark:text-white">{t("admin_send_notif")}</p>
                  <p className="text-[9px] text-slate-400 font-bold mt-0.5">
                    {t("admin_send_notif_desc")}
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("system")}
                  className="p-4 min-h-[44px] rounded-[20px] bg-white dark:bg-slate-900/50 border border-slate-100 dark:border-white/5 shadow-sm active:scale-95 transition-all text-left"
                >
                  <div className="w-9 h-9 rounded-xl bg-purple-500/10 text-purple-600 flex items-center justify-center mb-2">
                    <Server className="w-4 h-4" />
                  </div>
                  <p className="font-extrabold text-sm dark:text-white">
                    {t("admin_system_status")}
                  </p>
                  <p className="text-[9px] text-slate-400 font-bold mt-0.5">
                    {t("admin_system_status_desc")}
                  </p>
                </button>
              </div>
            </div>
          )}

          {/* 탭 2: 수수료 및 정책 관리 */}
          {activeTab === "settings" && (
            <div className="space-y-4 animate-in fade-in slide-in-from-bottom-3 duration-500">
              <Card className="p-6 rounded-[32px] border-slate-100 dark:border-white/5 bg-white dark:bg-slate-900/50 space-y-6 border-b-4 border-b-slate-100 dark:border-b-white/5 shadow-sm">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-amber-500/10 text-amber-600 flex items-center justify-center">
                    <Coins className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-extrabold text-base dark:text-white">
                      {t("admin_fee_policy")}
                    </h3>
                    <p className="text-[10px] text-slate-400 font-bold">
                      {t("admin_fee_policy_desc")}
                    </p>
                  </div>
                </div>

                <div className="space-y-4 p-5 bg-slate-50 dark:bg-white/5 rounded-2xl border border-slate-100 dark:border-white/5">
                  <div className="space-y-2">
                    <div className="flex justify-between items-center text-xs font-black text-slate-500 dark:text-slate-400">
                      <span>{t("admin_configured_fee_rate")}</span>
                      <span className="text-blue-600 dark:text-blue-400 text-lg font-black">
                        {feeRate}%
                      </span>
                    </div>
                    <Input
                      type="number"
                      value={feeRate}
                      onChange={(e) => setFeeRate(e.target.value)}
                      placeholder={t("admin_fee_rate_placeholder")}
                      className="h-14 rounded-xl text-lg font-black bg-white dark:bg-slate-900 border-slate-200 dark:border-white/10"
                    />
                  </div>

                  <div className="text-[10px] font-bold text-slate-400 leading-normal">
                    {t("admin_fee_desc_label")}: {feeDescription || t("admin_unspecified")}
                  </div>
                </div>

                <Button
                  onClick={handleSaveSettings}
                  disabled={isUpdatingSettings}
                  className="w-full bg-blue-600 hover:bg-blue-700 text-white rounded-2xl h-14 font-black text-md shadow-xl shadow-blue-500/20 active:scale-95 transition-all"
                >
                  {isUpdatingSettings ? t("admin_updating") : t("admin_save_fee_settings")}
                </Button>
              </Card>

              <Card className="p-6 rounded-[32px] border-slate-100 dark:border-white/5 bg-white dark:bg-slate-900/50 space-y-4 shadow-sm">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-blue-500/10 text-blue-600 flex items-center justify-center">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-extrabold text-base dark:text-white">
                      {t("admin_security_guide")}
                    </h3>
                    <p className="text-[10px] text-slate-400 font-bold">
                      {t("admin_security_guide_desc")}
                    </p>
                  </div>
                </div>
                <div className="text-xs text-slate-500 leading-relaxed space-y-2">
                  <p>{t("admin_security_rule_1")}</p>
                  <p>{t("admin_security_rule_2")}</p>
                </div>
              </Card>
            </div>
          )}

          {/* 탭 3: 회원 관리 디렉토리 */}
          {activeTab === "users" && (
            <div className="space-y-4 animate-in fade-in slide-in-from-bottom-3 duration-500">
              <div className="relative group">
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 group-focus-within:text-blue-500 transition-colors" />
                <Input
                  placeholder={t("admin_search_users_placeholder")}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-11 h-12 rounded-2xl border-slate-200 dark:border-white/5 bg-white dark:bg-white/5 font-bold focus:ring-2 focus:ring-blue-500 shadow-sm"
                />
              </div>

              <div className="space-y-3">
                {filteredUsers.length > 0 ? (
                  <div className="overflow-x-auto rounded-2xl border border-slate-100 dark:border-white/5 bg-white dark:bg-slate-900/50 shadow-sm">
                    <table className="w-full min-w-[550px] text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-100 dark:border-white/5 bg-slate-50/50 dark:bg-white/5 text-[10px] font-black uppercase tracking-wider text-slate-400 whitespace-nowrap">
                          <th className="py-3 px-4 whitespace-nowrap">{t("admin_col_user")}</th>
                          <th className="py-3 px-3 whitespace-nowrap">{t("admin_col_tier")}</th>
                          <th className="py-3 px-3 whitespace-nowrap">{t("admin_col_phone")}</th>
                          <th className="py-3 px-4 text-right whitespace-nowrap">
                            {t("admin_col_credit")}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                        {filteredUsers.map((u) => {
                          const vStatus = getVerificationStatus(u);
                          return (
                            <tr
                              key={u.id}
                              onClick={() => handleOpenUserModal(u)}
                              className="hover:bg-slate-50 dark:hover:bg-white/5 transition-all cursor-pointer text-xs"
                            >
                              <td className="py-3.5 px-4 font-bold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                                <div className="flex items-center gap-2">
                                  <div className="w-6 h-6 rounded bg-slate-100 dark:bg-white/5 flex items-center justify-center font-black text-[9px] text-slate-400 shrink-0">
                                    {u.full_name?.charAt(0) || "U"}
                                  </div>
                                  <span className="whitespace-nowrap shrink-0">
                                    {u.full_name || t("admin_unnamed")}
                                  </span>
                                  <span
                                    className={`text-[9px] border px-1.5 py-0.5 rounded font-black shrink-0 ${verificationBadgeClass(
                                      vStatus
                                    )}`}
                                  >
                                    {t(vStatus)}
                                  </span>
                                </div>
                              </td>
                              <td className="py-3.5 px-3 whitespace-nowrap">
                                <TierBadge tier={u.tier || "Bronze"} clickable={false} />
                              </td>
                              <td className="py-3.5 px-3 text-slate-500 font-medium whitespace-nowrap">
                                {u.phone || t("admin_unregistered")}
                              </td>
                              <td className="py-3.5 px-4 text-right font-black text-blue-600 dark:text-blue-400 whitespace-nowrap">
                                ₱{u.credit ? u.credit.toLocaleString() : 0}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="py-12 text-center text-slate-400 font-bold text-xs">
                    {t("admin_no_users_found")}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 탭 4: 알림 및 공지 센터 */}
          {activeTab === "notifications" && (
            <div className="space-y-4 animate-in fade-in slide-in-from-bottom-3 duration-500">
              <Card className="p-6 rounded-[32px] border-slate-100 dark:border-white/5 bg-white dark:bg-slate-900/50 space-y-5 border-b-4 border-b-slate-100 dark:border-b-white/5 shadow-sm">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-blue-500/10 text-blue-600 flex items-center justify-center">
                    <Bell className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-extrabold text-base dark:text-white">
                      {t("admin_notif_title")}
                    </h3>
                    <p className="text-[10px] text-slate-400 font-bold">{t("admin_notif_desc")}</p>
                  </div>
                </div>

                <div className="space-y-4">
                  <div className="space-y-2">
                    <Label className="font-black text-[10px] uppercase tracking-wider text-slate-400">
                      {t("admin_notif_target")}
                    </Label>
                    <Select
                      value={targetUserId}
                      onValueChange={(value) => {
                        if (value !== null) setTargetUserId(value);
                      }}
                    >
                      <SelectTrigger className="h-12 rounded-xl bg-slate-50 dark:bg-white/5 border-none font-bold">
                        <SelectValue placeholder={t("admin_notif_select_target")} />
                      </SelectTrigger>
                      <SelectContent className="rounded-2xl dark:bg-slate-950 dark:border-white/5">
                        <SelectItem value="all" className="font-bold">
                          {t("admin_notif_all_users").replace("{count}", String(users.length))}
                        </SelectItem>
                        {users.map((u) => (
                          <SelectItem key={u.id} value={u.id} className="text-xs">
                            [{t("admin_notif_individual")}] {u.full_name || t("admin_notif_no_name")} (
                            {u.phone || t("admin_notif_no_phone")})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-2">
                    <Label className="font-black text-[10px] uppercase tracking-wider text-slate-400">
                      {t("admin_notif_subject")}
                    </Label>
                    <Input
                      placeholder={t("admin_notif_subject_placeholder")}
                      value={notificationTitle}
                      onChange={(e) => setNotificationTitle(e.target.value)}
                      className="h-12 rounded-xl bg-slate-50 dark:bg-white/5 border-none font-bold focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <div className="space-y-2">
                    <Label className="font-black text-[10px] uppercase tracking-wider text-slate-400">
                      {t("admin_notif_body")}
                    </Label>
                    <Input
                      placeholder={t("admin_notif_body_placeholder")}
                      value={notificationMessage}
                      onChange={(e) => setNotificationMessage(e.target.value)}
                      className="h-14 rounded-xl bg-slate-50 dark:bg-white/5 border-none font-bold focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <Button
                    onClick={handleSendNotification}
                    disabled={isSendingNotification}
                    className="w-full bg-blue-600 hover:bg-blue-700 text-white rounded-2xl h-14 font-black shadow-xl shadow-blue-500/20 active:scale-95 transition-all flex items-center justify-center gap-2 mt-2"
                  >
                    {isSendingNotification ? (
                      <Loader2 className="w-5 h-5 animate-spin" />
                    ) : (
                      <>
                        <Send className="w-4 h-4" />
                        <span>{t("admin_notif_send_btn")}</span>
                      </>
                    )}
                  </Button>
                </div>
              </Card>
            </div>
          )}

          {/* 탭 5: 시스템 상태 */}
          {activeTab === "system" && (
            <div className="space-y-4 animate-in fade-in slide-in-from-bottom-3 duration-500">
              <Card className="p-6 rounded-[32px] border-slate-100 dark:border-white/5 bg-white dark:bg-slate-900/50 space-y-5 shadow-sm">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                        ocrHealth.status === "online"
                          ? "bg-emerald-500/10 text-emerald-600"
                          : ocrHealth.status === "checking"
                          ? "bg-amber-500/10 text-amber-600"
                          : "bg-rose-500/10 text-rose-600"
                      }`}
                    >
                      <Database className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="font-extrabold text-sm dark:text-white">
                        {t("admin_ocr_status")}
                      </h3>
                      <p className="text-[9px] text-slate-400 font-bold">Gemini OCR / Assisted KYC</p>
                    </div>
                  </div>
                  <span
                    className={`text-[10px] font-black px-3 py-1 rounded-full ${
                      ocrHealth.status === "online"
                        ? "bg-emerald-500/10 text-emerald-600"
                        : ocrHealth.status === "checking"
                        ? "bg-amber-500/10 text-amber-600"
                        : "bg-rose-500/10 text-rose-600"
                    }`}
                  >
                    {ocrHealth.status === "online"
                      ? t("admin_online")
                      : ocrHealth.status === "checking"
                      ? t("admin_checking")
                      : t("admin_offline")}
                  </span>
                </div>
                <div className="p-4 bg-slate-50 dark:bg-white/5 rounded-2xl text-xs">
                  <p className="font-bold text-slate-500">
                    {ocrHealth.message || t("admin_ocr_checking")}
                  </p>
                </div>
                <Button
                  onClick={checkOcrHealth}
                  variant="outline"
                  className="w-full h-12 rounded-2xl font-bold text-xs flex items-center justify-center gap-2"
                >
                  <RefreshCw className="w-4 h-4" />
                  {t("admin_refresh_status")}
                </Button>
              </Card>

              <Card className="p-6 rounded-[32px] border-slate-100 dark:border-white/5 bg-white dark:bg-slate-900/50 space-y-4 shadow-sm">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-blue-500/10 text-blue-600 flex items-center justify-center">
                    <Server className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-extrabold text-sm dark:text-white">
                      {t("admin_server_env")}
                    </h3>
                    <p className="text-[9px] text-slate-400 font-bold">
                      {t("admin_server_env_desc")}
                    </p>
                  </div>
                </div>
                <div className="space-y-2 text-xs">
                  {[
                    [t("admin_env_app_ver"), "1.0.0"],
                    [t("admin_env_runtime"), "Node.js + Next.js 15"],
                    [t("admin_env_db"), "Supabase PostgreSQL"],
                    [t("admin_env_ocr"), "Gemini OCR API"],
                    [t("admin_env_face"), "Assisted Review (Admin Final)"],
                    [t("admin_env_notif"), "PWA Push + In-App"],
                    [t("admin_env_payment"), "GCash / Solana USDT & USDC"],
                  ].map(([label, value]) => (
                    <div
                      key={label}
                      className="flex justify-between items-center py-1.5 border-b border-slate-100 dark:border-white/5 last:border-0"
                    >
                      <span className="text-slate-400 font-bold">{label}</span>
                      <span className="text-slate-700 dark:text-slate-300 font-extrabold text-right">
                        {value}
                      </span>
                    </div>
                  ))}
                </div>
              </Card>
            </div>
          )}

          {/* 탭 6: 거래 로그 & 충전 승인 */}
          {activeTab === "logs" && (
            <div className="space-y-5 animate-in fade-in slide-in-from-bottom-3 duration-500">
              <div className="space-y-3">
                <div className="flex items-center justify-between px-1">
                  <h3 className="font-extrabold text-sm text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                    {t("admin_pending_deposits_header")}
                  </h3>
                  <span className="text-[10px] bg-blue-500/10 text-blue-600 border border-blue-500/20 px-2 py-0.5 rounded-full font-black">
                    {t("admin_pending_count").replace(
                      "{count}",
                      String(depositRequests.filter((d) => d.status === "pending").length)
                    )}
                  </span>
                </div>

                <div className="space-y-3">
                  {depositRequests.filter((d) => d.status === "pending").length > 0 ? (
                    depositRequests
                      .filter((d) => d.status === "pending")
                      .map((dep) => (
                        <Card
                          key={dep.id}
                          className="p-5 rounded-[24px] border-slate-100 dark:border-white/5 bg-white dark:bg-slate-900/50 space-y-4 border-b-4 border-b-slate-100 dark:border-b-white/5"
                        >
                          <div className="flex justify-between items-start">
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="font-extrabold text-sm dark:text-white">
                                  {dep.profile?.full_name || t("admin_unnamed")}
                                </span>
                                <span className="text-[9px] bg-slate-100 dark:bg-white/5 px-2 py-0.5 rounded text-slate-500 font-bold">
                                  {dep.method === "gcash" ? "GCash" : dep.method.toUpperCase()}
                                </span>
                              </div>
                              <p className="text-[10px] text-slate-400 font-bold mt-1">
                                {t("admin_ref_no")}: {dep.reference_no || t("admin_none")}
                              </p>
                              {dep.from_wallet && (
                                <p className="text-[9px] text-slate-400 font-medium truncate max-w-[200px]">
                                  {t("admin_from_wallet")}: {dep.from_wallet}
                                </p>
                              )}
                              {dep.proof_image_url && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleOpenImagePreview(
                                      dep.proof_image_url!,
                                      t("admin_deposit_proof_title").replace(
                                        "{name}",
                                        dep.profile?.full_name || t("user")
                                      ),
                                      "payment-proofs"
                                    )
                                  }
                                  className="mt-2 min-h-[44px] text-xs font-extrabold bg-blue-500/10 text-blue-600 dark:text-blue-400 px-3 py-2 rounded-xl border border-blue-500/20 active:scale-95 transition-all flex items-center gap-1.5"
                                >
                                  <FileText className="w-4 h-4" />
                                  {t("admin_view_deposit_proof")}
                                </button>
                              )}
                            </div>
                            <div className="text-right">
                              <span className="text-[10px] text-slate-400 font-bold block">
                                {t("admin_requested_amount")}
                              </span>
                              <span className="font-black text-md text-emerald-600 dark:text-emerald-400">
                                ₱{Number(dep.amount).toLocaleString()}
                              </span>
                            </div>
                          </div>

                          <div className="flex gap-2 pt-2 border-t border-slate-100 dark:border-white/5">
                            <Button
                              onClick={() => {
                                setSelectedDeposit(dep);
                                setIsRejectModalOpen(true);
                              }}
                              variant="outline"
                              disabled={isProcessingDeposit}
                              className="flex-1 min-h-[44px] h-11 rounded-xl border-rose-200 dark:border-rose-900/30 hover:bg-rose-50 dark:hover:bg-rose-950/20 text-rose-500 font-black text-xs transition-colors"
                            >
                              <XCircle className="w-3.5 h-3.5 mr-1" />
                              {t("admin_reject_btn")}
                            </Button>
                            <Button
                              onClick={() => handleApproveDeposit(dep)}
                              disabled={isProcessingDeposit}
                              className="flex-1 min-h-[44px] h-11 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-black text-xs shadow-md shadow-emerald-500/20 transition-all"
                            >
                              <Check className="w-3.5 h-3.5 mr-1" />
                              {t("admin_approve_deposit_btn")}
                            </Button>
                          </div>
                        </Card>
                      ))
                  ) : (
                    <div className="py-6 text-center text-slate-400 border border-dashed border-slate-200 dark:border-white/10 rounded-2xl text-xs font-bold bg-white/20 dark:bg-slate-900/10">
                      {t("admin_no_pending_deposits")}
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-3">
                <h3 className="font-extrabold text-sm text-slate-500 dark:text-slate-400 uppercase tracking-wider px-1">
                  {t("admin_loans_monitor")}
                </h3>

                <div className="space-y-3 max-h-[350px] overflow-y-auto pr-1 scrollbar-hide">
                  {loans.length > 0 ? (
                    loans.map((loan) => {
                      const loanProof = paymentProofs.find((p) => p.loan_id === loan.id);
                      return (
                        <Card
                          key={loan.id}
                          className="p-4 rounded-2xl border-slate-100 dark:border-white/5 bg-white dark:bg-slate-900/50 space-y-2 border-b-2 border-b-slate-100 dark:border-b-white/5 text-xs"
                        >
                          <div className="flex justify-between items-center">
                            <div className="flex items-center gap-1.5 font-extrabold">
                              <span className="text-slate-600 dark:text-slate-300">
                                {loan.lender?.full_name || t("admin_lender_fallback")}
                              </span>
                              <ChevronRight className="w-3 h-3 text-slate-400" />
                              <span className="text-slate-600 dark:text-slate-300">
                                {loan.borrower?.full_name || t("admin_borrower_fallback")}
                              </span>
                            </div>
                            <span
                              className={`px-2 py-0.5 rounded text-[9px] font-black uppercase ${getLoanStatusStyle(
                                loan.status
                              )}`}
                            >
                              {t(loan.status)}
                            </span>
                          </div>
                          <p className="text-[10px] text-slate-400 font-bold leading-relaxed truncate">
                            {t("admin_loan_desc_label")}: {loan.description}
                          </p>
                          <div className="flex justify-between items-center text-[10px] font-bold text-slate-400 pt-1 border-t border-slate-100 dark:border-white/5">
                            <span>
                              {t("admin_loan_amount_label")}: ₱{Number(loan.amount).toLocaleString()}
                            </span>
                            <span>
                              {t("admin_loan_due_label")}:{" "}
                              {loan.due_date
                                ? format(new Date(loan.due_date), "yyyy-MM-dd")
                                : t("admin_unspecified")}
                            </span>
                          </div>
                          {loanProof?.screenshot_url && (
                            <div className="pt-2 border-t border-slate-100 dark:border-white/5 flex justify-end">
                              <button
                                type="button"
                                onClick={() =>
                                  handleOpenImagePreview(
                                    loanProof.screenshot_url,
                                    t("admin_trade_proof_title").replace(
                                      "{name}",
                                      loan.borrower?.full_name || t("admin_borrower_fallback")
                                    ),
                                    "payment-proofs"
                                  )
                                }
                                className="min-h-[44px] text-xs font-extrabold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 px-3 py-2 rounded-xl border border-emerald-500/20 active:scale-95 transition-all flex items-center gap-1.5"
                              >
                                <FileText className="w-4 h-4" />
                                {t("admin_view_trade_proof")}
                              </button>
                            </div>
                          )}
                        </Card>
                      );
                    })
                  ) : (
                    <div className="py-12 text-center text-slate-400 font-bold text-xs">
                      {t("admin_no_loans")}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 회원 상세 수정 다이얼로그 모달 */}
      <Dialog open={isUserModalOpen} onOpenChange={setIsUserModalOpen}>
        <DialogContent className="max-w-md w-[95%] max-h-[85vh] rounded-[32px] dark:bg-slate-950 dark:border-white/5 px-6 pt-8 pb-6 outline-none flex flex-col overflow-hidden">
          {selectedUser && (
            <>
              <DialogHeader className="pb-3 border-b border-slate-100 dark:border-white/5 flex flex-row justify-between items-center">
                <DialogTitle className="text-xl font-black dark:text-white flex items-center gap-2">
                  <UserCheck className="w-5 h-5 text-blue-600" />
                  <span>{t("admin_user_modal_title")}</span>
                </DialogTitle>
              </DialogHeader>

              <div className="flex-1 overflow-y-auto py-5 space-y-5 scrollbar-hide text-xs">
                <div className="p-4 bg-slate-50 dark:bg-white/5 rounded-2xl border border-slate-100 dark:border-white/5 space-y-2">
                  <div className="flex justify-between items-center">
                    <span className="font-extrabold text-sm dark:text-white">
                      {selectedUser.full_name || t("admin_unnamed")}
                    </span>
                    <span
                      className={`text-[10px] border px-2 py-0.5 rounded font-black ${verificationBadgeClass(
                        getVerificationStatus(selectedUser)
                      )}`}
                    >
                      {t(getVerificationStatus(selectedUser))}
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-400 font-bold">
                    {selectedUser.phone || t("admin_notif_no_phone")}
                  </div>
                  <div className="text-[10px] text-slate-400/80 font-bold border-t border-slate-100 dark:border-white/5 pt-1.5 break-all">
                    {t("admin_uuid_label")}:{" "}
                    <code className="bg-slate-200 dark:bg-white/10 px-1 py-0.5 rounded select-all font-mono">
                      {selectedUser.id}
                    </code>
                  </div>
                  <div className="flex justify-between items-center text-[10px] text-slate-500 font-extrabold border-t border-slate-100 dark:border-white/5 pt-1.5">
                    <span>
                      {t("admin_current_credit")}: ₱
                      {selectedUser.credit ? selectedUser.credit.toLocaleString() : 0}
                    </span>
                    <span>
                      {t("admin_current_score")}: {selectedUser.trust_score}
                      {t("admin_points_unit")}
                    </span>
                  </div>
                </div>

                {/* 제출된 신분증 및 셀피 이미지 (서명 URL 발급) */}
                <div className="space-y-2">
                  <Label className="font-black text-[10px] uppercase tracking-wider text-slate-400">
                    {t("admin_kyc_docs_label")}
                  </Label>
                  {kycImagesLoading ? (
                    <div className="py-4 flex items-center justify-center text-slate-400 gap-2">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{t("loading")}</span>
                    </div>
                  ) : Object.keys(signedKycUrls).length > 0 ? (
                    <div className="grid grid-cols-2 gap-2">
                      {kycDocLabels
                        .filter(({ key }) => Boolean(signedKycUrls[key]))
                        .map(({ key, labelKey }) => (
                          <button
                            key={key}
                            type="button"
                            onClick={() => {
                              setPreviewTitle(t(labelKey));
                              setPreviewImageUrl(signedKycUrls[key] || null);
                              setPreviewLoading(false);
                              setIsImagePreviewOpen(true);
                            }}
                            className="p-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 text-left space-y-1.5 hover:border-blue-500 transition-colors"
                          >
                            <img
                              src={signedKycUrls[key]}
                              alt={t(labelKey)}
                              className="w-full h-24 object-cover rounded-lg bg-slate-200 dark:bg-slate-800"
                            />
                            <span className="text-[10px] font-bold text-slate-500 dark:text-slate-300 block truncate">
                              {t(labelKey)}
                            </span>
                          </button>
                        ))}
                    </div>
                  ) : (
                    <div className="p-3 rounded-xl border border-dashed border-slate-200 dark:border-white/10 text-center text-[11px] text-slate-400 font-bold">
                      {t("admin_kyc_no_docs")}
                    </div>
                  )}
                </div>

                {/* 크레딧 가산/차감 */}
                <div className="space-y-2">
                  <Label className="font-black text-[10px] uppercase tracking-wider text-slate-400">
                    {t("admin_credit_adjust_label")}
                  </Label>
                  <Input
                    placeholder={t("admin_credit_adjust_placeholder")}
                    value={creditAdjustment}
                    onChange={(e) => setCreditAdjustment(e.target.value)}
                    className="h-12 rounded-xl bg-slate-50 dark:bg-white/5 border-none font-bold"
                  />
                  <span className="text-[9px] text-slate-400 block px-1 leading-normal font-bold">
                    {t("admin_credit_adjust_hint")}
                  </span>
                </div>

                {/* 신용점수 및 등급 조정 */}
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label className="font-black text-[10px] uppercase tracking-wider text-slate-400">
                      {t("admin_score_adjust_label")}
                    </Label>
                    <Input
                      placeholder={t("admin_score_adjust_placeholder")}
                      value={trustScoreAdjustment}
                      onChange={(e) => setTrustScoreAdjustment(e.target.value)}
                      className="h-12 rounded-xl bg-slate-50 dark:bg-white/5 border-none font-bold"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label className="font-black text-[10px] uppercase tracking-wider text-slate-400">
                      {t("admin_tier_assign_label")}
                    </Label>
                    <Select
                      value={selectedTier}
                      onValueChange={(value) => {
                        if (value !== null) setSelectedTier(value);
                      }}
                    >
                      <SelectTrigger className="h-12 rounded-xl bg-slate-50 dark:bg-white/5 border-none font-bold">
                        <SelectValue placeholder={t("admin_tier_placeholder")} />
                      </SelectTrigger>
                      <SelectContent className="rounded-xl dark:bg-slate-950 dark:border-white/5">
                        {["Iron", "Bronze", "Silver", "Gold", "Platinum", "Diamond"].map((tier) => (
                          <SelectItem key={tier} value={tier} className="font-bold text-xs">
                            {tier}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {/* ID 본인인증 수동 승인/보류 (verification_status 기준 표시) */}
                <div className="flex justify-between items-center gap-3 p-4 bg-slate-50 dark:bg-white/5 rounded-2xl border border-slate-100 dark:border-white/5">
                  <div>
                    <p className="font-extrabold text-xs dark:text-white">
                      {t("admin_kyc_review_title")}
                    </p>
                    <p className="text-[9px] text-slate-400 font-bold mt-0.5">
                      {t("admin_kyc_review_desc")}
                    </p>
                  </div>
                  <Button
                    onClick={() => handleToggleVerification(selectedUser)}
                    variant={
                      getVerificationStatus(selectedUser) === "verified" ? "destructive" : "default"
                    }
                    className="min-h-[44px] h-11 px-4 rounded-xl text-xs font-black shrink-0"
                  >
                    {getVerificationStatus(selectedUser) === "verified"
                      ? t("admin_kyc_revoke_btn")
                      : t("admin_kyc_approve_btn")}
                  </Button>
                </div>
              </div>

              <div className="pt-4 border-t border-slate-100 dark:border-white/5 flex gap-3">
                <Button
                  onClick={() => setIsUserModalOpen(false)}
                  variant="outline"
                  className="flex-1 h-12 rounded-xl font-bold text-xs"
                >
                  {t("close")}
                </Button>
                <Button
                  onClick={handleSaveUserChanges}
                  disabled={isSavingUserChanges}
                  className="flex-1 h-12 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-black text-xs shadow-md shadow-blue-500/20 active:scale-95 transition-all"
                >
                  {isSavingUserChanges ? t("admin_saving_changes") : t("admin_save_changes_done")}
                </Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* 충전 반려 사유 입력 모달 */}
      <Dialog open={isRejectModalOpen} onOpenChange={setIsRejectModalOpen}>
        <DialogContent className="max-w-md w-[95%] rounded-[32px] dark:bg-slate-950 dark:border-white/5 px-6 pt-8 pb-6 outline-none flex flex-col overflow-hidden">
          <DialogHeader className="pb-3 border-b border-slate-100 dark:border-white/5 flex flex-row justify-between items-center">
            <DialogTitle className="text-lg font-black dark:text-white flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-rose-500" />
              <span>{t("admin_reject_modal_title")}</span>
            </DialogTitle>
            <button
              type="button"
              aria-label={t("close")}
              onClick={() => setIsRejectModalOpen(false)}
              className="w-11 h-11 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-600 dark:hover:text-white transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </DialogHeader>

          <div className="py-5 space-y-4 text-xs">
            <div className="space-y-2">
              <Label className="font-black text-[10px] uppercase tracking-wider text-slate-400">
                {t("admin_reject_reason_label")}
              </Label>
              <Input
                placeholder={t("admin_reject_reason_placeholder")}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                className="h-12 rounded-xl bg-slate-50 dark:bg-white/5 border-none font-bold"
              />
              <span className="text-[9px] text-slate-400 block px-1 leading-normal font-bold">
                {t("admin_reject_reason_hint")}
              </span>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 dark:border-white/5 flex gap-3">
            <Button
              onClick={() => {
                setIsRejectModalOpen(false);
                setRejectReason("");
                setSelectedDeposit(null);
              }}
              variant="outline"
              className="flex-1 h-12 rounded-xl font-bold text-xs"
            >
              {t("close")}
            </Button>
            <Button
              onClick={handleRejectDeposit}
              disabled={isProcessingDeposit}
              className="flex-1 h-12 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-black text-xs shadow-md shadow-rose-500/20 active:scale-95 transition-all"
            >
              {isProcessingDeposit ? t("admin_rejecting") : t("admin_confirm_reject_btn")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* 이미지 영수증/신분증 프리뷰 모달 */}
      <Dialog open={isImagePreviewOpen} onOpenChange={setIsImagePreviewOpen}>
        <DialogContent className="max-w-lg w-[95%] rounded-[32px] bg-white/95 dark:bg-slate-950/95 backdrop-blur-xl border border-slate-200/50 dark:border-white/10 px-6 pt-8 pb-6 outline-none flex flex-col overflow-hidden shadow-2xl">
          <DialogHeader className="pb-3 border-b border-slate-100/50 dark:border-white/5 flex flex-row justify-between items-center">
            <DialogTitle className="text-lg font-black dark:text-white flex items-center gap-2">
              <FileText className="w-5 h-5 text-blue-600 dark:text-blue-400" />
              <span>{previewTitle || t("admin_receipt_preview_title")}</span>
            </DialogTitle>
            <button
              type="button"
              aria-label={t("close")}
              onClick={() => setIsImagePreviewOpen(false)}
              className="w-11 h-11 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-600 dark:hover:text-white transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </DialogHeader>

          <div className="py-4 flex items-center justify-center bg-slate-50 dark:bg-slate-900/50 rounded-2xl border border-slate-100/50 dark:border-white/5 overflow-hidden min-h-[300px] max-h-[450px]">
            {previewLoading ? (
              <Loader2 className="w-8 h-8 text-blue-500 animate-spin" />
            ) : previewImageUrl ? (
              <img
                src={previewImageUrl}
                alt={previewTitle || t("admin_receipt_preview_title")}
                className="max-w-full max-h-[400px] object-contain rounded-lg shadow-md"
              />
            ) : (
              <div className="text-slate-400 font-bold text-xs">{t("admin_image_load_failed")}</div>
            )}
          </div>

          <div className="pt-4 border-t border-slate-100/50 dark:border-white/5">
            <Button
              onClick={() => setIsImagePreviewOpen(false)}
              className="w-full h-12 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-black text-xs shadow-md shadow-blue-500/20 active:scale-95 transition-all"
            >
              {t("close")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
