import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Eye,
  Filter,
  RefreshCw,
  ShieldCheck,
  Store,
  X,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  CustomerOrderConfirmationStatus,
  Order,
  Restaurant,
  UserRole,
  WalletTopUpRequest,
  WalletTransaction,
} from '../../../shared-backend/types.ts';
import { apiRequest } from '../lib/api.ts';
import {
  formatDateTime,
  formatEgp,
  STATUS_LABELS_AR,
  STATUS_TONE,
} from '../lib/format.ts';
import { ImageWithFallback } from './ImageWithFallback.tsx';

interface EnrichedMonitoringOrder extends Order {
  effectiveCommission: number;
  customerEmail?: string;
  confirmationStatus?: CustomerOrderConfirmationStatus;
  needsAdminReview: boolean;
  cancellationReasonDisplay: string;
}

interface RestaurantMonitoringRow {
  id: string;
  name: string;
  logoUrl: string;
  status: Restaurant['status'];
  commissionRate: number;
  totalOrders: number;
  acceptedOrders?: number;
  rejectedOrders?: number;
  cancelledOnlyOrders?: number;
  completedOrders: number;
  cancelledOrders: number;
  totalSales: number;
  totalCommission: number;
  walletBalance?: number;
  walletTransactions?: WalletTransaction[];
  topUpRequests?: WalletTopUpRequest[];
  confirmedCount: number;
  awaitingCount: number;
  notReceivedCount: number;
  salesPeriodLabel: string;
}

interface SalesMonitoringResponse {
  salesPeriodLabel: string;
  totals: {
    totalRestaurants: number;
    totalOrders: number;
    completedOrders: number;
    cancelledOrders: number;
    totalSales: number;
    totalCommission: number;
    confirmedCount: number;
    awaitingCount: number;
    notReceivedCount: number;
    salesPeriodLabel: string;
  };
  restaurants: RestaurantMonitoringRow[];
  orders: EnrichedMonitoringOrder[];
  allRestaurants: Array<{ id: string; name: string }>;
}

const RESTAURANT_STATUS_LABELS: Record<Restaurant['status'], { label: string; cls: string }> = {
  active: { label: 'نشط', cls: 'bg-[#EDF7F5] text-[#0F766E]' },
  pending: { label: 'بانتظار الموافقة', cls: 'bg-[#FFF7ED] text-[#B85A14]' },
  rejected: { label: 'مرفوض', cls: 'bg-[#FEF2F2] text-[#B91C1C]' },
  suspended: { label: 'معلّق إداريًا', cls: 'bg-[#FEF2F2] text-[#B91C1C]' },
};

const ACTOR_ROLE_LABELS: Partial<Record<UserRole, string>> = {
  customer: 'العميل',
  restaurant_owner: 'صاحب المطعم',
  restaurant_manager: 'مدير المطعم',
  restaurant_staff: 'موظف المطعم',
  admin: 'الإدارة الرئيسية',
};

function ConfirmationBadge({ status }: { status?: CustomerOrderConfirmationStatus }) {
  if (!status) {
    return <span className="text-xs text-[#8C8F94]">—</span>;
  }
  if (status === 'confirmed') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#EDF7F5] text-[#0F766E] text-xs font-bold whitespace-nowrap">
        <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
        <span>تم تأكيد الاستلام من العميل</span>
      </span>
    );
  }
  if (status === 'not_received') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FEF2F2] text-[#B91C1C] text-xs font-bold whitespace-nowrap">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
        <span>لم يُستلم — يتطلب مراجعة</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FFF7ED] text-[#B85A14] text-xs font-bold whitespace-nowrap">
      <Clock className="w-3.5 h-3.5 shrink-0" />
      <span>بانتظار تأكيد العميل</span>
    </span>
  );
}

