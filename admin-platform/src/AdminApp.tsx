import {
  ClipboardList,
  Copy,
  CreditCard,
  Download,
  KeyRound,
  LayoutDashboard,
  LogOut,
  MapPin,
  Megaphone,
  Pencil,
  Plus,
  RefreshCw,
  Settings,
  ShieldCheck,
  Store,
  Trash2,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  AuditLog,
  Banner,
  Complaint,
  Coupon,
  FinancialLedgerEntry,
  Governorate,
  LedgerPaymentChannel,
  Offer,
  Order,
  DiscountFundingSource,
  PaymentConfiguration,
  PaymentSystemMode,
  PlatformSettings,
  Restaurant,
  RestaurantBalanceSummary,
  SafeUser,
} from '../../shared-backend/types.ts';

const FUNDING_LABELS: Record<DiscountFundingSource, string> = {
  platform: 'ممول من المنصة',
  restaurant: 'ممول من المطعم',
  shared: 'مشترك (المنصة + المطعم)',
};

const LEDGER_TYPE_LABELS: Record<FinancialLedgerEntry['type'], string> = {
  order_commission: 'عمولة طلب مكتمل',
  restaurant_earning: 'استحقاق مطعم',
  settlement_payout: 'تسوية وتحويل لمطعم',
  manual_collection: 'تحصيل عمولة من مطعم',
  refund: 'استرداد مالي لعميل',
  reversal: 'قيد عكسي (إلغاء)',
};

const LEDGER_CHANNEL_LABELS: Record<LedgerPaymentChannel, string> = {
  cash: 'نقدي (كاش)',
  vodafone_cash: 'فودافون كاش',
  instapay: 'إنستاباي',
  bank_transfer: 'تحويل بنكي',
  other: 'أخرى',
};
import { BrandMark } from './components/BrandMark.tsx';
import { ImageWithFallback } from './components/ImageWithFallback.tsx';
import { PWAInstallButton } from './components/PWAInstallButton.tsx';
import { apiRequest, connectRealtimeSocket, isDemoClient, setPortalToken } from './lib/api.ts';
import {
  InlineRestaurantCategoriesPicker,
  type AdminCategoryOption,
} from './components/InlineRestaurantCategoriesPicker.tsx';
import { AdminComplaintsSection } from './components/AdminComplaintsSection.tsx';
import { AdminGovernoratesSection } from './components/AdminGovernoratesSection.tsx';
import { AdminSalesMonitoringSection } from './components/AdminSalesMonitoringSection.tsx';
import { AdminWalletsSection } from './components/AdminWalletsSection.tsx';
import { ImageUploader } from './components/ImageUploader.tsx';
import {
  exportCsv,
  formatDateTime,
  formatEgp,
  STATUS_LABELS_AR,
  STATUS_TONE,
} from './lib/format.ts';

type AdminSection =
  | 'overview'
  | 'restaurants'
  | 'governorates'
  | 'orders'
  | 'wallets'
  | 'customers'
  | 'marketing'
  | 'payments'
  | 'settings';

interface AdminDashboardPayload {
  metrics: {
    totalCustomers: number;
    totalRestaurants: number;
    activeRestaurants: number;
    pendingRestaurants: number;
    totalBranches: number;
    totalOrders: number;
    activeOrders: number;
    completedOrdersCount: number;
    cancelledOrders: number;
    grossTransactionValue: number;
    platformRevenue: number;
    totalCommissions: number;
    collectedCommissions?: number;
    commissionsDue?: number;
    totalSettlements?: number;
    totalRefunds?: number;
    restaurantLiabilities: number;
  };
  restaurantBalances?: RestaurantBalanceSummary[];
  restaurants: Restaurant[];
  restaurantCategories?: AdminCategoryOption[];
  governorates?: Governorate[];
  customers: SafeUser[];
  orders: Order[];
  ledger: FinancialLedgerEntry[];
  coupons: Coupon[];
  offers?: Offer[];
  banners: Banner[];
  complaints: Complaint[];
  platformComplaints?: Complaint[];
  restaurantComplaints?: Complaint[];
  paymentConfig: PaymentConfiguration;
  auditLogs: AuditLog[];
  settings: PlatformSettings;
}

