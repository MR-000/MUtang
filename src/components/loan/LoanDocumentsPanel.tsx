'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/lib/supabase';
import { bffGet, bffPost } from '@/lib/bff-client';
import { compressImage } from '@/lib/kyc';
import { DOC_DEFINITIONS, type DocType } from '@/lib/loan-contract';

type Lang = 'en' | 'tl' | 'ko' | 'zh' | 'ja';

interface LoanDoc {
  id: string;
  doc_type: DocType;
  status: 'submitted' | 'accepted' | 'rejected' | string;
  file_name?: string;
  review_note?: string | null;
  signed_url?: string | null;
  created_at?: string;
}

interface DocsResponse {
  required: DocType[];
  documents: LoanDoc[];
  missing: DocType[];
}

const T: Record<Lang, Record<string, string>> = {
  en: {
    title: 'Required Documents', progress: 'Approved', loading: 'Loading...', none: 'No documents required.',
    notSubmitted: 'Not submitted', submitted: 'Submitted', accepted: 'Approved', rejected: 'Rejected',
    auto: 'Provided automatically as contract PDF', choose: 'Choose file', upload: 'Uploading...', view: 'View',
    approve: 'Approve', reject: 'Reject', reason: 'Rejection reason', confirm: 'Confirm rejection', cancel: 'Cancel',
    allDone: 'All required documents are approved. You can proceed to the transfer step.',
    tooBig: 'File must be 10MB or smaller.', badType: 'Only JPG, PNG, WEBP or PDF files are allowed.',
    okUpload: 'Document uploaded.', okReview: 'Review saved.', fail: 'Failed', waiting: 'Waiting for the borrower to upload.',
  },
  tl: {
    title: 'Mga Kinakailangang Dokumento', progress: 'Aprubado', loading: 'Naglo-load...', none: 'Walang kinakailangang dokumento.',
    notSubmitted: 'Hindi pa naisumite', submitted: 'Naisumite', accepted: 'Aprubado', rejected: 'Tinanggihan',
    auto: 'Awtomatikong ibinibigay bilang contract PDF', choose: 'Pumili ng file', upload: 'Ina-upload...', view: 'Tingnan',
    approve: 'Aprubahan', reject: 'Tanggihan', reason: 'Dahilan ng pagtanggi', confirm: 'Kumpirmahin', cancel: 'Kanselahin',
    allDone: 'Aprubado na ang lahat ng dokumento. Maaari nang ituloy ang pagpapadala ng pera.',
    tooBig: 'Hindi dapat lumampas sa 10MB ang file.', badType: 'JPG, PNG, WEBP o PDF lamang.',
    okUpload: 'Na-upload ang dokumento.', okReview: 'Nai-save ang review.', fail: 'Nabigo', waiting: 'Naghihintay sa upload ng borrower.',
  },
  ko: {
    title: '요구 서류', progress: '승인', loading: '불러오는 중...', none: '요구된 서류가 없습니다.',
    notSubmitted: '미제출', submitted: '제출됨', accepted: '승인', rejected: '반려',
    auto: '계약서 PDF 로 자동 제공', choose: '파일 선택', upload: '업로드 중...', view: '열람',
    approve: '승인', reject: '반려', reason: '반려 사유', confirm: '반려 확정', cancel: '취소',
    allDone: '요구한 서류가 모두 승인되었습니다. 송금 단계로 진행할 수 있습니다.',
    tooBig: '파일은 10MB 이하여야 합니다.', badType: 'JPG, PNG, WEBP, PDF 파일만 가능합니다.',
    okUpload: '서류를 업로드했습니다.', okReview: '검토 결과를 저장했습니다.', fail: '실패', waiting: '채무자의 업로드를 기다리는 중입니다.',
  },
  zh: {
    title: '所需文件', progress: '已批准', loading: '加载中...', none: '无需提交文件。',
    notSubmitted: '未提交', submitted: '已提交', accepted: '已批准', rejected: '已驳回',
    auto: '以合同PDF自动提供', choose: '选择文件', upload: '上传中...', view: '查看',
    approve: '批准', reject: '驳回', reason: '驳回原因', confirm: '确认驳回', cancel: '取消',
    allDone: '所有所需文件均已批准，可以进入转账步骤。',
    tooBig: '文件不得超过10MB。', badType: '仅支持JPG、PNG、WEBP或PDF。',
    okUpload: '文件已上传。', okReview: '审核已保存。', fail: '失败', waiting: '等待借款人上传。',
  },
  ja: {
    title: '必要書類', progress: '承認済み', loading: '読み込み中...', none: '必要な書類はありません。',
    notSubmitted: '未提出', submitted: '提出済み', accepted: '承認', rejected: '差し戻し',
    auto: '契約書PDFとして自動提供', choose: 'ファイルを選択', upload: 'アップロード中...', view: '閲覧',
    approve: '承認', reject: '差し戻し', reason: '差し戻し理由', confirm: '差し戻しを確定', cancel: 'キャンセル',
    allDone: '必要な書類はすべて承認されました。送金ステップに進めます。',
    tooBig: 'ファイルは10MB以下にしてください。', badType: 'JPG、PNG、WEBP、PDFのみ可能です。',
    okUpload: '書類をアップロードしました。', okReview: 'レビューを保存しました。', fail: '失敗', waiting: '借り手のアップロード待ちです。',
  },
};

