"use client";

import * as React from "react";
import {
  Medal,
  Diamond as DiamondIcon,
  Sparkles,
  X,
  ShieldCheck,
  Coins,
  CalendarCheck,
  Zap,
  AlertTriangle,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";

// DB user_tier enum과 동일하게 유지 (Iron, Bronze, Silver, Gold, Platinum, Diamond)
export type TierType = "Iron" | "Bronze" | "Silver" | "Gold" | "Platinum" | "Diamond";

interface TierBadgeProps {
  tier: string | TierType;
  className?: string;
  showText?: boolean;
  size?: "sm" | "md" | "lg";
  clickable?: boolean;
}

const tierConfig: Record<
  TierType,
  {
    icon: React.ElementType;
    color: string;
    bgColor: string;
    label: string;
  }
> = {
  Iron: {
    icon: Medal,
    color: "text-zinc-500",
    bgColor: "from-zinc-50 to-zinc-200 dark:from-zinc-900/30 dark:to-zinc-800/20",
    label: "IRON",
  },
  Bronze: {
    icon: Medal,
    color: "text-orange-700",
    bgColor: "from-orange-50 to-orange-100 dark:from-orange-950/30 dark:to-orange-900/20",
    label: "BRONZE",
  },
  Silver: {
    icon: Medal,
    color: "text-slate-400",
    bgColor: "from-slate-50 to-slate-200 dark:from-slate-800/30 dark:to-slate-700/20",
    label: "SILVER",
  },
  Gold: {
    icon: Medal,
    color: "text-amber-500",
    bgColor: "from-amber-50 to-amber-200 dark:from-amber-900/30 dark:to-amber-800/20",
    label: "GOLD",
  },
  Platinum: {
    icon: Sparkles,
    color: "text-cyan-500",
    bgColor: "from-cyan-50 to-cyan-100 dark:from-cyan-900/30 dark:to-cyan-800/20",
    label: "PLATINUM",
  },
  Diamond: {
    icon: DiamondIcon,
    color: "text-blue-500",
    bgColor: "from-blue-50 to-blue-100 dark:from-blue-900/30 dark:to-blue-800/20",
    label: "DIAMOND",
  },
};

export function TierBadge({
  tier,
  className,
  showText = false,
  size = "md",
  clickable = true,
}: TierBadgeProps) {
  const { t } = useAuth();
  const [isOpen, setIsOpen] = React.useState(false);
  const config = tierConfig[tier as TierType] || tierConfig.Bronze;
  const Icon = config.icon;

  const sizeClasses = {
    sm: "p-1.5 gap-1.5 text-[10px]",
    md: "p-2 gap-2 text-xs",
    lg: "p-3 gap-3 text-sm",
  };

  const iconSizes = {
    sm: "w-3.5 h-3.5",
    md: "w-5 h-5",
    lg: "w-8 h-8",
  };

  const badgeContent = (
    <>
      <span
        className={cn(
          "flex items-center justify-center rounded-xl bg-white/80 dark:bg-slate-900/80 shadow-inner",
          size === "lg" ? "p-2" : "p-1"
        )}
      >
        <Icon className={cn(config.color, iconSizes[size], "drop-shadow-sm")} />
      </span>
      {showText && (
        <span className={cn(config.color, "uppercase drop-shadow-sm")}>
          {config.label}
        </span>
      )}
    </>
  );

  return (
    <>
      {clickable ? (
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          aria-label={`${config.label} - ${t("tier_policy_title")}`}
          className={cn(
            "inline-flex items-center justify-center min-h-[44px] min-w-[44px] rounded-2xl bg-gradient-to-br font-black tracking-tighter shadow-sm select-none cursor-pointer hover:scale-105 active:scale-95 transition-all duration-200",
            config.bgColor,
            sizeClasses[size],
            className
          )}
        >
          {badgeContent}
        </button>
      ) : (
        <div
          className={cn(
            "inline-flex items-center rounded-2xl bg-gradient-to-br font-black tracking-tighter shadow-sm select-none",
            config.bgColor,
            sizeClasses[size],
            className
          )}
        >
          {badgeContent}
        </div>
      )}

      {/* 신용 점수 설명 팝업 모달 (Tailwind transition 사용, framer-motion 미사용) */}
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          {/* 배경 오버레이 */}
          <div
            onClick={() => setIsOpen(false)}
            className="absolute inset-0 bg-black/60 backdrop-blur-md animate-in fade-in duration-200"
          />

          {/* 모달 본체 */}
          <div className="relative w-full max-w-md bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-white/10 p-6 rounded-[36px] shadow-2xl overflow-y-auto max-h-[85vh] z-10 animate-in fade-in zoom-in-95 duration-200">
            {/* 헤더 및 닫기 버튼 */}
            <div className="flex items-center justify-between mb-6 pb-2 border-b border-slate-100 dark:border-white/5">
              <div className="flex items-center gap-2">
                <div className="w-10 h-10 rounded-2xl bg-blue-600/10 flex items-center justify-center text-blue-600">
                  <ShieldCheck className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-base font-black tracking-tight text-slate-800 dark:text-white">
                    {t("tier_policy_title")}
                  </h3>
                  <p className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">
                    {t("tier_policy_subtitle")}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label={t("close")}
                onClick={() => setIsOpen(false)}
                className="w-11 h-11 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-white/5 dark:hover:bg-white/10 flex items-center justify-center text-slate-500 dark:text-slate-400 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* 등급표 구간 목록 (DB 임계값: 100, 300, 600, 800, 950) */}
            <div className="space-y-4 mb-8">
              <h4 className="text-xs font-black uppercase tracking-wider text-slate-400 px-1">
                {t("tier_ranges_title")}
              </h4>
              <div className="grid grid-cols-2 gap-2">
                <div className="p-3 bg-zinc-50 dark:bg-zinc-950/40 rounded-2xl flex items-center justify-between border border-zinc-100 dark:border-zinc-900">
                  <span className="text-[11px] font-black text-zinc-500">{t("tier_iron_label")}</span>
                  <span className="text-[11px] font-bold text-slate-400">0 - 99</span>
                </div>
                <div className="p-3 bg-orange-50/50 dark:bg-orange-950/20 rounded-2xl flex items-center justify-between border border-orange-100/40 dark:border-orange-950/10">
                  <span className="text-[11px] font-black text-orange-700">{t("tier_bronze_label")}</span>
                  <span className="text-[11px] font-bold text-slate-400">100 - 299</span>
                </div>
                <div className="p-3 bg-slate-50 dark:bg-slate-800/30 rounded-2xl flex items-center justify-between border border-slate-100 dark:border-slate-800/20">
                  <span className="text-[11px] font-black text-slate-400">{t("tier_silver_label")}</span>
                  <span className="text-[11px] font-bold text-slate-400">300 - 599</span>
                </div>
                <div className="p-3 bg-amber-50/50 dark:bg-amber-950/20 rounded-2xl flex items-center justify-between border border-amber-100/40 dark:border-amber-950/10">
                  <span className="text-[11px] font-black text-amber-500">{t("tier_gold_label")}</span>
                  <span className="text-[11px] font-bold text-slate-400">600 - 799</span>
                </div>
                <div className="p-3 bg-cyan-50/50 dark:bg-cyan-950/20 rounded-2xl flex items-center justify-between border border-cyan-100/40 dark:border-cyan-950/10">
                  <span className="text-[11px] font-black text-cyan-500">{t("tier_platinum_label")}</span>
                  <span className="text-[11px] font-bold text-slate-400">800 - 949</span>
                </div>
                <div className="p-3 bg-blue-50/50 dark:bg-blue-950/20 rounded-2xl flex items-center justify-between border border-blue-100/40 dark:border-blue-950/10">
                  <span className="text-[11px] font-black text-blue-500">{t("tier_diamond_label")}</span>
                  <span className="text-[11px] font-bold text-slate-400">950 - 1000</span>
                </div>
              </div>
              <p className="text-[10px] text-slate-400 font-bold px-1 text-center">
                {t("tier_start_note")}
              </p>
            </div>

            {/* 신용 평가 산정 규칙 (DB 트리거와 동일) */}
            <div className="space-y-4 mb-6">
              <h4 className="text-xs font-black uppercase tracking-wider text-slate-400 px-1">
                {t("tier_formula_title")}
              </h4>
              <div className="space-y-3">
                <div className="flex gap-3 p-4 bg-slate-50 dark:bg-slate-900 rounded-3xl border border-slate-100 dark:border-white/5">
                  <div className="w-8 h-8 rounded-xl bg-emerald-500/10 text-emerald-500 flex items-center justify-center shrink-0">
                    <Coins className="w-4 h-4" />
                  </div>
                  <div className="flex-1">
                    <h5 className="text-[11px] font-black text-slate-800 dark:text-white">
                      {t("tier_base_title")}
                    </h5>
                    <p className="text-[10px] text-slate-400 font-bold leading-relaxed mt-0.5">
                      {t("tier_base_desc")}
                    </p>
                  </div>
                </div>

                <div className="flex gap-3 p-4 bg-slate-50 dark:bg-slate-900 rounded-3xl border border-slate-100 dark:border-white/5">
                  <div className="w-8 h-8 rounded-xl bg-blue-500/10 text-blue-500 flex items-center justify-center shrink-0">
                    <CalendarCheck className="w-4 h-4" />
                  </div>
                  <div className="flex-1">
                    <h5 className="text-[11px] font-black text-slate-800 dark:text-white">
                      {t("tier_ontime_title")}
                    </h5>
                    <p className="text-[10px] text-slate-400 font-bold leading-relaxed mt-0.5">
                      {t("tier_ontime_desc")}
                    </p>
                  </div>
                </div>

                <div className="flex gap-3 p-4 bg-slate-50 dark:bg-slate-900 rounded-3xl border border-slate-100 dark:border-white/5">
                  <div className="w-8 h-8 rounded-xl bg-amber-500/10 text-amber-500 flex items-center justify-center shrink-0">
                    <Zap className="w-4 h-4" />
                  </div>
                  <div className="flex-1">
                    <h5 className="text-[11px] font-black text-slate-800 dark:text-white">
                      {t("tier_early_title")}
                    </h5>
                    <p className="text-[10px] text-slate-400 font-bold leading-relaxed mt-0.5">
                      {t("tier_early_desc")}
                    </p>
                  </div>
                </div>

                <div className="flex gap-3 p-4 bg-red-500/5 dark:bg-red-500/10 rounded-3xl border border-red-500/10">
                  <div className="w-8 h-8 rounded-xl bg-red-500/10 text-red-500 flex items-center justify-center shrink-0">
                    <AlertTriangle className="w-4 h-4" />
                  </div>
                  <div className="flex-1">
                    <h5 className="text-[11px] font-black text-red-500">
                      {t("tier_daily_penalty_title")}
                    </h5>
                    <p className="text-[10px] text-red-400 font-bold leading-relaxed mt-0.5">
                      {t("tier_daily_penalty_desc")}
                    </p>
                  </div>
                </div>

                <div className="flex gap-3 p-4 bg-red-500/5 dark:bg-red-500/10 rounded-3xl border border-red-500/10">
                  <div className="w-8 h-8 rounded-xl bg-red-500/10 text-red-500 flex items-center justify-center shrink-0">
                    <AlertTriangle className="w-4 h-4" />
                  </div>
                  <div className="flex-1">
                    <h5 className="text-[11px] font-black text-red-500">
                      {t("tier_overdue_penalty_title")}
                    </h5>
                    <p className="text-[10px] text-red-400 font-bold leading-relaxed mt-0.5">
                      {t("tier_overdue_penalty_desc")}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* 닫기 버튼 */}
            <Button
              type="button"
              onClick={() => setIsOpen(false)}
              className="w-full h-14 bg-blue-600 hover:bg-blue-700 text-white rounded-[20px] font-black"
            >
              {t("tier_guide_done")}
            </Button>
          </div>
        </div>
      )}
    </>
  );
}
