import { Eye, MessageSquareWarning, Send } from 'lucide-react';
import { useState } from 'react';
import {
  COMPLAINT_STATUS_LABELS,
  COMPLAINT_TOPIC_LABELS,
  type Complaint,
  type ComplaintStatusKey,
} from '../../../shared-backend/types.ts';
import { apiRequest } from '../lib/api.ts';
import { formatDateTime } from '../lib/format.ts';

interface Props {
  platformComplaints: Complaint[];
  restaurantComplaints: Complaint[];
  onUpdated: () => Promise<void> | void;
  onToast: (msg: string) => void;
}

const STATUS_BADGE: Record<ComplaintStatusKey, string> = {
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

export function AdminComplaintsSection({
  platformComplaints,
  restaurantComplaints,
  onUpdated,
  onToast,
}: Props) {
  const [tab, setTab] = useState<'platform' | 'restaurant'>('platform');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const handleReply = async (id: string) => {
    const message = (replyDrafts[id] || '').trim();
    if (message.length < 2) {
      onToast('اكتب ردًا واضحًا للعميل أولًا.');
      return;
    }
    setBusyId(id);
    try {
      await apiRequest('admin', `/api/admin/complaints/${id}/reply`, {
        method: 'POST',
        body: JSON.stringify({ message }),
      });
      setReplyDrafts((prev) => ({ ...prev, [id]: '' }));
      await onUpdated();
      onToast('تم إرسال رد الإدارة للعميل بنجاح.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'تعذر إرسال الرد.');
    } finally {
      setBusyId(null);
    }
  };

  const handleStatus = async (id: string, status: ComplaintStatusKey) => {
    setBusyId(id);
    try {
      await apiRequest('admin', `/api/admin/complaints/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await onUpdated();
      onToast(`تم تحديث الحالة إلى "${COMPLAINT_STATUS_LABELS[status]}".`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'تعذر تحديث الحالة.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-[#E2E4E9] p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display font-bold text-lg flex items-center gap-2">
            <MessageSquareWarning className="w-4 h-4 text-[#B85A14]" />
            <span>الشكاوى المفصولة</span>
          </h2>
          <p className="text-xs text-[#5B5E63] mt-0.5">
            شكاوى المنصة تُدار وتُرد عليها هنا حصريًا. شكاوى المطاعم تظهر للمتابعة والإشراف فقط والرد عليها مسؤولية المطعم.
          </p>
        </div>
        <div className="inline-flex p-1 rounded-xl bg-[#F4F5F7] border border-[#E2E4E9] gap-1">
          <button
            type="button"
            onClick={() => setTab('platform')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
              tab === 'platform' ? 'bg-[#0F141A] text-white' : 'text-[#5B5E63]'
            }`}
          >
            شكاوى المنصة ({platformComplaints.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('restaurant')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1 cursor-pointer ${
              tab === 'restaurant' ? 'bg-[#0F141A] text-white' : 'text-[#5B5E63]'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>شكاوى المطاعم — متابعة فقط ({restaurantComplaints.length})</span>
          </button>
        </div>
      </div>

      {tab === 'platform' ? (
        platformComplaints.length === 0 ? (
          <div className="bg-white rounded-2xl border border-[#E2E4E9] p-8 text-center text-sm text-[#5B5E63]">
            لا توجد شكاوى خاصة بالمنصة حاليًا.
          </div>
        ) : (
          <div className="space-y-3">
            {platformComplaints.map((cmp) => {
              const st = normalizeStatus(cmp.status);
              return (
                <div key={cmp.id} className="bg-white rounded-2xl border border-[#E2E4E9] p-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <strong className="text-sm">{cmp.subject}</strong>
                        <span className={`px-2 py-0.5 rounded-lg text-[11px] font-bold ${STATUS_BADGE[st]}`}>
                          {COMPLAINT_STATUS_LABELS[st]}
                        </span>
                        {cmp.topic && (
                          <span className="px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-[#F4F5F7] text-[#3C3F44]">
                            {COMPLAINT_TOPIC_LABELS[cmp.topic] || cmp.topic}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-[#5B5E63] mt-1">
                        العميل: {cmp.customerName} · {formatDateTime(cmp.createdAt)}
                      </div>
                    </div>
                    <select
                      value={st}
                      disabled={busyId === cmp.id}
                      onChange={(e) => handleStatus(cmp.id, e.target.value as ComplaintStatusKey)}
                      className="h-9 rounded-lg border border-[#D4D7DD] px-2.5 text-xs font-semibold bg-[#F8F9FB]"
                    >
                      <option value="new">جديدة</option>
                      <option value="under_review">قيد المراجعة</option>
                      <option value="replied">تم الرد</option>
                      <option value="resolved">تم الحل</option>
                    </select>
                  </div>
                  <div className="text-sm bg-[#F8F9FB] border border-[#E2E4E9] rounded-xl p-3 whitespace-pre-wrap">
                    {cmp.message}
                  </div>
                  {cmp.replies && cmp.replies.length > 0 && (
                    <div className="space-y-1.5">
                      {cmp.replies.map((r) => (
                        <div key={r.id} className="rounded-xl bg-[#ECFDF5] border border-[#D1FAE5] p-2.5 text-xs space-y-0.5">
                          <div className="font-bold text-[#065F46] flex justify-between">
                            <span>{r.authorName} (الإدارة)</span>
                            <span>{formatDateTime(r.createdAt)}</span>
                          </div>
                          <div className="text-[#111315] whitespace-pre-wrap">{r.message}</div>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      placeholder="رد إدارة المنصة على العميل..."
                      value={replyDrafts[cmp.id] || ''}
                      onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [cmp.id]: e.target.value }))}
                      className="flex-1 h-9 rounded-xl border border-[#D4D7DD] px-3 text-xs"
                    />
                    <button
                      type="button"
                      disabled={busyId === cmp.id}
                      onClick={() => handleReply(cmp.id)}
                      className="h-9 px-4 rounded-xl bg-[#0F141A] hover:bg-[#B85A14] text-white text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-60"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>إرسال رد</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : restaurantComplaints.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#E2E4E9] p-8 text-center text-sm text-[#5B5E63]">
          لا توجد شكاوى موجهة للمطاعم حاليًا.
        </div>
      ) : (
        <div className="space-y-3">
          {restaurantComplaints.map((cmp) => {
            const st = normalizeStatus(cmp.status);
            return (
              <div key={cmp.id} className="bg-white rounded-2xl border border-[#E2E4E9] p-5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="text-sm">{cmp.subject}</strong>
                    <span className={`px-2 py-0.5 rounded-lg text-[11px] font-bold ${STATUS_BADGE[st]}`}>
                      {COMPLAINT_STATUS_LABELS[st]}
                    </span>
                    <span className="px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-[#F4F5F7] text-[#0F141A]">
                      {cmp.restaurantName || 'مطعم'}
                    </span>
                    {cmp.orderNumber && (
                      <code className="px-1.5 py-0.5 rounded bg-[#F8F9FB] border border-[#D4D7DD] text-[11px] font-mono">
                        {cmp.orderNumber}
                      </code>
                    )}
                  </div>
                  <span className="text-[11px] font-semibold text-[#5B5E63] inline-flex items-center gap-1">
                    <Eye className="w-3 h-3" />
                    <span>للمتابعة فقط — يُرد عليها من المطعم</span>
                  </span>
                </div>
                <div className="text-xs text-[#5B5E63]">
                  العميل: {cmp.customerName} · {formatDateTime(cmp.createdAt)}
                </div>
                <div className="text-sm bg-[#F8F9FB] border border-[#E2E4E9] rounded-xl p-3 whitespace-pre-wrap">
                  {cmp.message}
                </div>
                {cmp.replies && cmp.replies.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    <div className="text-[11px] font-bold text-[#5B5E63]">ردود المطعم:</div>
                    {cmp.replies.map((r) => (
                      <div key={r.id} className="rounded-xl bg-[#F4F5F7] border border-[#E2E4E9] p-2.5 text-xs space-y-0.5">
                        <div className="font-bold flex justify-between">
                          <span>{r.authorName}</span>
                          <span className="text-[#5B5E63]">{formatDateTime(r.createdAt)}</span>
                        </div>
                        <div className="whitespace-pre-wrap">{r.message}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