const ALLOWED = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
const MAX_BYTES = 10 * 1024 * 1024;

function pickLang(l: string | undefined): Lang {
  return (['en', 'tl', 'ko', 'zh', 'ja'] as string[]).includes(l || '') ? (l as Lang) : 'en';
}

const btn =
  'min-h-[44px] rounded-lg px-4 text-sm font-medium disabled:opacity-50';

export default function LoanDocumentsPanel({
  loanId,
  role,
  onChanged,
}: {
  loanId: string;
  role: 'lender' | 'borrower';
  onChanged?: () => void;
}) {
  const { language, user } = useAuth();
  const L = T[pickLang(language)];
  const lang = pickLang(language);

  const [data, setData] = useState<DocsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await bffGet<DocsResponse>(`/api/bff/loan-documents?loan_id=${encodeURIComponent(loanId)}`);
      setData({
        required: res.required ?? [],
        documents: res.documents ?? [],
        missing: res.missing ?? [],
      });
    } catch (e: any) {
      toast.error(`${L.fail}: ${e?.message ?? ''}`);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loanId]);

  useEffect(() => {
    load();
  }, [load]);

  const defOf = (t: DocType) => DOC_DEFINITIONS.find((d) => d.type === t);
  const nameOf = (t: DocType) => {
    const d = defOf(t);
    if (!d) return t;
    return lang === 'ko' ? `${d.en} (${d.ko})` : d.en;
  };

  const handleFile = async (docType: DocType, file: File | undefined) => {
    if (!file || !user) return;
    if (!ALLOWED.includes(file.type)) return toast.error(L.badType);
    if (file.size > MAX_BYTES) return toast.error(L.tooBig);

    setBusy(docType);
    const toastId = toast.loading(L.upload);
    try {
      let body: Blob = file;
      let ext = file.type === 'application/pdf' ? 'pdf' : file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
      let mime = file.type;
      if (file.type.startsWith('image/')) {
        body = await compressImage(file);
        mime = body.type || 'image/jpeg';
        ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
      }
      const path = `${loanId}/${user.id}/${docType}_${Date.now()}.${ext}`;
      const { error: upErr } = await supabase.storage
        .from('loan-documents')
        .upload(path, body, { contentType: mime, upsert: false });
      if (upErr) throw upErr;

      await bffPost('/api/bff/loan-documents', {
        action: 'register',
        loan_id: loanId,
        doc_type: docType,
        file_path: path,
        file_name: file.name,
        mime_type: mime,
        file_size: body.size,
      });
      toast.success(L.okUpload, { id: toastId });
      await load();
      onChanged?.();
    } catch (e: any) {
      toast.error(`${L.fail}: ${e?.message ?? ''}`, { id: toastId });
    } finally {
      setBusy(null);
    }
  };

  const review = async (docId: string, status: 'accepted' | 'rejected', reviewNote?: string) => {
    setBusy(docId);
    try {
      await bffPost('/api/bff/loan-documents', {
        action: 'review',
        document_id: docId,
        status,
        review_note: reviewNote || undefined,
      });
      toast.success(L.okReview);
      setRejectingId(null);
      setNote('');
      await load();
      onChanged?.();
    } catch (e: any) {
      toast.error(`${L.fail}: ${e?.message ?? ''}`);
    } finally {
      setBusy(null);
    }
  };

  if (loading) return <p className="text-sm text-slate-600 dark:text-slate-300">{L.loading}</p>;
  if (!data || data.required.length === 0)
    return <p className="text-sm text-slate-600 dark:text-slate-300">{L.none}</p>;

  // 문서 종류별 가장 최근 제출본
  const latest = (t: DocType): LoanDoc | undefined =>
    data.documents
      .filter((d) => d.doc_type === t)
      .sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''))[0];

  const uploadable = data.required.filter((t) => !defOf(t)?.systemGenerated);
  const total = data.required.length;
  const approved = data.required.filter((t) => {
    if (defOf(t)?.systemGenerated) return true;
    return latest(t)?.status === 'accepted';
  }).length;
  const allDone = approved === total && uploadable.length >= 0;

  const badge = (status: string | undefined) => {
    const fallback = { label: L.notSubmitted ?? 'Not submitted', cls: 'bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-100' };
    const map: Record<string, { label: string; cls: string }> = {
      none: fallback,
      submitted: { label: L.submitted ?? 'Submitted', cls: 'bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-100' },
      accepted: { label: L.accepted ?? 'Approved', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-100' },
      rejected: { label: L.rejected ?? 'Rejected', cls: 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-100' },
    };
    const m = map[status || 'none'] ?? fallback;
    return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${m.cls}`}>{m.label}</span>;
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h4 className="text-base font-semibold text-slate-900 dark:text-slate-100">{L.title}</h4>
        <span className="text-sm text-slate-600 dark:text-slate-300">
          {L.progress} {approved} / {total}
        </span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
        <div className="h-full bg-emerald-500" style={{ width: `${total ? (approved / total) * 100 : 0}%` }} />
      </div>

      {allDone && (
        <div className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900 dark:border-emerald-700 dark:bg-emerald-950 dark:text-emerald-200">
          {L.allDone}
        </div>
      )}

      <ul className="space-y-2">
        {data.required.map((t) => {
          const def = defOf(t);
          if (def?.systemGenerated) {
            return (
              <li key={t} className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{nameOf(t)}</p>
                <p className="text-xs text-slate-600 dark:text-slate-400">{L.auto}</p>
              </li>
            );
          }
          const doc = latest(t);
          const canUpload = role === 'borrower' && doc?.status !== 'accepted';
          return (
            <li key={t} className="space-y-2 rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{nameOf(t)}</p>
                {badge(doc?.status)}
              </div>
              {doc?.file_name && (
                <p className="break-all text-xs text-slate-600 dark:text-slate-400">{doc.file_name}</p>
              )}
              {doc?.status === 'rejected' && doc.review_note && (
                <p className="text-xs text-red-700 dark:text-red-300">
                  {L.reason}: {doc.review_note}
                </p>
              )}

              {canUpload && (
                <label
                  className={`${btn} inline-flex cursor-pointer items-center bg-blue-600 text-white hover:bg-blue-700 ${
                    busy === t ? 'pointer-events-none opacity-50' : ''
                  }`}
                >
                  {busy === t ? L.upload : L.choose}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                    className="hidden"
                    disabled={busy === t}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      handleFile(t, f);
                    }}
                  />
                </label>
              )}

              {role === 'lender' && !doc && (
                <p className="text-xs text-slate-500 dark:text-slate-400">{L.waiting}</p>
              )}

              {role === 'lender' && doc && (
                <div className="space-y-2">
                  <div className="flex flex-wrap gap-2">
                    {doc.signed_url && (
                      <a
                        href={doc.signed_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`${btn} inline-flex items-center border border-slate-300 text-slate-800 hover:bg-slate-100 dark:border-slate-600 dark:text-slate-100 dark:hover:bg-slate-800`}
                      >
                        {L.view}
                      </a>
                    )}
                    {doc.status !== 'accepted' && (
                      <button
                        type="button"
                        disabled={busy === doc.id}
                        onClick={() => review(doc.id, 'accepted')}
                        className={`${btn} bg-emerald-600 text-white hover:bg-emerald-700`}
                      >
                        {L.approve}
                      </button>
                    )}
                    {doc.status !== 'rejected' && (
                      <button
                        type="button"
                        disabled={busy === doc.id}
                        onClick={() => {
                          setRejectingId(rejectingId === doc.id ? null : doc.id);
                          setNote('');
                        }}
                        className={`${btn} bg-red-600 text-white hover:bg-red-700`}
                      >
                        {L.reject}
                      </button>
                    )}
                  </div>
                  {rejectingId === doc.id && (
                    <div className="space-y-2">
                      <textarea
                        rows={2}
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        placeholder={L.reason}
                        className="w-full rounded-lg border border-slate-300 bg-white p-2 text-base text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={busy === doc.id}
                          onClick={() => review(doc.id, 'rejected', note.trim())}
                          className={`${btn} bg-red-600 text-white hover:bg-red-700`}
                        >
                          {L.confirm}
                        </button>
                        <button
                          type="button"
                          onClick={() => setRejectingId(null)}
                          className={`${btn} border border-slate-300 text-slate-800 dark:border-slate-600 dark:text-slate-100`}
                        >
                          {L.cancel}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