export function AdminSalesMonitoringSection({
  refreshKey,
  onToast,
}: {
  refreshKey: number;
  onToast: (msg: string) => void;
}) {
  const [restaurantFilter, setRestaurantFilter] = useState<string>('all');
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [confirmationFilter, setConfirmationFilter] = useState<string>('all');

  const [selectedRestaurantId, setSelectedRestaurantId] = useState<string | null>(null);
  const [inspectedOrder, setInspectedOrder] = useState<EnrichedMonitoringOrder | null>(null);
  const [loading, setLoading] = useState(false);
  const [payload, setPayload] = useState<SalesMonitoringResponse | null>(null);

  const fetchMonitoring = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      const effectiveRest = selectedRestaurantId || restaurantFilter;
      if (effectiveRest && effectiveRest !== 'all') params.set('restaurantId', effectiveRest);
      if (fromDate) params.set('fromDate', fromDate);
      if (toDate) params.set('toDate', toDate);
      if (statusFilter && statusFilter !== 'all') params.set('status', statusFilter);
      if (confirmationFilter && confirmationFilter !== 'all') {
        params.set('confirmationStatus', confirmationFilter);
      }
      const query = params.toString();
      const res = await apiRequest<SalesMonitoringResponse>(
        'admin',
        `/api/admin/sales-monitoring${query ? `?${query}` : ''}`
      );
      setPayload(res);
      setInspectedOrder((prev) =>
        prev ? res.orders.find((o) => o.id === prev.id) || prev : null
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'تعذر تحميل بيانات مراقبة المبيعات والطلبات.');
    } finally {
      setLoading(false);
    }
  }, [selectedRestaurantId, restaurantFilter, fromDate, toDate, statusFilter, confirmationFilter, onToast]);

  useEffect(() => {
    fetchMonitoring();
  }, [fetchMonitoring, refreshKey]);

  const selectedRestaurant = useMemo(() => {
    if (!selectedRestaurantId || !payload) return null;
    return payload.restaurants.find((r) => r.id === selectedRestaurantId) || null;
  }, [selectedRestaurantId, payload]);

  const flaggedNotReceived = useMemo(
    () => (payload?.orders || []).filter((o) => o.confirmationStatus === 'not_received' || o.needsAdminReview),
    [payload]
  );

  const cancelledOrdersList = useMemo(
    () => (payload?.orders || []).filter((o) => o.status === 'cancelled' || o.status === 'rejected'),
    [payload]
  );

  const resetFilters = () => {
    setRestaurantFilter('all');
    setFromDate('');
    setToDate('');
    setStatusFilter('all');
    setConfirmationFilter('all');
  };

  const hasActiveFilters =
    (!selectedRestaurantId && restaurantFilter !== 'all') ||
    Boolean(fromDate) ||
    Boolean(toDate) ||
    statusFilter !== 'all' ||
    confirmationFilter !== 'all';

  return (
    <div className="space-y-6">
      {/* Header & Active View Breadcrumb */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          {selectedRestaurantId ? (
            <button
              type="button"
              onClick={() => setSelectedRestaurantId(null)}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-[#B85A14] hover:underline cursor-pointer"
            >
              <ArrowRight className="w-3.5 h-3.5" />
              <span>العودة لقائمة جميع المطاعم</span>
            </button>
          ) : null}
          <h2 className="font-display font-bold text-xl text-[#111315]">
            {selectedRestaurant
              ? `تفاصيل مبيعات وطلبات: ${selectedRestaurant.name}`
              : 'مراقبة مبيعات وطلبات المطاعم'}
          </h2>
          <p className="text-xs text-[#5B5E63]">
            الفترة المعروضة: <strong className="text-[#111315]">{payload?.salesPeriodLabel || 'كل الفترات (مباشر)'}</strong>
            {' · '}تُحتسب العمولة فقط على الطلبات المكتملة المؤهلة، والطلبات الملغاة أو المرفوضة عمولتها صفر.
          </p>
        </div>
        <button
          type="button"
          onClick={fetchMonitoring}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#E2E4E9] bg-white text-xs font-semibold text-[#111315] hover:bg-[#F8F9FB] disabled:opacity-60 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>تحديث البيانات</span>
        </button>
      </div>

      {/* Filters Bar */}
      <div className="bg-white rounded-2xl border border-[#E2E4E9] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold text-[#111315]">
            <Filter className="w-3.5 h-3.5 text-[#B85A14]" />
            <span>تصفية المبيعات والطلبات</span>
          </div>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="text-xs font-semibold text-[#B85A14] hover:underline cursor-pointer"
            >
              إعادة تعيين الفلاتر
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-[#5B5E63] mb-1">المطعم</label>
            <select
              value={selectedRestaurantId || restaurantFilter}
              disabled={Boolean(selectedRestaurantId)}
              onChange={(e) => setRestaurantFilter(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#DBD8D0] bg-white text-xs text-[#111315] disabled:bg-[#F4F5F7]"
            >
              <option value="all">جميع المطاعم ({payload?.allRestaurants.length || 0})</option>
              {(payload?.allRestaurants || []).map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-[#5B5E63] mb-1">من تاريخ</label>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#DBD8D0] bg-white text-xs text-[#111315]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-[#5B5E63] mb-1">إلى تاريخ</label>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#DBD8D0] bg-white text-xs text-[#111315]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-[#5B5E63] mb-1">حالة الطلب</label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#DBD8D0] bg-white text-xs text-[#111315]"
            >
              <option value="all">كل الحالات</option>
              <option value="pending">بانتظار المراجعة</option>
              <option value="waiting_for_opening">بانتظار فتح المطعم</option>
              <option value="accepted">مقبول</option>
              <option value="completed">مكتمل</option>
              <option value="cancelled_or_rejected">ملغى أو مرفوض</option>
              <option value="cancelled">ملغى فقط</option>
              <option value="rejected">مرفوض فقط</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-[#5B5E63] mb-1">تأكيد استلام العميل</label>
            <select
              value={confirmationFilter}
              onChange={(e) => setConfirmationFilter(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#DBD8D0] bg-white text-xs text-[#111315]"
            >
              <option value="all">الكل</option>
              <option value="confirmed">تم تأكيد الاستلام</option>
              <option value="awaiting">بانتظار تأكيد العميل</option>
              <option value="not_received">بلاغ عدم استلام</option>
            </select>
          </div>
        </div>
      </div>

      {/* KPI Totals Strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="bg-white rounded-2xl border border-[#E2E4E9] p-4">
          <div className="text-[11px] text-[#5B5E63] font-semibold">إجمالي المبيعات (المكتملة)</div>
          <div className="font-display font-bold text-lg text-[#111315] tabular-nums mt-1">
            {formatEgp(payload?.totals.totalSales || 0)}
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-[#E2E4E9] p-4">
          <div className="text-[11px] text-[#5B5E63] font-semibold">عمولة المنصة (المؤهلة فقط)</div>
          <div className="font-display font-bold text-lg text-[#B85A14] tabular-nums mt-1">
            {formatEgp(payload?.totals.totalCommission || 0)}
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-[#E2E4E9] p-4">
          <div className="text-[11px] text-[#5B5E63] font-semibold">طلبات مكتملة</div>
          <div className="font-display font-bold text-lg text-[#0F766E] tabular-nums mt-1">
            {payload?.totals.completedOrders || 0}
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-[#E2E4E9] p-4">
          <div className="text-[11px] text-[#5B5E63] font-semibold">ملغاة / مرفوضة (عمولة 0)</div>
          <div className="font-display font-bold text-lg text-[#B91C1C] tabular-nums mt-1">
            {payload?.totals.cancelledOrders || 0}
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-[#E2E4E9] p-4">
          <div className="text-[11px] text-[#5B5E63] font-semibold">مؤكد / بانتظار العميل</div>
          <div className="font-display font-bold text-lg text-[#111315] tabular-nums mt-1">
            <span className="text-[#0F766E]">{payload?.totals.confirmedCount || 0}</span>
            <span className="text-[#8C8F94] mx-1">/</span>
            <span className="text-[#B85A14]">{payload?.totals.awaitingCount || 0}</span>
          </div>
        </div>
        <div className={`rounded-2xl border p-4 ${(payload?.totals.notReceivedCount || 0) > 0 ? 'bg-[#FEF2F2] border-[#B91C1C]/30' : 'bg-white border-[#E2E4E9]'}`}>
          <div className={`text-[11px] font-semibold ${(payload?.totals.notReceivedCount || 0) > 0 ? 'text-[#B91C1C]' : 'text-[#5B5E63]'}`}>
            بلاغات عدم استلام
          </div>
          <div className={`font-display font-bold text-lg tabular-nums mt-1 ${(payload?.totals.notReceivedCount || 0) > 0 ? 'text-[#B91C1C]' : 'text-[#111315]'}`}>
            {payload?.totals.notReceivedCount || 0}
          </div>
        </div>
      </div>

      {/* Flagged Not-Received Alert Banner */}
      {flaggedNotReceived.length > 0 && (
        <div className="rounded-2xl border border-[#B91C1C]/30 bg-[#FEF2F2] p-4 space-y-2">
          <div className="flex items-center gap-2 text-sm font-bold text-[#B91C1C]">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>تنبيه إداري: توجد {flaggedNotReceived.length} طلبات أبلغ العميل عن عدم استلامها</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {flaggedNotReceived.map((o) => (
              <div
                key={o.id}
                className="flex items-center justify-between gap-3 rounded-xl bg-white border border-[#B91C1C]/20 px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-bold text-[#111315] truncate">
                    طلب {o.orderNumber} · {o.restaurantName}
                  </div>
                  <div className="text-[#5B5E63] truncate">
                    العميل: {o.customerName} {o.customerConfirmationNote ? `— "${o.customerConfirmationNote}"` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setInspectedOrder(o)}
                  className="shrink-0 px-2.5 py-1 rounded-lg bg-[#FEF2F2] text-[#B91C1C] font-bold hover:bg-[#FEE2E2] cursor-pointer"
                >
                  مراجعة
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Restaurants List View */}
      {!selectedRestaurantId && (
        <div className="bg-white rounded-2xl border border-[#E2E4E9] overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E2E4E9] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Store className="w-4 h-4 text-[#B85A14]" />
              <h3 className="font-display font-bold text-base text-[#111315]">
                قائمة جميع المطاعم المسجلة ({payload?.restaurants.length || 0})
              </h3>
            </div>
            <span className="text-[11px] text-[#5B5E63]">اضغط على أي مطعم لعرض تفاصيله وطلباته</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-right">
              <thead className="bg-[#F8F9FB] text-xs text-[#5B5E63] border-b border-[#E2E4E9]">
                <tr>
                  <th className="p-3.5">المطعم</th>
                  <th className="p-3.5">الحالة</th>
                  <th className="p-3.5">إجمالي الطلبات</th>
                  <th className="p-3.5">مقبولة</th>
                  <th className="p-3.5">مكتملة</th>
                  <th className="p-3.5">مرفوضة / ملغاة</th>
                  <th className="p-3.5">إجمالي المبيعات</th>
                  <th className="p-3.5">عمولة المنصة</th>
                  <th className="p-3.5">رصيد المحفظة</th>
                  <th className="p-3.5">تأكيد الاستلام</th>
                  <th className="p-3.5">إجراء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0F1F4]">
                {(payload?.restaurants || []).map((r) => {
                  const st = RESTAURANT_STATUS_LABELS[r.status] || RESTAURANT_STATUS_LABELS.active;
                  return (
                    <tr
                      key={r.id}
                      onClick={() => setSelectedRestaurantId(r.id)}
                      className="hover:bg-[#F8F9FB] transition-colors cursor-pointer"
                    >
                      <td className="p-3.5">
                        <div className="flex items-center gap-2.5">
                          <ImageWithFallback
                            src={r.logoUrl}
                            alt={r.name}
                            className="w-9 h-9 rounded-lg object-cover border border-[#E2E4E9] shrink-0"
                          />
                          <div>
                            <div className="font-bold text-[#111315]">{r.name}</div>
                            <div className="text-[11px] text-[#5B5E63] tabular-nums">
                              نسبة العمولة: {r.commissionRate}%
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="p-3.5">
                        <span className={`px-2 py-0.5 rounded-md text-xs font-bold whitespace-nowrap ${st.cls}`}>
                          {st.label}
                        </span>
                      </td>
                      <td className="p-3.5 tabular-nums font-semibold">{r.totalOrders}</td>
                      <td className="p-3.5 tabular-nums font-semibold text-[#1E3A5F]">{r.acceptedOrders ?? 0}</td>
                      <td className="p-3.5 tabular-nums font-semibold text-[#0F766E]">{r.completedOrders}</td>
                      <td className="p-3.5 tabular-nums font-semibold text-[#B91C1C]">
                        {r.cancelledOrders}
                        {(r.rejectedOrders !== undefined || r.cancelledOnlyOrders !== undefined) && (
                          <div className="text-[10px] text-[#5B5E63] font-normal">
                            ({r.rejectedOrders ?? 0} رفض / {r.cancelledOnlyOrders ?? 0} إلغاء)
                          </div>
                        )}
                      </td>
                      <td className="p-3.5 tabular-nums font-bold text-[#111315] whitespace-nowrap">
                        {formatEgp(r.totalSales)}
                      </td>
                      <td className="p-3.5 tabular-nums font-bold text-[#B85A14] whitespace-nowrap">
                        {formatEgp(r.totalCommission)}
                      </td>
                      <td className={`p-3.5 tabular-nums font-extrabold whitespace-nowrap ${(r.walletBalance ?? 0) <= 0 ? 'text-[#B91C1C]' : 'text-[#0F766E]'}`}>
                        {formatEgp(r.walletBalance ?? 0)}
                      </td>
                      <td className="p-3.5 text-xs whitespace-nowrap">
                        <div className="flex items-center gap-2 tabular-nums">
                          <span className="text-[#0F766E]" title="مؤكد الاستلام">
                            <CheckCircle2 className="w-3.5 h-3.5 inline ml-0.5" />
                            {r.confirmedCount}
                          </span>
                          <span className="text-[#B85A14]" title="بانتظار التأكيد">
                            <Clock className="w-3.5 h-3.5 inline ml-0.5" />
                            {r.awaitingCount}
                          </span>
                          {r.notReceivedCount > 0 && (
                            <span className="text-[#B91C1C] font-bold" title="بلاغ عدم استلام">
                              <AlertTriangle className="w-3.5 h-3.5 inline ml-0.5" />
                              {r.notReceivedCount}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="p-3.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedRestaurantId(r.id);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#111315] text-white text-xs font-semibold hover:bg-[#B85A14] cursor-pointer whitespace-nowrap"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>عرض التفاصيل</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {payload && payload.restaurants.length === 0 && (
                  <tr>
                    <td colSpan={11} className="p-8 text-center text-sm text-[#5B5E63]">
                      لا توجد مطاعم مطابقة للفلتر المحدد.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Selected Restaurant Quick Summary Header + Wallet & Top-Up History */}
      {selectedRestaurant && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-[#E2E4E9] p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <ImageWithFallback
                src={selectedRestaurant.logoUrl}
                alt={selectedRestaurant.name}
                className="w-12 h-12 rounded-xl object-cover border border-[#E2E4E9]"
              />
              <div>
                <div className="font-display font-bold text-lg text-[#111315]">{selectedRestaurant.name}</div>
                <div className="text-xs text-[#5B5E63] flex flex-wrap items-center gap-2 mt-0.5">
                  <span className={`px-2 py-0.5 rounded text-[11px] font-bold ${(RESTAURANT_STATUS_LABELS[selectedRestaurant.status] || RESTAURANT_STATUS_LABELS.active).cls}`}>
                    {(RESTAURANT_STATUS_LABELS[selectedRestaurant.status] || RESTAURANT_STATUS_LABELS.active).label}
                  </span>
                  <span className="tabular-nums">نسبة العمولة: {selectedRestaurant.commissionRate}%</span>
                  <span className={`tabular-nums font-bold ${(selectedRestaurant.walletBalance ?? 0) <= 0 ? 'text-[#B91C1C]' : 'text-[#0F766E]'}`}>
                    رصيد المحفظة: {formatEgp(selectedRestaurant.walletBalance ?? 0)}
                  </span>
                </div>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3 text-center text-xs">
              <div className="px-3 py-2 rounded-xl bg-[#EDF7F5]">
                <div className="text-[#0F766E] font-semibold">مؤكد الاستلام</div>
                <div className="font-display font-bold text-base text-[#0F766E] tabular-nums">
                  {selectedRestaurant.confirmedCount}
                </div>
              </div>
              <div className="px-3 py-2 rounded-xl bg-[#FFF7ED]">
                <div className="text-[#B85A14] font-semibold">بانتظار التأكيد</div>
                <div className="font-display font-bold text-base text-[#B85A14] tabular-nums">
                  {selectedRestaurant.awaitingCount}
                </div>
              </div>
              <div className="px-3 py-2 rounded-xl bg-[#FEF2F2]">
                <div className="text-[#B91C1C] font-semibold">عدم استلام</div>
                <div className="font-display font-bold text-base text-[#B91C1C] tabular-nums">
                  {selectedRestaurant.notReceivedCount}
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white rounded-2xl border border-[#E2E4E9] overflow-hidden">
              <div className="px-4 py-3 border-b border-[#E2E4E9] font-display font-bold text-sm">
                حركات المحفظة والعمولات ({selectedRestaurant.walletTransactions?.length || 0})
              </div>
              {(selectedRestaurant.walletTransactions || []).length === 0 ? (
                <div className="p-5 text-xs text-[#5B5E63] text-center">لا توجد حركات محفظة مسجلة.</div>
              ) : (
                <div className="divide-y divide-[#F0F1F4] max-h-60 overflow-y-auto text-xs">
                  {(selectedRestaurant.walletTransactions || []).map((tx) => (
                    <div key={tx.id} className="p-3 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-bold text-[#111315] truncate">{tx.note}</div>
                        <div className="text-[11px] text-[#5B5E63] tabular-nums">
                          {formatDateTime(tx.createdAt)} {tx.receiptNumber ? `· ${tx.receiptNumber}` : tx.orderNumber ? `· ${tx.orderNumber}` : ''}
                        </div>
                      </div>
                      <div className={`font-bold tabular-nums whitespace-nowrap ${tx.amount > 0 ? 'text-[#0F766E]' : 'text-[#B91C1C]'}`}>
                        {tx.amount > 0 ? '+' : ''}
                        {formatEgp(tx.amount)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white rounded-2xl border border-[#E2E4E9] overflow-hidden">
              <div className="px-4 py-3 border-b border-[#E2E4E9] font-display font-bold text-sm">
                سجل طلبات شحن المحفظة ({selectedRestaurant.topUpRequests?.length || 0})
              </div>
              {(selectedRestaurant.topUpRequests || []).length === 0 ? (
                <div className="p-5 text-xs text-[#5B5E63] text-center">لا توجد طلبات شحن مسجلة.</div>
              ) : (
                <div className="divide-y divide-[#F0F1F4] max-h-60 overflow-y-auto text-xs">
                  {(selectedRestaurant.topUpRequests || []).map((req) => (
                    <div key={req.id} className="p-3 flex items-center justify-between gap-2">
                      <div>
                        <div className="font-bold text-[#111315] tabular-nums">
                          مطلوب: {formatEgp(req.requestedAmount)}
                          {req.status === 'approved' && req.confirmedAmount !== undefined
                            ? ` (معتمد: ${formatEgp(req.confirmedAmount)})`
                            : ''}
                        </div>
                        <div className="text-[11px] text-[#5B5E63] tabular-nums">
                          {formatDateTime(req.createdAt)} {req.paymentReference ? `· ${req.paymentReference}` : ''}
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded font-bold whitespace-nowrap ${
                          req.status === 'approved'
                            ? 'bg-[#EDF7F5] text-[#0F766E]'
                            : req.status === 'rejected'
                              ? 'bg-[#FEF2F2] text-[#B91C1C]'
                              : 'bg-[#FFF7ED] text-[#B85A14]'
                        }`}
                      >
                        {req.status === 'approved' ? 'معتمد' : req.status === 'rejected' ? 'مرفوض' : 'معلق'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Detailed Orders Table */}
      <div className="bg-white rounded-2xl border border-[#E2E4E9] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E2E4E9] flex items-center justify-between gap-2">
          <h3 className="font-display font-bold text-base text-[#111315]">
            سجل الطلبات التفصيلي ({payload?.orders.length || 0})
          </h3>
          <span className="text-[11px] text-[#5B5E63]">اضغط على "تفاصيل" لفحص كل بيانات الطلب</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-right">
            <thead className="bg-[#F8F9FB] text-xs text-[#5B5E63] border-b border-[#E2E4E9]">
              <tr>
                <th className="p-3.5">رقم الطلب</th>
                <th className="p-3.5">المطعم</th>
                <th className="p-3.5">العميل</th>
                <th className="p-3.5">التاريخ</th>
                <th className="p-3.5">الإجمالي</th>
                <th className="p-3.5">العمولة</th>
                <th className="p-3.5">حالة الطلب</th>
                <th className="p-3.5">تأكيد استلام العميل</th>
                <th className="p-3.5">إجراء</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0F1F4]">
              {(payload?.orders || []).map((o) => {
                const isCancel = o.status === 'cancelled' || o.status === 'rejected';
                return (
                  <tr
                    key={o.id}
                    className={
                      o.confirmationStatus === 'not_received'
                        ? 'bg-[#FEF2F2]/40'
                        : isCancel
                          ? 'bg-[#FAFAFA]'
                          : 'hover:bg-[#F8F9FB]'
                    }
                  >
                    <td className="p-3.5 tabular-nums font-bold text-[#111315] whitespace-nowrap">
                      {o.orderNumber}
                    </td>
                    <td className="p-3.5 whitespace-nowrap">{o.restaurantName}</td>
                    <td className="p-3.5">
                      <div className="font-semibold text-[#111315]">{o.customerName}</div>
                      <div className="text-[11px] text-[#5B5E63] tabular-nums">{o.customerPhone}</div>
                    </td>
                    <td className="p-3.5 text-xs text-[#5B5E63] tabular-nums whitespace-nowrap">
                      {formatDateTime(o.createdAt)}
                    </td>
                    <td className={`p-3.5 tabular-nums font-semibold whitespace-nowrap ${isCancel ? 'line-through text-[#8C8F94]' : 'text-[#111315]'}`}>
                      {formatEgp(o.total)}
                    </td>
                    <td className={`p-3.5 tabular-nums font-bold whitespace-nowrap ${isCancel ? 'text-[#8C8F94]' : 'text-[#B85A14]'}`}>
                      {formatEgp(isCancel ? 0 : o.effectiveCommission)}
                    </td>
                    <td className="p-3.5">
                      <div className={`text-xs font-bold ${STATUS_TONE[o.status]}`}>
                        {STATUS_LABELS_AR[o.status]}
                      </div>
                      {isCancel && o.cancellationReasonDisplay && (
                        <div className="text-[11px] text-[#B91C1C] mt-0.5 max-w-[200px] truncate" title={o.cancellationReasonDisplay}>
                          {o.cancellationReasonDisplay}
                        </div>
                      )}
                    </td>
                    <td className="p-3.5">
                      <ConfirmationBadge status={o.confirmationStatus} />
                    </td>
                    <td className="p-3.5">
                      <button
                        type="button"
                        onClick={() => setInspectedOrder(o)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#DBD8D0] text-xs font-semibold text-[#111315] hover:bg-[#F8F9FB] cursor-pointer whitespace-nowrap"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>تفاصيل</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
              {payload && payload.orders.length === 0 && (
                <tr>
                  <td colSpan={9} className="p-8 text-center text-sm text-[#5B5E63]">
                    لا توجد طلبات مطابقة للفلاتر المحددة.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Cancellations & Rejections Audit Log */}
      <div className="bg-white rounded-2xl border border-[#E2E4E9] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E2E4E9] flex items-center gap-2">
          <XCircle className="w-4 h-4 text-[#B91C1C]" />
          <h3 className="font-display font-bold text-base text-[#111315]">
            سجل الطلبات الملغاة والمرفوضة وأسبابها ({cancelledOrdersList.length})
          </h3>
        </div>
        {cancelledOrdersList.length === 0 ? (
          <div className="p-6 text-sm text-[#5B5E63] text-center">
            لا توجد طلبات ملغاة أو مرفوضة في النطاق المحدد.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-right">
              <thead className="bg-[#FEF2F2]/60 text-xs text-[#991B1B] border-b border-[#E2E4E9]">
                <tr>
                  <th className="p-3.5">رقم الطلب</th>
                  <th className="p-3.5">المطعم</th>
                  <th className="p-3.5">النوع</th>
                  <th className="p-3.5">بواسطة</th>
                  <th className="p-3.5">سبب الإلغاء / الرفض</th>
                  <th className="p-3.5">التاريخ والوقت</th>
                  <th className="p-3.5">العمولة المحتسبة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0F1F4]">
                {cancelledOrdersList.map((o) => (
                  <tr key={o.id} className="hover:bg-[#FAFAFA]">
                    <td className="p-3.5 tabular-nums font-bold">{o.orderNumber}</td>
                    <td className="p-3.5">{o.restaurantName}</td>
                    <td className="p-3.5 text-xs font-bold text-[#B91C1C]">{STATUS_LABELS_AR[o.status]}</td>
                    <td className="p-3.5 text-xs">
                      <span className="font-bold text-[#111315]">
                        {o.cancelledByRole ? ACTOR_ROLE_LABELS[o.cancelledByRole] || o.cancelledByRole : 'غير محدد'}
                      </span>
                      {o.cancelledByName && (
                        <div className="text-[#5B5E63]">{o.cancelledByName}</div>
                      )}
                    </td>
                    <td className="p-3.5 text-xs text-[#111315]">
                      {o.cancellationReasonDisplay || 'لم يُذكر سبب'}
                    </td>
                    <td className="p-3.5 text-xs text-[#5B5E63] tabular-nums whitespace-nowrap">
                      {formatDateTime(o.cancelledAt || o.updatedAt)}
                    </td>
                    <td className="p-3.5 text-xs font-bold text-[#0F766E] tabular-nums">
                      {formatEgp(0)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Individual Order Inspector Modal */}
      {inspectedOrder && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => setInspectedOrder(null)}
        >
          <div
            className="bg-white rounded-2xl border border-[#E2E4E9] w-full max-w-2xl max-h-[90vh] overflow-y-auto p-5 sm:p-6 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-[#F0F1F4] pb-4">
              <div>
                <div className="text-xs text-[#5B5E63] tabular-nums">
                  طلب رقم {inspectedOrder.orderNumber} · {formatDateTime(inspectedOrder.createdAt)}
                </div>
                <h3 className="font-display font-bold text-lg text-[#111315] mt-0.5">
                  {inspectedOrder.restaurantName}
                </h3>
                <div className={`text-xs font-bold mt-1 ${STATUS_TONE[inspectedOrder.status]}`}>
                  {STATUS_LABELS_AR[inspectedOrder.status]}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInspectedOrder(null)}
                className="p-1.5 rounded-lg hover:bg-[#F4F5F7] text-[#5B5E63] cursor-pointer"
                aria-label="إغلاق"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Customer Info */}
            <div className="rounded-xl bg-[#F8F9FB] p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <span className="text-[#5B5E63]">اسم العميل:</span>{' '}
                <strong className="text-[#111315]">{inspectedOrder.customerName}</strong>
              </div>
              <div>
                <span className="text-[#5B5E63]">رقم الهاتف:</span>{' '}
                <strong className="text-[#111315] tabular-nums">{inspectedOrder.customerPhone}</strong>
              </div>
              {inspectedOrder.customerEmail && (
                <div>
                  <span className="text-[#5B5E63]">البريد الإلكتروني:</span>{' '}
                  <strong className="text-[#111315]">{inspectedOrder.customerEmail}</strong>
                </div>
              )}
              <div>
                <span className="text-[#5B5E63]">نوع الطلب:</span>{' '}
                <strong className="text-[#111315]">
                  {inspectedOrder.fulfillmentType === 'pickup' ? 'استلام من الفرع' : 'توصيل للمنزل'}
                </strong>
              </div>
              {inspectedOrder.address && (
                <div className="sm:col-span-2">
                  <span className="text-[#5B5E63]">العنوان:</span>{' '}
                  <strong className="text-[#111315]">
                    {inspectedOrder.address.city} — {inspectedOrder.address.area}، {inspectedOrder.address.street}، مبنى{' '}
                    {inspectedOrder.address.building}
                    {inspectedOrder.address.apartment ? `، شقة ${inspectedOrder.address.apartment}` : ''}
                  </strong>
                </div>
              )}
            </div>

            {/* Customer Confirmation Status */}
            {inspectedOrder.status === 'completed' && (
              <div className="rounded-xl border border-[#E2E4E9] p-4 space-y-2">
                <div className="text-xs font-bold text-[#111315]">حالة تأكيد استلام العميل</div>
                <ConfirmationBadge status={inspectedOrder.confirmationStatus} />
                {inspectedOrder.customerConfirmedAt && (
                  <div className="text-xs text-[#5B5E63] tabular-nums">
                    وقت الرد: {formatDateTime(inspectedOrder.customerConfirmedAt)}
                  </div>
                )}
                {inspectedOrder.customerConfirmationNote && (
                  <div className="text-xs text-[#111315] bg-[#F8F9FB] rounded-lg p-2.5">
                    <strong>بلاغ/ملاحظة العميل:</strong> {inspectedOrder.customerConfirmationNote}
                  </div>
                )}
              </div>
            )}

            {/* Cancellation/Rejection Block */}
            {(inspectedOrder.status === 'cancelled' || inspectedOrder.status === 'rejected') && (
              <div className="rounded-xl border border-[#B91C1C]/25 bg-[#FEF2F2] p-4 space-y-1.5 text-xs">
                <div className="font-bold text-[#B91C1C]">بيانات الإلغاء / الرفض</div>
                <div>
                  <span className="text-[#991B1B]">بواسطة:</span>{' '}
                  <strong className="text-[#111315]">
                    {inspectedOrder.cancelledByRole
                      ? ACTOR_ROLE_LABELS[inspectedOrder.cancelledByRole] || inspectedOrder.cancelledByRole
                      : 'غير محدد'}
                    {inspectedOrder.cancelledByName ? ` (${inspectedOrder.cancelledByName})` : ''}
                  </strong>
                </div>
                <div>
                  <span className="text-[#991B1B]">السبب:</span>{' '}
                  <strong className="text-[#111315]">
                    {inspectedOrder.cancellationReasonDisplay || 'لم يُذكر سبب'}
                  </strong>
                </div>
                <div className="tabular-nums">
                  <span className="text-[#991B1B]">التاريخ والوقت:</span>{' '}
                  <strong className="text-[#111315]">
                    {formatDateTime(inspectedOrder.cancelledAt || inspectedOrder.updatedAt)}
                  </strong>
                </div>
              </div>
            )}

            {/* Ordered Items */}
            <div className="space-y-2">
              <div className="text-xs font-bold text-[#111315]">الأصناف المطلوبة وتفاصيل التخصيص</div>
              <div className="divide-y divide-[#F0F1F4] border border-[#E2E4E9] rounded-xl overflow-hidden">
                {inspectedOrder.items.map((item) => {
                  const sizeOpts = item.selectedOptions.filter((o) => o.kind === 'size');
                  const addonOpts = item.selectedOptions.filter((o) => o.kind !== 'size');
                  return (
                    <div key={item.id} className="p-3 flex items-start justify-between gap-3 text-xs">
                      <div className="space-y-0.5 min-w-0">
                        <div>
                          <span className="font-bold tabular-nums">{item.quantity}×</span>{' '}
                          <span className="font-semibold text-[#111315]">{item.name}</span>
                        </div>
                        {sizeOpts.length > 0 && (
                          <div className="text-[#3C3F44] pr-2 space-y-0.5">
                            {sizeOpts.map((o, idx) => {
                              const q = o.quantity ?? 1;
                              const unit = o.optionUnitPrice ?? item.basePrice + o.priceDelta;
                              const tot = o.optionTotal ?? unit * q;
                              return (
                                <div key={`${o.optionId}_${idx}`} className="tabular-nums">
                                  • الحجم: <strong>{o.optionName}</strong> — {q}× {formatEgp(unit)} = <strong>{formatEgp(tot)}</strong>
                                </div>
                              );
                            })}
                          </div>
                        )}
                        {addonOpts.length > 0 && (
                          <div className="text-[#5B5E63] pr-2 space-y-0.5">
                            {addonOpts.map((o, idx) => {
                              const q = o.quantity ?? 1;
                              const unit = o.optionUnitPrice ?? o.priceDelta;
                              const tot = o.optionTotal ?? unit * q;
                              return (
                                <div key={`${o.optionId}_${idx}`} className="tabular-nums">
                                  + إضافة: {o.optionName} — {q}× {formatEgp(unit)} = {formatEgp(tot)}
                                </div>
                              );
                            })}
                          </div>
                        )}
                        {item.notes && (
                          <div className="text-[#92400E] pr-2">ملاحظة: {item.notes}</div>
                        )}
                      </div>
                      <span className="font-bold tabular-nums whitespace-nowrap text-[#111315]">
                        {formatEgp(item.lineTotal)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Financial Summary */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-[#F0F1F4] text-xs">
              <div className="p-3 rounded-xl bg-[#F8F9FB]">
                <div className="text-[#5B5E63]">المجموع الفرعي</div>
                <div className="font-bold text-[#111315] tabular-nums mt-0.5">
                  {formatEgp(inspectedOrder.subtotal)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-[#F8F9FB]">
                <div className="text-[#5B5E63]">رسوم التوصيل</div>
                <div className="font-bold text-[#111315] tabular-nums mt-0.5">
                  {inspectedOrder.deliveryFee === 0 ? 'مجاني' : formatEgp(inspectedOrder.deliveryFee)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-[#F8F9FB]">
                <div className="text-[#5B5E63]">إجمالي الطلب النهائي</div>
                <div className="font-bold text-[#111315] tabular-nums mt-0.5">
                  {formatEgp(inspectedOrder.total)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-[#FFF7ED]">
                <div className="text-[#B85A14]">عمولة المنصة</div>
                <div className="font-bold text-[#B85A14] tabular-nums mt-0.5">
                  {formatEgp(
                    inspectedOrder.status === 'cancelled' || inspectedOrder.status === 'rejected'
                      ? 0
                      : inspectedOrder.effectiveCommission
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
