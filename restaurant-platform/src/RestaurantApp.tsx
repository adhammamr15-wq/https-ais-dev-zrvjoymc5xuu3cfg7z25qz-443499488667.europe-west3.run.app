import {
  AlertTriangle,
  Building2,
  ClipboardList,
  Download,
  Edit3,
  Eye,
  EyeOff,
  Image as ImageIcon,
  LayoutDashboard,
  LogOut,
  MessageSquareWarning,
  Plus,
  Power,
  Printer,
  Store,
  Trash2,
  Users,
  Utensils,
  Volume2,
  Wallet,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  Complaint,
  FinancialLedgerEntry,
  LedgerPaymentChannel,
  MenuItem,
  NotificationItem,
  Order,
  OrderStatus,
  Restaurant,
  RestaurantWalletSummary,
  SafeUser,
  WalletTopUpRequest,
  WalletTransaction,
} from '../../shared-backend/types.ts';

const REST_LEDGER_LABELS: Record<FinancialLedgerEntry['type'], string> = {
  order_commission: 'عمولة طلب مكتمل',
  restaurant_earning: 'استحقاق مطعم',
  settlement_payout: 'تسوية وتحويل',
  manual_collection: 'توريد عمولة للمنصة',
  refund: 'استرداد مالي',
  reversal: 'قيد عكسي (إلغاء)',
};

const REST_CHANNEL_LABELS: Record<LedgerPaymentChannel, string> = {
  cash: 'نقدي',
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
  elapsedMinutes,
  exportCsv,
  formatDateTime,
  formatEgp,
  playOrderChime,
  STATUS_LABELS_AR,
  STATUS_TONE,
} from './lib/format.ts';
import { ImageUploader } from './ImageUploader.tsx';
import { GreenMenuSection } from './components/GreenMenuSection.tsx';
import { RestaurantComplaintsSection } from './components/RestaurantComplaintsSection.tsx';
import { RestaurantInfoSection } from './components/RestaurantInfoSection.tsx';
import { RestaurantWalletSection } from './components/RestaurantWalletSection.tsx';

type Section = 'overview' | 'orders' | 'wallet' | 'menu' | 'info' | 'complaints' | 'media' | 'branches' | 'finance' | 'employees';

interface DashboardPayload {
  restaurant: Restaurant;
  walletSummary?: RestaurantWalletSummary;
  walletTransactions?: WalletTransaction[];
  topUpRequests?: WalletTopUpRequest[];
  waitingOrders?: Order[];
  walletBalance?: number;
  commissionRate?: number;
  metrics: {
    totalOrders: number;
    pendingOrders: number;
    activeOrders: number;
    completedOrders: number;
    cancelledOrders: number;
    grossSales: number;
    totalCommissions: number;
    collectedCommissions?: number;
    commissionDue?: number;
    settlementsPaid?: number;
    refundsTotal?: number;
    netEarnings: number;
    outstandingBalance: number;
    averageOrderValue: number;
    lowStockItems: number;
  };
  orders: Order[];
  menuItems: MenuItem[];
  employees: SafeUser[];
  ledger: FinancialLedgerEntry[];
  complaints?: Complaint[];
  notifications: NotificationItem[];
  foodCategories: string[];
  syncStatus?: {
    storageMode: 'supabase' | 'local_json' | 'demo_isolated';
    supabaseConfigured: boolean;
    missingEnvVars: string[];
    realtimeTransport: string;
  };
  canViewFinance: boolean;
}

