import { MessageSquareWarning, Send } from 'lucide-react';
import { useState } from 'react';
import {
  COMPLAINT_STATUS_LABELS,
  type Complaint,
  type ComplaintStatusKey,
} from '../../../shared-backend/types.ts';
import { apiRequest } from '../lib/api.ts';
import { formatDateTime } from '../lib/format.ts';

interface Props {
  complaints: Complaint[];
  onUpdated: () => Promise<void> | void;
  onToast: (msg: string) => void;
}

const STATUS_STYLE: Record<ComplaintStatusKey, string> = {
  new: 'bg-[#FEF2F2] text-[#B91C1C]',
  under_review: 'bg-[#FFF7ED] text-[#B85A14]',
  replied: 'bg-[#EFF6FF] text-[#1D4ED8]',
  resolved: 'bg-[#EDF7F5] text-[#0F766E]',
};

function normalizeStatus(status: Complaint['status']): ComplaintStatusKey {
  if (status === 'new' || status === 'مفتوحة') return 'new';
  if (status === 'under_review' || status === 'قيد المعالجة') return 'under_review';
  if (status === 'replied') return 'replied';
  if (status === 'resolved' || status === 'تم الحل') return 'resolved';
  return 'new';
}

export function RestaurantComplaintsSection({ complaints, onUpdated, onToast }: Props) {
  const [filter, setFilter] = useState<'all' | ComplaintStatusKey>('all');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const visible = complaints.filter((c) => {
    if (filter === 'all') return true;
    return normalizeStatus(c.status) === filter;
  });

  const handleReply = async (complaintId: string) => {
    const message = (replyDrafts[complaintId] || '').trim();
    if (message.length < 2) {
      onToast('اكتب ردًا واضحًا للعميل قبل الإرسال.');
      return;
    }
    setBusyId(complaintId);
    try {
      await apiRequest('restaurant', `/api/restaurant/complaints/${complaintId}/reply`, {
        method: 'POST',
        body: JSON.stringify({ message }),
      });
      setReplyDrafts((prev) => ({ ...prev, [complaintId]: '' }));
      await onUpdated();
      onToast('تم إرسال ردك للعميل وإشعاره بنجاح.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'تعذر إرسال الرد.');
    } finally {
      setBusyId(null);
    }
  };

  const handleStatusChange = async (complaintId: string, nextStatus: ComplaintStatusKey) => {
    setBusyId(complaintId);
    try {
      await apiRequest('restaurant', `/api/restaurant/complaints/${complaintId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      await onUpdated();
      onToast(`تم تحديث حالة الشكوى إلى "${COMPLAINT_STATUS_LABELS[nextStatus]}".`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'تعذر تحديث حالة الشكوى.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5 max-w-4xl">
      <div className="bg-white rounded-2xl border border-[#E4E2DC] p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display font-bold text-xl flex items-center gap-2">
            <MessageSquareWarning className="w-5 h-5 text-[#B85A14]" />
            <span>شكاوى عملاء مطعمك</span>
          </h2>
          <p className="text-xs text-[#5B5E63] mt-1">
            تظهر هنا الشكاوى الموجهة لمطعمك فقط. ردك يصل مباشرة إلى العميل ويُحفظ كامل سجل الردود والحالات.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(['all', 'new', 'under_review', 'replied', 'resolved'] as const).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                filter === key
                  ? 'bg-[#111315] text-white'
                  : 'bg-[#F6F6F3] text-[#5B5E63] hover:text-[#111315]'
              }`}
            >
              {key === 'all' ? `الكل (${complaints.length})` : COMPLAINT_STATUS_LABELS[key]}
            </button>
          ))}
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#E4E2DC] p-10 text-center text-sm text-[#5B5E63]">
          لا توجد شكاوى في هذا التصنيف حاليًا.
        </div>
      ) : (
        <div className="space-y-4">
          {visible.map((cmp) => {
            const st = normalizeStatus(cmp.status);
            return (
              <div key={cmp.id} className="bg-white rounded-2xl border border-[#E4E2DC] p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-base">{cmp.subject}</span>
                      <span className={`px-2.5 py-0.5 rounded-lg text-xs font-bold ${STATUS_STYLE[st]}`}>
                        {COMPLAINT_STATUS_LABELS[st]}
                      </span>
                      {cmp.orderNumber && (
                        <code className="px-2 py-0.5 rounded bg-[#FAFAF8] border border-[#DBD8D0] text-xs font-mono font-bold">
                          {cmp.orderNumber}
                        </code>
                      )}
                    </div>
                    <div className="text-xs text-[#5B5E63]">
                      العميل: {cmp.customerName} · {formatDateTime(cmp.createdAt)}
                    </div>
                  </div>
                  <select
                    value={st}
                    disabled={busyId === cmp.id}
                    onChange={(e) => handleStatusChange(cmp.id, e.target.value as ComplaintStatusKey)}
                    className="h-9 rounded-lg border border-[#DBD8D0] px-2.5 text-xs font-semibold bg-[#FAFAF8]"
                  >
                    <option value="new">جديدة</option>
                    <option value="under_review">قيد المراجعة</option>
                    <option value="replied">تم الرد</option>
                    <option value="resolved">تم الحل</option>
                  </select>
                </div>

                <div className="rounded-xl bg-[#FAFAF8] border border-[#E4E2DC] p-3.5 text-sm text-[#111315] whitespace-pre-wrap">
                  {cmp.message}
                </div>

                {/* Reply Thread */}
                {cmp.replies && cmp.replies.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-xs font-bold text-[#5B5E63]">سجل الردود ({cmp.replies.length})</div>
                    {cmp.replies.map((rep) => (
                      <div key={rep.id} className="rounded-xl border border-[#D1FAE5] bg-[#ECFDF5] p-3 text-sm space-y-1">
                        <div className="flex items-center justify-between text-[11px] text-[#065F46] font-semibold">
                          <span>{rep.authorName}</span>
                          <span>{formatDateTime(rep.createdAt)}</span>
                        </div>
                        <div className="whitespace-pre-wrap text-[#111315]">{rep.message}</div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Status History */}
                {cmp.statusHistory && cmp.statusHistory.length > 0 && (
                  <details className="text-xs text-[#5B5E63]">
                    <summary className="cursor-pointer font-semibold hover:text-[#111315]">
                      سجل تغييرات الحالة ({cmp.statusHistory.length})
                    </summary>
                    <div className="mt-2 space-y-1 pr-3 border-r-2 border-[#E4E2DC]">
                      {cmp.statusHistory.map((h, idx) => (
                        <div key={idx}>
                          {h.label} — بواسطة {h.changedByName} ({formatDateTime(h.at)})
                        </div>
                      ))}
                    </div>
                  </details>
                )}

                {/* Reply Composer */}
                <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-[#F0EFEA]">
                  <input
                    placeholder="اكتب ردك المباشر للعميل..."
                    value={replyDrafts[cmp.id] || ''}
                    onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [cmp.id]: e.target.value }))}
                    className="flex-1 h-10 rounded-xl border border-[#DBD8D0] px-3 text-sm"
                  />
                  <button
                    type="button"
                    disabled={busyId === cmp.id}
                    onClick={() => handleReply(cmp.id)}
                    className="h-10 px-4 rounded-xl bg-[#111315] hover:bg-[#B85A14] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>إرسال الرد</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
