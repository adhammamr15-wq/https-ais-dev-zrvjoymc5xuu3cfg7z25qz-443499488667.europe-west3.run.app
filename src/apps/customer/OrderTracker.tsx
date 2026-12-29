import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, Printer, RotateCcw, ShieldCheck, XCircle } from 'lucide-react';
import type { Order, UserRole } from '../../../shared-backend/types.ts';
import {
  formatDateTime,
  formatEgp,
  STATUS_LABELS_AR,
  STATUS_TONE,
  TRACKING_STEPS,
} from '../../lib/format.ts';

const ROLE_LABELS_AR: Partial<Record<UserRole, string>> = {
  customer: 'العميل',
  restaurant_owner: 'صاحب المطعم',
  restaurant_manager: 'مدير المطعم',
  restaurant_staff: 'موظف المطعم',
  admin: 'إدارة المنصة',
};

export function OrderTracker({
  order,
  onCancel,
  onReorder,
  onConfirmReceipt,
}: {
  order: Order;
  onCancel?: (orderId: string) => void;
  onReorder?: (order: Order) => void;
  onConfirmReceipt?: (orderId: string, status: 'confirmed' | 'not_received', note?: string) => Promise<void> | void;
}) {
  const [showReportForm, setShowReportForm] = useState(false);
  const [reportNote, setReportNote] = useState('');
  const [submittingConfirmation, setSubmittingConfirmation] = useState(false);

  const isRejectedOrCancelled = order.status === 'cancelled' || order.status === 'rejected';
  const isWaitingForOpening = order.status === 'waiting_for_opening';
  const currentIdx = TRACKING_STEPS.indexOf(order.status);
  const canCancel = ['pending', 'waiting_for_opening'].includes(order.status);
  const confirmationStatus = order.status === 'completed' ? order.customerConfirmationStatus || 'awaiting' : undefined;

  const submitReceipt = async (status: 'confirmed' | 'not_received') => {
    if (!onConfirmReceipt || submittingConfirmation) return;
    setSubmittingConfirmation(true);
    try {
      await onConfirmReceipt(order.id, status, status === 'not_received' ? reportNote.trim() : undefined);
      setShowReportForm(false);
      setReportNote('');
    } finally {
      setSubmittingConfirmation(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-[#E4E2DC] p-5 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-xs text-[#5B5E63] tabular-nums">
            طلب رقم {order.orderNumber} · {formatDateTime(order.createdAt)}
          </div>
          <h3 className="font-display font-bold text-lg text-[#111315] mt-0.5">
            {order.restaurantName}
          </h3>
          <div className="text-xs text-[#5B5E63] mt-0.5">
            {order.branchName} ·{' '}
            {order.fulfillmentType === 'pickup' ? 'استلام من الفرع' : 'توصيل بواسطة المطعم'}
          </div>
          {order.fulfillmentType === 'restaurant_delivery' && order.address && (
            <div className="text-xs text-[#3C3F44] mt-1.5 leading-relaxed">
              <strong>العنوان ({order.address.label}):</strong> {order.address.city} — {order.address.area}،{' '}
              {order.address.street}، مبنى {order.address.building}
              {order.address.apartment ? `، شقة ${order.address.apartment}` : ''}
              {order.address.notes ? ` (${order.address.notes})` : ''}
            </div>
          )}
        </div>
        <div className="text-left">
          <div className={`text-sm font-bold ${STATUS_TONE[order.status]}`}>
            {STATUS_LABELS_AR[order.status]}
          </div>
          <div className="text-sm font-bold text-[#111315] tabular-nums mt-0.5">
            {formatEgp(order.total)}
          </div>
        </div>
      </div>

      {/* Order Lifecycle Progress (6-status model) */}
      {isRejectedOrCancelled ? (
        <div className="flex items-start gap-3 rounded-xl bg-[#FEF2F2] text-[#B91C1C] px-4 py-3 text-sm font-medium">
          <XCircle className="w-5 h-5 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div>
              {STATUS_LABELS_AR[order.status]}
              {order.rejectionReason || order.cancellationReason
                ? ` — ${order.rejectionReason || order.cancellationReason}`
                : ''}
            </div>
            {(order.cancelledByRole || order.cancelledByName || order.cancelledAt) && (
              <div className="text-xs text-[#991B1B]/85 font-normal">
                {order.cancelledByRole ? `بواسطة: ${ROLE_LABELS_AR[order.cancelledByRole] || order.cancelledByRole}` : ''}
                {order.cancelledByName ? ` (${order.cancelledByName})` : ''}
                {order.cancelledAt ? ` · ${formatDateTime(order.cancelledAt)}` : ''}
              </div>
            )}
          </div>
        </div>
      ) : isWaitingForOpening ? (
        <div className="flex items-start gap-3 rounded-xl bg-[#FFFBEB] border border-[#F59E0B]/40 text-[#92400E] px-4 py-3 text-sm">
          <Clock className="w-5 h-5 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <div className="font-bold">بانتظار فتح المطعم</div>
            <div className="text-xs">
              المطعم مغلق يدويًا حاليًا خلال ساعات العمل. تم حفظ طلبك في قائمة الانتظار وسيصل للمطعم فور إعادة الفتح للمراجعة والقبول.
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-3 pt-2">
          <div className="grid grid-cols-3 gap-2">
            {TRACKING_STEPS.map((step, idx) => {
              const done = idx <= currentIdx;
              return (
                <div
                  key={step}
                  title={STATUS_LABELS_AR[step]}
                  className={`h-2.5 rounded-full transition-colors duration-300 ${
                    done ? 'bg-[#0F766E]' : 'bg-[#EAE8E2]'
                  }`}
                />
              );
            })}
          </div>
          <div className="grid grid-cols-3 gap-2 text-xs">
            {TRACKING_STEPS.map((step, idx) => {
              const done = idx <= currentIdx;
              const active = idx === currentIdx;
              return (
                <div
                  key={step}
                  className={`flex items-center gap-1.5 ${
                    active
                      ? 'text-[#111315] font-bold'
                      : done
                      ? 'text-[#0F766E]'
                      : 'text-[#8C8F94]'
                  }`}
                >
                  <CheckCircle2 className={`w-3.5 h-3.5 shrink-0 ${done ? 'opacity-100' : 'opacity-30'}`} />
                  <span className="truncate">{STATUS_LABELS_AR[step]}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Customer Order Receipt Confirmation */}
      {order.status === 'completed' && (
        <div className="no-print">
          {confirmationStatus === 'confirmed' ? (
            <div className="rounded-xl bg-[#EDF7F5] border border-[#0F766E]/20 px-4 py-3 flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-[#0F766E] shrink-0 mt-0.5" />
              <div className="space-y-0.5 text-sm">
                <div className="font-bold text-[#0F766E]">تم تأكيد استلام الطلب من العميل</div>
                {order.customerConfirmedAt && (
                  <div className="text-xs text-[#0F766E]/80 tabular-nums">
                    بتاريخ: {formatDateTime(order.customerConfirmedAt)}
                  </div>
                )}
                {order.customerConfirmationNote && (
                  <div className="text-xs text-[#111315] mt-1">ملاحظة: {order.customerConfirmationNote}</div>
                )}
              </div>
            </div>
          ) : confirmationStatus === 'not_received' ? (
            <div className="rounded-xl bg-[#FEF2F2] border border-[#B91C1C]/20 px-4 py-3 flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-[#B91C1C] shrink-0 mt-0.5" />
              <div className="space-y-1 text-sm">
                <div className="font-bold text-[#B91C1C]">
                  تم الإبلاغ عن عدم استلام الطلب — قيد مراجعة الإدارة
                </div>
                {order.customerConfirmedAt && (
                  <div className="text-xs text-[#991B1B]/80 tabular-nums">
                    بتاريخ: {formatDateTime(order.customerConfirmedAt)}
                  </div>
                )}
                {order.customerConfirmationNote && (
                  <div className="text-xs text-[#111315]">
                    تفاصيل البلاغ: {order.customerConfirmationNote}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="rounded-xl bg-[#FFF7ED] border border-[#B85A14]/25 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="text-sm font-bold text-[#111315]">هل استلمت طلبك بنجاح؟</div>
                  <div className="text-xs text-[#5B5E63]">
                    قام المطعم بإنهاء الطلب. يرجى تأكيد الاستلام أو إبلاغنا في حال عدم وصول الطلب.
                  </div>
                </div>
                {onConfirmReceipt && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={submittingConfirmation}
                      onClick={() => submitReceipt('confirmed')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold bg-[#0F766E] text-white hover:bg-[#0B5E58] transition-colors disabled:opacity-60 cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>تأكيد استلام الطلب</span>
                    </button>
                    <button
                      type="button"
                      disabled={submittingConfirmation}
                      onClick={() => setShowReportForm((v) => !v)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold border border-[#B91C1C]/40 bg-white text-[#B91C1C] hover:bg-[#FEF2F2] transition-colors disabled:opacity-60 cursor-pointer"
                    >
                      <AlertTriangle className="w-4 h-4" />
                      <span>لم أستلم هذا الطلب</span>
                    </button>
                  </div>
                )}
              </div>

              {showReportForm && onConfirmReceipt && (
                <div className="pt-2 border-t border-[#B85A14]/15 space-y-2">
                  <label className="block text-xs font-semibold text-[#111315]">
                    اكتب تفاصيل إضافية لمراجعة الإدارة (اختياري)
                  </label>
                  <textarea
                    rows={2}
                    value={reportNote}
                    onChange={(e) => setReportNote(e.target.value)}
                    placeholder="مثال: لم يتصل بي المندوب أو لم يصلني الطلب بعد..."
                    className="w-full rounded-lg border border-[#DBD8D0] bg-white px-3 py-2 text-xs text-[#111315] focus:outline-none focus:border-[#B85A14]"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={submittingConfirmation}
                      onClick={() => submitReceipt('not_received')}
                      className="px-3.5 py-1.5 rounded-lg text-xs font-bold bg-[#B91C1C] text-white hover:bg-[#991B1B] transition-colors disabled:opacity-60 cursor-pointer"
                    >
                      {submittingConfirmation ? 'جاري الإرسال...' : 'إرسال بلاغ عدم الاستلام'}
                    </button>
                    <button
                      type="button"
                      disabled={submittingConfirmation}
                      onClick={() => {
                        setShowReportForm(false);
                        setReportNote('');
                      }}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold text-[#5B5E63] hover:bg-white/70 cursor-pointer"
                    >
                      إلغاء
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Order Items Summary */}
      <div className="pt-4 border-t border-[#F0EFEA] space-y-2.5">
        {order.items.map((item) => {
          const sizeOpts = item.selectedOptions.filter((o) => o.kind === 'size');
          const addonOpts = item.selectedOptions.filter((o) => o.kind !== 'size');
          return (
            <div key={item.id} className="flex items-start justify-between gap-3 text-sm">
              <div className="min-w-0">
                <span className="font-semibold text-[#111315] tabular-nums">{item.quantity}×</span>{' '}
                <span className="text-[#111315] font-medium">{item.name}</span>
                {sizeOpts.length > 0 && (
                  <div className="text-xs text-[#3C3F44] mt-0.5 space-y-0.5">
                    {sizeOpts.map((o, idx) => {
                      const q = o.quantity ?? 1;
                      const unit = o.optionUnitPrice ?? item.basePrice + o.priceDelta;
                      const tot = o.optionTotal ?? unit * q;
                      return (
                        <div key={`${o.optionId}_${idx}`} className="tabular-nums">
                          • الحجم: <strong>{o.optionName}</strong> ({q}× {formatEgp(unit)} = {formatEgp(tot)})
                        </div>
                      );
                    })}
                  </div>
                )}
                {addonOpts.length > 0 && (
                  <div className="text-xs text-[#5B5E63] mt-0.5 space-y-0.5">
                    {addonOpts.map((o, idx) => {
                      const q = o.quantity ?? 1;
                      const unit = o.optionUnitPrice ?? o.priceDelta;
                      const tot = o.optionTotal ?? unit * q;
                      return (
                        <div key={`${o.optionId}_${idx}`} className="tabular-nums">
                          + إضافة: {o.optionName} ({q}× {formatEgp(unit)} = {formatEgp(tot)})
                        </div>
                      );
                    })}
                  </div>
                )}
                {item.notes && (
                  <div className="text-[11px] text-[#92400E] mt-0.5">ملاحظة: {item.notes}</div>
                )}
              </div>
              <span className="font-semibold text-[#111315] tabular-nums whitespace-nowrap">
                {formatEgp(item.lineTotal)}
              </span>
            </div>
          );
        })}
      </div>

      {/* Totals Breakdown */}
      <div className="pt-3 border-t border-[#F0EFEA] grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs text-[#5B5E63]">
        <div>
          المجموع الفرعي:{' '}
          <strong className="text-[#111315] tabular-nums">{formatEgp(order.subtotal)}</strong>
        </div>
        {order.discountAmount > 0 && (
          <div>
            الخصم ({order.couponCode}):{' '}
            <strong className="text-[#0F766E] tabular-nums">- {formatEgp(order.discountAmount)}</strong>
          </div>
        )}
        <div>
          التوصيل:{' '}
          <strong className="text-[#111315] tabular-nums">
            {order.deliveryFee === 0 ? 'مجاني (استلام)' : formatEgp(order.deliveryFee)}
          </strong>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#F0EFEA] no-print">
        <div className="text-xs text-[#5B5E63]">
          طريقة الدفع:{' '}
          <strong className="text-[#111315]">
            {order.paymentMethod === 'pay_at_pickup'
              ? 'الدفع عند استلام الطلب من المطعم'
              : 'الدفع عند الاستلام'}
          </strong>
          {order.status === 'completed' && (
            <span className="text-[#0F766E] mr-2">
              · نقاط مكتسبة: +{order.loyaltyPointsEarned}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {canCancel && onCancel && (
            <button
              type="button"
              onClick={() => onCancel(order.id)}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold text-[#B91C1C] hover:bg-[#FEF2F2] transition-colors cursor-pointer"
            >
              إلغاء الطلب
            </button>
          )}
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-[#111315] border border-[#DBD8D0] hover:bg-[#FAFAF8] cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>طباعة الفاتورة</span>
          </button>
          {onReorder && (
            <button
              type="button"
              onClick={() => onReorder(order)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#111315] text-white hover:bg-[#B85A14] transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>إعادة الطلب</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