export function RestaurantApp() {
  const [user, setUser] = useState<SafeUser | null>(null);
  const [authMode, setAuthMode] = useState<'claim' | 'login'>('claim');
  const [authForm, setAuthForm] = useState({
    name: '',
    email: '',
    phone: '',
    password: '',
    accessCode: '',
  });
  const [authError, setAuthError] = useState('');
  const [togglingStatus, setTogglingStatus] = useState(false);

  const [section, setSection] = useState<Section>('overview');
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [toast, setToast] = useState('');
  const [orderFilter, setOrderFilter] = useState<
    'pending' | 'waiting_for_opening' | 'accepted' | 'completed' | 'cancelled'
  >('pending');
  const [orderSearch, setOrderSearch] = useState('');
  const [prepChoice, setPrepChoice] = useState<Record<string, number>>({});
  const [rejectDraft, setRejectDraft] = useState<Record<string, string>>({});

  // Menu form & management state
  const [editingMenuId, setEditingMenuId] = useState<string | null>(null);
  const [confirmDeleteMenuId, setConfirmDeleteMenuId] = useState<string | null>(null);
  const [menuStatusFilter, setMenuStatusFilter] = useState<'all' | 'available' | 'sold_out' | 'inactive'>('all');
  const [menuCategoryFilter, setMenuCategoryFilter] = useState<string>('all');
  const [newCategoryName, setNewCategoryName] = useState('');
  const [renamingCategory, setRenamingCategory] = useState<{ oldName: string; newName: string } | null>(null);
  const [savingMenu, setSavingMenu] = useState(false);
  const [menuForm, setMenuForm] = useState({
    name: '',
    category: 'أطباق المشويات',
    description: '',
    basePrice: 180,
    stockCount: 25,
    prepMinutes: 25,
    imageUrl: '/src/assets/images/dish_mixed_grill_1797979192110.jpg',
    isActive: true,
    isSoldOut: false,
  });

  // Branch form
  const [branchForm, setBranchForm] = useState({
    name: '',
    city: 'القاهرة',
    area: '',
    address: '',
    phone: '',
    deliveryFee: 35,
    minOrder: 120,
    prepMinutes: 30,
  });

  // Employee form
  const [empForm, setEmpForm] = useState({
    name: '',
    email: '',
    phone: '',
    password: '',
    role: 'restaurant_staff' as 'restaurant_manager' | 'restaurant_staff',
    canFinance: false,
  });

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3500);
  }, []);

  useEffect(() => {
    apiRequest<{
      hasRestaurantOwner: boolean;
    }>('restaurant', '/api/auth/setup-status')
      .then((res) => {
        if (res.hasRestaurantOwner) setAuthMode('login');
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!isDemoClient() || user) return;
    let cancelled = false;
    apiRequest<{ token: string; user: SafeUser }>('restaurant', '/api/demo/auto-login', {
      method: 'POST',
      body: JSON.stringify({ role: 'restaurant' }),
    })
      .then((res) => {
        if (cancelled) return;
        setPortalToken('restaurant', res.token);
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
      const payload = await apiRequest<DashboardPayload>('restaurant', '/api/restaurant/dashboard');
      setData(payload);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تحميل لوحة المطعم.');
    }
  }, [showToast]);

  useEffect(() => {
    if (user) loadDashboard();
  }, [user, loadDashboard]);

  // Real-time WebSocket updates + audio alert on new orders
  useEffect(() => {
    if (!user?.restaurantId) return;
    return connectRealtimeSocket(
      { channel: 'restaurant', restaurantId: user.restaurantId },
      (event, payload) => {
        if (event === 'order:created') {
          const ord = payload as Order;
          if (ord.restaurantId !== user.restaurantId) return;
          if (soundEnabled) playOrderChime();
          showToast(`وصل طلب جديد رقم ${ord.orderNumber}`);
          loadDashboard();
        } else if (
          event === 'order:updated' ||
          event === 'catalog:updated' ||
          event === 'menu:updated' ||
          event === 'ledger:updated' ||
          event === 'wallet:updated' ||
          event === 'complaint:updated'
        ) {
          if (event === 'complaint:updated') {
            showToast('يوجد تحديث جديد في شكاوى عملاء مطعمك.');
          } else if (event === 'wallet:updated') {
            showToast('تم تحديث رصيد محفظة المطعم وحالة طلبات الشحن.');
          }
          loadDashboard();
        }
      }
    );
  }, [user, soundEnabled, loadDashboard, showToast]);

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    try {
      const endpoint = authMode === 'claim' ? '/api/auth/claim-restaurant' : '/api/auth/login';
      const body =
        authMode === 'claim'
          ? authForm
          : { email: authForm.email, password: authForm.password, portal: 'restaurant' };
      const res = await apiRequest<{ token: string; user: SafeUser }>('restaurant', endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setPortalToken('restaurant', res.token);
      setUser(res.user);
      showToast(`مرحبًا ${res.user.name}`);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'تعذر تسجيل الدخول.');
    }
  };

  const handleLogout = async () => {
    await apiRequest('restaurant', '/api/auth/logout', { method: 'POST' }).catch(() => {});
    setPortalToken('restaurant', null);
    setUser(null);
    setData(null);
  };

  const updateOrderStatus = async (orderId: string, status: OrderStatus, reason?: string) => {
    const destLabel: Record<OrderStatus, string> = {
      pending: 'بانتظار المراجعة',
      waiting_for_opening: 'بانتظار فتح المطعم',
      accepted: 'مقبولة',
      completed: 'مكتملة',
      rejected: 'مرفوضة / ملغية',
      cancelled: 'مرفوضة / ملغية',
    };
    try {
      const res = await apiRequest<{ order: Order }>('restaurant', `/api/restaurant/orders/${orderId}/status`, {
        method: 'POST',
        body: JSON.stringify({
          status,
          prepMinutes: prepChoice[orderId] || undefined,
          reason,
        }),
      });
      if (res?.order) {
        setData((prev) =>
          prev
            ? {
                ...prev,
                orders: prev.orders.map((o) => (o.id === orderId ? res.order : o)),
              }
            : prev
        );
      }
      const orderNum = res?.order?.orderNumber || '';
      showToast(
        orderNum
          ? `تم نقل الطلب ${orderNum} إلى خانة «${destLabel[status]}»`
          : `تم نقل الطلب إلى خانة «${destLabel[status]}»`
      );
      loadDashboard();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تحديث الحالة.');
    }
  };

  const resetMenuForm = () => {
    setEditingMenuId(null);
    setMenuForm({
      name: '',
      category: data?.foodCategories[0] || 'أطباق المشويات',
      description: '',
      basePrice: 180,
      stockCount: 25,
      prepMinutes: 25,
      imageUrl: '/src/assets/images/dish_mixed_grill_1797979192110.jpg',
      isActive: true,
      isSoldOut: false,
    });
  };

  const handleStartEditMenuItem = (item: MenuItem) => {
    setEditingMenuId(item.id);
    setMenuForm({
      name: item.name,
      category: item.category,
      description: item.description || '',
      basePrice: item.basePrice,
      stockCount: item.stockCount,
      prepMinutes: item.prepMinutes,
      imageUrl: item.imageUrl,
      isActive: item.isActive !== false,
      isSoldOut: item.isSoldOut === true || !item.isAvailable,
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSaveMenuItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingMenu) return;
    setSavingMenu(true);
    try {
      const payload = {
        ...menuForm,
        basePrice: Number(menuForm.basePrice),
        stockCount: Number(menuForm.stockCount),
        prepMinutes: Number(menuForm.prepMinutes),
        isActive: menuForm.isActive,
        isSoldOut: menuForm.isSoldOut,
        isAvailable: menuForm.isActive && !menuForm.isSoldOut,
      };
      if (editingMenuId) {
        await apiRequest('restaurant', `/api/restaurant/menu/${editingMenuId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        showToast('تم حفظ تعديلات الصنف ومزامنتها فورًا مع تطبيق العملاء.');
      } else {
        await apiRequest('restaurant', '/api/restaurant/menu', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        showToast('تم إضافة الصنف الجديد ومزامنته فورًا مع تطبيق العملاء.');
      }
      resetMenuForm();
      loadDashboard();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر حفظ الصنف.');
    } finally {
      setSavingMenu(false);
    }
  };

  const handleDeleteMenuItem = async (id: string) => {
    try {
      await apiRequest('restaurant', `/api/restaurant/menu/${id}`, { method: 'DELETE' });
      setConfirmDeleteMenuId(null);
      if (editingMenuId === id) resetMenuForm();
      showToast('تم حذف الصنف نهائيًا واختفاؤه من قائمة العملاء.');
      loadDashboard();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر حذف الصنف.');
    }
  };

  const handleToggleItemSoldOut = async (item: MenuItem) => {
    const currentlySoldOut = item.isSoldOut === true || !item.isAvailable;
    const nextSoldOut = !currentlySoldOut;
    try {
      await apiRequest('restaurant', `/api/restaurant/menu/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isSoldOut: nextSoldOut }),
      });
      showToast(
        nextSoldOut
          ? `تم تحديد «${item.name}» كـ «نفد» وإيقاف طلبه فورًا لدى العملاء.`
          : `أصبح «${item.name}» متاحًا للطلب مرة أخرى لدى العملاء.`
      );
      loadDashboard();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تحديث توفر الصنف.');
    }
  };

  const handleToggleItemActive = async (item: MenuItem) => {
    const currentlyActive = item.isActive !== false;
    const nextActive = !currentlyActive;
    try {
      await apiRequest('restaurant', `/api/restaurant/menu/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: nextActive }),
      });
      showToast(
        nextActive
          ? `تم تفعيل «${item.name}» وإظهاره في قائمة العملاء.`
          : `تم تعطيل «${item.name}» وإخفاؤه من قائمة العملاء.`
      );
      loadDashboard();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تغيير حالة تفعيل الصنف.');
    }
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newCategoryName.trim();
    if (!name) return;
    try {
      await apiRequest('restaurant', '/api/restaurant/menu-categories', {
        method: 'POST',
        body: JSON.stringify({ name }),
      });
      setNewCategoryName('');
      showToast(`تمت إضافة التصنيف «${name}» بنجاح.`);
      loadDashboard();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر إضافة التصنيف.');
    }
  };

  const handleRenameCategory = async () => {
    if (!renamingCategory || !renamingCategory.newName.trim()) return;
    try {
      await apiRequest('restaurant', '/api/restaurant/menu-categories', {
        method: 'PATCH',
        body: JSON.stringify({
          oldName: renamingCategory.oldName,
          newName: renamingCategory.newName.trim(),
        }),
      });
      setRenamingCategory(null);
      showToast('تم تعديل اسم التصنيف ومزامنته بنجاح.');
      loadDashboard();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تعديل اسم التصنيف.');
    }
  };

  const handleDeleteCategory = async (name: string) => {
    try {
      await apiRequest('restaurant', '/api/restaurant/menu-categories', {
        method: 'DELETE',
        body: JSON.stringify({ name }),
      });
      if (menuCategoryFilter === name) setMenuCategoryFilter('all');
      showToast(`تم حذف التصنيف «${name}».`);
      loadDashboard();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر حذف التصنيف.');
    }
  };

  const handleUpdateRestaurantMedia = async (patch: Partial<Restaurant>) => {
    await apiRequest('restaurant', '/api/restaurant/profile', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    showToast('تم تحديث صور وهوية المطعم بنجاح.');
    loadDashboard();
  };

  const handleToggleAcceptingOrders = async () => {
    if (!data?.restaurant || togglingStatus) return;
    const currentlyManuallyClosed = Boolean(data.restaurant.isManuallyClosed);
    const nextManuallyClosed = !currentlyManuallyClosed;
    setTogglingStatus(true);
    try {
      const res = await apiRequest<{ restaurant: Restaurant; movedFromWaitingCount?: number }>(
        'restaurant',
        '/api/restaurant/toggle-open',
        {
          method: 'POST',
          body: JSON.stringify({ isManuallyClosed: nextManuallyClosed }),
        }
      );
      setData((prev) => (prev ? { ...prev, restaurant: res.restaurant } : prev));
      const movedCount = res.movedFromWaitingCount || 0;
      const outsideNote =
        res.restaurant.openStatus && !res.restaurant.openStatus.isWithinSchedule
          ? ' (ملاحظة: المطعم حاليًا خارج ساعات العمل الرسمية، لذا لن تُقبل الطلبات حتى موعد الفتح المجدول).'
          : '';
      showToast(
        nextManuallyClosed
          ? 'تم إغلاق المطعم يدويًا — الطلبات الجديدة داخل ساعات العمل ستدخل قائمة انتظار الفتح.'
          : movedCount > 0
            ? `تم فتح المطعم وتحويل ${movedCount} طلب من قائمة الانتظار إلى الطلبات الواردة للمراجعة.${outsideNote}`
            : `تم فتح المطعم يدويًا.${outsideNote}`
      );
      loadDashboard();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تحديث حالة فتح/إغلاق المطعم.');
    } finally {
      setTogglingStatus(false);
    }
  };

  const handleCreateBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('restaurant', '/api/restaurant/branches', {
        method: 'POST',
        body: JSON.stringify({
          ...branchForm,
          deliveryFee: Number(branchForm.deliveryFee),
          minOrder: Number(branchForm.minOrder),
          prepMinutes: Number(branchForm.prepMinutes),
          deliveryAreas: [branchForm.area],
        }),
      });
      setBranchForm({
        name: '',
        city: 'القاهرة',
        area: '',
        address: '',
        phone: '',
        deliveryFee: 35,
        minOrder: 120,
        prepMinutes: 30,
      });
      showToast('تم إنشاء الفرع الجديد.');
      loadDashboard();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر إضافة الفرع.');
    }
  };

  const handleCreateEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('restaurant', '/api/restaurant/employees', {
        method: 'POST',
        body: JSON.stringify({
          name: empForm.name,
          email: empForm.email,
          phone: empForm.phone,
          password: empForm.password,
          role: empForm.role,
          permissions: empForm.canFinance ? ['orders', 'menu', 'finance'] : ['orders', 'menu'],
        }),
      });
      setEmpForm({
        name: '',
        email: '',
        phone: '',
        password: '',
        role: 'restaurant_staff',
        canFinance: false,
      });
      showToast('تم إنشاء حساب الموظف.');
      loadDashboard();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر إضافة الموظف.');
    }
  };

  const chartSeries = useMemo(() => {
    if (!data) return [];
    const base = [
      { day: 'السبت', sales: 1420 },
      { day: 'الأحد', sales: 1980 },
      { day: 'الإثنين', sales: 1750 },
      { day: 'الثلاثاء', sales: 2340 },
      { day: 'الأربعاء', sales: 2890 },
      { day: 'الخميس', sales: 3610 },
      { day: 'اليوم', sales: Math.max(920, data.metrics.grossSales) },
    ];
    return base;
  }, [data]);

  const stageCounts = useMemo(() => {
    const counts = {
      pending: 0,
      waiting_for_opening: 0,
      accepted: 0,
      completed: 0,
      cancelled: 0,
    };
    if (!data) return counts;
    for (const o of data.orders) {
      if (o.status === 'pending') counts.pending++;
      else if (o.status === 'waiting_for_opening') counts.waiting_for_opening++;
      else if (o.status === 'accepted') counts.accepted++;
      else if (o.status === 'completed') counts.completed++;
      else if (o.status === 'rejected' || o.status === 'cancelled') counts.cancelled++;
    }
    return counts;
  }, [data]);

  const filteredOrders = useMemo(() => {
    if (!data) return [];
    return data.orders.filter((o) => {
      if (orderFilter === 'pending' && o.status !== 'pending') return false;
      if (orderFilter === 'waiting_for_opening' && o.status !== 'waiting_for_opening') return false;
      if (orderFilter === 'accepted' && o.status !== 'accepted') return false;
      if (orderFilter === 'completed' && o.status !== 'completed') return false;
      if (orderFilter === 'cancelled' && !['rejected', 'cancelled'].includes(o.status)) return false;
      if (orderSearch.trim()) {
        const q = orderSearch.trim().toLowerCase();
        return o.orderNumber.toLowerCase().includes(q) || o.customerName.toLowerCase().includes(q);
      }
      return true;
    });
  }, [data, orderFilter, orderSearch]);

  if (!user) {
    return (
      <div className="min-h-screen bg-[#121417] text-white flex items-center justify-center p-4">
        <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 rounded-3xl overflow-hidden bg-[#1A1D21] border border-white/10 shadow-2xl">
          <div className="lg:col-span-5 relative hidden lg:block">
            <ImageWithFallback
              src="/src/assets/images/dish_mixed_grill_1797979192110.jpg"
              alt="بوابة إدارة مطاعم مصر"
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/45 to-black/25 p-8 flex flex-col justify-between">
              <BrandMark inverted />
              <div>
                <h2 className="font-display font-extrabold text-2xl leading-snug">
                  بوابة إدارة المطاعم المستقلة
                </h2>
                <p className="text-sm text-white/80 mt-2 leading-relaxed">
                  استقبل طلباتك لحظيًا، ارفع صور وجباتك مباشرة من الهاتف أو الحاسوب، وتابع مبيعاتك وعمولاتك بشفافية كاملة.
                </p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7 p-7 sm:p-10 bg-white text-[#111315] space-y-6">
            <div className="lg:hidden">
              <BrandMark />
            </div>
            <div>
              <h1 className="font-display font-extrabold text-2xl">
                {authMode === 'claim' ? 'تفعيل حساب مالك المطعم' : 'تسجيل الدخول لبوابة المطاعم'}
              </h1>
              <p className="text-sm text-[#5B5E63] mt-1">
                بيانات كل مطعم معزولة بالكامل ومحمية بصلاحيات المستخدم.
              </p>
            </div>

            <div className="grid grid-cols-2 p-1 rounded-xl bg-[#F1F0EC]">
              <button
                type="button"
                onClick={() => setAuthMode('claim')}
                className={`py-2 rounded-lg text-sm font-semibold cursor-pointer ${authMode === 'claim' ? 'bg-white shadow-xs' : 'text-[#5B5E63]'}`}
              >
                تفعيل حساب جديد
              </button>
              <button
                type="button"
                onClick={() => setAuthMode('login')}
                className={`py-2 rounded-lg text-sm font-semibold cursor-pointer ${authMode === 'login' ? 'bg-white shadow-xs' : 'text-[#5B5E63]'}`}
              >
                دخول المالك / الموظف
              </button>
            </div>

            <form onSubmit={handleAuth} className="space-y-3.5">
              {authMode === 'claim' && (
                <>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-[#111315]">
                      كود التفعيل الصادر من الإدارة *
                    </label>
                    <input
                      required
                      dir="ltr"
                      placeholder="MM-XXXX-XXXX"
                      value={authForm.accessCode}
                      onChange={(e) => setAuthForm({ ...authForm, accessCode: e.target.value.toUpperCase() })}
                      className="w-full h-11 rounded-xl border border-[#B85A14]/50 bg-[#FFFBF7] px-3.5 text-sm font-mono font-bold tracking-wider text-right"
                    />
                    <p className="text-[11px] text-[#5B5E63]">
                      يتم التعرف على مطعمك تلقائيًا من كود التفعيل الصادر من إدارة مطاعم مصر (يُستخدم مرة واحدة).
                    </p>
                  </div>
                  <input
                    required
                    placeholder="اسم مالك أو مدير المطعم"
                    value={authForm.name}
                    onChange={(e) => setAuthForm({ ...authForm, name: e.target.value })}
                    className="w-full h-11 rounded-xl border border-[#DBD8D0] px-3.5 text-sm"
                  />
                  <input
                    placeholder="رقم الهاتف"
                    value={authForm.phone}
                    onChange={(e) => setAuthForm({ ...authForm, phone: e.target.value })}
                    className="w-full h-11 rounded-xl border border-[#DBD8D0] px-3.5 text-sm"
                  />
                </>
              )}
              <input
                required
                type="email"
                placeholder="البريد الإلكتروني"
                value={authForm.email}
                onChange={(e) => setAuthForm({ ...authForm, email: e.target.value })}
                className="w-full h-11 rounded-xl border border-[#DBD8D0] px-3.5 text-sm"
              />
              <input
                required
                type="password"
                placeholder="كلمة المرور (٦ أحرف على الأقل)"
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
                className="w-full h-12 rounded-xl bg-[#111315] hover:bg-[#B85A14] text-white font-bold text-sm transition-colors cursor-pointer"
              >
                {authMode === 'claim' ? 'تفعيل ودخول لوحة المطعم' : 'دخول إلى اللوحة'}
              </button>
            </form>
            <div className="pt-1">
              <PWAInstallButton variant="card" label="تثبيت منصة المطاعم" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  const navItems: Array<{ id: Section; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'overview', label: 'الملخص والأداء', icon: LayoutDashboard },
    { id: 'orders', label: 'الطلبات الحية', icon: ClipboardList },
    { id: 'wallet', label: 'المحفظة والعمولات', icon: Wallet },
    { id: 'menu', label: 'إدارة القائمة', icon: Utensils },
    { id: 'info', label: 'معلومات المطعم', icon: Store },
    { id: 'complaints', label: 'شكاوى العملاء', icon: MessageSquareWarning },
    { id: 'media', label: 'صور المطعم', icon: ImageIcon },
    { id: 'branches', label: 'الفروع والتوصيل', icon: Building2 },
    { id: 'finance', label: 'التقارير المالية', icon: Download },
    { id: 'employees', label: 'الموظفون والصلاحيات', icon: Users },
  ];

  return (
    <div className="min-h-screen bg-[#F6F6F3] text-[#111315] flex flex-col lg:flex-row">
      {/* Sidebar */}
      <aside className="lg:w-64 bg-[#121417] text-white flex flex-col shrink-0 no-print">
        <div className="p-5 border-b border-white/10">
          <BrandMark inverted compact />
          <div className="text-xs text-white/60 mt-2 truncate">{data?.restaurant.name}</div>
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
                  active
                    ? item.id === 'menu'
                      ? 'bg-[#15803D] text-white'
                      : 'bg-[#B85A14] text-white'
                    : item.id === 'menu'
                      ? 'text-[#86EFAC] hover:bg-[#15803D]/25 hover:text-white'
                      : 'text-white/75 hover:bg-white/10 hover:text-white'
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

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="min-h-16 bg-white border-b border-[#E4E2DC] px-4 sm:px-7 py-2 flex flex-wrap items-center justify-between gap-2.5 no-print">
          <div className="min-w-0">
            <h1 className="font-display font-bold text-base sm:text-lg text-[#111315] truncate">
              {navItems.find((n) => n.id === section)?.label}
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {data?.restaurant && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSection('wallet')}
                  className="h-9 px-3 rounded-lg border border-[#DBD8D0] bg-[#FAFAF8] hover:border-[#B85A14] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  title="رصيد محفظة المطعم"
                >
                  <Wallet className="w-3.5 h-3.5 text-[#B85A14]" />
                  <span className="tabular-nums">{formatEgp(data.walletBalance ?? data.restaurant.walletBalance ?? 0)}</span>
                </button>
                <div
                  role="group"
                  aria-label="الفتح والإغلاق اليدوي"
                  className="inline-flex items-center p-0.5 rounded-lg border border-[#DBD8D0] bg-[#F6F6F3]"
                >
                  <button
                    type="button"
                    disabled={togglingStatus || !data.restaurant.isManuallyClosed}
                    onClick={() => {
                      if (data.restaurant.isManuallyClosed) handleToggleAcceptingOrders();
                    }}
                    className={`h-8 px-2.5 rounded-md text-xs font-bold inline-flex items-center gap-1 transition-colors cursor-pointer disabled:cursor-default ${
                      !data.restaurant.isManuallyClosed
                        ? 'bg-[#0F766E] text-white shadow-xs'
                        : 'text-[#5B5E63] hover:text-[#0F766E]'
                    }`}
                  >
                    <Power className="w-3 h-3 shrink-0" />
                    <span>مفتوح</span>
                  </button>
                  <button
                    type="button"
                    disabled={togglingStatus || Boolean(data.restaurant.isManuallyClosed)}
                    onClick={() => {
                      if (!data.restaurant.isManuallyClosed) handleToggleAcceptingOrders();
                    }}
                    className={`h-8 px-2.5 rounded-md text-xs font-bold inline-flex items-center gap-1 transition-colors cursor-pointer disabled:cursor-default ${
                      data.restaurant.isManuallyClosed
                        ? 'bg-[#B91C1C] text-white shadow-xs'
                        : 'text-[#5B5E63] hover:text-[#B91C1C]'
                    }`}
                  >
                    <span>مغلق يدويًا</span>
                  </button>
                </div>
              </div>
            )}
            <PWAInstallButton label="تثبيت منصة المطاعم" />
            <button
              type="button"
              onClick={() => setSoundEnabled((s) => !s)}
              className={`h-9 px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                soundEnabled ? 'border-[#0F766E] text-[#0F766E] bg-[#EDF7F5]' : 'border-[#DBD8D0] text-[#5B5E63]'
              }`}
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{soundEnabled ? 'التنبيه الصوتي مفعل' : 'صامت'}</span>
            </button>
          </div>
        </header>

        <main className="p-5 sm:p-7 space-y-6 flex-1">
          {!data ? (
            <div className="h-64 rounded-2xl bg-[#EAE8E2] animate-pulse" />
          ) : section === 'overview' ? (
            <div className="space-y-6">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[
                  { label: 'إجمالي المبيعات', value: formatEgp(data.metrics.grossSales) },
                  { label: 'طلبات بانتظار التأكيد', value: data.metrics.pendingOrders },
                  { label: 'صافي مستحقات المطعم', value: formatEgp(data.metrics.netEarnings) },
                  { label: 'متوسط قيمة الطلب', value: formatEgp(data.metrics.averageOrderValue) },
                ].map((kpi) => (
                  <div key={kpi.label} className="bg-white rounded-2xl border border-[#E4E2DC] p-5">
                    <div className="text-xs text-[#5B5E63]">{kpi.label}</div>
                    <div className="font-display font-extrabold text-2xl text-[#111315] tabular-nums mt-1.5">
                      {kpi.value}
                    </div>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-8 bg-white rounded-2xl border border-[#E4E2DC] p-5 sm:p-6">
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="font-display font-bold text-lg">مبيعات الأسبوع (ج.م)</h2>
                    <span className="text-xs text-[#5B5E63]">نسبة عمولة المنصة: {data.restaurant.commissionRate}٪</span>
                  </div>
                  <div className="h-72 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={chartSeries}>
                        <defs>
                          <linearGradient id="restSalesGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#B85A14" stopOpacity={0.28} />
                            <stop offset="100%" stopColor="#B85A14" stopOpacity={0.02} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" stroke="#ECEAE4" />
                        <XAxis dataKey="day" tick={{ fontSize: 12, fill: '#5B5E63' }} />
                        <YAxis tick={{ fontSize: 12, fill: '#5B5E63' }} />
                        <Tooltip />
                        <Area type="monotone" dataKey="sales" stroke="#B85A14" strokeWidth={2.5} fill="url(#restSalesGrad)" />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="lg:col-span-4 bg-white rounded-2xl border border-[#E4E2DC] p-5 sm:p-6 space-y-4">
                  <h2 className="font-display font-bold text-lg">ملخص التشغيل</h2>
                  <div className="divide-y divide-[#F0EFEA] text-sm">
                    <div className="py-2.5 flex justify-between">
                      <span className="text-[#5B5E63]">إجمالي الطلبات</span>
                      <strong className="tabular-nums">{data.metrics.totalOrders}</strong>
                    </div>
                    <div className="py-2.5 flex justify-between">
                      <span className="text-[#5B5E63]">الطلبات قيد التنفيذ</span>
                      <strong className="tabular-nums text-[#B85A14]">{data.metrics.activeOrders}</strong>
                    </div>
                    <div className="py-2.5 flex justify-between">
                      <span className="text-[#5B5E63]">الطلبات المكتملة</span>
                      <strong className="tabular-nums text-[#0F766E]">{data.metrics.completedOrders}</strong>
                    </div>
                    <div className="py-2.5 flex justify-between">
                      <span className="text-[#5B5E63]">الملغاة / المرفوضة</span>
                      <strong className="tabular-nums text-[#B91C1C]">{data.metrics.cancelledOrders}</strong>
                    </div>
                    <div className="py-2.5 flex justify-between">
                      <span className="text-[#5B5E63]">الرصيد المستحق</span>
                      <strong className="tabular-nums">{formatEgp(data.metrics.outstandingBalance)}</strong>
                    </div>
                  </div>
                  {data.metrics.lowStockItems > 0 && (
                    <div className="rounded-xl bg-[#FFFBEB] text-[#92400E] px-3.5 py-2.5 text-xs font-semibold flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>تنبيه: {data.metrics.lowStockItems} أصناف أوشكت على النفاد</span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : section === 'orders' ? (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1.5 bg-white border border-[#E4E2DC] rounded-xl p-1 flex-wrap">
                  {[
                    { id: 'pending' as const, label: 'الطلبات الواردة', count: stageCounts.pending, activeBg: 'bg-[#B45309] text-white' },
                    { id: 'waiting_for_opening' as const, label: 'بانتظار الفتح', count: stageCounts.waiting_for_opening, activeBg: 'bg-[#D97706] text-white' },
                    { id: 'accepted' as const, label: 'مقبولة', count: stageCounts.accepted, activeBg: 'bg-[#1E3A5F] text-white' },
                    { id: 'completed' as const, label: 'مكتملة', count: stageCounts.completed, activeBg: 'bg-[#0F766E] text-white' },
                    { id: 'cancelled' as const, label: 'مرفوضة / ملغية', count: stageCounts.cancelled, activeBg: 'bg-[#B91C1C] text-white' },
                  ].map((f) => (
                    <button
                      key={f.id}
                      onClick={() => setOrderFilter(f.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                        orderFilter === f.id ? f.activeBg : 'text-[#5B5E63] hover:bg-[#F4F3EE]'
                      }`}
                    >
                      <span>{f.label}</span>
                      <span
                        className={`min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-bold inline-flex items-center justify-center tabular-nums ${
                          orderFilter === f.id ? 'bg-white/25 text-white' : 'bg-[#F0EFEA] text-[#111315]'
                        }`}
                      >
                        {f.count}
                      </span>
                    </button>
                  ))}
                </div>
                <input
                  value={orderSearch}
                  onChange={(e) => setOrderSearch(e.target.value)}
                  placeholder="بحث برقم الطلب أو اسم العميل..."
                  className="h-10 w-64 rounded-xl border border-[#DBD8D0] bg-white px-3 text-sm"
                />
              </div>

              <div className="space-y-4">
                {filteredOrders.length === 0 && (
                  <div className="bg-white rounded-2xl border border-[#E4E2DC] p-10 text-center space-y-1">
                    <div className="font-display font-bold text-base text-[#111315]">
                      لا توجد طلبات في هذه الخانة حاليًا
                    </div>
                    <div className="text-xs text-[#5B5E63]">
                      عند تغيير حالة أي طلب سيُنقل تلقائيًا إلى الخانة المخصصة له.
                    </div>
                  </div>
                )}
                {filteredOrders.map((ord) => {
                  const mins = elapsedMinutes(ord.createdAt);
                  const delayed = !['completed', 'cancelled', 'rejected'].includes(ord.status) && mins > ord.estimatedPrepMinutes;
                  return (
                    <div key={ord.id} className="bg-white rounded-2xl border border-[#E4E2DC] p-5 space-y-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="text-xs text-[#5B5E63] tabular-nums">
                            {ord.orderNumber} · {formatDateTime(ord.createdAt)} · منذ {mins} دقيقة
                            {delayed && <span className="text-[#B91C1C] font-bold mr-2">· طلب متأخر</span>}
                          </div>
                          <h3 className="font-display font-bold text-lg text-[#111315] mt-0.5">
                            {ord.customerName} — {ord.customerPhone}
                          </h3>
                          <div className="text-xs text-[#5B5E63]">
                            {ord.branchName} ·{' '}
                            {ord.fulfillmentType === 'pickup' ? 'استلام من المطعم' : 'توصيل بواسطة المطعم'}
                          </div>
                          {ord.fulfillmentType === 'restaurant_delivery' && ord.address && (
                            <div className="text-xs text-[#3C3F44] mt-1 leading-relaxed">
                              <strong>عنوان التوصيل ({ord.address.label}):</strong> {ord.address.city} —{' '}
                              {ord.address.area}، {ord.address.street}، مبنى {ord.address.building}
                              {ord.address.apartment ? `، شقة ${ord.address.apartment}` : ''}
                              {ord.address.notes ? ` (${ord.address.notes})` : ''}
                            </div>
                          )}
                        </div>
                        <div className="text-left">
                          <div className={`text-sm font-bold ${STATUS_TONE[ord.status]}`}>
                            {STATUS_LABELS_AR[ord.status]}
                          </div>
                          <div className="font-bold text-base tabular-nums mt-0.5">
                            {formatEgp(ord.total)}
                          </div>
                        </div>
                      </div>

                      <div className="divide-y divide-[#F2F1EC] border-t border-b border-[#F0EFEA] py-2 text-sm">
                        {ord.items.map((item) => {
                          const sizeOpts = item.selectedOptions.filter((o) => o.kind === 'size');
                          const addonOpts = item.selectedOptions.filter((o) => o.kind !== 'size');
                          return (
                            <div key={item.id} className="py-2 flex items-start justify-between gap-3">
                              <div className="min-w-0 space-y-0.5">
                                <div>
                                  <strong className="tabular-nums">{item.quantity}×</strong>{' '}
                                  <span className="font-semibold text-[#111315]">{item.name}</span>
                                </div>
                                {sizeOpts.length > 0 && (
                                  <div className="text-xs text-[#3C3F44] pr-3 space-y-0.5">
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
                                  <div className="text-xs text-[#5B5E63] pr-3 space-y-0.5">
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
                                  <div className="text-xs text-[#92400E] pr-3">ملاحظة العميل: {item.notes}</div>
                                )}
                              </div>
                              <span className="tabular-nums font-bold text-[#111315] whitespace-nowrap">
                                {formatEgp(item.lineTotal)}
                              </span>
                            </div>
                          );
                        })}
                        <div className="pt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#5B5E63]">
                          <span>
                            المجموع الفرعي: <strong className="text-[#111315] tabular-nums">{formatEgp(ord.subtotal)}</strong>
                            {ord.discountAmount > 0 && (
                              <> · خصم ({ord.couponCode || 'عرض'}): <strong className="text-[#0F766E] tabular-nums">- {formatEgp(ord.discountAmount)}</strong></>
                            )}
                            {' '}· التوصيل: <strong className="text-[#111315] tabular-nums">{ord.deliveryFee === 0 ? 'مجاني' : formatEgp(ord.deliveryFee)}</strong>
                          </span>
                          <span className="font-bold text-sm text-[#111315] tabular-nums">
                            الإجمالي النهائي: {formatEgp(ord.total)}
                          </span>
                        </div>
                      </div>

                      {(() => {
                        const walletBal = data.walletBalance ?? data.restaurant.walletBalance ?? 0;
                        const commissionRequired = ord.commissionAmount ?? 0;
                        const insufficientBalance =
                          ord.status === 'pending' && !ord.commissionDeducted && walletBal < commissionRequired;

                        return (
                          <div className="space-y-2.5 no-print">
                            {insufficientBalance && (
                              <div className="rounded-xl bg-[#FEF2F2] border border-[#FCA5A5] px-3.5 py-2 text-xs text-[#B91C1C] flex flex-wrap items-center justify-between gap-2">
                                <span>
                                  <strong>رصيد المحفظة غير كافٍ للقبول:</strong> العمولة المطلوبة{' '}
                                  <strong className="tabular-nums">{formatEgp(commissionRequired)}</strong> ورصيدك الحالي{' '}
                                  <strong className="tabular-nums">{formatEgp(walletBal)}</strong>. يرجى شحن المحفظة لتفعيل زر القبول (يمكنك رفض الطلب إن رغبت).
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setSection('wallet')}
                                  className="px-2.5 py-1 rounded-lg bg-[#B91C1C] text-white font-bold text-[11px] cursor-pointer"
                                >
                                  شحن المحفظة
                                </button>
                              </div>
                            )}
                            {ord.status === 'waiting_for_opening' && (
                              <div className="rounded-xl bg-[#FFFBEB] border border-[#FDE68A] px-3.5 py-2 text-xs text-[#92400E] font-semibold">
                                هذا الطلب في قائمة انتظار فتح المطعم — أعد فتح المطعم يدويًا لتحويله تلقائيًا إلى «الطلبات الواردة» ومراجعته.
                              </div>
                            )}
                            <div className="flex flex-wrap items-center gap-2">
                              {ord.status === 'pending' && (
                                <>
                                  <select
                                    value={prepChoice[ord.id] || 30}
                                    onChange={(e) => setPrepChoice({ ...prepChoice, [ord.id]: Number(e.target.value) })}
                                    className="h-9 rounded-lg border border-[#DBD8D0] px-2 text-xs"
                                  >
                                    <option value={20}>٢٠ دقيقة</option>
                                    <option value={30}>٣٠ دقيقة</option>
                                    <option value={45}>٤٥ دقيقة</option>
                                    <option value={60}>٦٠ دقيقة</option>
                                  </select>
                                  <button
                                    type="button"
                                    disabled={insufficientBalance}
                                    onClick={() => updateOrderStatus(ord.id, 'accepted')}
                                    className="h-9 px-4 rounded-lg bg-[#0F766E] text-white text-xs font-semibold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                                    title={insufficientBalance ? 'رصيد المحفظة غير كافٍ لخصم العمولة' : 'قبول الطلب وخصم العمولة'}
                                  >
                                    قبول الطلب (عمولة {formatEgp(commissionRequired)})
                                  </button>
                                  <input
                                    placeholder="سبب الرفض..."
                                    value={rejectDraft[ord.id] || ''}
                                    onChange={(e) => setRejectDraft({ ...rejectDraft, [ord.id]: e.target.value })}
                                    className="h-9 rounded-lg border border-[#DBD8D0] px-2.5 text-xs w-40"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => updateOrderStatus(ord.id, 'rejected', rejectDraft[ord.id] || 'ازدحام المطبخ حاليًا')}
                                    className="h-9 px-3 rounded-lg bg-[#FEF2F2] text-[#B91C1C] text-xs font-semibold cursor-pointer"
                                  >
                                    رفض
                                  </button>
                                </>
                              )}
                              {ord.status === 'accepted' && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => updateOrderStatus(ord.id, 'completed')}
                                    className="h-9 px-4 rounded-lg bg-[#0F766E] text-white text-xs font-semibold cursor-pointer"
                                  >
                                    إكمال الطلب
                                  </button>
                                  <input
                                    placeholder="سبب الإلغاء..."
                                    value={rejectDraft[ord.id] || ''}
                                    onChange={(e) => setRejectDraft({ ...rejectDraft, [ord.id]: e.target.value })}
                                    className="h-9 rounded-lg border border-[#DBD8D0] px-2.5 text-xs w-40"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => updateOrderStatus(ord.id, 'cancelled', rejectDraft[ord.id] || 'تم إلغاء الطلب من المطعم')}
                                    className="h-9 px-3 rounded-lg bg-[#FEF2F2] text-[#B91C1C] text-xs font-semibold cursor-pointer"
                                  >
                                    إلغاء الطلب
                                  </button>
                                </>
                              )}
                              <button
                                type="button"
                                onClick={() => window.print()}
                                className="h-9 px-3 rounded-lg border border-[#DBD8D0] text-xs font-semibold inline-flex items-center gap-1.5 mr-auto cursor-pointer"
                              >
                                <Printer className="w-3.5 h-3.5" />
                                <span>طباعة الإيصال</span>
                              </button>
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : section === 'menu' ? (
            <GreenMenuSection
              menuItems={data.menuItems}
              foodCategories={data.foodCategories}
              syncStatus={data.syncStatus}
              onUpdated={loadDashboard}
              onToast={showToast}
            />
          ) : section === 'media' ? (
            <div className="bg-white rounded-2xl border border-[#E4E2DC] p-6 space-y-6 max-w-3xl">
              <div>
                <h2 className="font-display font-bold text-xl">إدارة صور المطعم والشعار</h2>
                <p className="text-sm text-[#5B5E63] mt-1">
                  تُحفظ جميع الصور المرفوعة بشكل دائم على الخادم وتظهر تلقائيًا في صفحة مطعمك بتطبيق العملاء.
                </p>
              </div>
              <ImageUploader
                label="شعار المطعم"
                value={data.restaurant.logoUrl}
                onChange={(url) => handleUpdateRestaurantMedia({ logoUrl: url })}
              />
              <ImageUploader
                label="صورة الغلاف الرئيسية"
                value={data.restaurant.coverUrl}
                onChange={(url) => handleUpdateRestaurantMedia({ coverUrl: url })}
              />
            </div>
          ) : section === 'branches' ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <form
                onSubmit={handleCreateBranch}
                className="lg:col-span-5 bg-white rounded-2xl border border-[#E4E2DC] p-6 space-y-3.5 h-fit"
              >
                <h2 className="font-display font-bold text-xl">إضافة فرع جديد</h2>
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-[#111315]">اسم الفرع *</label>
                  <input
                    required
                    placeholder="مثال: فرع المعادي"
                    value={branchForm.name}
                    onChange={(e) => setBranchForm({ ...branchForm, name: e.target.value })}
                    className="w-full h-10 rounded-xl border border-[#DBD8D0] px-3 text-sm"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="block text-xs font-semibold text-[#111315]">المدينة / المحافظة *</label>
                    <input
                      required
                      placeholder="مثال: القاهرة"
                      value={branchForm.city}
                      onChange={(e) => setBranchForm({ ...branchForm, city: e.target.value })}
                      className="w-full h-10 rounded-xl border border-[#DBD8D0] px-3 text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-xs font-semibold text-[#111315]">المنطقة / الحي *</label>
                    <input
                      required
                      placeholder="مثال: المعادي الجديدة"
                      value={branchForm.area}
                      onChange={(e) => setBranchForm({ ...branchForm, area: e.target.value })}
                      className="w-full h-10 rounded-xl border border-[#DBD8D0] px-3 text-sm"
                    />
                  </div>
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-[#111315]">العنوان الكامل للفرع *</label>
                  <input
                    required
                    placeholder="اسم الشارع ورقم المبنى"
                    value={branchForm.address}
                    onChange={(e) => setBranchForm({ ...branchForm, address: e.target.value })}
                    className="w-full h-10 rounded-xl border border-[#DBD8D0] px-3 text-sm"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="block text-xs font-semibold text-[#111315]">رسوم التوصيل (ج.م) *</label>
                    <input
                      type="number"
                      min={0}
                      value={branchForm.deliveryFee}
                      onChange={(e) => setBranchForm({ ...branchForm, deliveryFee: Number(e.target.value) })}
                      className="w-full h-10 rounded-xl border border-[#DBD8D0] px-3 text-sm tabular-nums"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-xs font-semibold text-[#111315]">الحد الأدنى للطلب (ج.م) *</label>
                    <input
                      type="number"
                      min={0}
                      value={branchForm.minOrder}
                      onChange={(e) => setBranchForm({ ...branchForm, minOrder: Number(e.target.value) })}
                      className="w-full h-10 rounded-xl border border-[#DBD8D0] px-3 text-sm tabular-nums"
                    />
                  </div>
                </div>
                <button type="submit" className="w-full h-11 rounded-xl bg-[#111315] hover:bg-[#B85A14] transition-colors text-white text-sm font-bold cursor-pointer">
                  إضافة الفرع
                </button>
              </form>

              <div className="lg:col-span-7 space-y-4">
                {data.restaurant.branches.map((br) => (
                  <div key={br.id} className="bg-white rounded-2xl border border-[#E4E2DC] p-5 flex items-start justify-between gap-4">
                    <div>
                      <h3 className="font-display font-bold text-lg">{br.name}</h3>
                      <p className="text-xs text-[#5B5E63] mt-1">{br.city} — {br.area} · {br.address}</p>
                      <p className="text-xs text-[#5B5E63] mt-1">
                        مناطق التوصيل: {br.deliveryAreas.join('، ')}
                      </p>
                      <div className="text-xs font-semibold text-[#111315] mt-2 tabular-nums">
                        توصيل {formatEgp(br.deliveryFee)} · حد أدنى {formatEgp(br.minOrder)} · تحضير {br.prepMinutes} د
                      </div>
                    </div>
                    <button
                      onClick={async () => {
                        await apiRequest('restaurant', `/api/restaurant/branches/${br.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ isOpen: !br.isOpen }),
                        });
                        loadDashboard();
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 cursor-pointer ${
                        br.isOpen ? 'bg-[#EDF7F5] text-[#0F766E]' : 'bg-[#FEF2F2] text-[#B91C1C]'
                      }`}
                    >
                      {br.isOpen ? 'مفتوح' : 'مغلق'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ) : section === 'finance' ? (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-display font-bold text-xl">التقارير والكشوفات المالية</h2>
                <div className="flex items-center gap-2 no-print">
                  <button
                    onClick={() =>
                      exportCsv(
                        `mat3am-masr-finance-${data.restaurant.slug}.csv`,
                        ['التاريخ', 'نوع الحركة', 'رقم الطلب / المرجع', 'الإجمالي', 'عمولة المنصة', 'الصافي', 'الوسيلة', 'الحالة', 'البيان'],
                        data.ledger.map((l) => [
                          formatDateTime(l.createdAt),
                          REST_LEDGER_LABELS[l.type] || l.type,
                          l.orderNumber || l.referenceNumber || '-',
                          l.grossAmount,
                          l.commissionAmount,
                          l.netAmount,
                          l.paymentChannel ? REST_CHANNEL_LABELS[l.paymentChannel] : '-',
                          l.reversedAt ? 'ملغي بقيد عكسي' : 'ساري',
                          l.note,
                        ])
                      )
                    }
                    className="h-9 px-3.5 rounded-lg bg-[#111315] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>تصدير Excel (CSV)</span>
                  </button>
                  <button
                    onClick={() => window.print()}
                    className="h-9 px-3.5 rounded-lg border border-[#DBD8D0] bg-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>طباعة PDF</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div className="bg-white rounded-2xl border border-[#E4E2DC] p-5">
                  <div className="text-xs text-[#5B5E63]">إجمالي المبيعات</div>
                  <div className="font-display font-extrabold text-xl tabular-nums mt-1">{formatEgp(data.metrics.grossSales)}</div>
                </div>
                <div className="bg-white rounded-2xl border border-[#E4E2DC] p-5">
                  <div className="text-xs text-[#5B5E63]">عمولات المنصة المستحقة</div>
                  <div className="font-display font-extrabold text-xl text-[#B85A14] tabular-nums mt-1">{formatEgp(data.metrics.totalCommissions)}</div>
                </div>
                <div className="bg-white rounded-2xl border border-[#E4E2DC] p-5">
                  <div className="text-xs text-[#5B5E63]">العمولات الموردة للمنصة</div>
                  <div className="font-display font-extrabold text-xl text-[#0F766E] tabular-nums mt-1">{formatEgp(data.metrics.collectedCommissions || 0)}</div>
                </div>
                <div className="bg-white rounded-2xl border border-[#FECACA] bg-[#FEF2F2]/40 p-5">
                  <div className="text-xs text-[#991B1B] font-semibold">المتبقي عليك للمنصة (COD)</div>
                  <div className={`font-display font-extrabold text-xl tabular-nums mt-1 ${(data.metrics.commissionDue || 0) > 0 ? 'text-[#B91C1C]' : 'text-[#0F766E]'}`}>
                    {formatEgp(data.metrics.commissionDue || 0)}
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-[#E4E2DC] overflow-x-auto">
                <table className="w-full text-sm text-right">
                  <thead className="bg-[#FAFAF8] text-xs text-[#5B5E63] border-b border-[#E4E2DC]">
                    <tr>
                      <th className="p-3.5">التاريخ</th>
                      <th className="p-3.5">النوع</th>
                      <th className="p-3.5">رقم الطلب / المرجع</th>
                      <th className="p-3.5">المبلغ</th>
                      <th className="p-3.5">الوسيلة</th>
                      <th className="p-3.5">البيان</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F0EFEA]">
                    {data.ledger.map((l) => {
                      const amt =
                        l.type === 'manual_collection'
                          ? (l.commissionAmount > 0 ? l.commissionAmount : l.netAmount)
                          : l.type === 'order_commission'
                            ? l.commissionAmount
                            : l.type === 'reversal'
                              ? (l.commissionAmount !== 0 ? l.commissionAmount : l.netAmount)
                              : l.netAmount;
                      return (
                        <tr key={l.id} className={l.reversedAt ? 'opacity-60 bg-[#FAFAFA]' : ''}>
                          <td className="p-3.5 whitespace-nowrap text-xs">{formatDateTime(l.createdAt)}</td>
                          <td className="p-3.5 text-xs whitespace-nowrap">
                            <span className="font-bold">{REST_LEDGER_LABELS[l.type] || l.type}</span>
                            {l.reversedAt && <div className="text-[10px] text-[#B91C1C] font-bold">مُلغى بقيد عكسي</div>}
                          </td>
                          <td className="p-3.5 tabular-nums text-xs">{l.orderNumber || l.referenceNumber || '—'}</td>
                          <td className="p-3.5 tabular-nums text-xs">
                            <div className={`font-bold ${amt < 0 ? 'text-[#B91C1C]' : l.type === 'manual_collection' ? 'text-[#0F766E]' : 'text-[#111315]'}`}>
                              {formatEgp(amt)}
                            </div>
                            {l.type === 'order_commission' && (
                              <div className="text-[10px] text-[#5B5E63]">صافي المطعم: {formatEgp(l.netAmount)}</div>
                            )}
                          </td>
                          <td className="p-3.5 text-xs text-[#5B5E63]">
                            {l.paymentChannel ? REST_CHANNEL_LABELS[l.paymentChannel] : l.orderNumber ? 'طلب تلقائي' : '—'}
                          </td>
                          <td className={`p-3.5 text-xs text-[#5B5E63] ${l.reversedAt ? 'line-through' : ''}`}>{l.note}</td>
                        </tr>
                      );
                    })}
                    {data.ledger.length === 0 && (
                      <tr>
                        <td colSpan={6} className="p-8 text-center text-xs text-[#5B5E63]">
                          لا توجد حركات مالية مسجلة حتى الآن.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ) : section === 'wallet' ? (
            <RestaurantWalletSection
              restaurant={data.restaurant}
              summary={data.walletSummary}
              transactions={data.walletTransactions || []}
              topUpRequests={data.topUpRequests || []}
              onUpdated={loadDashboard}
              onToast={showToast}
            />
          ) : section === 'info' ? (
            <RestaurantInfoSection
              restaurant={data.restaurant}
              onUpdated={loadDashboard}
              onToast={showToast}
            />
          ) : section === 'complaints' ? (
            <RestaurantComplaintsSection
              complaints={data.complaints || []}
              onUpdated={loadDashboard}
              onToast={showToast}
            />
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <form
                onSubmit={handleCreateEmployee}
                className="lg:col-span-5 bg-white rounded-2xl border border-[#E4E2DC] p-6 space-y-3.5 h-fit"
              >
                <h2 className="font-display font-bold text-xl">إضافة موظف جديد</h2>
                <input required placeholder="اسم الموظف" value={empForm.name} onChange={(e) => setEmpForm({ ...empForm, name: e.target.value })} className="w-full h-10 rounded-xl border border-[#DBD8D0] px-3 text-sm" />
                <input required type="email" placeholder="البريد الإلكتروني" value={empForm.email} onChange={(e) => setEmpForm({ ...empForm, email: e.target.value })} className="w-full h-10 rounded-xl border border-[#DBD8D0] px-3 text-sm" />
                <input required placeholder="رقم الهاتف" value={empForm.phone} onChange={(e) => setEmpForm({ ...empForm, phone: e.target.value })} className="w-full h-10 rounded-xl border border-[#DBD8D0] px-3 text-sm" />
                <input required type="password" placeholder="كلمة المرور" value={empForm.password} onChange={(e) => setEmpForm({ ...empForm, password: e.target.value })} className="w-full h-10 rounded-xl border border-[#DBD8D0] px-3 text-sm" />
                <select value={empForm.role} onChange={(e) => setEmpForm({ ...empForm, role: e.target.value as 'restaurant_manager' | 'restaurant_staff' })} className="w-full h-10 rounded-xl border border-[#DBD8D0] px-3 text-sm bg-[#FAFAF8]">
                  <option value="restaurant_staff">موظف تشغيل وطلبات</option>
                  <option value="restaurant_manager">مدير فرع</option>
                </select>
                <label className="flex items-center gap-2 text-xs text-[#3C3F44]">
                  <input type="checkbox" checked={empForm.canFinance} onChange={(e) => setEmpForm({ ...empForm, canFinance: e.target.checked })} />
                  <span>السماح بالاطلاع على التقارير المالية</span>
                </label>
                <button type="submit" className="w-full h-11 rounded-xl bg-[#111315] text-white text-sm font-bold cursor-pointer">
                  إنشاء الحساب
                </button>
              </form>

              <div className="lg:col-span-7 bg-white rounded-2xl border border-[#E4E2DC] divide-y divide-[#F0EFEA] h-fit">
                {data.employees.map((emp) => (
                  <div key={emp.id} className="p-4 flex items-center justify-between">
                    <div>
                      <div className="font-bold text-sm">{emp.name}</div>
                      <div className="text-xs text-[#5B5E63]">{emp.email} · {emp.phone}</div>
                    </div>
                    <span className="text-xs font-semibold text-[#B85A14]">
                      {emp.role === 'restaurant_owner' ? 'مالك المطعم' : emp.role === 'restaurant_manager' ? 'مدير' : 'موظف'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </main>
      </div>

      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-5 py-3 rounded-xl bg-[#111315] text-white text-sm font-semibold shadow-xl animate-slide-up whitespace-nowrap">
          {toast}
        </div>
      )}
    </div>
  );
}
