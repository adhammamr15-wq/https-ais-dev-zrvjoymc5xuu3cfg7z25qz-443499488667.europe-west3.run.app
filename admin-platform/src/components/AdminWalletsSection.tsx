import {
  CheckCircle2,
  FileDown,
  Plus,
  RefreshCw,
  Share2,
  Wallet,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type {
  Restaurant,
  RestaurantWalletSummary,
  WalletTransaction,
} from '../../../shared-backend/types.ts';
import { apiRequest } from '../lib/api.ts';
import { formatDateTime, formatEgp } from '../lib/format.ts';
import {
  downloadReceiptPdf,
  shareReceiptViaWhatsApp,
  type WalletReceiptPayload,
} from '../lib/receiptPdf.ts';
import { ImageWithFallback } from './ImageWithFallback.tsx';

interface AdminWalletsResponse {
  wallets: Array<RestaurantWalletSummary>;
  transactions: WalletTransaction[];
}

const TX_TYPE_LABELS: Record<WalletTransaction['type'], { label: string; cls: string }> = {
  top_up: { label: 'شحن رصيد مباشر', cls: 'bg-[#EDF7F5] text-[#0F766E]' },
  commission_deduction: { label: 'خصم عمولة طلب', cls: 'bg-[#FEF2F2] text-[#B91C1C]' },
  adjustment: { label: 'تسوية إدارية', cls: 'bg-[#FFF7ED] text-[#B85A14]' },
};

export function AdminWalletsSection({
  refreshKey,
  restaurants,
  onToast,
  onUpdated,
}: {
  refreshKey: number;
  restaurants: Restaurant[];
  onToast: (msg: string) => void;
  onUpdated: () => Promise<void> | void;
}) {
  const [loading, setLoading] = useState(false);
  const [walletsData, setWalletsData] = useState<AdminWalletsResponse>({ wallets: [], transactions: [] });
  const [filterRestId, setFilterRestId] = useState<string>('all');
  const [selectedWallet, setSelectedWallet] = useState<RestaurantWalletSummary | null>(null);
  const [rechargeAmount, setRechargeAmount] = useState('');
  const [rechargeRef, setRechargeRef] = useState('');
  const [rechargeNote, setRechargeNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [issuedReceipt, setIssuedReceipt] = useState<WalletReceiptPayload | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const wRes = await apiRequest<AdminWalletsResponse>('admin', '/api/admin/wallets');
      setWalletsData({ wallets: wRes.wallets || [], transactions: wRes.transactions || [] });
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'تعذر تحميل بيانات محافظ المطاعم.');
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    loadData();
  }, [loadData, refreshKey]);

  const toReceipt = (tx: WalletTransaction): WalletReceiptPayload => ({
    receiptNumber: tx.receiptNumber || tx.id,
    restaurantName: tx.restaurantName,
    amount: Math.abs(tx.amount),
    balanceBefore: tx.previousBalance,
    balanceAfter: tx.newBalance,
    createdAt: tx.createdAt,
    paymentReference: tx.referenceNumber,
    note: tx.note,
    statusLabel: 'معتمد ومؤكد',
    createdByName: tx.recordedBy || 'الإدارة الرئيسية',
  });

  const handleOpenRecharge = (w: RestaurantWalletSummary) => {
    setSelectedWallet(w);
    setRechargeAmount('');
    setRechargeRef('');
    setRechargeNote('');
  };

  const handleConfirmRecharge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedWallet) return;
    const amt = Number(rechargeAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      onToast('يرجى إدخال مبلغ شحن صحيح أكبر من صفر.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiRequest<{
        transaction: WalletTransaction;
        walletBalance: number;
      }>('admin', `/api/admin/wallets/${selectedWallet.restaurantId}/recharge`, {
        method: 'POST',
        body: JSON.stringify({
          amount: amt,
          referenceNumber: rechargeRef.trim() || undefined,
          note: rechargeNote.trim() || undefined,
        }),
      });
      setSelectedWallet(null);
      setIssuedReceipt(toReceipt(res.transaction));
      onToast(
        `تمت إضافة ${formatEgp(amt)} إلى محفظة ${res.transaction.restaurantName}. الرصيد الجديد: ${formatEgp(res.walletBalance)}.`
      );
      await loadData();
      await onUpdated();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'تعذر شحن رصيد المحفظة.');
    } finally {
      setSubmitting(false);
    }
  };

  const totalWalletBalance = walletsData.wallets.reduce((s, w) => s + (w.currentBalance || 0), 0);
  const totalCommissions = walletsData.wallets.reduce((s, w) => s + (w.totalCommissionsCharged || 0), 0);
  const totalTopUps = walletsData.wallets.reduce((s, w) => s + (w.totalTopUps || 0), 0);
  const lowBalanceCount = walletsData.wallets.filter((w) => (w.currentBalance || 0) <= 50).length;

  const visibleTx =
    filterRestId === 'all'
      ? walletsData.transactions
      : walletsData.transactions.filter((t) => t.restaurantId === filterRestId);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display font-bold text-xl text-[#111315]">
            إدارة محافظ المطاعم والشحن المباشر (العمولة 5٪)
          </h2>
          <p className="text-xs text-[#5B5E63] mt-0.5">
            شحن الرصيد يتم حصريًا من الإدارة الرئيسية هنا. تُخصم العمولة عند <strong>قبول الطلب</strong> لمرة واحدة فقط وتصدر إيصالات PDF لكل عملية شحن.
          </p>
        </div>
        <button
          type="button"
          onClick={loadData}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#E2E4E9] bg-white text-xs font-semibold text-[#111315] hover:bg-[#F8F9FB] cursor-pointer disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>تحديث</span>
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#0F141A] text-white rounded-2xl p-4">
          <div className="text-xs text-white/70">إجمالي أرصدة المحافظ</div>
          <div className="font-display font-extrabold text-2xl tabular-nums mt-1">
            {formatEgp(totalWalletBalance)}
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-[#E2E4E9] p-4">
          <div className="text-xs text-[#5B5E63]">إجمالي الشحنات المضافة</div>
          <div className="font-display font-extrabold text-2xl text-[#0F766E] tabular-nums mt-1">
            {formatEgp(totalTopUps)}
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-[#E2E4E9] p-4">
          <div className="text-xs text-[#5B5E63]">إجمالي العمولات المخصومة</div>
          <div className="font-display font-extrabold text-2xl text-[#B91C1C] tabular-nums mt-1">
            {formatEgp(totalCommissions)}
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-[#E2E4E9] p-4">
          <div className="text-xs text-[#5B5E63]">مطاعم منخفضة/صفر الرصيد</div>
          <div className="font-display font-extrabold text-2xl text-[#B85A14] tabular-nums mt-1">
            {lowBalanceCount}
          </div>
        </div>
      </div>

      {/* Restaurants Wallets Table */}
      <div className="bg-white rounded-2xl border border-[#E2E4E9] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E2E4E9] flex items-center gap-2">
          <Wallet className="w-4 h-4 text-[#0F766E]" />
          <h3 className="font-display font-bold text-base text-[#111315]">
            محافظ جميع المطاعم ({walletsData.wallets.length}) — اختر مطعمًا لإضافة رصيد
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-right">
            <thead className="bg-[#F8F9FB] text-[#5B5E63] border-b border-[#E2E4E9]">
              <tr>
                <th className="p-3.5">المطعم</th>
                <th className="p-3.5">نسبة العمولة</th>
                <th className="p-3.5">الرصيد الحالي</th>
                <th className="p-3.5">إجمالي الشحنات</th>
                <th className="p-3.5">العمولات المخصومة</th>
                <th className="p-3.5">موقوف لنقص الرصيد</th>
                <th className="p-3.5">الإجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0F1F4]">
              {walletsData.wallets.map((w) => (
                <tr key={w.restaurantId}>
                  <td className="p-3.5">
                    <div className="flex items-center gap-2">
                      <ImageWithFallback
                        src={w.logoUrl}
                        alt={w.restaurantName}
                        className="w-8 h-8 rounded-lg object-cover border border-[#E2E4E9]"
                      />
                      <span className="font-bold text-[#111315]">{w.restaurantName}</span>
                    </div>
                  </td>
                  <td className="p-3.5 tabular-nums">{w.commissionRate}%</td>
                  <td className={`p-3.5 font-extrabold tabular-nums ${w.currentBalance <= 0 ? 'text-[#B91C1C]' : 'text-[#0F766E]'}`}>
                    {formatEgp(w.currentBalance)}
                  </td>
                  <td className="p-3.5 tabular-nums text-[#0F766E]">{formatEgp(w.totalTopUps)}</td>
                  <td className="p-3.5 tabular-nums text-[#B91C1C]">{formatEgp(w.totalCommissionsCharged)}</td>
                  <td className="p-3.5 tabular-nums">
                    {w.blockedByBalanceOrdersCount > 0 ? (
                      <span className="px-2 py-0.5 rounded-md bg-[#FEF2F2] text-[#B91C1C] font-bold">
                        {w.blockedByBalanceOrdersCount} طلب
                      </span>
                    ) : (
                      <span className="text-[#8C8F94]">0</span>
                    )}
                  </td>
                  <td className="p-3.5">
                    <div className="flex items-center gap-1.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleOpenRecharge(w)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#0B5E58] text-white text-[11px] font-bold cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>إضافة رصيد للمحفظة</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setFilterRestId(filterRestId === w.restaurantId ? 'all' : w.restaurantId)}
                        className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer ${
                          filterRestId === w.restaurantId
                            ? 'bg-[#0F141A] text-white border-[#0F141A]'
                            : 'border-[#D4D7DD] text-[#111315]'
                        }`}
                      >
                        {filterRestId === w.restaurantId ? 'إظهار الكل' : 'الحركات'}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Wallet Transactions Log */}
      <div className="bg-white rounded-2xl border border-[#E2E4E9] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E2E4E9] flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display font-bold text-base text-[#111315]">
            سجل حركات المحافظ والعمولات ({visibleTx.length})
          </h3>
          <select
            value={filterRestId}
            onChange={(e) => setFilterRestId(e.target.value)}
            className="h-9 rounded-lg border border-[#D4D7DD] px-2.5 text-xs bg-[#F8F9FB]"
          >
            <option value="all">جميع المطاعم</option>
            {restaurants.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </div>
        {visibleTx.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#5B5E63]">لا توجد حركات مسجلة بعد.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right">
              <thead className="bg-[#F8F9FB] text-[#5B5E63] border-b border-[#E2E4E9]">
                <tr>
                  <th className="p-3">التاريخ</th>
                  <th className="p-3">المطعم</th>
                  <th className="p-3">النوع</th>
                  <th className="p-3">رقم الإيصال / المرجع</th>
                  <th className="p-3">المبلغ</th>
                  <th className="p-3">قبل ← بعد</th>
                  <th className="p-3">المسؤول</th>
                  <th className="p-3">البيان</th>
                  <th className="p-3">إيصال</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0F1F4]">
                {visibleTx.map((tx) => {
                  const meta = TX_TYPE_LABELS[tx.type] || { label: tx.type, cls: 'bg-[#F3F4F6] text-[#111315]' };
                  const pos = tx.amount > 0;
                  return (
                    <tr key={tx.id}>
                      <td className="p-3 whitespace-nowrap tabular-nums">{formatDateTime(tx.createdAt)}</td>
                      <td className="p-3 font-bold">{tx.restaurantName}</td>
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
                      <td className={`p-3 font-bold tabular-nums whitespace-nowrap ${pos ? 'text-[#0F766E]' : 'text-[#B91C1C]'}`}>
                        {pos ? '+' : ''}
                        {formatEgp(tx.amount)}
                      </td>
                      <td className="p-3 tabular-nums whitespace-nowrap text-[#5B5E63]">
                        {formatEgp(tx.previousBalance)} ← <strong className="text-[#111315]">{formatEgp(tx.newBalance)}</strong>
                      </td>
                      <td className="p-3 text-[#5B5E63] whitespace-nowrap">{tx.recordedBy}</td>
                      <td className="p-3 text-[#5B5E63]">{tx.note}</td>
                      <td className="p-3 whitespace-nowrap">
                        {tx.type === 'top_up' ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => downloadReceiptPdf(toReceipt(tx))}
                              className="px-2 py-1 rounded-lg border border-[#D4D7DD] hover:bg-[#0F141A] hover:text-white inline-flex items-center gap-1 font-semibold cursor-pointer"
                            >
                              <FileDown className="w-3.5 h-3.5" />
                              <span>PDF</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => shareReceiptViaWhatsApp(toReceipt(tx))}
                              className="px-2 py-1 rounded-lg bg-[#EDF7F5] text-[#0F766E] hover:bg-[#0F766E] hover:text-white inline-flex items-center gap-1 font-semibold cursor-pointer"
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

      {/* Add Wallet Balance Modal */}
      {selectedWallet && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => setSelectedWallet(null)}
        >
          <form
            onSubmit={handleConfirmRecharge}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white rounded-2xl p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-lg">إضافة رصيد للمحفظة</h3>
              <button type="button" onClick={() => setSelectedWallet(null)} className="p-1 text-[#5B5E63] cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="rounded-xl bg-[#F8F9FB] border border-[#E2E4E9] p-3 text-xs space-y-1">
              <div>المطعم: <strong className="text-[#111315]">{selectedWallet.restaurantName}</strong></div>
              <div>
                الرصيد الحالي:{' '}
                <strong className={`tabular-nums ${selectedWallet.currentBalance <= 0 ? 'text-[#B91C1C]' : 'text-[#0F766E]'}`}>
                  {formatEgp(selectedWallet.currentBalance)}
                </strong>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5B5E63] mb-1">المبلغ المراد إضافته (ج.م) *</label>
              <input
                type="number"
                required
                min={1}
                step="0.01"
                placeholder="مثال: 500"
                value={rechargeAmount}
                onChange={(e) => setRechargeAmount(e.target.value)}
                className="w-full h-10 rounded-xl border border-[#D4D7DD] px-3 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5B5E63] mb-1">مرجع العملية (اختياري — يُولّد تلقائيًا إن تُرك فارغًا)</label>
              <input
                value={rechargeRef}
                onChange={(e) => setRechargeRef(e.target.value)}
                placeholder="مثال: INSTA-2026-4412"
                className="w-full h-10 rounded-xl border border-[#D4D7DD] px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5B5E63] mb-1">ملاحظة داخلية (اختياري)</label>
              <textarea
                rows={2}
                value={rechargeNote}
                onChange={(e) => setRechargeNote(e.target.value)}
                placeholder="تم استلام التحويل عبر إنستاباي / فودافون كاش..."
                className="w-full rounded-xl border border-[#D4D7DD] p-3 text-sm"
              />
            </div>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="submit"
                disabled={submitting}
                className="flex-1 h-11 rounded-xl bg-[#0F766E] hover:bg-[#0B5E58] text-white text-sm font-bold cursor-pointer disabled:opacity-60"
              >
                {submitting ? 'جارٍ إضافة الرصيد...' : 'تأكيد الشحن وإصدار الإيصال'}
              </button>
              <button
                type="button"
                onClick={() => setSelectedWallet(null)}
                className="px-4 h-11 rounded-xl border border-[#D4D7DD] text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Issued Receipt Modal */}
      {issuedReceipt && (
        <div
          className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4"
          onClick={() => setIssuedReceipt(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white rounded-2xl p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-[#0F766E]">
                <CheckCircle2 className="w-5 h-5" />
                <h3 className="font-display font-bold text-lg text-[#111315]">تم شحن المحفظة وإصدار الإيصال</h3>
              </div>
              <button type="button" onClick={() => setIssuedReceipt(null)} className="p-1 text-[#5B5E63] cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] p-4 space-y-1.5 text-xs">
              <div>رقم الإيصال: <strong className="font-mono">{issuedReceipt.receiptNumber}</strong></div>
              <div>رقم المرجع: <strong className="font-mono">{issuedReceipt.paymentReference || '—'}</strong></div>
              <div>المطعم: <strong>{issuedReceipt.restaurantName}</strong></div>
              <div>المبلغ المضاف: <strong className="text-[#0F766E] tabular-nums">{formatEgp(issuedReceipt.amount)}</strong></div>
              <div>الرصيد السابق: <strong className="tabular-nums">{formatEgp(issuedReceipt.balanceBefore)}</strong></div>
              <div>الرصيد الجديد: <strong className="tabular-nums">{formatEgp(issuedReceipt.balanceAfter)}</strong></div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => downloadReceiptPdf(issuedReceipt)}
                className="h-11 rounded-xl bg-[#0F141A] hover:bg-[#0F766E] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <FileDown className="w-4 h-4" />
                <span>تنزيل الإيصال PDF</span>
              </button>
              <button
                type="button"
                onClick={() => shareReceiptViaWhatsApp(issuedReceipt)}
                className="h-11 rounded-xl bg-[#0F766E] hover:bg-[#0B5E58] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Share2 className="w-4 h-4" />
                <span>مشاركة عبر واتساب</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