export function AdminApp() {
  const [user, setUser] = useState<SafeUser | null>(null);
  const [hasAdmin, setHasAdmin] = useState<boolean>(true);
  const [adminSetupConfigured, setAdminSetupConfigured] = useState<boolean>(false);
  const [authMode, setAuthMode] = useState<'claim' | 'login'>('login');
  const [authForm, setAuthForm] = useState({ name: '', email: '', phone: '', password: '', adminPasscode: '' });
  const [authError, setAuthError] = useState('');

  const [section, setSection] = useState<AdminSection>('overview');
  const [data, setData] = useState<AdminDashboardPayload | null>(null);
  const [toast, setToast] = useState('');
  const [ordersRefreshTick, setOrdersRefreshTick] = useState(0);

  const [ledgerForm, setLedgerForm] = useState({
    restaurantId: 'rest_nil_grill',
    type: 'manual_collection' as 'settlement_payout' | 'manual_collection' | 'refund',
    amount: 100,
    paymentChannel: 'instapay' as LedgerPaymentChannel,
    referenceNumber: '',
    note: '',
  });
  const [ledgerFilterRest, setLedgerFilterRest] = useState<string>('all');
  const [ledgerFilterType, setLedgerFilterType] = useState<string>('all');
  const [ledgerSearch, setLedgerSearch] = useState<string>('');
  const [reversingId, setReversingId] = useState<string | null>(null);
  const [reverseReason, setReverseReason] = useState<string>('');
  const [editingCouponId, setEditingCouponId] = useState<string | null>(null);
  const [couponForm, setCouponForm] = useState({
    code: '',
    title: '',
    description: '',
    discountType: 'percentage' as 'percentage' | 'fixed',
    discountValue: 10,
    minOrder: 100,
    maxDiscount: 60,
    usageLimit: 200,
    maxUsagePerCustomer: 0,
    firstOrderOnly: false,
    scope: 'all' as 'all' | 'specific',
    applicableRestaurantIds: [] as string[],
    fundingSource: 'platform' as DiscountFundingSource,
    platformSharePercent: 50,
    startsAt: '',
    expiresAt: '2027-12-31',
  });
  const [offerForm, setOfferForm] = useState({
    title: '',
    description: '',
    imageUrl: '',
    discountType: 'percentage' as 'percentage' | 'fixed',
    discountValue: 15,
    scope: 'all' as 'all' | 'specific',
    restaurantIds: [] as string[],
    isFeatured: true,
    fundingSource: 'platform' as DiscountFundingSource,
    platformSharePercent: 50,
    startsAt: '',
    expiresAt: '2027-12-31',
  });
  const [settingsForm, setSettingsForm] = useState({
    defaultCommissionRate: 5,
    serviceFeeAmount: 10,
    supportPhone: '19842',
    supportEmail: 'support@mat3ammasr.com',
  });
  const [governorates, setGovernorates] = useState<Governorate[]>([]);
  const [paymentModeChoice, setPaymentModeChoice] = useState<PaymentSystemMode>('coming_soon');
  const [paymentError, setPaymentError] = useState('');
  const [confirmDeleteRestId, setConfirmDeleteRestId] = useState<string | null>(null);
  const [deletingRestId, setDeletingRestId] = useState<string | null>(null);
  const [showAddRest, setShowAddRest] = useState(false);
  const [addingRest, setAddingRest] = useState(false);
  const [createdRestInfo, setCreatedRestInfo] = useState<{ name: string; code: string } | null>(null);
  const [addRestForm, setAddRestForm] = useState({
    name: '',
    categoryIds: [] as string[],
    governorateId: '',
    city: 'القاهرة',
    phone: '',
    logoUrl: '',
    commissionRate: 5,
  });
  const [editingRestId, setEditingRestId] = useState<string | null>(null);
  const [savingEditRest, setSavingEditRest] = useState(false);
  const [editRestForm, setEditRestForm] = useState({
    name: '',
    categoryIds: [] as string[],
    governorateId: '',
    city: 'القاهرة',
    phone: '',
    logoUrl: '',
    commissionRate: 5,
    status: 'active' as Restaurant['status'],
  });

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3500);
  }, []);

  useEffect(() => {
    apiRequest<{ hasAdmin: boolean; adminSetupConfigured?: boolean }>('admin', '/api/auth/setup-status')
      .then((res) => {
        const configured = Boolean(res.adminSetupConfigured);
        setHasAdmin(res.hasAdmin);
        setAdminSetupConfigured(configured);
        setAuthMode(!res.hasAdmin && configured ? 'claim' : 'login');
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!isDemoClient() || user) return;
    let cancelled = false;
    apiRequest<{ token: string; user: SafeUser }>('admin', '/api/demo/auto-login', {
      method: 'POST',
      body: JSON.stringify({ role: 'admin' }),
    })
      .then((res) => {
        if (cancelled) return;
        setPortalToken('admin', res.token);
        setUser(res.user);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadDashboard = useCallback(async () => {
    try {
      const [payload, govRes] = await Promise.all([
        apiRequest<AdminDashboardPayload>('admin', '/api/admin/dashboard'),
        apiRequest<{ governorates: Governorate[] }>('admin', '/api/admin/governorates').catch(() => ({
          governorates: [] as Governorate[],
        })),
      ]);
      setData(payload);
      setGovernorates(govRes.governorates || payload.governorates || []);
      setPaymentModeChoice(payload.paymentConfig.mode);
      setSettingsForm({
        defaultCommissionRate: payload.settings.defaultCommissionRate ?? 5,
        serviceFeeAmount: payload.settings.serviceFeeAmount,
        supportPhone: payload.settings.supportPhone,
        supportEmail: payload.settings.supportEmail,
      });
      if (payload.restaurants[0]) {
        setLedgerForm((f) => ({ ...f, restaurantId: f.restaurantId || payload.restaurants[0].id }));
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تحميل لوحة الإدارة.');
    }
  }, [showToast]);

  useEffect(() => {
    if (user) loadDashboard();
  }, [user, loadDashboard]);

  useEffect(() => {
    if (!user) return;
    return connectRealtimeSocket({ channel: 'admin' }, (event) => {
      if (
        [
          'order:created',
          'order:updated',
          'catalog:updated',
          'payment:updated',
          'ledger:updated',
          'wallet:updated',
          'governorates:updated',
          'complaint:updated',
        ].includes(event)
      ) {
        loadDashboard();
        if (['order:created', 'order:updated', 'catalog:updated', 'wallet:updated'].includes(event)) {
          setOrdersRefreshTick((n) => n + 1);
        }
      }
    });
  }, [user, loadDashboard]);

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    try {
      const endpoint = authMode === 'claim' ? '/api/auth/claim-admin' : '/api/auth/login';
      const body =
        authMode === 'claim'
          ? {
              name: authForm.name,
              email: authForm.email,
              password: authForm.password,
              adminPasscode: authForm.adminPasscode,
              ...(authForm.phone.trim() ? { phone: authForm.phone.trim() } : {}),
            }
          : { email: authForm.email, password: authForm.password, portal: 'admin' };
      const res = await apiRequest<{ token: string; user: SafeUser }>('admin', endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setPortalToken('admin', res.token);
      setUser(res.user);
      setHasAdmin(true);
      setAuthForm((f) => ({ ...f, password: '', adminPasscode: '' }));
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'تعذر تسجيل الدخول.');
    }
  };

  const handleLogout = async () => {
    await apiRequest('admin', '/api/auth/logout', { method: 'POST' }).catch(() => {});
    setPortalToken('admin', null);
    setUser(null);
    setData(null);
  };

  const updateRestaurant = async (id: string, patch: Record<string, unknown>) => {
    await apiRequest('admin', `/api/admin/restaurants/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    showToast('تم تحديث بيانات المطعم.');
    loadDashboard();
  };

  const deleteRestaurant = async (id: string, name: string) => {
    setDeletingRestId(id);
    try {
      await apiRequest('admin', `/api/admin/restaurants/${id}`, {
        method: 'DELETE',
      });
      setConfirmDeleteRestId(null);
      setLedgerForm((f) => (f.restaurantId === id ? { ...f, restaurantId: '' } : f));
      showToast(`تم حذف مطعم «${name}» نهائيًا.`);
      loadDashboard();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر حذف المطعم.');
    } finally {
      setDeletingRestId(null);
    }
  };

  const reissueRestaurantCode = async (id: string, name: string) => {
    try {
      const res = await apiRequest<{ restaurant: Restaurant }>(
        'admin',
        `/api/admin/restaurants/${id}/issue-code`,
        { method: 'POST' }
      );
      showToast(`تم إصدار كود تفعيل جديد لمطعم ${name}: ${res.restaurant.accessCode}`);
      loadDashboard();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر إصدار كود جديد.');
    }
  };

  const handleCreateRestaurant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addRestForm.name.trim()) return;
    if (addRestForm.categoryIds.length === 0) {
      showToast('يرجى اختيار أو إنشاء تصنيف مطاعم مفعل واحد على الأقل.');
      return;
    }
    setAddingRest(true);
    try {
      const selectedGov = governorates.find((g) => g.id === addRestForm.governorateId);
      const res = await apiRequest<{ restaurant: Restaurant }>(
        'admin',
        '/api/admin/restaurants',
        {
          method: 'POST',
          body: JSON.stringify({
            name: addRestForm.name.trim(),
            categoryIds: addRestForm.categoryIds,
            governorateId: addRestForm.governorateId || undefined,
            governorate: selectedGov?.nameAr || undefined,
            city: addRestForm.city.trim() || selectedGov?.nameAr || 'القاهرة',
            phone: addRestForm.phone.trim(),
            logoUrl: addRestForm.logoUrl.trim() || undefined,
            commissionRate: Number(addRestForm.commissionRate) || 5,
          }),
        }
      );
      const newCode = res.restaurant.accessCode || '';
      setCreatedRestInfo({ name: res.restaurant.name, code: newCode });
      setAddRestForm({
        name: '',
        categoryIds: [],
        governorateId: '',
        city: 'القاهرة',
        phone: '',
        logoUrl: '',
        commissionRate: data?.settings.defaultCommissionRate ?? 5,
      });
      setShowAddRest(false);
      showToast(`تمت إضافة مطعم «${res.restaurant.name}» وإصدار كود التفعيل.`);
      loadDashboard();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر إضافة المطعم.');
    } finally {
      setAddingRest(false);
    }
  };

  const openEditRestaurant = (rest: Restaurant) => {
    const initialIds =
      Array.isArray(rest.categoryIds) && rest.categoryIds.length > 0
        ? [...rest.categoryIds]
        : rest.categoryId
          ? [rest.categoryId]
          : [];
    setEditingRestId(rest.id);
    setEditRestForm({
      name: rest.name || '',
      categoryIds: initialIds,
      governorateId: rest.governorateId || '',
      city: rest.city || rest.branches?.[0]?.city || 'القاهرة',
      phone: rest.primaryPhone || rest.branches?.[0]?.phone || '',
      logoUrl: rest.logoUrl || '',
      commissionRate: rest.commissionRate ?? 5,
      status: rest.status,
    });
  };

  const handleSaveEditRestaurant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRestId) return;
    if (editRestForm.name.trim().length < 2) {
      showToast('اسم المطعم يجب أن يكون حرفين على الأقل.');
      return;
    }
    if (editRestForm.categoryIds.length === 0) {
      showToast('يجب تعيين تصنيف واحد على الأقل للمطعم.');
      return;
    }
    setSavingEditRest(true);
    try {
      const selectedGov = governorates.find((g) => g.id === editRestForm.governorateId);
      await apiRequest('admin', `/api/admin/restaurants/${editingRestId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editRestForm.name.trim(),
          categoryIds: editRestForm.categoryIds,
          governorateId: editRestForm.governorateId || undefined,
          governorate: selectedGov?.nameAr || undefined,
          city: editRestForm.city.trim() || selectedGov?.nameAr || 'القاهرة',
          phone: editRestForm.phone.trim(),
          logoUrl: editRestForm.logoUrl.trim() || undefined,
          commissionRate: Number(editRestForm.commissionRate) || 0,
          status: editRestForm.status,
        }),
      });
      setEditingRestId(null);
      showToast('تم حفظ بيانات وتصنيفات المطعم ومزامنتها فورًا.');
      loadDashboard();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تحديث بيانات المطعم.');
    } finally {
      setSavingEditRest(false);
    }
  };

  const copyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      showToast(`تم نسخ الكود: ${code}`);
    } catch {
      showToast(`انسخ الكود يدويًا: ${code}`);
    }
  };

  const handleRecordLedger = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('admin', '/api/admin/ledger', {
        method: 'POST',
        body: JSON.stringify({
          restaurantId: ledgerForm.restaurantId,
          type: ledgerForm.type,
          amount: Number(ledgerForm.amount),
          paymentChannel: ledgerForm.paymentChannel,
          referenceNumber: ledgerForm.referenceNumber.trim() || undefined,
          note: ledgerForm.note.trim(),
        }),
      });
      setLedgerForm((f) => ({ ...f, amount: 100, referenceNumber: '', note: '' }));
      showToast('تم تسجيل القيد المالي في دفتر الأستاذ وتحديث الأرصدة.');
      loadDashboard();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تسجيل القيد.');
    }
  };

  const handleReverseLedger = async (entryId: string) => {
    if (reverseReason.trim().length < 3) {
      showToast('يرجى كتابة سبب الإلغاء (3 أحرف على الأقل).');
      return;
    }
    try {
      await apiRequest('admin', `/api/admin/ledger/${entryId}/reverse`, {
        method: 'POST',
        body: JSON.stringify({ reason: reverseReason.trim() }),
      });
      setReversingId(null);
      setReverseReason('');
      showToast('تم إلغاء القيد بقيد عكسي وتحديث الأرصدة بأمان.');
      loadDashboard();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر إلغاء القيد.');
    }
  };

  const selectedRestBalance = useMemo(() => {
    return data?.restaurantBalances?.find((b) => b.restaurantId === ledgerForm.restaurantId);
  }, [data, ledgerForm.restaurantId]);

  const filteredLedger = useMemo(() => {
    if (!data) return [];
    const q = ledgerSearch.trim().toLowerCase();
    return data.ledger.filter((l) => {
      if (ledgerFilterRest !== 'all' && l.restaurantId !== ledgerFilterRest) return false;
      if (ledgerFilterType !== 'all' && l.type !== ledgerFilterType) return false;
      if (!q) return true;
      return (
        l.restaurantName.toLowerCase().includes(q) ||
        l.note.toLowerCase().includes(q) ||
        (l.orderNumber || '').toLowerCase().includes(q) ||
        (l.referenceNumber || '').toLowerCase().includes(q) ||
        l.recordedBy.toLowerCase().includes(q)
      );
    });
  }, [data, ledgerFilterRest, ledgerFilterType, ledgerSearch]);

  const resetCouponForm = () => {
    setEditingCouponId(null);
    setCouponForm({
      code: '',
      title: '',
      description: '',
      discountType: 'percentage',
      discountValue: 10,
      minOrder: 100,
      maxDiscount: 60,
      usageLimit: 200,
      maxUsagePerCustomer: 0,
      firstOrderOnly: false,
      scope: 'all',
      applicableRestaurantIds: [],
      fundingSource: 'platform',
      platformSharePercent: 50,
      startsAt: '',
      expiresAt: '2027-12-31',
    });
  };

  const handleSaveCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (couponForm.scope === 'specific' && couponForm.applicableRestaurantIds.length === 0) {
      showToast('يرجى اختيار مطعم واحد على الأقل أو اختيار "جميع المطاعم".');
      return;
    }
    try {
      const payload = {
        ...couponForm,
        discountValue: Number(couponForm.discountValue),
        minOrder: Number(couponForm.minOrder),
        maxDiscount:
          couponForm.discountType === 'fixed'
            ? Number(couponForm.discountValue)
            : Number(couponForm.maxDiscount) > 0
              ? Number(couponForm.maxDiscount)
              : undefined,
        usageLimit: Number(couponForm.usageLimit),
        maxUsagePerCustomer:
          Number(couponForm.maxUsagePerCustomer) > 0
            ? Number(couponForm.maxUsagePerCustomer)
            : editingCouponId
              ? null
              : undefined,
        platformSharePercent:
          couponForm.fundingSource === 'shared' ? Number(couponForm.platformSharePercent) : undefined,
      };
      if (editingCouponId) {
        await apiRequest('admin', `/api/admin/coupons/${editingCouponId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        showToast('تم تحديث الكوبون وإعدادات المطاعم المشاركة بنجاح.');
      } else {
        await apiRequest('admin', '/api/admin/coupons', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        showToast('تم إنشاء الكوبون الترويجي بنجاح.');
      }
      resetCouponForm();
      loadDashboard();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر حفظ الكوبون.');
    }
  };

  const handleCreateOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (offerForm.scope === 'specific' && offerForm.restaurantIds.length === 0) {
      showToast('يرجى اختيار مطعم مشارك واحد على الأقل أو اختيار "جميع المطاعم".');
      return;
    }
    try {
      await apiRequest('admin', '/api/admin/offers', {
        method: 'POST',
        body: JSON.stringify({
          ...offerForm,
          discountValue: Number(offerForm.discountValue),
          platformSharePercent:
            offerForm.fundingSource === 'shared' ? Number(offerForm.platformSharePercent) : undefined,
        }),
      });
      setOfferForm({
        title: '',
        description: '',
        imageUrl: '',
        discountType: 'percentage',
        discountValue: 15,
        scope: 'all',
        restaurantIds: [],
        isFeatured: true,
        fundingSource: 'platform',
        platformSharePercent: 50,
        startsAt: '',
        expiresAt: '2027-12-31',
      });
      showToast('تم إنشاء العرض الترويجي بنجاح.');
      loadDashboard();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر إنشاء العرض.');
    }
  };

  const handleDeleteOffer = async (id: string) => {
    try {
      await apiRequest('admin', `/api/admin/offers/${id}`, { method: 'DELETE' });
      showToast('تم حذف العرض.');
      loadDashboard();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر حذف العرض.');
    }
  };

  const handleDeleteCoupon = async (id: string, code: string) => {
    try {
      await apiRequest('admin', `/api/admin/coupons/${id}`, { method: 'DELETE' });
      if (editingCouponId === id) resetCouponForm();
      showToast(`تم حذف الكوبون ${code}.`);
      loadDashboard();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر حذف الكوبون.');
    }
  };

  const handlePaymentUpdate = async (mode: PaymentSystemMode, enableAttempt = false) => {
    setPaymentError('');
    try {
      await apiRequest('admin', '/api/admin/payment-config', {
        method: 'PATCH',
        body: JSON.stringify({ mode, electronicEnabled: enableAttempt }),
      });
      showToast('تم تحديث إعدادات بوابة الدفع الإلكتروني.');
      loadDashboard();
    } catch (err) {
      setPaymentError(err instanceof Error ? err.message : 'تعذر تحديث الإعدادات.');
    }
  };

  const chartData = useMemo(() => {
    if (!data) return [];
    return data.restaurants.slice(0, 5).map((r) => {
      const restOrders = data.orders.filter((o) => o.restaurantId === r.id && o.status === 'completed');
      return {
        name: r.name.split(' ')[0],
        sales: restOrders.reduce((s, o) => s + o.total, 0),
        commission: restOrders.reduce((s, o) => s + o.commissionAmount, 0),
      };
    });
  }, [data]);

  if (!user) {
    return (
      <div className="min-h-screen bg-[#0F141A] flex items-center justify-center p-4">
        <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 rounded-3xl overflow-hidden bg-white shadow-2xl">
          <div className="lg:col-span-5 relative hidden lg:block bg-[#0F141A]">
            <ImageWithFallback
              src="/src/assets/images/dish_seafood_alexandria_1797979193155.jpg"
              alt="لوحة الإدارة الرئيسية لمطاعم مصر"
              className="w-full h-full object-cover opacity-80"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0F141A] via-[#0F141A]/55 to-transparent p-8 flex flex-col justify-between text-white">
              <BrandMark inverted />
              <div>
                <div className="inline-flex items-center gap-2 text-xs text-white/80 mb-2">
                  <ShieldCheck className="w-4 h-4 text-[#B85A14]" />
                  <span>بوابة الإدارة العليا المؤمّنة</span>
                </div>
                <h2 className="font-display font-extrabold text-2xl leading-snug">
                  التحكم المركزي الكامل في منظومة مطاعم مصر
                </h2>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7 p-7 sm:p-10 space-y-6">
            <div className="lg:hidden">
              <BrandMark />
            </div>
            <div>
              <h1 className="font-display font-extrabold text-2xl text-[#111315]">
                {authMode === 'claim' ? 'تهيئة حساب المدير الرئيسي' : 'دخول لوحة الإدارة الرئيسية'}
              </h1>
              <p className="text-sm text-[#5B5E63] mt-1">
                {!hasAdmin && adminSetupConfigured
                  ? 'أدخل البريد الإداري ورمز التهيئة المضبوط على السيرفر مع كلمة مرور جديدة لتأمين اللوحة.'
                  : !hasAdmin
                  ? 'تهيئة المدير الرئيسي مغلقة حاليًا حتى يتم ضبط ADMIN_EMAIL وADMIN_PASSCODE على السيرفر.'
                  : 'مخصص لمالك المنصة والإداريين المصرح لهم فقط.'}
              </p>
            </div>

            {!hasAdmin && adminSetupConfigured && (
              <div className="grid grid-cols-2 p-1 rounded-xl bg-[#F1F0EC]">
                <button
                  type="button"
                  onClick={() => setAuthMode('claim')}
                  className={`py-2 rounded-lg text-sm font-semibold cursor-pointer ${authMode === 'claim' ? 'bg-white shadow-xs' : 'text-[#5B5E63]'}`}
                >
                  تهيئة المدير الأول
                </button>
                <button
                  type="button"
                  onClick={() => setAuthMode('login')}
                  className={`py-2 rounded-lg text-sm font-semibold cursor-pointer ${authMode === 'login' ? 'bg-white shadow-xs' : 'text-[#5B5E63]'}`}
                >
                  تسجيل الدخول
                </button>
              </div>
            )}

            {!hasAdmin && !adminSetupConfigured && (
              <div className="rounded-xl bg-[#FFF7ED] border border-[#FED7AA] text-[#9A3412] px-3.5 py-2.5 text-xs font-medium">
                لأمان النظام، لا يمكن إنشاء حساب مدير رئيسي بدون ضبط متغيرات السيرفر ADMIN_EMAIL وADMIN_PASSCODE أولًا.
              </div>
            )}

            <form onSubmit={handleAuth} className="space-y-3.5">
              {authMode === 'claim' && (
                <>
                  <input
                    required
                    placeholder="الاسم الكامل للمدير"
                    value={authForm.name}
                    onChange={(e) => setAuthForm({ ...authForm, name: e.target.value })}
                    className="w-full h-11 rounded-xl border border-[#DBD8D0] px-3.5 text-sm"
                  />
                  <input
                    required
                    type="password"
                    placeholder="رمز التهيئة الإداري (ADMIN_PASSCODE)"
                    value={authForm.adminPasscode}
                    onChange={(e) => setAuthForm({ ...authForm, adminPasscode: e.target.value })}
                    className="w-full h-11 rounded-xl border border-[#DBD8D0] px-3.5 text-sm"
                  />
                </>
              )}
              <input
                required
                type="email"
                placeholder="البريد الإلكتروني الإداري"
                value={authForm.email}
                onChange={(e) => setAuthForm({ ...authForm, email: e.target.value })}
                className="w-full h-11 rounded-xl border border-[#DBD8D0] px-3.5 text-sm"
              />
              <input
                required
                type="password"
                placeholder="كلمة المرور"
                value={authForm.password}
                onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })}
                className="w-full h-11 rounded-xl border border-[#DBD8D0] px-3.5 text-sm"
              />
              {authError && (
                <div className="rounded-xl bg-[#FEF2F2] text-[#B91C1C] px-3.5 py-2.5 text-xs font-medium">
                  {authError}
                </div>
              )}
              <button
                type="submit"
                className="w-full h-12 rounded-xl bg-[#0F141A] hover:bg-[#B85A14] text-white font-bold text-sm transition-colors cursor-pointer"
              >
                {authMode === 'claim' ? 'تأمين ودخول الإدارة' : 'دخول آمن'}
              </button>
            </form>
            <div className="pt-1">
              <PWAInstallButton variant="card" label="تثبيت لوحة الإدارة" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  const navItems: Array<{ id: AdminSection; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'overview', label: 'المؤشرات العامة', icon: LayoutDashboard },
    { id: 'restaurants', label: 'إدارة المطاعم', icon: Store },
    { id: 'governorates', label: 'المحافظات', icon: MapPin },
    { id: 'orders', label: 'مبيعات وطلبات المطاعم', icon: ClipboardList },
    { id: 'wallets', label: 'المحافظ وطلبات الشحن', icon: Wallet },
    { id: 'customers', label: 'العملاء والشكاوى', icon: Users },
    { id: 'marketing', label: 'العروض والكوبونات', icon: Megaphone },
    { id: 'payments', label: 'الدفع الإلكتروني', icon: CreditCard },
    { id: 'settings', label: 'إعدادات المنصة', icon: Settings },
  ];

  return (
    <div className="min-h-screen bg-[#F4F5F7] text-[#111315] flex flex-col lg:flex-row">
      <aside className="lg:w-64 bg-[#0F141A] text-white flex flex-col shrink-0">
        <div className="p-5 border-b border-white/10">
          <BrandMark inverted compact />
          <div className="text-xs text-white/60 mt-2">لوحة الإدارة الرئيسية</div>
        </div>
        <nav className="p-3 flex lg:flex-col gap-1 overflow-x-auto lg:overflow-visible no-scrollbar">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setSection(item.id)}
                className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active ? 'bg-[#B85A14] text-white' : 'text-white/75 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
        <div className="mt-auto hidden lg:block p-4 border-t border-white/10 space-y-2">
          <div className="text-xs text-white/60 truncate">{user.name}</div>
          <button
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>تسجيل الخروج</span>
          </button>
        </div>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 bg-white border-b border-[#E2E4E9] px-5 sm:px-7 flex items-center justify-between gap-4">
          <h1 className="font-display font-bold text-lg truncate">
            {navItems.find((n) => n.id === section)?.label}
          </h1>
          <div className="flex items-center gap-3 shrink-0">
            <div className="hidden sm:block text-xs font-semibold text-[#5B5E63] whitespace-nowrap">
              حالة الدفع الإلكتروني:{' '}
              <span className={data?.paymentConfig.electronicEnabled ? 'text-[#0F766E]' : 'text-[#B45309]'}>
                {data?.paymentConfig.electronicEnabled ? 'مفعّل' : 'قريبًا'}
              </span>
            </div>
          </div>
        </header>

        <main className="p-5 sm:p-7 space-y-6 flex-1">
          {!data ? (
            <div className="h-64 rounded-2xl bg-[#E5E7EB] animate-pulse" />
          ) : section === 'overview' ? (
            <div className="space-y-6">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[
                  { label: 'حجم المعاملات الإجمالي', value: formatEgp(data.metrics.grossTransactionValue) },
                  { label: 'إيرادات العمولات', value: formatEgp(data.metrics.platformRevenue) },
                  { label: 'المطاعم النشطة / المعلقة', value: `${data.metrics.activeRestaurants} / ${data.metrics.pendingRestaurants}` },
                  { label: 'مستحقات المطاعم القائمة', value: formatEgp(data.metrics.restaurantLiabilities) },
                ].map((k) => (
                  <div key={k.label} className="bg-white rounded-2xl border border-[#E2E4E9] p-5">
                    <div className="text-xs text-[#5B5E63]">{k.label}</div>
                    <div className="font-display font-extrabold text-2xl tabular-nums mt-1.5">{k.value}</div>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-8 bg-white rounded-2xl border border-[#E2E4E9] p-6">
                  <h2 className="font-display font-bold text-lg mb-4">المبيعات والعمولات حسب المطعم</h2>
                  <div className="h-72">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={chartData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#ECEEF2" />
                        <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#5B5E63' }} />
                        <YAxis tick={{ fontSize: 12, fill: '#5B5E63' }} />
                        <Tooltip />
                        <Bar dataKey="sales" name="المبيعات" fill="#0F141A" radius={[6, 6, 0, 0]} />
                        <Bar dataKey="commission" name="العمولة" fill="#B85A14" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
                <div className="lg:col-span-4 bg-white rounded-2xl border border-[#E2E4E9] p-6 space-y-3 text-sm">
                  <h2 className="font-display font-bold text-lg">مؤشرات المنصة</h2>
                  <div className="divide-y divide-[#F0F1F4]">
                    <div className="py-2.5 flex justify-between"><span className="text-[#5B5E63]">إجمالي العملاء</span><strong className="tabular-nums">{data.metrics.totalCustomers}</strong></div>
                    <div className="py-2.5 flex justify-between"><span className="text-[#5B5E63]">إجمالي الفروع</span><strong className="tabular-nums">{data.metrics.totalBranches}</strong></div>
                    <div className="py-2.5 flex justify-between"><span className="text-[#5B5E63]">إجمالي الطلبات</span><strong className="tabular-nums">{data.metrics.totalOrders}</strong></div>
                    <div className="py-2.5 flex justify-between"><span className="text-[#5B5E63]">الطلبات النشطة</span><strong className="tabular-nums text-[#B85A14]">{data.metrics.activeOrders}</strong></div>
                    <div className="py-2.5 flex justify-between"><span className="text-[#5B5E63]">المكتملة / الملغاة</span><strong className="tabular-nums">{data.metrics.completedOrdersCount} / {data.metrics.cancelledOrders}</strong></div>
                  </div>
                </div>
              </div>
            </div>
          ) : section === 'restaurants' ? (
            <div className="space-y-4">
              <div className="bg-white rounded-2xl border border-[#E2E4E9] p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 text-sm">
                  <KeyRound className="w-5 h-5 text-[#B85A14] shrink-0" />
                  <span className="text-[#3C3F44]">
                    أضف أي مطعم جديد ليصدر له <strong>كود تفعيل فريد</strong> فورًا، ثم انسخه وابعته لصاحب المطعم ليُفعّل حسابه في منصة المطاعم.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAddRest((v) => !v)}
                  className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-[#0F141A] hover:bg-[#B85A14] text-white text-xs font-bold whitespace-nowrap transition-colors cursor-pointer"
                >
                  {showAddRest ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                  <span>{showAddRest ? 'إلغاء' : 'إضافة مطعم جديد'}</span>
                </button>
              </div>

              {createdRestInfo && (
                <div className="bg-[#ECFDF5] border border-[#A7F3D0] rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="text-sm font-bold text-[#065F46]">
                      تم إضافة مطعم «{createdRestInfo.name}» بنجاح — ده كود التفعيل الخاص بيه:
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <code
                        dir="ltr"
                        className="px-3 py-1.5 rounded-lg bg-white border border-[#6EE7B7] font-mono text-sm font-extrabold text-[#0F141A] tracking-wider"
                      >
                        {createdRestInfo.code}
                      </code>
                      <button
                        type="button"
                        onClick={() => copyCode(createdRestInfo.code)}
                        className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-[#0F766E] hover:bg-[#0D625B] text-white text-xs font-bold cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>نسخ الكود</span>
                      </button>
                    </div>
                    <div className="text-xs text-[#047857]">
                      ابعت الكود مع رابط منصة المطاعم لصاحب المطعم، وهو هيختار اسم مطعمه من «تفعيل حساب جديد» ويكتب الكود.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCreatedRestInfo(null)}
                    className="p-1.5 rounded-lg hover:bg-white/60 text-[#065F46] cursor-pointer"
                    title="إغلاق"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {showAddRest && (
                <form
                  onSubmit={handleCreateRestaurant}
                  className="bg-white rounded-2xl border border-[#E2E4E9] p-5 space-y-4"
                >
                  <div className="font-display font-bold text-base text-[#0F141A]">
                    تسجيل مطعم جديد وإصدار كود التفعيل
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div className="lg:col-span-2">
                      <label className="text-xs font-semibold text-[#5B5E63] block mb-1">اسم المطعم *</label>
                      <input
                        required
                        placeholder="مثال: كشري أبو طارق"
                        value={addRestForm.name}
                        onChange={(e) => setAddRestForm({ ...addRestForm, name: e.target.value })}
                        className="w-full h-10 rounded-xl border border-[#D4D7DD] px-3 text-sm"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-[#5B5E63] block mb-1">المحافظة</label>
                      <select
                        value={addRestForm.governorateId}
                        onChange={(e) => {
                          const gov = governorates.find((g) => g.id === e.target.value);
                          setAddRestForm({
                            ...addRestForm,
                            governorateId: e.target.value,
                            city: gov?.nameAr || addRestForm.city,
                          });
                        }}
                        className="w-full h-10 rounded-xl border border-[#D4D7DD] px-3 text-sm bg-white"
                      >
                        <option value="">اختر المحافظة</option>
                        {governorates.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.nameAr}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <ImageUploader
                    label="شعار أو صورة المطعم (اختياري — يُعرض تلقائيًا صورة افتراضية عند عدم الرفع)"
                    value={addRestForm.logoUrl}
                    onChange={(url) => setAddRestForm({ ...addRestForm, logoUrl: url })}
                  />
                  <InlineRestaurantCategoriesPicker
                    categories={data.restaurantCategories || []}
                    selectedIds={addRestForm.categoryIds}
                    onChange={(nextIds) => setAddRestForm({ ...addRestForm, categoryIds: nextIds })}
                    onCategoriesUpdated={loadDashboard}
                    onToast={showToast}
                  />
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-xs text-[#5B5E63]">
                      <span>نسبة العمولة %:</span>
                      <input
                        type="number"
                        min={0}
                        max={50}
                        value={addRestForm.commissionRate}
                        onChange={(e) => setAddRestForm({ ...addRestForm, commissionRate: Number(e.target.value) })}
                        className="w-20 h-9 rounded-lg border border-[#D4D7DD] px-2 text-sm text-center"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={addingRest}
                      className="inline-flex items-center gap-1.5 h-10 px-5 rounded-xl bg-[#B85A14] hover:bg-[#9A490E] text-white text-sm font-bold disabled:opacity-60 cursor-pointer"
                    >
                      <KeyRound className="w-4 h-4" />
                      <span>{addingRest ? 'جارٍ الإضافة...' : 'إضافة المطعم وإصدار الكود'}</span>
                    </button>
                  </div>
                </form>
              )}

              {editingRestId && (
                <form
                  onSubmit={handleSaveEditRestaurant}
                  className="bg-white rounded-2xl border-2 border-[#B85A14]/40 p-5 space-y-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-display font-bold text-base text-[#0F141A]">
                      تعديل بيانات وتصنيفات المطعم
                    </div>
                    <button
                      type="button"
                      onClick={() => setEditingRestId(null)}
                      className="p-1.5 rounded-lg border border-[#D4D7DD] text-[#5B5E63] hover:text-[#0F141A] cursor-pointer"
                      aria-label="إغلاق"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div className="lg:col-span-2">
                      <label className="text-xs font-semibold text-[#5B5E63] block mb-1">اسم المطعم *</label>
                      <input
                        required
                        value={editRestForm.name}
                        onChange={(e) => setEditRestForm({ ...editRestForm, name: e.target.value })}
                        className="w-full h-10 rounded-xl border border-[#D4D7DD] px-3 text-sm"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-[#5B5E63] block mb-1">المحافظة</label>
                      <select
                        value={editRestForm.governorateId}
                        onChange={(e) => {
                          const gov = governorates.find((g) => g.id === e.target.value);
                          setEditRestForm({
                            ...editRestForm,
                            governorateId: e.target.value,
                            city: gov?.nameAr || editRestForm.city,
                          });
                        }}
                        className="w-full h-10 rounded-xl border border-[#D4D7DD] px-3 text-sm bg-white"
                      >
                        <option value="">اختر المحافظة</option>
                        {governorates.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.nameAr}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <ImageUploader
                    label="شعار أو صورة المطعم (اختياري)"
                    value={editRestForm.logoUrl}
                    onChange={(url) => setEditRestForm({ ...editRestForm, logoUrl: url })}
                  />
                  <InlineRestaurantCategoriesPicker
                    categories={data.restaurantCategories || []}
                    selectedIds={editRestForm.categoryIds}
                    onChange={(nextIds) => setEditRestForm({ ...editRestForm, categoryIds: nextIds })}
                    onCategoriesUpdated={loadDashboard}
                    onToast={showToast}
                  />
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-4 text-xs text-[#5B5E63]">
                      <div className="flex items-center gap-2">
                        <span>نسبة العمولة %:</span>
                        <input
                          type="number"
                          min={0}
                          max={40}
                          value={editRestForm.commissionRate}
                          onChange={(e) => setEditRestForm({ ...editRestForm, commissionRate: Number(e.target.value) })}
                          className="w-20 h-9 rounded-lg border border-[#D4D7DD] px-2 text-sm text-center"
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <span>الحالة الإدارية:</span>
                        <select
                          value={editRestForm.status}
                          onChange={(e) => setEditRestForm({ ...editRestForm, status: e.target.value as Restaurant['status'] })}
                          className="h-9 rounded-lg border border-[#D4D7DD] px-2.5 text-xs bg-white"
                        >
                          <option value="pending">قيد المراجعة</option>
                          <option value="active">نشط</option>
                          <option value="suspended">موقوف</option>
                          <option value="rejected">مرفوض</option>
                        </select>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingRestId(null)}
                        className="h-10 px-4 rounded-xl border border-[#D4D7DD] text-xs font-bold text-[#5B5E63] cursor-pointer"
                      >
                        إلغاء
                      </button>
                      <button
                        type="submit"
                        disabled={savingEditRest}
                        className="inline-flex items-center gap-1.5 h-10 px-5 rounded-xl bg-[#0F766E] hover:bg-[#0D625B] text-white text-sm font-bold disabled:opacity-60 cursor-pointer"
                      >
                        <span>{savingEditRest ? 'جارٍ الحفظ...' : 'حفظ تعديلات المطعم'}</span>
                      </button>
                    </div>
                  </div>
                </form>
              )}

              <div className="bg-white rounded-2xl border border-[#E2E4E9] overflow-x-auto">
                <table className="w-full text-sm text-right">
                  <thead className="bg-[#F8F9FB] text-xs text-[#5B5E63] border-b border-[#E2E4E9]">
                    <tr>
                      <th className="p-4">المطعم</th>
                      <th className="p-4">كود التفعيل للمطعم</th>
                      <th className="p-4">الفروع</th>
                      <th className="p-4">الوثائق</th>
                      <th className="p-4">العمولة %</th>
                      <th className="p-4">الحالة</th>
                      <th className="p-4">إجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F0F1F4]">
                    {data.restaurants.map((rest) => (
                      <tr key={rest.id}>
                        <td className="p-4">
                          <div className="font-bold">{rest.name}</div>
                          <div className="flex flex-wrap gap-1 mt-1.5">
                            {(rest.categoryNamesAr && rest.categoryNamesAr.length > 0
                              ? rest.categoryNamesAr
                              : rest.category
                                ? [rest.category]
                                : []
                            ).map((name) => (
                              <span
                                key={name}
                                className="inline-block px-2 py-0.5 rounded-md bg-[#F2F3F6] text-[#3C3F44] text-[11px] font-semibold"
                              >
                                {name}
                              </span>
                            ))}
                            {!rest.category && (!rest.categoryNamesAr || rest.categoryNamesAr.length === 0) && (
                              <span className="text-[11px] text-[#B91C1C]">بدون تصنيف</span>
                            )}
                          </div>
                        </td>
                        <td className="p-4">
                          <div className="space-y-1.5 min-w-[190px]">
                            <div className="flex items-center gap-1.5">
                              <code
                                dir="ltr"
                                className="px-2.5 py-1 rounded-lg bg-[#F8F9FB] border border-[#D4D7DD] font-mono text-xs font-bold text-[#0F141A] tracking-wider"
                              >
                                {rest.accessCode || '—'}
                              </code>
                              {rest.accessCode && (
                                <button
                                  type="button"
                                  onClick={() => copyCode(rest.accessCode!)}
                                  title="نسخ كود التفعيل"
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[#D4D7DD] hover:bg-[#0F141A] hover:text-white text-[11px] font-bold whitespace-nowrap transition-colors cursor-pointer"
                                >
                                  <Copy className="w-3 h-3" />
                                  <span>نسخ</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => reissueRestaurantCode(rest.id, rest.name)}
                                title="إصدار كود جديد"
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[#D4D7DD] hover:bg-[#B85A14] hover:text-white text-[11px] font-bold whitespace-nowrap transition-colors cursor-pointer"
                              >
                                <RefreshCw className="w-3 h-3" />
                                <span>كود جديد</span>
                              </button>
                            </div>
                            <div className="text-[11px] font-semibold">
                              {rest.accessCodeUsed ? (
                                <span className="text-[#5B5E63]">
                                  مُستخدم {rest.accessCodeUsedByEmail ? `· ${rest.accessCodeUsedByEmail}` : ''}
                                </span>
                              ) : (
                                <span className="text-[#0F766E]">متاح للتسليم للمطعم</span>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="p-4 tabular-nums">{rest.branches.length}</td>
                        <td className="p-4 text-xs">{rest.documentsStatus}</td>
                        <td className="p-4">
                          <input
                            type="number"
                            min={0}
                            max={40}
                            defaultValue={rest.commissionRate}
                            onBlur={(e) => updateRestaurant(rest.id, { commissionRate: Number(e.target.value) })}
                            className="w-16 h-8 rounded-lg border border-[#D4D7DD] px-2 text-xs tabular-nums"
                          />
                        </td>
                        <td className="p-4 text-xs font-bold">
                          <div className="flex flex-col gap-1">
                            {rest.status === 'active' ? (
                              <span className="text-[#0F766E]">نشط</span>
                            ) : rest.status === 'pending' ? (
                              <span className="text-[#B45309]">بانتظار الاعتماد</span>
                            ) : rest.status === 'suspended' ? (
                              <span className="text-[#B91C1C]">موقوف</span>
                            ) : (
                              <span className="text-[#B91C1C]">مرفوض</span>
                            )}
                            {rest.status === 'active' && (
                              <span
                                className={`text-[11px] font-semibold ${
                                  (rest.openStatus ? rest.openStatus.isOpen : rest.acceptingOrders !== false)
                                    ? 'text-[#0F766E]'
                                    : 'text-[#B91C1C]'
                                }`}
                              >
                                ● {rest.openStatus ? rest.openStatus.labelAr : rest.acceptingOrders !== false ? 'مفتوح للطلبات' : 'مغلق مؤقتًا'}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="p-4">
                          <div className="flex items-center gap-2">
                            {rest.status !== 'active' && (
                              <button
                                onClick={() => updateRestaurant(rest.id, { status: 'active', documentsStatus: 'مكتملة' })}
                                className="px-3 py-1 rounded-lg bg-[#0F766E] text-white text-xs font-semibold cursor-pointer"
                              >
                                اعتماد
                              </button>
                            )}
                            {rest.status === 'active' && (
                              <button
                                onClick={() => updateRestaurant(rest.id, { status: 'suspended' })}
                                className="px-3 py-1 rounded-lg bg-[#FEF2F2] text-[#B91C1C] text-xs font-semibold cursor-pointer"
                              >
                                إيقاف
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openEditRestaurant(rest)}
                              className="inline-flex items-center gap-1 px-3 py-1 rounded-lg border border-[#B85A14]/40 text-[#B85A14] hover:bg-[#FFF7ED] text-xs font-bold cursor-pointer"
                            >
                              <Pencil className="w-3 h-3" />
                              <span>تعديل والتصنيفات</span>
                            </button>
                            <button
                              onClick={() => updateRestaurant(rest.id, { isFeatured: !rest.isFeatured })}
                              className="px-3 py-1 rounded-lg border border-[#D4D7DD] text-xs font-semibold cursor-pointer"
                            >
                              {rest.isFeatured ? 'إلغاء التمييز' : 'تمييز'}
                            </button>
                            {confirmDeleteRestId === rest.id ? (
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={deletingRestId === rest.id}
                                  onClick={() => deleteRestaurant(rest.id, rest.name)}
                                  className="px-2.5 py-1 rounded-lg bg-[#B91C1C] text-white text-xs font-bold hover:bg-[#991B1B] disabled:opacity-60 cursor-pointer"
                                >
                                  {deletingRestId === rest.id ? 'جاري...' : 'تأكيد الحذف'}
                                </button>
                                <button
                                  type="button"
                                  disabled={deletingRestId === rest.id}
                                  onClick={() => setConfirmDeleteRestId(null)}
                                  className="px-2 py-1 rounded-lg border border-[#D4D7DD] text-xs font-semibold text-[#5B5E63] hover:text-[#0F141A] cursor-pointer"
                                >
                                  إلغاء
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteRestId(rest.id)}
                                title="حذف المطعم نهائيًا"
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#B91C1C]/30 text-[#B91C1C] hover:bg-[#FEF2F2] text-xs font-semibold cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>حذف</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : section === 'governorates' ? (
            <AdminGovernoratesSection
              governorates={governorates}
              restaurants={data.restaurants}
              onUpdated={loadDashboard}
              onToast={showToast}
            />
          ) : section === 'wallets' ? (
            <AdminWalletsSection
              refreshKey={ordersRefreshTick}
              restaurants={data.restaurants}
              onToast={showToast}
              onUpdated={loadDashboard}
            />
          ) : section === 'orders' ? (
            <AdminSalesMonitoringSection refreshKey={ordersRefreshTick} onToast={showToast} />
          ) : section === 'customers' ? (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white rounded-2xl border border-[#E2E4E9] p-5 space-y-3">
                <h2 className="font-display font-bold text-lg">حسابات العملاء</h2>
                {data.customers.length === 0 ? (
                  <p className="text-sm text-[#5B5E63]">لا يوجد عملاء مسجلون بعد.</p>
                ) : (
                  <div className="divide-y divide-[#F0F1F4]">
                    {data.customers.map((c) => (
                      <div key={c.id} className="py-3 flex items-center justify-between">
                        <div>
                          <div className="font-bold text-sm flex items-center gap-2">
                            <span>{c.name}</span>
                            {c.deletionRequestedAt && (
                              <span className="px-2 py-0.5 rounded bg-[#FEF2F2] text-[#B91C1C] text-[10px] font-bold">
                                طلب حذف حساب
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-[#5B5E63]">{c.email} · {c.loyaltyPoints} نقطة ({c.membershipTier})</div>
                        </div>
                        <button
                          onClick={async () => {
                            await apiRequest('admin', `/api/admin/customers/${c.id}`, {
                              method: 'PATCH',
                              body: JSON.stringify({ isRestricted: !c.isRestricted }),
                            });
                            loadDashboard();
                          }}
                          className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                            c.isRestricted ? 'bg-[#EDF7F5] text-[#0F766E]' : 'bg-[#FEF2F2] text-[#B91C1C]'
                          }`}
                        >
                          {c.isRestricted ? 'إلغاء التقييد' : 'تقييد'}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="lg:col-span-1">
                <AdminComplaintsSection
                  platformComplaints={
                    data.platformComplaints ||
                    data.complaints.filter((c) => (c.complaintType || (c.restaurantId ? 'restaurant' : 'platform')) === 'platform')
                  }
                  restaurantComplaints={
                    data.restaurantComplaints ||
                    data.complaints.filter((c) => (c.complaintType || (c.restaurantId ? 'restaurant' : 'platform')) === 'restaurant')
                  }
                  onUpdated={loadDashboard}
                  onToast={showToast}
                />
              </div>
            </div>
          ) : section === 'marketing' ? (
            <div className="space-y-6">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <form
                  onSubmit={handleSaveCoupon}
                  className="lg:col-span-5 bg-white rounded-2xl border border-[#E2E4E9] p-6 space-y-3.5 h-fit"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-display font-bold text-lg">
                      {editingCouponId ? 'تعديل كوبون الخصم' : 'إنشاء كوبون خصم جديد'}
                    </h2>
                    {editingCouponId && (
                      <button
                        type="button"
                        onClick={resetCouponForm}
                        className="text-xs font-semibold text-[#5B5E63] hover:text-[#111315] cursor-pointer"
                      >
                        إلغاء التعديل
                      </button>
                    )}
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[#5B5E63]">كود الكوبون</label>
                    <input required disabled={Boolean(editingCouponId)} dir="ltr" placeholder="EID20" value={couponForm.code} onChange={(e) => setCouponForm({ ...couponForm, code: e.target.value.toUpperCase() })} className="w-full h-10 rounded-xl border border-[#D4D7DD] px-3 text-sm font-mono font-bold text-right disabled:bg-[#F0F1F4]" />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[#5B5E63]">عنوان الحملة</label>
                    <input required placeholder="خصم خاص لعملاء مطاعم مصر" value={couponForm.title} onChange={(e) => setCouponForm({ ...couponForm, title: e.target.value })} className="w-full h-10 rounded-xl border border-[#D4D7DD] px-3 text-sm" />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[#5B5E63]">وصف مختصر (اختياري)</label>
                    <input placeholder="يسري على المطاعم المشاركة" value={couponForm.description} onChange={(e) => setCouponForm({ ...couponForm, description: e.target.value })} className="w-full h-10 rounded-xl border border-[#D4D7DD] px-3 text-sm" />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#5B5E63]">نوع الخصم</label>
                      <select value={couponForm.discountType} onChange={(e) => setCouponForm({ ...couponForm, discountType: e.target.value as 'percentage' | 'fixed' })} className="w-full h-10 rounded-xl border border-[#D4D7DD] px-3 text-sm bg-[#F8F9FB]">
                        <option value="percentage">نسبة مئوية %</option>
                        <option value="fixed">مبلغ ثابت (ج.م)</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#5B5E63]">قيمة الخصم</label>
                      <input type="number" min={1} value={couponForm.discountValue} onChange={(e) => setCouponForm({ ...couponForm, discountValue: Number(e.target.value) })} className="w-full h-10 rounded-xl border border-[#D4D7DD] px-3 text-sm tabular-nums" />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#5B5E63]">الحد الأدنى للطلب (ج.م)</label>
                      <input type="number" min={0} value={couponForm.minOrder} onChange={(e) => setCouponForm({ ...couponForm, minOrder: Number(e.target.value) })} className="w-full h-10 rounded-xl border border-[#D4D7DD] px-3 text-sm tabular-nums" />
                    </div>
                    {couponForm.discountType === 'percentage' && (
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-[#5B5E63]">أقصى خصم (ج.م)</label>
                        <input type="number" min={1} value={couponForm.maxDiscount} onChange={(e) => setCouponForm({ ...couponForm, maxDiscount: Number(e.target.value) })} className="w-full h-10 rounded-xl border border-[#D4D7DD] px-3 text-sm tabular-nums" />
                      </div>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#5B5E63]">إجمالي الاستخدامات</label>
                      <input type="number" min={1} value={couponForm.usageLimit} onChange={(e) => setCouponForm({ ...couponForm, usageLimit: Number(e.target.value) })} className="w-full h-10 rounded-xl border border-[#D4D7DD] px-3 text-sm tabular-nums" />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#5B5E63]">حد الاستخدام لكل عميل (0 = مفتوح)</label>
                      <input type="number" min={0} value={couponForm.maxUsagePerCustomer} onChange={(e) => setCouponForm({ ...couponForm, maxUsagePerCustomer: Number(e.target.value) })} className="w-full h-10 rounded-xl border border-[#D4D7DD] px-3 text-sm tabular-nums" />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#5B5E63]">تاريخ البدء (اختياري)</label>
                      <input type="date" value={couponForm.startsAt} onChange={(e) => setCouponForm({ ...couponForm, startsAt: e.target.value })} className="w-full h-10 rounded-xl border border-[#D4D7DD] px-3 text-sm tabular-nums" />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#5B5E63]">تاريخ الانتهاء</label>
                      <input type="date" value={couponForm.expiresAt} onChange={(e) => setCouponForm({ ...couponForm, expiresAt: e.target.value })} className="w-full h-10 rounded-xl border border-[#D4D7DD] px-3 text-sm tabular-nums" />
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-xs font-semibold text-[#3C3F44] cursor-pointer">
                    <input type="checkbox" checked={couponForm.firstOrderOnly} onChange={(e) => setCouponForm({ ...couponForm, firstOrderOnly: e.target.checked })} />
                    <span>مخصص لأول طلب للعميل فقط</span>
                  </label>

                  {/* Funding Responsibility */}
                  <div className="p-3 rounded-xl border border-[#E2E4E9] bg-[#F8F9FB] space-y-2">
                    <label className="text-xs font-bold text-[#111315]">جهة تمويل الخصم</label>
                    <select value={couponForm.fundingSource} onChange={(e) => setCouponForm({ ...couponForm, fundingSource: e.target.value as DiscountFundingSource })} className="w-full h-9 rounded-lg border border-[#D4D7DD] px-2.5 text-xs bg-white">
                      <option value="platform">ممول من المنصة بالكامل</option>
                      <option value="restaurant">ممول من المطعم بالكامل</option>
                      <option value="shared">مشترك بين المنصة والمطعم</option>
                    </select>
                    {couponForm.fundingSource === 'shared' && (
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-[#5B5E63]">نسبة تحمل المنصة (%)</span>
                        <input type="number" min={0} max={100} value={couponForm.platformSharePercent} onChange={(e) => setCouponForm({ ...couponForm, platformSharePercent: Number(e.target.value) })} className="w-20 h-8 rounded-lg border border-[#D4D7DD] px-2 text-xs tabular-nums" />
                      </div>
                    )}
                  </div>

                  {/* Restaurant Targeting */}
                  <div className="p-3 rounded-xl border border-[#E2E4E9] bg-[#F8F9FB] space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#111315]">المطاعم المشمولة بالكوبون</span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setCouponForm({ ...couponForm, scope: 'all', applicableRestaurantIds: data.restaurants.map((r) => r.id) })}
                          className="text-[11px] font-bold text-[#0F766E] hover:underline cursor-pointer"
                        >
                          تحديد جميع المطاعم
                        </button>
                        <span className="text-[#D4D7DD]">|</span>
                        <button
                          type="button"
                          onClick={() => setCouponForm({ ...couponForm, scope: 'specific', applicableRestaurantIds: [] })}
                          className="text-[11px] font-semibold text-[#5B5E63] hover:underline cursor-pointer"
                        >
                          إلغاء الكل
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="flex items-center gap-1.5 text-xs font-semibold cursor-pointer">
                        <input type="radio" name="cpnScope" checked={couponForm.scope === 'all'} onChange={() => setCouponForm({ ...couponForm, scope: 'all', applicableRestaurantIds: [] })} />
                        <span>كل المطاعم</span>
                      </label>
                      <label className="flex items-center gap-1.5 text-xs font-semibold cursor-pointer">
                        <input type="radio" name="cpnScope" checked={couponForm.scope === 'specific'} onChange={() => setCouponForm({ ...couponForm, scope: 'specific' })} />
                        <span>مطاعم محددة ({couponForm.applicableRestaurantIds.length})</span>
                      </label>
                    </div>
                    {couponForm.scope === 'specific' && (
                      <div className="max-h-40 overflow-y-auto space-y-1.5 pt-1 border-t border-[#E2E4E9]">
                        {data.restaurants.map((rest) => {
                          const checked = couponForm.applicableRestaurantIds.includes(rest.id);
                          return (
                            <label key={rest.id} className="flex items-center gap-2 text-xs cursor-pointer">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => {
                                  const nextIds = checked
                                    ? couponForm.applicableRestaurantIds.filter((id) => id !== rest.id)
                                    : [...couponForm.applicableRestaurantIds, rest.id];
                                  setCouponForm({ ...couponForm, applicableRestaurantIds: nextIds });
                                }}
                              />
                              <span className="truncate">{rest.name}</span>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <button type="submit" className="w-full h-11 rounded-xl bg-[#0F141A] hover:bg-[#B85A14] transition-colors text-white text-sm font-bold cursor-pointer">
                    {editingCouponId ? 'حفظ تعديلات الكوبون' : 'إطلاق الكوبون'}
                  </button>
                </form>

                <div className="lg:col-span-7 bg-white rounded-2xl border border-[#E2E4E9] divide-y divide-[#F0F1F4] h-fit">
                  <div className="p-4 border-b border-[#E2E4E9] font-display font-bold text-base">
                    الكوبونات الحالية ({data.coupons.length})
                  </div>
                  {data.coupons.length === 0 ? (
                    <div className="p-6 text-sm text-[#5B5E63] text-center">لا توجد كوبونات بعد.</div>
                  ) : (
                    data.coupons.map((cpn) => {
                      const scopeLabel =
                        cpn.scope === 'specific' && cpn.applicableRestaurantIds?.length
                          ? `مطاعم محددة: ${cpn.applicableRestaurantIds
                              .map((id) => data.restaurants.find((r) => r.id === id)?.name || id)
                              .join('، ')}`
                          : 'جميع المطاعم';
                      const fundLabel = FUNDING_LABELS[cpn.fundingSource || (cpn.createdByRole === 'restaurant' ? 'restaurant' : 'platform')];
                      return (
                        <div key={cpn.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
                          <div className="space-y-1 min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <code dir="ltr" className="px-2 py-0.5 rounded bg-[#F8F9FB] border border-[#D4D7DD] font-mono text-xs font-bold">
                                {cpn.code}
                              </code>
                              <span className="font-display font-bold text-sm">{cpn.title}</span>
                              <button type="button" onClick={() => copyCode(cpn.code)} title="نسخ كود الكوبون" className="p-1 rounded hover:bg-[#F0F1F4] text-[#5B5E63] cursor-pointer">
                                <Copy className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <div className="text-xs text-[#5B5E63] tabular-nums">
                              {cpn.discountType === 'percentage'
                                ? `خصم ${cpn.discountValue}٪ (أقصى خصم ${formatEgp(cpn.maxDiscount)})`
                                : `خصم ثابت ${formatEgp(cpn.discountValue)}`} · أدنى طلب {formatEgp(cpn.minOrder)} · استخدام: {cpn.usedCount}/{cpn.usageLimit} · ينتهي {cpn.expiresAt}
                            </div>
                            <div className="text-[11px] font-semibold text-[#3C3F44]">
                              {scopeLabel} · {fundLabel}
                              {cpn.firstOrderOnly ? ' · أول طلب فقط' : ''}
                              {cpn.createdByRole === 'restaurant' ? ' · منشأ بواسطة المطعم' : ''}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingCouponId(cpn.id);
                                setCouponForm({
                                  code: cpn.code,
                                  title: cpn.title,
                                  description: cpn.description || '',
                                  discountType: cpn.discountType,
                                  discountValue: cpn.discountValue,
                                  minOrder: cpn.minOrder,
                                  maxDiscount: cpn.maxDiscount,
                                  usageLimit: cpn.usageLimit,
                                  maxUsagePerCustomer: cpn.maxUsagePerCustomer || 0,
                                  firstOrderOnly: Boolean(cpn.firstOrderOnly),
                                  scope: cpn.scope || (cpn.applicableRestaurantIds?.length ? 'specific' : 'all'),
                                  applicableRestaurantIds: cpn.applicableRestaurantIds || [],
                                  fundingSource: cpn.fundingSource || (cpn.createdByRole === 'restaurant' ? 'restaurant' : 'platform'),
                                  platformSharePercent: cpn.platformSharePercent ?? 50,
                                  startsAt: cpn.startsAt || '',
                                  expiresAt: cpn.expiresAt,
                                });
                              }}
                              className="px-2.5 py-1 rounded-lg border border-[#D4D7DD] text-xs font-semibold hover:bg-[#F8F9FB] cursor-pointer"
                            >
                              تعديل
                            </button>
                            <button
                              onClick={async () => {
                                await apiRequest('admin', `/api/admin/coupons/${cpn.id}`, {
                                  method: 'PATCH',
                                  body: JSON.stringify({ isActive: !cpn.isActive }),
                                });
                                loadDashboard();
                              }}
                              className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                                cpn.isActive ? 'bg-[#EDF7F5] text-[#0F766E]' : 'bg-[#FEF2F2] text-[#B91C1C]'
                              }`}
                            >
                              {cpn.isActive ? 'نشط' : 'موقوف'}
                            </button>
                            <button type="button" onClick={() => handleDeleteCoupon(cpn.id, cpn.code)} title="حذف الكوبون" className="p-1.5 rounded-lg border border-[#E2E4E9] text-[#B91C1C] hover:bg-[#FEF2F2] cursor-pointer">
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Offers & Featured Promotions */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <form
                  onSubmit={handleCreateOffer}
                  className="lg:col-span-5 bg-white rounded-2xl border border-[#E2E4E9] p-6 space-y-3.5 h-fit"
                >
                  <h2 className="font-display font-bold text-lg">إضافة عرض أو حملة مميزة</h2>
                  <input required placeholder="عنوان العرض الترويجي" value={offerForm.title} onChange={(e) => setOfferForm({ ...offerForm, title: e.target.value })} className="w-full h-10 rounded-xl border border-[#D4D7DD] px-3 text-sm" />
                  <input placeholder="وصف مختصر للعرض" value={offerForm.description} onChange={(e) => setOfferForm({ ...offerForm, description: e.target.value })} className="w-full h-10 rounded-xl border border-[#D4D7DD] px-3 text-sm" />
                  <input placeholder="رابط صورة العرض المميز (اختياري)" value={offerForm.imageUrl} onChange={(e) => setOfferForm({ ...offerForm, imageUrl: e.target.value })} className="w-full h-10 rounded-xl border border-[#D4D7DD] px-3 text-sm" />
                  <div className="grid grid-cols-2 gap-3">
                    <select value={offerForm.discountType} onChange={(e) => setOfferForm({ ...offerForm, discountType: e.target.value as 'percentage' | 'fixed' })} className="w-full h-10 rounded-xl border border-[#D4D7DD] px-3 text-sm bg-[#F8F9FB]">
                      <option value="percentage">نسبة %</option>
                      <option value="fixed">مبلغ ثابت (ج.م)</option>
                    </select>
                    <input type="number" min={1} value={offerForm.discountValue} onChange={(e) => setOfferForm({ ...offerForm, discountValue: Number(e.target.value) })} className="w-full h-10 rounded-xl border border-[#D4D7DD] px-3 text-sm tabular-nums" />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <input type="date" value={offerForm.startsAt} onChange={(e) => setOfferForm({ ...offerForm, startsAt: e.target.value })} className="w-full h-10 rounded-xl border border-[#D4D7DD] px-3 text-sm tabular-nums" />
                    <input type="date" value={offerForm.expiresAt} onChange={(e) => setOfferForm({ ...offerForm, expiresAt: e.target.value })} className="w-full h-10 rounded-xl border border-[#D4D7DD] px-3 text-sm tabular-nums" />
                  </div>
                  <select value={offerForm.fundingSource} onChange={(e) => setOfferForm({ ...offerForm, fundingSource: e.target.value as DiscountFundingSource })} className="w-full h-10 rounded-xl border border-[#D4D7DD] px-3 text-xs bg-[#F8F9FB]">
                    <option value="platform">ممول من المنصة</option>
                    <option value="restaurant">ممول من المطعم</option>
                    <option value="shared">مشترك</option>
                  </select>
                  <div className="p-3 rounded-xl border border-[#E2E4E9] bg-[#F8F9FB] space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold">المطاعم المشاركة</span>
                      <button type="button" onClick={() => setOfferForm({ ...offerForm, scope: 'all', restaurantIds: data.restaurants.map((r) => r.id) })} className="text-[11px] font-bold text-[#0F766E] cursor-pointer">
                        تحديد جميع المطاعم
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input type="radio" name="offScope" checked={offerForm.scope === 'all'} onChange={() => setOfferForm({ ...offerForm, scope: 'all', restaurantIds: [] })} />
                        <span>كل المطاعم</span>
                      </label>
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input type="radio" name="offScope" checked={offerForm.scope === 'specific'} onChange={() => setOfferForm({ ...offerForm, scope: 'specific' })} />
                        <span>محددة ({offerForm.restaurantIds.length})</span>
                      </label>
                    </div>
                    {offerForm.scope === 'specific' && (
                      <div className="max-h-32 overflow-y-auto space-y-1 pt-1 border-t border-[#E2E4E9]">
                        {data.restaurants.map((rest) => {
                          const checked = offerForm.restaurantIds.includes(rest.id);
                          return (
                            <label key={rest.id} className="flex items-center gap-2 text-xs cursor-pointer">
                              <input type="checkbox" checked={checked} onChange={() => setOfferForm({ ...offerForm, restaurantIds: checked ? offerForm.restaurantIds.filter((id) => id !== rest.id) : [...offerForm.restaurantIds, rest.id] })} />
                              <span>{rest.name}</span>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                  <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                    <input type="checkbox" checked={offerForm.isFeatured} onChange={(e) => setOfferForm({ ...offerForm, isFeatured: e.target.checked })} />
                    <span>عرض مميز في الصفحة الرئيسية للعميل</span>
                  </label>
                  <button type="submit" className="w-full h-11 rounded-xl bg-[#B85A14] hover:bg-[#0F141A] transition-colors text-white text-sm font-bold cursor-pointer">
                    نشر العرض الترويجي
                  </button>
                </form>

                <div className="lg:col-span-7 bg-white rounded-2xl border border-[#E2E4E9] divide-y divide-[#F0F1F4] h-fit">
                  <div className="p-4 border-b border-[#E2E4E9] font-display font-bold text-base">
                    العروض والترويج المميز ({(data.offers || []).length})
                  </div>
                  {(data.offers || []).length === 0 ? (
                    <div className="p-6 text-sm text-[#5B5E63] text-center">لا توجد عروض مسجلة بعد.</div>
                  ) : (
                    (data.offers || []).map((off) => (
                      <div key={off.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
                        <div className="space-y-1">
                          <div className="font-display font-bold text-sm flex items-center gap-2">
                            <span>{off.title}</span>
                            {off.isFeatured && <span className="px-2 py-0.5 rounded bg-[#FDF3EA] text-[#B85A14] text-[10px] font-bold">مميز</span>}
                          </div>
                          <div className="text-xs text-[#5B5E63] tabular-nums">
                            {off.discountType === 'percentage' ? `خصم ${off.discountValue}٪` : `خصم ${formatEgp(off.discountValue)}`} · {off.scope === 'all' ? 'جميع المطاعم' : `${off.restaurantIds.length} مطعم`} · {FUNDING_LABELS[off.fundingSource]} · ينتهي {off.expiresAt}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            onClick={async () => {
                              await apiRequest('admin', `/api/admin/offers/${off.id}`, {
                                method: 'PATCH',
                                body: JSON.stringify({ isActive: !off.isActive }),
                              });
                              loadDashboard();
                            }}
                            className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                              off.isActive ? 'bg-[#EDF7F5] text-[#0F766E]' : 'bg-[#FEF2F2] text-[#B91C1C]'
                            }`}
                          >
                            {off.isActive ? 'نشط' : 'موقوف'}
                          </button>
                          <button type="button" onClick={() => handleDeleteOffer(off.id)} className="p-1.5 rounded-lg border border-[#E2E4E9] text-[#B91C1C] hover:bg-[#FEF2F2] cursor-pointer">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          ) : section === 'payments' ? (
            <div className="space-y-6 max-w-4xl">
              <div className="bg-white rounded-2xl border border-[#E2E4E9] p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display font-extrabold text-xl">
                      تهيئة وتفعيل الدفع الإلكتروني — قريبًا
                    </h2>
                    <p className="text-sm text-[#5B5E63] mt-1">
                      تبقى الخدمة معطّلة في تطبيق العملاء وتظهر بعبارة «الدفع الإلكتروني سيكون متاحًا قريبًا.» حتى إتمام الربط والتحقق من المزوّد.
                    </p>
                  </div>
                  <span className="text-sm font-bold text-[#B45309]">
                    الحالة الحالية: {data.paymentConfig.electronicEnabled ? 'مفعّل' : 'قريبًا'}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <select
                    value={paymentModeChoice}
                    onChange={(e) => setPaymentModeChoice(e.target.value as PaymentSystemMode)}
                    className="h-10 rounded-xl border border-[#D4D7DD] px-3 text-sm bg-[#F8F9FB]"
                  >
                    <option value="coming_soon">وضع قريبًا (الافتراضي)</option>
                    <option value="disabled">معطّل بالكامل</option>
                    <option value="maintenance">صيانة مؤقتة</option>
                    <option value="failure">وضع عطل مؤقت</option>
                    <option value="active">نشط (يتطلب تهيئة مزوّد)</option>
                  </select>
                  <button
                    onClick={() => handlePaymentUpdate(paymentModeChoice, paymentModeChoice === 'active')}
                    className="h-10 px-5 rounded-xl bg-[#0F141A] hover:bg-[#B85A14] text-white text-sm font-semibold cursor-pointer"
                  >
                    حفظ الوضع
                  </button>
                </div>

                {paymentError && (
                  <div className="rounded-xl bg-[#FEF2F2] text-[#B91C1C] px-4 py-3 text-sm font-medium">
                    {paymentError}
                  </div>
                )}
              </div>

              <div className="bg-white rounded-2xl border border-[#E2E4E9] divide-y divide-[#F0F1F4]">
                {data.paymentConfig.providers.map((prov) => (
                  <div key={prov.key} className="p-4 flex items-center justify-between">
                    <div>
                      <div className="font-bold text-sm">{prov.name}</div>
                      <div className="text-xs text-[#5B5E63]">
                        البيئة: {prov.environment === 'sandbox' ? 'اختبارية' : 'إنتاجية'}
                      </div>
                    </div>
                    <span className="text-xs font-semibold text-[#5B5E63]">{prov.connectionStatus}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await apiRequest('admin', '/api/admin/settings', {
                    method: 'PATCH',
                    body: JSON.stringify({
                      ...settingsForm,
                      defaultCommissionRate: Number(settingsForm.defaultCommissionRate),
                      serviceFeeAmount: 0,
                    }),
                  });
                  showToast('تم حفظ إعدادات المنصة العامة.');
                  loadDashboard();
                }}
                className="lg:col-span-5 bg-white rounded-2xl border border-[#E2E4E9] p-6 space-y-4 h-fit"
              >
                <h2 className="font-display font-bold text-lg">الإعدادات العامة</h2>
                <div>
                  <label className="text-xs text-[#5B5E63] block mb-1">نسبة العمولة الافتراضية (%)</label>
                  <input type="number" value={settingsForm.defaultCommissionRate} onChange={(e) => setSettingsForm({ ...settingsForm, defaultCommissionRate: Number(e.target.value) })} className="w-full h-10 rounded-xl border border-[#D4D7DD] px-3 text-sm" />
                </div>
                <div>
                  <label className="text-xs text-[#5B5E63] block mb-1">هاتف الدعم</label>
                  <input value={settingsForm.supportPhone} onChange={(e) => setSettingsForm({ ...settingsForm, supportPhone: e.target.value })} className="w-full h-10 rounded-xl border border-[#D4D7DD] px-3 text-sm" />
                </div>
                <button type="submit" className="w-full h-11 rounded-xl bg-[#0F141A] text-white text-sm font-bold cursor-pointer">
                  حفظ الإعدادات
                </button>
              </form>

              <div className="lg:col-span-7 bg-white rounded-2xl border border-[#E2E4E9] p-5 space-y-3">
                <h2 className="font-display font-bold text-lg">سجل التدقيق والعمليات</h2>
                <div className="max-h-[420px] overflow-y-auto divide-y divide-[#F0F1F4]">
                  {data.auditLogs.map((log) => (
                    <div key={log.id} className="py-2.5 text-xs">
                      <div className="font-semibold text-[#111315]">{log.details}</div>
                      <div className="text-[#5B5E63] mt-0.5">
                        {log.actorName} · {formatDateTime(log.createdAt)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </main>
        <PWAInstallButton variant="bottom" label="تثبيت لوحة الإدارة" />
      </div>

      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-5 py-3 rounded-xl bg-[#0F141A] text-white text-sm font-semibold shadow-xl animate-slide-up whitespace-nowrap">
          {toast}
        </div>
      )}
    </div>
  );
}
