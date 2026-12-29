import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  CheckCircle2,
  FileDown,
  ShieldCheck,
  Share2,
  Wallet,
} from 'lucide-react';
import { useState } from 'react';
import type {
  Restaurant,
  RestaurantWalletSummary,
  WalletTopUpRequest,
  WalletTransaction,
} from '../../../shared-backend/types.ts';
import { formatDateTime, formatEgp } from '../lib/format.ts';
import { downloadReceiptPdf, shareReceiptViaWhatsApp } from '../lib/receiptPdf.ts';

const TX_TYPE_LABELS: Record<WalletTransaction['type'], { label: string; cls: string }> = {
  top_up: { label: 'شحن رصيد من الإدارة', cls: 'bg-[#EDF7F5] text-[#0F766E]' },
  commission_deduction: { label: 'خصم عمولة طلب مقبول', cls: 'bg-[#FEF2F2] text-[#B91C1C]' },
  adjustment: { label: 'تسوية إدارية', cls: 'bg-[#FFF7ED] text-[#B85A14]' },
};

const LOW_BALANCE_THRESHOLD = 50;

export function RestaurantWalletSection({
  restaurant,
  summary,
  transactions,
  onToast,
}: {
  restaurant: Restaurant;
  summary?: RestaurantWalletSummary;
  transactions: WalletTransaction[];
  topUpRequests?: WalletTopUpRequest[];
  onUpdated?: () => Promise<void> | void;
  onToast: (msg: string) => void;
}) {
  const [busyReceiptId, setBusyReceiptId] = useState<string | null>(null);

  const balance = summary?.currentBalance ?? restaurant.walletBalance ?? 0;
  const commissionRate = summary?.commissionRate ?? restaurant.commissionRate ?? 5;
  const totalTopUps = summary?.totalTopUps ?? 0;
  const totalCommissionsDeducted = summary?.totalCommissionsCharged ?? 0;
  const blockedOrdersCount = summary?.blockedByBalanceOrdersCount ?? 0;

  const latestRecharge = transactions.find((t) => t.type === 'top_up');
  const recentActivity = transactions.slice(0, 5);

  const toReceiptPayload = (tx: WalletTransaction) => ({
    receiptNumber: tx.receiptNumber || tx.id,
    restaurantName: tx.restaurantName || restaurant.name,
    amount: Math.abs(tx.amount),
    balanceBefore: tx.previousBalance,
    balanceAfter: tx.newBalance,
    createdAt: tx.createdAt,
    paymentReference: tx.referenceNumber,
    note: tx.note,
    statusLabel: 'معتمد ومؤكد',
    createdByName: tx.recordedBy || 'إدارة منصة مطاعم مصر',
  });

  const handleDownloadPdf = async (tx: WalletTransaction) => {
    setBusyReceiptId(tx.id);
    try {
      await downloadReceiptPdf(toReceiptPayload(tx));
      onToast(`تم تنزيل إيصال PDF رقم ${tx.receiptNumber || tx.id}.`);
    } catch {
      onToast('تعذر إنشاء ملف PDF للإيصال.');
    } finally {
      setBusyReceiptId(null);
    }
  };

  const handleShareWhatsApp = async (tx: WalletTransaction) => {
    setBusyReceiptId(tx.id);
    try {
      const mode = await shareReceiptViaWhatsApp(toReceiptPayload(tx));
      onToast(
        mode === 'shared_file'
          ? 'تم فتح نافذة مشاركة الإيصال عبر واتساب.'
          : 'تم تنزيل ملف PDF وفتح واتساب لمشاركة تفاصيل الإيصال.'
      );
    } catch {
      onToast('تعذر مشاركة الإيصال عبر واتساب.');
    } finally {
      setBusyReceiptId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Read-Only Notice */}
      <div className="rounded-2xl border border-[#DCE8E4] bg-[#F4FAF8] px-4 py-3 text-xs text-[#0F5E57] flex items-center gap-2.5">
        <ShieldCheck className="w-4 h-4 shrink-0" />
        <span>
          <strong>محفظة للعرض فقط:</strong> يتم شحن رصيد محفظة المطعم حصريًا عن طريق إدارة منصة مطاعم مصر (Super Admin). أي عملية شحن جديدة تنعكس هنا فورًا مع إشعار وإيصال PDF معتمد.
        </span>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#111315] text-white rounded-2xl p-5 space-y-1">
          <div className="flex items-center justify-between text-xs text-white/70">
            <span>رصيد المحفظة الحالي</span>
            <Wallet className="w-4 h-4 text-[#F59E0B]" />
          </div>
          <div className="font-display font-extrabold text-2xl tabular-nums">
            {formatEgp(balance)}
          </div>
          <div className="text-[11px] text-white/65">
            نسبة العمولة: {commissionRate}٪ تُخصم عند قبول الطلب فقط
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-[#E4E2DC] p-5 space-y-1">
          <div className="text-xs text-[#5B5E63] flex items-center gap-1.5">
            <ArrowDownCircle className="w-4 h-4 text-[#B91C1C]" />
            <span>إجمالي العمولات المخصومة</span>
          </div>
          <div className="font-display font-extrabold text-xl text-[#B91C1C] tabular-nums">
            {formatEgp(totalCommissionsDeducted)}
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-[#E4E2DC] p-5 space-y-1">
          <div className="text-xs text-[#5B5E63] flex items-center gap-1.5">
            <ArrowUpCircle className="w-4 h-4 text-[#0F766E]" />
            <span>إجمالي الشحنات المعتمدة</span>
          </div>
          <div className="font-display font-extrabold text-xl text-[#0F766E] tabular-nums">
            {formatEgp(totalTopUps)}
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-[#E4E2DC] p-5 space-y-1">
          <div className="text-xs text-[#5B5E63] flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4 text-[#B85A14]" />
            <span>طلبات معلّقة لنقص الرصيد</span>
          </div>
          <div
            className={`font-display font-extrabold text-xl tabular-nums ${
              blockedOrdersCount > 0 ? 'text-[#B91C1C]' : 'text-[#111315]'
            }`}
          >
            {blockedOrdersCount} طلب
          </div>
        </div>
      </div>

      {/* Insufficient / Low Balance Alerts */}
      {(blockedOrdersCount > 0 || balance <= 0) && (
        <div className="rounded-2xl border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-3.5 text-sm text-[#B91C1C] flex items-start gap-2.5">
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div className="font-bold">
              {blockedOrdersCount > 0
                ? `لا يمكن قبول ${blockedOrdersCount} طلب حاليًا بسبب عدم كفاية رصيد المحفظة`
                : 'تنبيه: رصيد محفظتك الحالي صفر'}
            </div>
            <p className="text-xs leading-relaxed">
              سيستمر العملاء في إرسال الطلبات بشكل طبيعي، لكن زر <strong>قبول الطلب</strong> يبقى موقوفًا حتى تقوم الإدارة الرئيسية بشحن المحفظة. يمكنك الاستمرار في رفض الطلبات عند الحاجة (بعمولة صفر).
            </p>
          </div>
        </div>
      )}

      {balance > 0 && balance < LOW_BALANCE_THRESHOLD && blockedOrdersCount === 0 && (
        <div className="rounded-2xl border border-[#FED7AA] bg-[#FFF7ED] px-4 py-3 text-sm text-[#B85A14] flex items-start gap-2.5">
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
          <div>
            <strong>تنبيه انخفاض الرصيد:</strong> رصيد محفظتك أقل من {formatEgp(LOW_BALANCE_THRESHOLD)}. يُنصح بالتواصل مع الإدارة الرئيسية لشحن الرصيد تجنبًا لإيقاف قبول الطلبات الجديدة.
          </div>
        </div>
      )}

      {/* Latest Admin Recharge Notification */}
      {latestRecharge && (
        <div className="rounded-2xl border border-[#A7F3D0] bg-[#ECFDF5] p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="w-5 h-5 text-[#0F766E] shrink-0 mt-0.5" />
            <div className="text-xs space-y-0.5">
              <div className="font-bold text-[#0F5E57]">
                آخر عملية شحن رصيد من الإدارة: +{formatEgp(latestRecharge.amount)}
              </div>
              <div className="text-[#0F766E] tabular-nums">
                {formatDateTime(latestRecharge.createdAt)} · رقم الإيصال:{' '}
                <span className="font-mono font-bold">{latestRecharge.receiptNumber || latestRecharge.id}</span>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={busyReceiptId === latestRecharge.id}
              onClick={() => handleDownloadPdf(latestRecharge)}
              className="px-3 py-1.5 rounded-lg bg-[#0F766E] text-white text-xs font-bold inline-flex items-center gap-1 hover:bg-[#0B5E58] cursor-pointer disabled:opacity-50"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>إيصال PDF</span>
            </button>
            <button
              type="button"
              disabled={busyReceiptId === latestRecharge.id}
              onClick={() => handleShareWhatsApp(latestRecharge)}
              className="px-3 py-1.5 rounded-lg border border-[#0F766E] text-[#0F766E] bg-white text-xs font-bold inline-flex items-center gap-1 hover:bg-[#EDF7F5] cursor-pointer disabled:opacity-50"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>مشاركة</span>
            </button>
          </div>
        </div>
      )}

      {/* Recent Wallet Activity */}
      <div className="bg-white rounded-2xl border border-[#E4E2DC] overflow-hidden">
        <div className="p-4 border-b border-[#E4E2DC]">
          <h2 className="font-display font-bold text-base text-[#111315]">
            أحدث حركات المحفظة
          </h2>
        </div>
        {recentActivity.length === 0 ? (
          <div className="p-6 text-center text-xs text-[#5B5E63]">
            لا توجد حركات حديثة على المحفظة بعد.
          </div>
        ) : (
          <div className="divide-y divide-[#F0EFEA]">
            {recentActivity.map((tx) => {
              const meta = TX_TYPE_LABELS[tx.type] || { label: tx.type, cls: 'bg-[#F3F4F6] text-[#111315]' };
              const pos = tx.amount > 0;
              return (
                <div key={tx.id} className="px-4 py-3 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`px-2 py-0.5 rounded-md font-bold whitespace-nowrap ${meta.cls}`}>
                        {meta.label}
                      </span>
                      <span className="font-semibold text-[#111315] truncate">{tx.note}</span>
                    </div>
                    <div className="text-[11px] text-[#5B5E63] tabular-nums">
                      {formatDateTime(tx.createdAt)}
                      {tx.receiptNumber ? ` · ${tx.receiptNumber}` : tx.orderNumber ? ` · طلب ${tx.orderNumber}` : ''}
                    </div>
                  </div>
                  <div className={`font-extrabold tabular-nums whitespace-nowrap ${pos ? 'text-[#0F766E]' : 'text-[#B91C1C]'}`}>
                    {pos ? '+' : ''}
                    {formatEgp(tx.amount)}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Full Wallet Transactions History */}
      <div className="bg-white rounded-2xl border border-[#E4E2DC] overflow-hidden">
        <div className="p-4 border-b border-[#E4E2DC] flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display font-bold text-base text-[#111315]">
            سجل جميع حركات المحفظة والعمولات ({transactions.length})
          </h2>
          <span className="text-[11px] text-[#5B5E63]">
            الطلبات المرفوضة أو الملغاة لا يُخصم عنها أي عمولة (صفر)
          </span>
        </div>
        {transactions.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#5B5E63]">
            لا توجد حركات مسجلة على المحفظة حتى الآن.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right">
              <thead className="bg-[#FAFAF8] text-[#5B5E63] border-b border-[#E4E2DC]">
                <tr>
                  <th className="p-3">التاريخ</th>
                  <th className="p-3">نوع الحركة</th>
                  <th className="p-3">الطلب / الإيصال / المرجع</th>
                  <th className="p-3">المبلغ</th>
                  <th className="p-3">الرصيد قبل</th>
                  <th className="p-3">الرصيد بعد</th>
                  <th className="p-3">البيان</th>
                  <th className="p-3">إيصال PDF</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0EFEA]">
                {transactions.map((tx) => {
                  const meta = TX_TYPE_LABELS[tx.type] || { label: tx.type, cls: 'bg-[#F3F4F6] text-[#111315]' };
                  const isPositive = tx.amount > 0;
                  return (
                    <tr key={tx.id}>
                      <td className="p-3 whitespace-nowrap tabular-nums">{formatDateTime(tx.createdAt)}</td>
                      <td className="p-3">
                        <span className={`px-2 py-0.5 rounded-md font-bold whitespace-nowrap ${meta.cls}`}>
                          {meta.label}
                        </span>
                      </td>
                      <td className="p-3 font-mono text-[11px] whitespace-nowrap">
                        <div>{tx.receiptNumber || tx.orderNumber || '—'}</div>
                        {tx.referenceNumber && tx.referenceNumber !== tx.receiptNumber && (
                          <div className="text-[#5B5E63]">{tx.referenceNumber}</div>
                        )}
                      </td>
                      <td className={`p-3 font-bold tabular-nums whitespace-nowrap ${isPositive ? 'text-[#0F766E]' : 'text-[#B91C1C]'}`}>
                        {isPositive ? '+' : ''}
                        {formatEgp(tx.amount)}
                      </td>
                      <td className="p-3 tabular-nums whitespace-nowrap text-[#5B5E63]">
                        {formatEgp(tx.previousBalance)}
                      </td>
                      <td className="p-3 tabular-nums font-bold whitespace-nowrap">
                        {formatEgp(tx.newBalance)}
                      </td>
                      <td className="p-3 text-[#5B5E63]">{tx.note}</td>
                      <td className="p-3 whitespace-nowrap">
                        {tx.type === 'top_up' ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={busyReceiptId === tx.id}
                              onClick={() => handleDownloadPdf(tx)}
                              className="px-2 py-1 rounded-lg border border-[#DBD8D0] hover:bg-[#111315] hover:text-white inline-flex items-center gap-1 font-semibold cursor-pointer disabled:opacity-50"
                            >
                              <FileDown className="w-3.5 h-3.5" />
                              <span>PDF</span>
                            </button>
                            <button
                              type="button"
                              disabled={busyReceiptId === tx.id}
                              onClick={() => handleShareWhatsApp(tx)}
                              className="px-2 py-1 rounded-lg bg-[#EDF7F5] text-[#0F766E] hover:bg-[#0F766E] hover:text-white inline-flex items-center gap-1 font-semibold cursor-pointer disabled:opacity-50"
                            >
                              <Share2 className="w-3.5 h-3.5" />
                              <span>واتساب</span>
                            </button>
                          </div>
                        ) : (
                          <span className="text-[#8C8F94]">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
