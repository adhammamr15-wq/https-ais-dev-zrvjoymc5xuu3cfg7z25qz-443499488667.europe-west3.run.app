import { Building2, MessageSquareWarning, Send, Shield } from 'lucide-react';
import { useState } from 'react';
import {
  COMPLAINT_STATUS_LABELS,
  COMPLAINT_TOPIC_LABELS,
  type Complaint,
  type ComplaintStatusKey,
  type ComplaintTopic,
  type ComplaintType,
  type Order,
  type Restaurant,
} from '../../../shared-backend/types.ts';
import { apiRequest } from '../../lib/api.ts';
import { formatDateTime } from '../../lib/format.ts';

interface Props {
  restaurants: Restaurant[];
  orders: Order[];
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

function normStatus(s: Complaint['status']): ComplaintStatusKey {
  if (s === 'new' || s === 'مفتوحة') return 'new';
  if (s === 'under_review' || s === 'قيد المعالجة') return 'under_review';
  if (s === 'replied') return 'replied';
  if (s === 'resolved' || s === 'تم الحل') return 'resolved';
  return 'new';
}

export function CustomerComplaintsPanel({
  restaurants,
  orders,
  complaints,
  onUpdated,
  onToast,
}: Props) {
  const [complaintType, setComplaintType] = useState<ComplaintType>('restaurant');
  const [restaurantId, setRestaurantId] = useState('');
  const [orderId, setOrderId] = useState('');
  const [topic, setTopic] = useState<ComplaintTopic>('app');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const matchingOrders = restaurantId
    ? orders.filter((o) => o.restaurantId === restaurantId)
    : orders;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (complaintType === 'restaurant' && !restaurantId) {
      onToast('يرجى اختيار المطعم المقصود بالشكوى.');
      return;
    }
    setSubmitting(true);
    try {
      await apiRequest('customer', '/api/customer/complaints', {
        method: 'POST',
        body: JSON.stringify({
          complaintType,
          restaurantId: complaintType === 'restaurant' ? restaurantId : undefined,
          orderId: complaintType === 'restaurant' && orderId ? orderId : undefined,
          topic: complaintType === 'platform' ? topic : undefined,
          subject: subject.trim(),
          message: message.trim(),
        }),
      });
      setSubject('');
      setMessage('');
      setOrderId('');
      await onUpdated();
      onToast(
        complaintType === 'restaurant'
          ? 'تم إرسال شكواك مباشرة إلى المطعم المحدد.'
          : 'تم إرسال شكواك مباشرة إلى إدارة منصة مطاعم مصر.'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'تعذر إرسال الشكوى.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-2xl border border-[#E4E2DC] p-6 space-y-4"
      >
        <div className="space-y-1">
          <h3 className="font-display font-bold text-xl flex items-center gap-2">
            <MessageSquareWarning className="w-5 h-5 text-[#B85A14]" />
            <span>تقديم شكوى أو طلب دعم</span>
          </h3>
          <p className="text-xs text-[#5B5E63]">
            اختر نوع الشكوى لتصل مباشرة إلى الجهة المختصة بحلها.
          </p>
        </div>

        {/* Two clear complaint choices */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => {
              setComplaintType('restaurant');
              setOrderId('');
            }}
            className={`text-right p-4 rounded-xl border transition-all cursor-pointer ${
              complaintType === 'restaurant'
                ? 'border-[#B85A14] bg-[#FFF7ED]'
                : 'border-[#E4E2DC] bg-[#FAFAF8] hover:border-[#DBD8D0]'
            }`}
          >
            <div className="flex items-center gap-2 font-bold text-sm text-[#111315]">
              <Building2 className="w-4 h-4 text-[#B85A14]" />
              <span>شكوى عن مطعم</span>
            </div>
            <p className="text-[11px] text-[#5B5E63] mt-1">
              الجهة المسؤولة: إدارة المطعم المحدد فقط (مع إشراف المنصة).
            </p>
          </button>

          <button
            type="button"
            onClick={() => {
              setComplaintType('platform');
              setOrderId('');
            }}
            className={`text-right p-4 rounded-xl border transition-all cursor-pointer ${
              complaintType === 'platform'
                ? 'border-[#0F766E] bg-[#EDF7F5]'
                : 'border-[#E4E2DC] bg-[#FAFAF8] hover:border-[#DBD8D0]'
            }`}
          >
            <div className="flex items-center gap-2 font-bold text-sm text-[#111315]">
              <Shield className="w-4 h-4 text-[#0F766E]" />
              <span>شكوى عن المنصة</span>
            </div>
            <p className="text-[11px] text-[#5B5E63] mt-1">
              الجهة المسؤولة: إدارة منصة مطاعم مصر فقط (خاصة تمامًا ولا تظهر للمطاعم).
            </p>
          </button>
        </div>

        {complaintType === 'restaurant' ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#5B5E63] mb-1">اختر المطعم *</label>
              <select
                required
                value={restaurantId}
                onChange={(e) => {
                  setRestaurantId(e.target.value);
                  setOrderId('');
                }}
                className="w-full h-10 rounded-xl border border-[#DBD8D0] px-3 text-sm bg-white"
              >
                <option value="">اختر المطعم...</option>
                {restaurants.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5B5E63] mb-1">رقم الطلب (اختياري)</label>
              <select
                value={orderId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setOrderId(nextId);
                  const found = orders.find((o) => o.id === nextId);
                  if (found && !restaurantId) setRestaurantId(found.restaurantId);
                }}
                className="w-full h-10 rounded-xl border border-[#DBD8D0] px-3 text-sm bg-white"
              >
                <option value="">بدون طلب محدد</option>
                {matchingOrders.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.orderNumber} — {o.restaurantName}
                  </option>
                ))}
              </select>
            </div>
          </div>
        ) : (
          <div>
            <label className="block text-xs font-semibold text-[#5B5E63] mb-1">موضوع الشكوى *</label>
            <select
              value={topic}
              onChange={(e) => setTopic(e.target.value as ComplaintTopic)}
              className="w-full h-10 rounded-xl border border-[#DBD8D0] px-3 text-sm bg-white"
            >
              {(Object.entries(COMPLAINT_TOPIC_LABELS) as Array<[ComplaintTopic, string]>).map(
                ([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                )
              )}
            </select>
          </div>
        )}

        <input
          required
          minLength={3}
          placeholder="عنوان الشكوى باختصار"
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          className="w-full rounded-xl border border-[#DBD8D0] px-3.5 py-2.5 text-sm"
        />
        <textarea
          required
          minLength={5}
          rows={4}
          placeholder="اشرح التفاصيل لنساعدك بأسرع وقت..."
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          className="w-full rounded-xl border border-[#DBD8D0] px-3.5 py-2.5 text-sm"
        />
        <button
          type="submit"
          disabled={submitting}
          className="w-full h-11 rounded-xl bg-[#111315] text-white text-sm font-semibold hover:bg-[#B85A14] transition-colors inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
        >
          <Send className="w-4 h-4" />
          <span>{submitting ? 'جارٍ الإرسال...' : 'إرسال الشكوى'}</span>
        </button>
      </form>

      {/* Customer's own complaints history */}
      {complaints.length > 0 && (
        <div className="bg-white rounded-2xl border border-[#E4E2DC] p-6 space-y-4">
          <h4 className="font-display font-bold text-lg">سجل شكاويك ({complaints.length})</h4>
          <div className="space-y-3">
            {complaints.map((cmp) => {
              const st = normStatus(cmp.status);
              const isRest = (cmp.complaintType || (cmp.restaurantId ? 'restaurant' : 'platform')) === 'restaurant';
              return (
                <div key={cmp.id} className="rounded-xl border border-[#E4E2DC] bg-[#FAFAF8] p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-sm">{cmp.subject}</span>
                      <span className={`px-2 py-0.5 rounded-lg text-[11px] font-bold ${STATUS_STYLE[st]}`}>
                        {COMPLAINT_STATUS_LABELS[st]}
                      </span>
                      <span className="px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-white border border-[#E4E2DC] text-[#5B5E63]">
                        {isRest
                          ? `مطعم: ${cmp.restaurantName || '—'}`
                          : `المنصة: ${cmp.topic ? COMPLAINT_TOPIC_LABELS[cmp.topic] : 'عام'}`}
                      </span>
                    </div>
                    <span className="text-[11px] text-[#5B5E63]">{formatDateTime(cmp.createdAt)}</span>
                  </div>
                  <p className="text-xs text-[#3C3F44] whitespace-pre-wrap">{cmp.message}</p>
                  {cmp.replies && cmp.replies.length > 0 && (
                    <div className="space-y-1.5 pt-1">
                      {cmp.replies.map((r) => (
                        <div key={r.id} className="rounded-lg bg-[#ECFDF5] border border-[#D1FAE5] p-2.5 text-xs space-y-0.5">
                          <div className="font-bold text-[#065F46] flex justify-between">
                            <span>{r.authorRole === 'admin' ? 'رد إدارة المنصة' : `رد ${cmp.restaurantName || 'المطعم'}`}</span>
                            <span>{formatDateTime(r.createdAt)}</span>
                          </div>
                          <div className="text-[#111315] whitespace-pre-wrap">{r.message}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
