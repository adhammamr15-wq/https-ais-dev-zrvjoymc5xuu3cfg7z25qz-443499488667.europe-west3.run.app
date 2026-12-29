import {
  ArrowRight,
  Award,
  Bell,
  Clock,
  CreditCard,
  Heart,
  Home,
  LogOut,
  Mail,
  MapPin,
  Minus,
  Phone,
  Plus,
  Search,
  ShoppingBag,
  Star,
  Store,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  Banner,
  Complaint,
  Coupon,
  CustomerAddress,
  FulfillmentType,
  Governorate,
  MenuItem,
  NotificationItem,
  Offer,
  Order,
  OrderMode,
  PaymentMethod,
  Restaurant,
  RestaurantCategory,
  Review,
  SafeUser,
} from '../../../shared-backend/types.ts';
import { DAY_LABELS_AR, ORDERED_DAYS, formatTimeAr } from '../../../shared-backend/workingHours.ts';
import { BrandMark } from '../../components/BrandMark.tsx';
import { ImageWithFallback } from '../../components/ImageWithFallback.tsx';
import { OfflineIndicator } from '../../components/OfflineIndicator.tsx';
import { PWAInstallButton } from '../../components/PWAInstallButton.tsx';
import { apiRequest, connectRealtimeSocket, isDemoClient, setPortalToken } from '../../lib/api.ts';
import { formatDateTime, formatEgp } from '../../lib/format.ts';
import { CustomerComplaintsPanel } from './CustomerComplaintsPanel.tsx';
import { DishModal, type CartDraft } from './DishModal.tsx';
import { OrderTracker } from './OrderTracker.tsx';

function getRestOpenInfo(rest?: Restaurant | null): {
  isOpen: boolean;
  canPlaceOrder: boolean;
  orderMode: OrderMode;
  isManuallyClosed: boolean;
  isWithinSchedule: boolean;
  labelAr: string;
  nextOpeningLabel?: string;
} {
  if (!rest) {
    return {
      isOpen: false,
      canPlaceOrder: false,
      orderMode: 'blocked',
      isManuallyClosed: false,
      isWithinSchedule: false,
      labelAr: 'غير متاح',
    };
  }
  if (rest.openStatus) {
    return {
      isOpen: rest.openStatus.isOpen,
      canPlaceOrder: rest.openStatus.canPlaceOrder,
      orderMode: rest.openStatus.orderMode,
      isManuallyClosed: rest.openStatus.isManuallyClosed,
      isWithinSchedule: rest.openStatus.isWithinSchedule,
      labelAr: rest.openStatus.labelAr,
      nextOpeningLabel: rest.openStatus.nextOpeningLabel,
    };
  }
  const active = rest.status === 'active';
  const open = active && !rest.isManuallyClosed && rest.acceptingOrders !== false;
  const waiting = active && Boolean(rest.isManuallyClosed);
  return {
    isOpen: open,
    canPlaceOrder: open || waiting,
    orderMode: open ? 'normal' : waiting ? 'waiting_for_opening' : 'blocked',
    isManuallyClosed: Boolean(rest.isManuallyClosed),
    isWithinSchedule: true,
    labelAr: open ? 'مفتوح الآن' : waiting ? 'مغلق مؤقتًا' : 'غير متاح',
  };
}

type CustomerView = 'home' | 'restaurant' | 'orders' | 'favorites' | 'account';

interface HomePayload {
  banners: Banner[];
  restaurants: Restaurant[];
  featuredItems: MenuItem[];
  restaurantCategories?: RestaurantCategory[];
  governorates?: Governorate[];
  categories: string[];
  serviceAreas: string[];
  coupons: Coupon[];
  offers?: Offer[];
  featuredOffers?: Offer[];
  paymentMethods: Array<{
    id: PaymentMethod;
    label: string;
    description: string;
    available: boolean;
    statusTag?: string;
    unavailableMessage?: string;
  }>;
  serviceFeeAmount: number;
}

export function CustomerApp() {
  const [view, setView] = useState<CustomerView>('home');
  const [homeData, setHomeData] = useState<HomePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [category, setCategory] = useState('الكل');
  const [governorateFilter, setGovernorateFilter] = useState('الكل');
  const [openFilter, setOpenFilter] = useState<'all' | 'open' | 'closed'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sort, setSort] = useState('rating');
  const [priceTier, setPriceTier] = useState('الكل');

  const [activeRestaurant, setActiveRestaurant] = useState<Restaurant | null>(null);
  const [activeMenu, setActiveMenu] = useState<MenuItem[]>([]);
  const [activeReviews, setActiveReviews] = useState<Review[]>([]);
  const [activeOffers, setActiveOffers] = useState<Offer[]>([]);
  const [selectedBranchId, setSelectedBranchId] = useState('');

  const [dishModalItem, setDishModalItem] = useState<MenuItem | null>(null);
  const [cart, setCart] = useState<CartDraft[]>([]);
  const [cartOpen, setCartOpen] = useState(false);

  const [user, setUser] = useState<SafeUser | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [notifOpen, setNotifOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('register');
  const [authError, setAuthError] = useState('');
  const [authForm, setAuthForm] = useState({
    name: '',
    email: '',
    phone: '',
    password: '',
  });

  // Checkout state
  const [fulfillmentType, setFulfillmentType] = useState<FulfillmentType>('restaurant_delivery');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash_on_delivery');
  const [paymentNotice, setPaymentNotice] = useState('');
  const [selectedAddressId, setSelectedAddressId] = useState('');
  const [checkoutName, setCheckoutName] = useState('');
  const [checkoutPhone, setCheckoutPhone] = useState('');
  const [orderNotes, setOrderNotes] = useState('');
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{
    code: string;
    title: string;
    discountAmount: number;
  } | null>(null);
  const [checkoutError, setCheckoutError] = useState('');
  const [unavailableCartItemIds, setUnavailableCartItemIds] = useState<string[]>([]);
  const [placingOrder, setPlacingOrder] = useState(false);
  const [toast, setToast] = useState('');

  // Address form
  const [showCheckoutAddressForm, setShowCheckoutAddressForm] = useState(false);
  const [newAddress, setNewAddress] = useState({
    label: 'المنزل',
    city: 'أسوان',
    area: '',
    street: '',
    building: '',
    apartment: '',
    notes: '',
  });
  const [reviewForm, setReviewForm] = useState({ rating: 5, comment: '' });
  const [customerComplaints, setCustomerComplaints] = useState<Complaint[]>([]);
  const [profileForm, setProfileForm] = useState({
    name: '',
    phone: '',
    preferredLanguage: 'ar' as 'ar' | 'en',
    notifyOrders: true,
    notifyPromos: true,
    notifySystem: true,
  });
  const [passwordForm, setPasswordForm] = useState({ currentPassword: '', newPassword: '' });
  const [editingAddressId, setEditingAddressId] = useState<string | null>(null);
  const [deletionReason, setDeletionReason] = useState('');
  const [usedCouponsHistory, setUsedCouponsHistory] = useState<
    Array<{
      orderId: string;
      orderNumber: string;
      restaurantName: string;
      couponCode: string;
      discountAmount: number;
      orderTotal: number;
      createdAt: string;
    }>
  >([]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3400);
  }, []);

  const fetchHome = useCallback(async () => {
    try {
      const data = await apiRequest<HomePayload>('customer', '/api/public/home');
      setHomeData(data);
    } catch {
      showToast('تعذر تحميل قائمة المطاعم. حاول مرة أخرى.');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  const fetchAccountData = useCallback(async () => {
    try {
      const [ordRes, ntfRes, cpnRes, cmpRes] = await Promise.all([
        apiRequest<{ orders: Order[] }>('customer', '/api/customer/orders'),
        apiRequest<{ notifications: NotificationItem[] }>('customer', '/api/customer/notifications'),
        apiRequest<{ used: typeof usedCouponsHistory }>('customer', '/api/customer/coupons'),
        apiRequest<{ complaints: Complaint[] }>('customer', '/api/customer/complaints'),
      ]);
      setOrders(ordRes.orders);
      setNotifications(ntfRes.notifications);
      setUsedCouponsHistory(cpnRes.used || []);
      setCustomerComplaints(cmpRes.complaints || []);
    } catch {
      // Ignore if unauthenticated
    }
  }, []);

  useEffect(() => {
    if (user) {
      setProfileForm({
        name: user.name,
        phone: user.phone,
        preferredLanguage: user.preferredLanguage || 'ar',
        notifyOrders: user.notificationPrefs?.orders ?? true,
        notifyPromos: user.notificationPrefs?.promos ?? true,
        notifySystem: user.notificationPrefs?.system ?? true,
      });
    }
  }, [user]);

  useEffect(() => {
    fetchHome();
  }, [fetchHome]);

  useEffect(() => {
    if (!isDemoClient() || user) return;
    let cancelled = false;
    apiRequest<{ token: string; user: SafeUser }>('customer', '/api/demo/auto-login', {
      method: 'POST',
      body: JSON.stringify({ role: 'customer' }),
    })
      .then((res) => {
        if (cancelled) return;
        setPortalToken('customer', res.token);
        setUser(res.user);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (user) {
      fetchAccountData();
      if (!selectedAddressId && user.addresses[0]) {
        setSelectedAddressId(user.addresses[0].id);
      }
      setCheckoutName((prev) => prev || user.name || '');
      setCheckoutPhone((prev) => prev || user.phone || '');
    } else {
      setCheckoutName('');
      setCheckoutPhone('');
    }
  }, [user, fetchAccountData, selectedAddressId]);

  // Real-time WebSocket sync
  useEffect(() => {
    return connectRealtimeSocket(
      { channel: 'customer', userId: user?.id },
      (event, payload) => {
        if (event === 'order:updated' || event === 'order:created') {
          const updated = payload as Order;
          if (!user || updated.customerId !== user.id) return;
          setOrders((prev) => {
            const exists = prev.some((o) => o.id === updated.id);
            if (exists) return prev.map((o) => (o.id === updated.id ? updated : o));
            return [updated, ...prev];
          });
          showToast(`تحديث للطلب ${updated.orderNumber}`);
        } else if (event === 'complaint:updated') {
          if (user) {
            fetchAccountData();
            showToast('يوجد تحديث جديد على إحدى شكاويك.');
          }
        } else if (event === 'menu:updated') {
          const ev = payload as {
            action: 'created' | 'updated' | 'deleted' | 'categories_updated';
            restaurantId: string;
            itemId?: string;
            item?: MenuItem;
          };
          if (ev.action === 'created' && ev.item) {
            const newItem = ev.item;
            if (activeRestaurant?.id === ev.restaurantId && newItem.isActive !== false) {
              setActiveMenu((prev) => (prev.some((m) => m.id === newItem.id) ? prev : [newItem, ...prev]));
            }
          } else if (ev.action === 'updated' && ev.item) {
            const updatedItem = ev.item;
            const becameUnavailable =
              updatedItem.isActive === false || updatedItem.isSoldOut === true || !updatedItem.isAvailable;
            if (activeRestaurant?.id === ev.restaurantId) {
              setActiveMenu((prev) => {
                if (updatedItem.isActive === false) {
                  return prev.filter((m) => m.id !== updatedItem.id);
                }
                const exists = prev.some((m) => m.id === updatedItem.id);
                return exists
                  ? prev.map((m) => (m.id === updatedItem.id ? updatedItem : m))
                  : [updatedItem, ...prev];
              });
              setDishModalItem((prev) => (prev?.id === updatedItem.id ? updatedItem : prev));
            }
            // Immediately reconcile any matching line in the customer's cart
            setCart((prev) => {
              let touched = false;
              const next = prev.map((line) => {
                if (line.menuItem.id !== updatedItem.id) return line;
                touched = true;
                const nextLineTotal = line.hasIndependentSizes
                  ? line.selectedOptions.reduce((sum, o) => {
                      const q = o.quantity ?? 1;
                      if (o.kind === 'size') {
                        return sum + Math.max(0, updatedItem.basePrice + o.priceDelta) * q;
                      }
                      return sum + o.priceDelta * q;
                    }, 0)
                  : Math.max(0, updatedItem.basePrice) * line.quantity +
                    line.selectedOptions.reduce((sum, o) => sum + o.priceDelta * (o.quantity ?? 1), 0);
                return {
                  ...line,
                  menuItem: updatedItem,
                  lineTotal: Math.round(nextLineTotal * 100) / 100,
                  unitPrice: line.quantity > 0 ? Math.round((nextLineTotal / line.quantity) * 100) / 100 : updatedItem.basePrice,
                };
              });
              if (touched) {
                setUnavailableCartItemIds((ids) =>
                  becameUnavailable
                    ? Array.from(new Set([...ids, updatedItem.id]))
                    : ids.filter((id) => id !== updatedItem.id)
                );
                if (becameUnavailable) {
                  showToast(`تنبيه: الصنف «${updatedItem.name}» نفد ولم يعد متوفرًا للطلب.`);
                } else {
                  showToast(`أصبح الصنف «${updatedItem.name}» متاحًا للطلب الآن.`);
                }
              }
              return next;
            });
          } else if (ev.action === 'deleted' && ev.itemId) {
            const deletedId = ev.itemId;
            if (activeRestaurant?.id === ev.restaurantId) {
              setActiveMenu((prev) => prev.filter((m) => m.id !== deletedId));
              setDishModalItem((prev) => (prev?.id === deletedId ? null : prev));
            }
            setCart((prev) => {
              if (prev.some((line) => line.menuItem.id === deletedId)) {
                setUnavailableCartItemIds((ids) => Array.from(new Set([...ids, deletedId])));
                showToast('تم حذف أحد الأصناف من قائمة المطعم — يرجى تحديث سلتك.');
              }
              return prev;
            });
          }
          fetchHome();
        } else if (event === 'catalog:updated' || event === 'payment:updated') {
          fetchHome();
          const restToSync = activeRestaurant?.id || cart[0]?.restaurantId;
          if (restToSync) {
            apiRequest<{ restaurant: Restaurant; menuItems: MenuItem[]; reviews: Review[]; offers?: Offer[] }>(
              'customer',
              `/api/public/restaurants/${restToSync}`
            )
              .then((res) => {
                if (activeRestaurant?.id === restToSync) {
                  setActiveRestaurant(res.restaurant);
                  setActiveMenu(res.menuItems);
                  setActiveReviews(res.reviews);
                  setActiveOffers(res.offers || []);
                }
                if (cart.some((l) => l.restaurantId === restToSync)) {
                  const byId = new Map(res.menuItems.map((m) => [m.id, m]));
                  const badIds: string[] = [];
                  setCart((prev) =>
                    prev.map((line) => {
                      if (line.restaurantId !== restToSync) return line;
                      const fresh = byId.get(line.menuItem.id);
                      if (!fresh) {
                        badIds.push(line.menuItem.id);
                        return { ...line, menuItem: { ...line.menuItem, isAvailable: false, isSoldOut: true, isActive: false } };
                      }
                      if (!fresh.isAvailable || fresh.isSoldOut || fresh.isActive === false) {
                        badIds.push(fresh.id);
                      }
                      const nextLineTotal = line.hasIndependentSizes
                        ? line.selectedOptions.reduce((sum, o) => {
                            const q = o.quantity ?? 1;
                            if (o.kind === 'size') {
                              return sum + Math.max(0, fresh.basePrice + o.priceDelta) * q;
                            }
                            return sum + o.priceDelta * q;
                          }, 0)
                        : Math.max(0, fresh.basePrice) * line.quantity +
                          line.selectedOptions.reduce((sum, o) => sum + o.priceDelta * (o.quantity ?? 1), 0);
                      return {
                        ...line,
                        menuItem: fresh,
                        lineTotal: Math.round(nextLineTotal * 100) / 100,
                        unitPrice: line.quantity > 0 ? Math.round((nextLineTotal / line.quantity) * 100) / 100 : fresh.basePrice,
                      };
                    })
                  );
                  setUnavailableCartItemIds(badIds);
                }
              })
              .catch(() => {});
          }
        } else if (event === 'notification:created') {
          const ntf = payload as NotificationItem;
          if (ntf.audience === 'all' || (ntf.audience === 'customer' && (!ntf.targetUserId || ntf.targetUserId === user?.id))) {
            setNotifications((prev) => (prev.some((n) => n.id === ntf.id) ? prev : [ntf, ...prev]));
          }
        }
      }
    );
  }, [user, activeRestaurant, cart, fetchHome, showToast]);

  const openRestaurant = async (restId: string) => {
    try {
      const res = await apiRequest<{ restaurant: Restaurant; menuItems: MenuItem[]; reviews: Review[]; offers?: Offer[] }>(
        'customer',
        `/api/public/restaurants/${restId}`
      );
      setActiveRestaurant(res.restaurant);
      setActiveMenu(res.menuItems);
      setActiveReviews(res.reviews);
      setActiveOffers(res.offers || []);
      setSelectedBranchId(res.restaurant.branches[0]?.id || '');
      setView('restaurant');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      showToast('المطعم غير متاح حاليًا.');
    }
  };

  const filteredRestaurants = useMemo(() => {
    if (!homeData) return [];
    let list = [...homeData.restaurants];
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      list = list.filter(
        (r) =>
          r.name.toLowerCase().includes(q) ||
          (r.city || '').toLowerCase().includes(q) ||
          (r.governorate || '').toLowerCase().includes(q) ||
          (r.district || '').toLowerCase().includes(q) ||
          (r.categoryNamesAr || []).some((c) => c.toLowerCase().includes(q)) ||
          (r.category || '').toLowerCase().includes(q)
      );
    }
    if (governorateFilter !== 'الكل') {
      list = list.filter(
        (r) =>
          r.governorateId === governorateFilter ||
          r.governorate === governorateFilter ||
          r.city === governorateFilter
      );
    }
    if (category !== 'الكل') {
      list = list.filter(
        (r) =>
          r.category === category ||
          r.categoryId === category ||
          Boolean(r.categoryIds?.includes(category)) ||
          Boolean(r.categoryNamesAr?.includes(category))
      );
    }
    if (openFilter === 'open') {
      list = list.filter((r) => getRestOpenInfo(r).isOpen);
    } else if (openFilter === 'closed') {
      list = list.filter((r) => !getRestOpenInfo(r).isOpen);
    }
    if (priceTier !== 'الكل') list = list.filter((r) => r.priceTier === priceTier);
    if (sort === 'delivery') list.sort((a, b) => a.deliveryFee - b.deliveryFee);
    else if (sort === 'time') list.sort((a, b) => a.prepMinutes - b.prepMinutes);
    else if (sort === 'newest') list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    else list.sort((a, b) => b.rating - a.rating);
    return list;
  }, [homeData, searchQuery, governorateFilter, openFilter, category, priceTier, sort]);

  const cartRestaurant = useMemo(() => {
    if (!cart.length || !homeData) return null;
    return homeData.restaurants.find((r) => r.id === cart[0].restaurantId) || activeRestaurant;
  }, [cart, homeData, activeRestaurant]);

  const cartBranch = useMemo(() => {
    if (!cartRestaurant) return null;
    return (
      cartRestaurant.branches.find((b) => b.id === selectedBranchId) || cartRestaurant.branches[0]
    );
  }, [cartRestaurant, selectedBranchId]);

  const cartSubtotal = useMemo(
    () =>
      Math.round(
        cart.reduce((sum, line) => sum + (Number.isFinite(line.lineTotal) ? line.lineTotal : line.unitPrice * line.quantity), 0) * 100
      ) / 100,
    [cart]
  );
  const deliveryFee =
    cart.length > 0 && fulfillmentType === 'restaurant_delivery'
      ? cartBranch?.deliveryFee ?? cartRestaurant?.deliveryFee ?? 0
      : 0;
  const discountAmount = appliedCoupon?.discountAmount ?? 0;
  const cartTotal = Math.max(0, Math.round((cartSubtotal - discountAmount + deliveryFee) * 100) / 100);

  // Re-validate applied coupon whenever cart subtotal changes
  useEffect(() => {
    if (!appliedCoupon || cart.length === 0) {
      if (appliedCoupon && cart.length === 0) setAppliedCoupon(null);
      return;
    }
    const timer = window.setTimeout(() => {
      apiRequest<{ coupon: { code: string; title: string; discountAmount: number } }>(
        'customer',
        '/api/public/coupons/validate',
        {
          method: 'POST',
          body: JSON.stringify({
            code: appliedCoupon.code,
            subtotal: cartSubtotal,
            restaurantId: cart[0]?.restaurantId,
          }),
        }
      )
        .then((res) => {
          setAppliedCoupon(res.coupon);
        })
        .catch((err) => {
          setAppliedCoupon(null);
          setCheckoutError(err instanceof Error ? err.message : 'لم يعد الكوبون صالحًا للسلة الحالية.');
        });
    }, 250);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cartSubtotal]);

  const handleAddToCart = (draft: CartDraft) => {
    if (cart.length > 0 && cart[0].restaurantId !== draft.restaurantId) {
      setCart([draft]);
      setAppliedCoupon(null);
      showToast('تم تحديث السلة بأصناف المطعم الجديد.');
    } else {
      setCart((prev) => [...prev, draft]);
      showToast(`تمت إضافة "${draft.menuItem.name}" إلى السلة.`);
    }
    setDishModalItem(null);
  };

  const handleApplyCoupon = async (explicitCode?: string) => {
    setCheckoutError('');
    const code = (explicitCode ?? couponInput).trim();
    if (!code) return;
    if (explicitCode) setCouponInput(explicitCode);
    try {
      const cartRestId = cart[0]?.restaurantId;
      const res = await apiRequest<{
        coupon: { code: string; title: string; discountAmount: number };
      }>('customer', '/api/public/coupons/validate', {
        method: 'POST',
        body: JSON.stringify({ code, subtotal: cartSubtotal, restaurantId: cartRestId }),
      });
      setAppliedCoupon(res.coupon);
      showToast(`تم تطبيق كوبون الخصم ${res.coupon.code}.`);
    } catch (err) {
      setAppliedCoupon(null);
      setCheckoutError(err instanceof Error ? err.message : 'تعذر تطبيق الكوبون.');
    }
  };

  const handleSelectPayment = (method: PaymentMethod, available: boolean, msg?: string) => {
    setCheckoutError('');
    if (method === 'electronic_coming_soon' && !available) {
      setPaymentMethod('electronic_coming_soon');
      setPaymentNotice(msg || 'الدفع الإلكتروني سيكون متاحًا قريبًا.');
      return;
    }
    setPaymentNotice('');
    setPaymentMethod(method);
    if (method === 'pay_at_pickup') {
      setFulfillmentType('pickup');
    }
  };

  const handlePlaceOrder = async () => {
    setCheckoutError('');
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    if (paymentMethod === 'electronic_coming_soon') {
      const methodInfo = homeData?.paymentMethods.find((m) => m.id === 'electronic_coming_soon');
      if (!methodInfo?.available) {
        setCheckoutError(methodInfo?.unavailableMessage || 'الدفع الإلكتروني سيكون متاحًا قريبًا.');
        return;
      }
    }
    if (!cartRestaurant || !cartBranch || cart.length === 0) return;
    const restStatus = getRestOpenInfo(cartRestaurant);
    if (!restStatus.canPlaceOrder) {
      setCheckoutError(
        `${restStatus.labelAr} ولا يستقبل طلبات جديدة حاليًا.${restStatus.nextOpeningLabel ? ` يفتح ${restStatus.nextOpeningLabel}.` : ''}`
      );
      return;
    }
    const blockedLines = cart.filter(
      (line) =>
        unavailableCartItemIds.includes(line.menuItem.id) ||
        !line.menuItem.isAvailable ||
        line.menuItem.isSoldOut === true ||
        line.menuItem.isActive === false
    );
    if (blockedLines.length > 0) {
      setCheckoutError(
        `بعض الأصناف في سلتك لم تعد متوفرة (نفد / غير متوفر): ${blockedLines.map((b) => b.menuItem.name).join('، ')}. يرجى حذفها للمتابعة.`
      );
      return;
    }

    const trimmedName = checkoutName.trim();
    const trimmedPhone = checkoutPhone.trim();
    if (trimmedName.length < 2) {
      setCheckoutError('يرجى إدخال اسم المستلم الكامل لإتمام الطلب.');
      return;
    }
    if (trimmedPhone.length < 8) {
      setCheckoutError('يرجى إدخال رقم هاتف صحيح للتواصل بخصوص الطلب.');
      return;
    }
    if (fulfillmentType === 'restaurant_delivery' && !selectedAddressId) {
      setShowCheckoutAddressForm(true);
      setCheckoutError('يرجى إدخال وحفظ عنوان التوصيل الكامل قبل تأكيد الطلب.');
      return;
    }

    setPlacingOrder(true);
    try {
      const res = await apiRequest<{ order: Order }>('customer', '/api/orders', {
        method: 'POST',
        body: JSON.stringify({
          restaurantId: cartRestaurant.id,
          branchId: cartBranch.id,
          fulfillmentType,
          customerName: trimmedName,
          customerPhone: trimmedPhone,
          addressId: fulfillmentType === 'restaurant_delivery' ? selectedAddressId : undefined,
          orderNotes: orderNotes.trim() || undefined,
          paymentMethod,
          couponCode: appliedCoupon?.code,
          items: cart.map((line) => ({
            menuItemId: line.menuItem.id,
            quantity: line.quantity,
            selectedOptionIds: line.selectedOptionIds,
            selectedOptions: line.selectedOptionSelections,
            notes: line.notes || undefined,
          })),
        }),
      });
      setOrders((prev) => {
        const exists = prev.some((o) => o.id === res.order.id);
        return exists
          ? prev.map((o) => (o.id === res.order.id ? res.order : o))
          : [res.order, ...prev];
      });
      setCart([]);
      setUnavailableCartItemIds([]);
      setAppliedCoupon(null);
      setCouponInput('');
      setOrderNotes('');
      setCartOpen(false);
      setView('orders');
      showToast(
        res.order.status === 'waiting_for_opening'
          ? `تم تسجيل طلبك ${res.order.orderNumber} في قائمة انتظار فتح المطعم.`
          : `تم إرسال طلبك رقم ${res.order.orderNumber} بنجاح.`
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'تعذر إرسال الطلب.';
      setCheckoutError(msg);
      // Re-sync restaurant menu immediately if server rejected due to sold-out/updated item
      if (cartRestaurant) {
        apiRequest<{ menuItems: MenuItem[] }>('customer', `/api/public/restaurants/${cartRestaurant.id}`)
          .then((freshRes) => {
            const byId = new Map(freshRes.menuItems.map((m) => [m.id, m]));
            const badIds: string[] = [];
            setCart((prev) =>
              prev.map((line) => {
                const fresh = byId.get(line.menuItem.id);
                if (!fresh || !fresh.isAvailable || fresh.isSoldOut || fresh.isActive === false) {
                  badIds.push(line.menuItem.id);
                  return {
                    ...line,
                    menuItem: fresh || { ...line.menuItem, isAvailable: false, isSoldOut: true, isActive: false },
                  };
                }
                return { ...line, menuItem: fresh };
              })
            );
            setUnavailableCartItemIds(badIds);
          })
          .catch(() => {});
      }
    } finally {
      setPlacingOrder(false);
    }
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    try {
      const endpoint = authMode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const body =
        authMode === 'register'
          ? authForm
          : { email: authForm.email, password: authForm.password, portal: 'customer' };
      const res = await apiRequest<{ token: string; user: SafeUser }>('customer', endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setPortalToken('customer', res.token);
      setUser(res.user);
      setAuthModalOpen(false);
      setAuthForm({ name: '', email: '', phone: '', password: '' });
      showToast(`أهلاً بك ${res.user.name}`);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'تعذر تسجيل الدخول.');
    }
  };

  const handleLogout = async () => {
    await apiRequest('customer', '/api/auth/logout', { method: 'POST' }).catch(() => {});
    setPortalToken('customer', null);
    setUser(null);
    setOrders([]);
    setNotifications([]);
    setView('home');
  };

  const handleToggleFavorite = async (restId: string) => {
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    try {
      const res = await apiRequest<{ favoriteRestaurantIds: string[] }>(
        'customer',
        `/api/customer/favorites/${restId}`,
        { method: 'POST' }
      );
      setUser({ ...user, favoriteRestaurantIds: res.favoriteRestaurantIds });
    } catch {
      showToast('تعذر تحديث المفضلة.');
    }
  };

  const handleCancelOrder = async (orderId: string) => {
    try {
      const res = await apiRequest<{ order: Order }>('customer', `/api/orders/${orderId}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'إلغاء بناءً على طلب العميل' }),
      });
      setOrders((prev) => prev.map((o) => (o.id === orderId ? res.order : o)));
      showToast('تم إلغاء الطلب.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر إلغاء الطلب.');
    }
  };

  const handleConfirmOrderReceipt = async (
    orderId: string,
    status: 'confirmed' | 'not_received',
    note?: string
  ) => {
    try {
      const res = await apiRequest<{ order: Order }>('customer', `/api/orders/${orderId}/confirm-receipt`, {
        method: 'POST',
        body: JSON.stringify({ status, ...(note ? { note } : {}) }),
      });
      setOrders((prev) => prev.map((o) => (o.id === orderId ? res.order : o)));
      showToast(
        status === 'confirmed'
          ? 'شكرًا لك! تم تأكيد استلام الطلب.'
          : 'تم تسجيل بلاغ عدم الاستلام وإخطار الإدارة للمراجعة.'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر حفظ تأكيد الاستلام.');
    }
  };

  const handleReorder = (order: Order) => {
    openRestaurant(order.restaurantId);
    showToast(`تم فتح قائمة ${order.restaurantName} لإعادة الطلب.`);
  };

  const handleAddAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    try {
      if (editingAddressId) {
        const res = await apiRequest<{ addresses: CustomerAddress[] }>(
          'customer',
          `/api/customer/addresses/${editingAddressId}`,
          { method: 'PATCH', body: JSON.stringify(newAddress) }
        );
        setUser({ ...user, addresses: res.addresses });
        setEditingAddressId(null);
        showToast('تم تحديث العنوان بنجاح.');
      } else {
        const res = await apiRequest<{ addresses: CustomerAddress[] }>(
          'customer',
          '/api/customer/addresses',
          { method: 'POST', body: JSON.stringify({ ...newAddress, isDefault: true }) }
        );
        setUser({ ...user, addresses: res.addresses });
        setSelectedAddressId(res.addresses[res.addresses.length - 1]?.id || '');
        showToast('تم حفظ العنوان الجديد.');
      }
      setNewAddress({ label: 'المنزل', city: 'أسوان', area: '', street: '', building: '', apartment: '', notes: '' });
      setShowCheckoutAddressForm(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر حفظ العنوان.');
    }
  };

  const handleDeleteAddress = async (addrId: string) => {
    if (!user) return;
    try {
      const res = await apiRequest<{ addresses: CustomerAddress[] }>(
        'customer',
        `/api/customer/addresses/${addrId}`,
        { method: 'DELETE' }
      );
      setUser({ ...user, addresses: res.addresses });
      if (selectedAddressId === addrId) {
        setSelectedAddressId(res.addresses[0]?.id || '');
      }
      showToast('تم حذف العنوان.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر حذف العنوان.');
    }
  };

  const handleSetDefaultAddress = async (addrId: string) => {
    if (!user) return;
    try {
      const res = await apiRequest<{ addresses: CustomerAddress[] }>(
        'customer',
        `/api/customer/addresses/${addrId}`,
        { method: 'PATCH', body: JSON.stringify({ isDefault: true }) }
      );
      setUser({ ...user, addresses: res.addresses });
      setSelectedAddressId(addrId);
      showToast('تم تعيين العنوان الافتراضي.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تحديث العنوان.');
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    try {
      const res = await apiRequest<{ user: SafeUser }>('customer', '/api/customer/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          name: profileForm.name,
          phone: profileForm.phone,
          preferredLanguage: profileForm.preferredLanguage,
          notificationPrefs: {
            orders: profileForm.notifyOrders,
            promos: profileForm.notifyPromos,
            system: profileForm.notifySystem,
          },
        }),
      });
      setUser(res.user);
      showToast('تم حفظ بيانات وإعدادات الحساب.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر حفظ الإعدادات.');
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('customer', '/api/customer/change-password', {
        method: 'POST',
        body: JSON.stringify(passwordForm),
      });
      setPasswordForm({ currentPassword: '', newPassword: '' });
      showToast('تم تغيير كلمة المرور بنجاح.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تغيير كلمة المرور.');
    }
  };

  const handleDeletionRequest = async () => {
    try {
      const res = await apiRequest<{ user: SafeUser; message: string }>(
        'customer',
        '/api/customer/deletion-request',
        { method: 'POST', body: JSON.stringify({ reason: deletionReason }) }
      );
      setUser(res.user);
      setDeletionReason('');
      showToast(res.message);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر إرسال الطلب.');
    }
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    if (!activeRestaurant) return;
    try {
      const res = await apiRequest<{ review: Review }>('customer', '/api/customer/reviews', {
        method: 'POST',
        body: JSON.stringify({ restaurantId: activeRestaurant.id, ...reviewForm }),
      });
      setActiveReviews((prev) => [res.review, ...prev]);
      setReviewForm({ rating: 5, comment: '' });
      showToast('شكرًا لك! تم نشر تقييمك.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر إرسال التقييم.');
    }
  };

  const cartCount = cart.reduce((s, c) => s + c.quantity, 0);
  const unreadNotifs = notifications.filter((n) => !n.read).length;

  return (
    <div className="min-h-screen bg-[#FAFAF8] text-[#111315] pb-20 lg:pb-10">
      <OfflineIndicator />
      {/* Clean 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 bg-[#FAFAF8]/95 backdrop-blur-md border-b border-[#E4E2DC] no-print">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 sm:gap-8">
          <button
            type="button"
            onClick={() => setView('home')}
            className="whitespace-nowrap shrink-0 cursor-pointer"
          >
            <BrandMark compact />
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#5B5E63]">
            <button
              onClick={() => setView('home')}
              className={`hover:text-[#111315] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${view === 'home' || view === 'restaurant' ? 'text-[#111315] font-bold' : ''}`}
            >
              اكتشف المطاعم
            </button>
            <button
              onClick={() => setView('orders')}
              className={`hover:text-[#111315] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${view === 'orders' ? 'text-[#111315] font-bold' : ''}`}
            >
              طلباتي
            </button>
            <button
              onClick={() => setView('favorites')}
              className={`hover:text-[#111315] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${view === 'favorites' ? 'text-[#111315] font-bold' : ''}`}
            >
              المفضلة
            </button>
            <button
              onClick={() => (user ? setView('account') : setAuthModalOpen(true))}
              className={`hover:text-[#111315] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${view === 'account' ? 'text-[#111315] font-bold' : ''}`}
            >
              {user ? user.name : 'حسابي'}
            </button>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton />
            {user && (
              <button
                type="button"
                onClick={() => setNotifOpen((o) => !o)}
                aria-label="الإشعارات"
                className="relative w-10 h-10 rounded-xl border border-[#E4E2DC] bg-white flex items-center justify-center hover:border-[#111315] transition-colors cursor-pointer"
              >
                <Bell className="w-4 h-4" />
                {unreadNotifs > 0 && (
                  <span className="absolute -top-1 -left-1 min-w-5 h-5 px-1 rounded-full bg-[#B85A14] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                    {unreadNotifs}
                  </span>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className="h-10 px-4 rounded-xl bg-[#111315] hover:bg-[#B85A14] text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ShoppingBag className="w-4 h-4" />
              <span>السلة</span>
              <span className="tabular-nums opacity-90">({cartCount})</span>
            </button>
          </div>
        </div>
      </header>

      {/* Notifications Popover */}
      {notifOpen && (
        <div className="fixed top-[72px] left-4 sm:left-8 z-40 w-[340px] max-w-[92vw] bg-white rounded-2xl border border-[#E4E2DC] shadow-2xl p-4 animate-slide-up">
          <div className="flex items-center justify-between mb-3">
            <h4 className="font-display font-bold text-sm">الإشعارات</h4>
            <button onClick={() => setNotifOpen(false)} className="text-[#5B5E63] hover:text-[#111315] cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
          {notifications.length === 0 ? (
            <p className="text-xs text-[#5B5E63] py-6 text-center">لا توجد إشعارات جديدة.</p>
          ) : (
            <div className="max-h-72 overflow-y-auto divide-y divide-[#F0EFEA]">
              {notifications.map((n) => (
                <div key={n.id} className="py-2.5">
                  <div className="text-sm font-semibold text-[#111315]">{n.title}</div>
                  <div className="text-xs text-[#5B5E63] mt-0.5">{n.body}</div>
                  <div className="text-[11px] text-[#8C8F94] mt-1">{formatDateTime(n.createdAt)}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-6 sm:pt-8">
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 py-8">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-72 rounded-3xl bg-[#ECEAE4] animate-pulse" />
            ))}
          </div>
        ) : view === 'home' && homeData ? (
          <div className="space-y-12">
            {/* Hero Campaign + Search & Location Bar */}
            <section className="relative rounded-3xl overflow-hidden bg-[#111315] min-h-[340px] sm:min-h-[390px] flex items-end shadow-[0_24px_55px_-26px_rgba(17,19,21,0.3)]">
              <ImageWithFallback
                src={homeData.banners[0]?.imageUrl}
                alt={homeData.banners[0]?.title || 'مطاعم مصر'}
                className="absolute inset-0 w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/45 to-black/15" />

              <div className="relative z-10 w-full p-6 sm:p-10 space-y-6">
                <div className="max-w-2xl text-white">
                  <p className="text-xs sm:text-sm text-white/80 mb-2">
                    توصيل مباشر من المطعم أو استلام من الفرع · كود خصم MASR15
                  </p>
                  <h1 className="font-display font-extrabold text-[clamp(1.85rem,3.6vw,3rem)] leading-[1.2]">
                    {homeData.banners[0]?.title || 'أشهى أكلات مصر توصلك لحد باب بيتك'}
                  </h1>
                  <p className="text-sm sm:text-base text-white/85 mt-2 leading-relaxed">
                    {homeData.banners[0]?.subtitle}
                  </p>
                </div>
              </div>
            </section>

            {/* Featured Promotions Strip (only active & non-expired offers) */}
            {(homeData.featuredOffers || []).length > 0 && (
              <section className="space-y-3">
                <h2 className="font-display font-extrabold text-xl text-[#111315]">عروض مميزة الآن</h2>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {(homeData.featuredOffers || []).map((offer) => {
                    const targetRestId = offer.scope === 'specific' ? offer.restaurantIds[0] : homeData.restaurants[0]?.id;
                    return (
                      <button
                        key={offer.id}
                        type="button"
                        onClick={() => targetRestId && openRestaurant(targetRestId)}
                        className="text-right bg-[#111315] text-white rounded-2xl p-5 flex items-center justify-between gap-4 hover:bg-[#B85A14] transition-colors cursor-pointer"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="text-xs font-bold text-[#F59E0B]">
                            {offer.discountType === 'percentage' ? `خصم ${offer.discountValue}٪` : `خصم ${formatEgp(offer.discountValue)}`}
                          </div>
                          <div className="font-display font-bold text-base truncate">{offer.title}</div>
                          {offer.description && <div className="text-xs text-white/75 line-clamp-1">{offer.description}</div>}
                          <div className="text-[11px] text-white/60">سارٍ حتى {offer.expiresAt}</div>
                        </div>
                        {offer.imageUrl && (
                          <ImageWithFallback src={offer.imageUrl} alt={offer.title} className="w-16 h-16 rounded-xl object-cover shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Compact Discovery Controls: Search + Governorate + Category */}
            <section className="space-y-4">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="relative flex-1 max-w-md">
                  <Search className="w-4 h-4 text-[#8C8F94] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="ابحث باسم المطعم أو المنطقة أو التصنيف..."
                    className="w-full h-10 pr-10 pl-3 rounded-xl border border-[#E4E2DC] bg-white text-sm text-[#111315] focus:outline-none focus:border-[#B85A14]"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="المحافظة"
                    value={governorateFilter}
                    onChange={(e) => setGovernorateFilter(e.target.value)}
                    className="h-10 rounded-xl border border-[#E4E2DC] bg-white px-3 text-sm text-[#111315] cursor-pointer"
                  >
                    <option value="الكل">كل المحافظات</option>
                    {(homeData.governorates || []).map((gov) => (
                      <option key={gov.id} value={gov.id}>
                        {gov.nameAr}
                      </option>
                    ))}
                  </select>
                  <div className="inline-flex items-center rounded-xl border border-[#E4E2DC] bg-white p-0.5 h-10">
                    {(
                      [
                        { id: 'all', label: 'الكل' },
                        { id: 'open', label: 'مفتوح الآن' },
                        { id: 'closed', label: 'مغلق الآن' },
                      ] as const
                    ).map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => setOpenFilter(st.id)}
                        className={`px-3 h-full rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                          openFilter === st.id
                            ? st.id === 'open'
                              ? 'bg-[#0F766E] text-white'
                              : st.id === 'closed'
                                ? 'bg-[#B91C1C] text-white'
                                : 'bg-[#111315] text-white'
                            : 'text-[#5B5E63] hover:text-[#111315]'
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>
                  <select
                    aria-label="ترتيب المطاعم"
                    value={sort}
                    onChange={(e) => setSort(e.target.value)}
                    className="h-10 rounded-xl border border-[#E4E2DC] bg-white px-3 text-sm text-[#111315] cursor-pointer"
                  >
                    <option value="rating">الأعلى تقييمًا</option>
                    <option value="time">الأسرع تجهيزًا</option>
                    <option value="delivery">الأقل توصيلاً</option>
                    <option value="newest">المطاعم الجديدة</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                <button
                  type="button"
                  onClick={() => setCategory('الكل')}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    category === 'الكل'
                      ? 'bg-[#111315] text-white'
                      : 'bg-white border border-[#E4E2DC] text-[#5B5E63] hover:text-[#111315]'
                  }`}
                >
                  الكل ({homeData.restaurants.length})
                </button>
                {homeData.restaurantCategories && homeData.restaurantCategories.length > 0
                  ? homeData.restaurantCategories.map((cat) => {
                      const active = category === cat.id || category === cat.nameAr;
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => setCategory(cat.id)}
                          className={`pl-3 pr-2 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
                            active
                              ? 'bg-[#111315] text-white'
                              : 'bg-white border border-[#E4E2DC] text-[#5B5E63] hover:text-[#111315]'
                          }`}
                        >
                          {cat.imageUrl ? (
                            <img
                              src={cat.imageUrl}
                              alt={cat.nameAr}
                              className="w-5 h-5 rounded-md object-cover shrink-0"
                            />
                          ) : (
                            <Store className="w-3.5 h-3.5 shrink-0 opacity-70" />
                          )}
                          <span>{cat.nameAr}</span>
                        </button>
                      );
                    })
                  : homeData.categories.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setCategory(cat)}
                        className={`px-3.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                          category === cat
                            ? 'bg-[#111315] text-white'
                            : 'bg-white border border-[#E4E2DC] text-[#5B5E63] hover:text-[#111315]'
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
              </div>

              {/* Compact Square Restaurants Grid — all active restaurants immediately visible */}
              {filteredRestaurants.length === 0 ? (
                <div className="bg-white rounded-2xl border border-[#E4E2DC] p-10 text-center">
                  <Store className="w-9 h-9 text-[#8C8F94] mx-auto mb-2.5" />
                  <h3 className="font-display font-bold text-base text-[#111315]">
                    لا توجد مطاعم مطابقة لبحثك حاليًا
                  </h3>
                  <p className="text-xs text-[#5B5E63] mt-1">جرّب تغيير المحافظة أو التصنيف أو مسح البحث.</p>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3.5 sm:gap-4">
                  {filteredRestaurants.map((rest) => {
                    const isFav = user?.favoriteRestaurantIds.includes(rest.id);
                    const statusInfo = getRestOpenInfo(rest);
                    const cardImage = rest.logoUrl || rest.coverUrl;
                    return (
                      <article
                        key={rest.id}
                        className="group bg-white rounded-2xl overflow-hidden border border-[#E4E2DC] hover:border-[#B85A14] hover:shadow-md transition-all duration-200 flex flex-col cursor-pointer"
                        onClick={() => openRestaurant(rest.id)}
                      >
                        <div className="relative aspect-square bg-[#F4F3EE] overflow-hidden">
                          <ImageWithFallback
                            src={cardImage}
                            alt={rest.name}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          />
                          <button
                            type="button"
                            aria-label={isFav ? 'إزالة من المفضلة' : 'إضافة إلى المفضلة'}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleToggleFavorite(rest.id);
                            }}
                            className="absolute top-2 left-2 w-7 h-7 rounded-full bg-white/95 flex items-center justify-center shadow-xs hover:bg-white cursor-pointer"
                          >
                            <Heart
                              className={`w-3.5 h-3.5 ${
                                isFav ? 'fill-[#B91C1C] text-[#B91C1C]' : 'text-[#111315]'
                              }`}
                            />
                          </button>
                          <span
                            className={`absolute top-2 right-2 px-2 py-0.5 rounded-md text-[10px] font-bold shadow-xs ${
                              statusInfo.isOpen
                                ? 'bg-[#0F766E] text-white'
                                : statusInfo.orderMode === 'waiting_for_opening'
                                  ? 'bg-[#B45309] text-white'
                                  : 'bg-[#B91C1C] text-white'
                            }`}
                          >
                            {statusInfo.isOpen ? 'مفتوح' : 'مغلق'}
                          </span>
                        </div>

                        <div className="p-2.5 text-center space-y-0.5 flex-1 flex flex-col justify-center">
                          <h3 className="font-display font-bold text-sm text-[#111315] group-hover:text-[#B85A14] transition-colors line-clamp-1">
                            {rest.name}
                          </h3>
                          {(rest.governorate || rest.city) && (
                            <div className="text-[11px] text-[#5B5E63] line-clamp-1">
                              {rest.governorate || rest.city}
                            </div>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Featured Dishes Strip */}
            <section className="space-y-5">
              <div className="flex items-end justify-between">
                <div>
                  <h2 className="font-display font-extrabold text-2xl sm:text-3xl text-[#111315]">
                    أطباق مختارة اليوم
                  </h2>
                  <p className="text-sm text-[#5B5E63] mt-1">
                    الأكثر طلبًا وتقييمًا من مطاعم القاهرة والإسكندرية
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {homeData.featuredItems.slice(0, 6).map((dish) => {
                  const rest = homeData.restaurants.find((r) => r.id === dish.restaurantId);
                  return (
                    <button
                      key={dish.id}
                      type="button"
                      onClick={() => {
                        if (rest) {
                          setActiveRestaurant(rest);
                          setSelectedBranchId(rest.branches[0]?.id || '');
                        }
                        setDishModalItem(dish);
                      }}
                      className="text-right bg-white rounded-2xl border border-[#E4E2DC] p-3.5 flex items-center gap-4 hover:border-[#B85A14]/60 transition-colors cursor-pointer"
                    >
                      <ImageWithFallback
                        src={dish.imageUrl}
                        alt={dish.name}
                        className="w-24 h-24 rounded-xl object-cover shrink-0 bg-[#F1F0EC]"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs text-[#5B5E63] truncate">{rest?.name}</div>
                        <div className="font-display font-bold text-base text-[#111315] line-clamp-1 mt-0.5">
                          {dish.name}
                        </div>
                        <div className="text-sm font-bold text-[#B85A14] tabular-nums mt-2">
                          {formatEgp(dish.basePrice)}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          </div>
        ) : view === 'restaurant' && activeRestaurant ? (
          <div className="space-y-8 animate-fade-in">
            <button
              type="button"
              onClick={() => setView('home')}
              className="inline-flex items-center gap-2 text-sm font-semibold text-[#5B5E63] hover:text-[#111315] cursor-pointer"
            >
              <ArrowRight className="w-4 h-4" />
              <span>العودة إلى قائمة المطاعم</span>
            </button>

            {/* Restaurant Cover Profile */}
            <div className="bg-white rounded-3xl overflow-hidden border border-[#E4E2DC]">
              <div className="relative h-56 sm:h-72 bg-[#111315]">
                <ImageWithFallback
                  src={activeRestaurant.coverUrl}
                  alt={activeRestaurant.name}
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent" />
                <div className="absolute bottom-5 right-6 left-6 text-white flex flex-wrap items-end justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-white/80 mb-1.5">
                      {(() => {
                        const statusInfo = getRestOpenInfo(activeRestaurant);
                        return (
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                              statusInfo.isOpen
                                ? 'bg-[#0F766E] text-white'
                                : 'bg-[#B91C1C] text-white'
                            }`}
                          >
                            {statusInfo.labelAr}
                          </span>
                        );
                      })()}
                      <span>
                        {activeRestaurant.categoryNamesAr && activeRestaurant.categoryNamesAr.length > 0
                          ? activeRestaurant.categoryNamesAr.join(' · ')
                          : activeRestaurant.category}{' '}
                        · {activeRestaurant.openingHours}
                      </span>
                    </div>
                    <h1 className="font-display font-extrabold text-2xl sm:text-4xl">
                      {activeRestaurant.name}
                    </h1>
                  </div>
                  <div className="flex items-center gap-1.5 text-sm font-bold">
                    <Star className="w-4 h-4 fill-[#F59E0B] text-[#F59E0B]" />
                    <span className="tabular-nums">{activeRestaurant.rating}</span>
                    <span className="text-white/75 font-normal tabular-nums">
                      ({activeRestaurant.reviewCount} تقييم)
                    </span>
                  </div>
                </div>
              </div>

              <div className="p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
                <p className="text-sm leading-relaxed text-[#4E5156] max-w-2xl">
                  {activeRestaurant.description}
                </p>
                <div className="flex flex-wrap items-center gap-3 shrink-0">
                  <label className="text-xs text-[#5B5E63] font-medium">الفرع:</label>
                  <select
                    value={selectedBranchId}
                    onChange={(e) => setSelectedBranchId(e.target.value)}
                    className="h-10 rounded-xl border border-[#DBD8D0] bg-[#FAFAF8] px-3 text-sm font-semibold text-[#111315]"
                  >
                    {activeRestaurant.branches.map((br) => (
                      <option key={br.id} value={br.id}>
                        {br.name} ({br.deliveryFee} ج.م توصيل)
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {(() => {
                const statusInfo = getRestOpenInfo(activeRestaurant);
                if (statusInfo.isOpen) return null;
                if (statusInfo.orderMode === 'waiting_for_opening') {
                  return (
                    <div className="px-6 py-3 bg-[#FFFBEB] border-t border-[#FDE68A] text-[#92400E] text-xs font-bold">
                      المطعم مغلق يدويًا حاليًا خلال ساعات العمل. يمكنك إرسال طلبك الآن وسيتم حفظه في «قائمة انتظار الفتح» ليصل للمطعم فور إعادة الفتح للمراجعة والقبول.
                    </div>
                  );
                }
                return (
                  <div className="px-6 py-3 bg-[#FEF2F2] border-t border-[#FECACA] text-[#B91C1C] text-xs font-bold">
                    {statusInfo.labelAr} حاليًا خارج ساعات العمل ولا يستقبل طلبات جديدة.
                    {statusInfo.nextOpeningLabel ? ` موعد الفتح القادم: ${statusInfo.nextOpeningLabel} (بتوقيت القاهرة).` : ''}
                    {' '}يمكنك تصفح القائمة والعودة خلال أوقات العمل.
                  </div>
                );
              })()}

              {/* Restaurant Extended Info & Working Hours */}
              {(activeRestaurant.primaryPhone ||
                activeRestaurant.whatsapp ||
                activeRestaurant.email ||
                activeRestaurant.address ||
                activeRestaurant.additionalInfo ||
                (activeRestaurant.workingHours && activeRestaurant.workingHours.length > 0) ||
                (activeRestaurant.galleryUrls && activeRestaurant.galleryUrls.length > 0)) && (
                <div className="px-6 py-4 bg-[#FAFAF8] border-t border-[#E4E2DC] space-y-4">
                  <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-[#3C3F44]">
                    {activeRestaurant.primaryPhone && (
                      <span className="inline-flex items-center gap-1.5">
                        <Phone className="w-3.5 h-3.5 text-[#B85A14]" />
                        <span dir="ltr">{activeRestaurant.primaryPhone}</span>
                      </span>
                    )}
                    {activeRestaurant.secondaryPhone && (
                      <span className="inline-flex items-center gap-1.5">
                        <Phone className="w-3.5 h-3.5 text-[#5B5E63]" />
                        <span dir="ltr">{activeRestaurant.secondaryPhone}</span>
                      </span>
                    )}
                    {activeRestaurant.whatsapp && (
                      <a
                        href={`https://wa.me/${activeRestaurant.whatsapp.replace(/[^\d]/g, '')}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-[#0F766E] font-semibold hover:underline"
                      >
                        <Phone className="w-3.5 h-3.5" />
                        <span>واتساب: {activeRestaurant.whatsapp}</span>
                      </a>
                    )}
                    {activeRestaurant.email && (
                      <span className="inline-flex items-center gap-1.5">
                        <Mail className="w-3.5 h-3.5 text-[#B85A14]" />
                        <span dir="ltr">{activeRestaurant.email}</span>
                      </span>
                    )}
                    {(activeRestaurant.address || activeRestaurant.city || activeRestaurant.district) && (
                      <span className="inline-flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-[#B85A14]" />
                        <span>
                          {[activeRestaurant.city, activeRestaurant.district, activeRestaurant.address]
                            .filter(Boolean)
                            .join(' — ')}
                        </span>
                      </span>
                    )}
                  </div>
                  {activeRestaurant.additionalInfo && (
                    <p className="text-xs text-[#5B5E63]">{activeRestaurant.additionalInfo}</p>
                  )}
                  {activeRestaurant.workingHours && activeRestaurant.workingHours.length > 0 && (
                    <details className="text-xs">
                      <summary className="cursor-pointer font-bold text-[#111315] inline-flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-[#B85A14]" />
                        <span>عرض مواعيد العمل الأسبوعية (بتوقيت القاهرة)</span>
                      </summary>
                      <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                        {ORDERED_DAYS.map((dayKey) => {
                          const entry = activeRestaurant.workingHours?.find((d) => d.day === dayKey);
                          return (
                            <div key={dayKey} className="rounded-lg bg-white border border-[#E4E2DC] px-3 py-2 flex items-center justify-between gap-2">
                              <span className="font-bold">{DAY_LABELS_AR[dayKey]}</span>
                              <span className={entry?.isDayOff ? 'text-[#B91C1C] font-semibold' : 'text-[#5B5E63] tabular-nums'}>
                                {entry?.isDayOff || !entry?.periods?.length
                                  ? 'إجازة'
                                  : entry.periods.map((p) => `${formatTimeAr(p.open)} - ${formatTimeAr(p.close)}`).join(' | ')}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </details>
                  )}
                  {activeRestaurant.galleryUrls && activeRestaurant.galleryUrls.length > 0 && (
                    <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
                      {activeRestaurant.galleryUrls.slice(0, 10).map((url, idx) => (
                        <img
                          key={`${url}_${idx}`}
                          src={url}
                          alt={`${activeRestaurant.name} ${idx + 1}`}
                          className="w-24 h-16 rounded-xl object-cover border border-[#E4E2DC] shrink-0"
                        />
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Menu Items — Compact */}
            <section className="space-y-3">
              <h2 className="font-display font-extrabold text-xl text-[#111315]">قائمة الطعام</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {activeMenu.map((item) => {
                  const matchingOffer = activeOffers.find(
                    (o) =>
                      (!o.menuItemIds?.length || o.menuItemIds.includes(item.id)) &&
                      (!o.categoryName || o.categoryName === item.category)
                  );
                  const discountedPrice = matchingOffer
                    ? Math.max(
                        0,
                        matchingOffer.discountType === 'percentage'
                          ? Math.round((item.basePrice * (1 - matchingOffer.discountValue / 100)) * 100) / 100
                          : Math.round((item.basePrice - matchingOffer.discountValue) * 100) / 100
                      )
                    : null;
                  const isSoldOut = item.isSoldOut === true || !item.isAvailable || item.isActive === false;
                  return (
                    <div
                      key={item.id}
                      className={`bg-white rounded-xl border p-3 flex gap-3 transition-colors ${
                        isSoldOut
                          ? 'border-[#FCA5A5] bg-[#FEF2F2]/25'
                          : 'border-[#E4E2DC] hover:border-[#B85A14]/50'
                      }`}
                    >
                      {item.imageUrl ? (
                        <div className="relative shrink-0">
                          <ImageWithFallback
                            src={item.imageUrl}
                            alt={item.name}
                            className={`w-20 h-20 rounded-lg object-cover bg-[#F1F0EC] ${
                              isSoldOut ? 'grayscale opacity-65' : ''
                            }`}
                          />
                          {isSoldOut && (
                            <span className="absolute top-1 right-1 px-1.5 py-0.5 rounded bg-[#B91C1C] text-white text-[10px] font-extrabold">
                              نفد
                            </span>
                          )}
                        </div>
                      ) : null}
                      <div className="flex-1 min-w-0 flex flex-col justify-between">
                        <div>
                          <div className="flex items-center justify-between gap-2 text-[11px] text-[#5B5E63]">
                            <span className="truncate">{item.category}</span>
                            {isSoldOut ? (
                              <span className="font-bold text-[#B91C1C]">غير متوفر</span>
                            ) : (
                              matchingOffer && (
                                <span className="font-bold text-[#0F766E]">
                                  {matchingOffer.discountType === 'percentage' ? `-${matchingOffer.discountValue}٪` : `-${formatEgp(matchingOffer.discountValue)}`}
                                </span>
                              )
                            )}
                          </div>
                          <h3 className="font-display font-bold text-sm text-[#111315] truncate mt-0.5">
                            {item.name}
                          </h3>
                          {item.description && (
                            <p className="text-[11px] text-[#5B5E63] line-clamp-1 mt-0.5">
                              {item.description}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center justify-between gap-2 mt-2 pt-1.5 border-t border-[#F2F1EC]">
                          <div className="flex items-baseline gap-1.5 tabular-nums text-sm">
                            {discountedPrice !== null && discountedPrice < item.basePrice ? (
                              <>
                                <span className="font-bold text-[#0F766E]">{formatEgp(discountedPrice)}</span>
                                <span className="text-[11px] text-[#8C8F94] line-through">{formatEgp(item.basePrice)}</span>
                              </>
                            ) : (
                              <span className="font-bold text-[#111315]">{formatEgp(item.basePrice)}</span>
                            )}
                          </div>
                          <button
                            type="button"
                            disabled={isSoldOut}
                            onClick={() => setDishModalItem(item)}
                            className={`px-3 py-1 rounded-lg text-white text-xs font-semibold transition-colors ${
                              isSoldOut
                                ? 'bg-[#B91C1C]/75 cursor-not-allowed'
                                : 'bg-[#111315] hover:bg-[#B85A14] cursor-pointer'
                            }`}
                          >
                            {isSoldOut ? 'غير متوفر' : 'إضافة'}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Reviews Section */}
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-4">
              <div className="lg:col-span-7 bg-white rounded-2xl border border-[#E4E2DC] p-6 space-y-4">
                <h3 className="font-display font-bold text-xl text-[#111315]">آراء العملاء</h3>
                {activeReviews.length === 0 ? (
                  <p className="text-sm text-[#5B5E63]">كن أول من يقيّم هذا المطعم.</p>
                ) : (
                  <div className="divide-y divide-[#F0EFEA]">
                    {activeReviews.map((rv) => (
                      <div key={rv.id} className="py-3.5">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-sm text-[#111315]">{rv.customerName}</span>
                          <span className="text-xs font-semibold text-[#B45309] tabular-nums">
                            {rv.rating} / ٥
                          </span>
                        </div>
                        <p className="text-sm text-[#5B5E63] mt-1">{rv.comment}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <form
                onSubmit={handleSubmitReview}
                className="lg:col-span-5 bg-white rounded-2xl border border-[#E4E2DC] p-6 space-y-4 h-fit"
              >
                <h3 className="font-display font-bold text-lg text-[#111315]">أضف تقييمك</h3>
                <div>
                  <label className="text-xs text-[#5B5E63] block mb-1.5">التقييم</label>
                  <select
                    value={reviewForm.rating}
                    onChange={(e) => setReviewForm({ ...reviewForm, rating: Number(e.target.value) })}
                    className="w-full h-10 rounded-xl border border-[#DBD8D0] px-3 text-sm bg-[#FAFAF8]"
                  >
                    {[5, 4, 3, 2, 1].map((n) => (
                      <option key={n} value={n}>
                        {n} نجوم
                      </option>
                    ))}
                  </select>
                </div>
                <textarea
                  value={reviewForm.comment}
                  onChange={(e) => setReviewForm({ ...reviewForm, comment: e.target.value })}
                  required
                  rows={3}
                  placeholder="شارك تجربتك مع الطعام وجودة التغليف..."
                  className="w-full rounded-xl border border-[#DBD8D0] px-3 py-2.5 text-sm bg-[#FAFAF8]"
                />
                <button
                  type="submit"
                  className="w-full h-11 rounded-xl bg-[#111315] hover:bg-[#B85A14] text-white text-sm font-semibold transition-colors cursor-pointer"
                >
                  نشر التقييم
                </button>
              </form>
            </section>
          </div>
        ) : view === 'orders' ? (
          <div className="space-y-6">
            <div>
              <h1 className="font-display font-extrabold text-3xl text-[#111315]">طلباتي والتتبع اللحظي</h1>
              <p className="text-sm text-[#5B5E63] mt-1">
                يتم تحديث حالة كل طلب تلقائيًا فور تغييرها من مطعمك.
              </p>
            </div>
            {!user ? (
              <div className="bg-white rounded-3xl border border-[#E4E2DC] p-12 text-center space-y-4">
                <p className="text-base font-medium text-[#111315]">سجّل دخولك لمتابعة طلباتك وسجل الفواتير.</p>
                <button
                  onClick={() => setAuthModalOpen(true)}
                  className="px-6 py-3 rounded-xl bg-[#111315] text-white text-sm font-semibold cursor-pointer"
                >
                  تسجيل الدخول أو إنشاء حساب
                </button>
              </div>
            ) : orders.length === 0 ? (
              <div className="bg-white rounded-3xl border border-[#E4E2DC] p-12 text-center space-y-3">
                <p className="font-display font-bold text-lg">لا توجد طلبات حتى الآن</p>
                <button
                  onClick={() => setView('home')}
                  className="px-6 py-2.5 rounded-xl bg-[#B85A14] text-white text-sm font-semibold cursor-pointer"
                >
                  استكشف المطاعم الآن
                </button>
              </div>
            ) : (
              <div className="space-y-5">
                {orders.map((ord) => (
                  <OrderTracker
                    key={ord.id}
                    order={ord}
                    onCancel={handleCancelOrder}
                    onReorder={handleReorder}
                    onConfirmReceipt={handleConfirmOrderReceipt}
                  />
                ))}
              </div>
            )}
          </div>
        ) : view === 'favorites' ? (
          <div className="space-y-6">
            <h1 className="font-display font-extrabold text-3xl text-[#111315]">المطاعم المفضلة</h1>
            {!user ? (
              <div className="bg-white rounded-3xl border border-[#E4E2DC] p-12 text-center space-y-4">
                <p className="text-sm text-[#5B5E63]">سجّل دخولك لحفظ مطاعمك المفضلة والوصول إليها بسرعة.</p>
                <button
                  onClick={() => setAuthModalOpen(true)}
                  className="px-6 py-3 rounded-xl bg-[#111315] text-white text-sm font-semibold cursor-pointer"
                >
                  تسجيل الدخول
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {homeData?.restaurants
                  .filter((r) => user.favoriteRestaurantIds.includes(r.id))
                  .map((rest) => (
                    <button
                      key={rest.id}
                      onClick={() => openRestaurant(rest.id)}
                      className="text-right bg-white rounded-2xl border border-[#E4E2DC] overflow-hidden hover:border-[#B85A14] transition-colors cursor-pointer"
                    >
                      <ImageWithFallback
                        src={rest.coverUrl}
                        alt={rest.name}
                        className="w-full aspect-[4/3] object-cover"
                      />
                      <div className="p-4">
                        <div className="text-xs text-[#5B5E63]">{rest.category}</div>
                        <div className="font-display font-bold text-lg mt-0.5">{rest.name}</div>
                      </div>
                    </button>
                  ))}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-8">
            {!user ? (
              <div className="bg-white rounded-3xl border border-[#E4E2DC] p-12 text-center space-y-4">
                <h2 className="font-display font-bold text-2xl">حساب مطاعم مصر</h2>
                <p className="text-sm text-[#5B5E63]">تابع نقاط الولاء والعناوين المحفوظة وطلبات الدعم الفني.</p>
                <button
                  onClick={() => setAuthModalOpen(true)}
                  className="px-6 py-3 rounded-xl bg-[#111315] text-white text-sm font-semibold cursor-pointer"
                >
                  تسجيل الدخول أو إنشاء حساب
                </button>
              </div>
            ) : (
              <>
                <div className="bg-[#111315] text-white rounded-3xl p-6 sm:p-8 flex flex-wrap items-center justify-between gap-6">
                  <div>
                    <div className="text-xs text-white/70 mb-1">عضوية الولاء · {user.membershipTier}</div>
                    <h1 className="font-display font-extrabold text-3xl">{user.name}</h1>
                    <p className="text-sm text-white/75 mt-1">
                      {user.email} · {user.phone}
                    </p>
                  </div>
                  <div className="flex items-center gap-6">
                    <div className="text-left">
                      <div className="flex items-center gap-1.5 text-xs text-white/70">
                        <Award className="w-4 h-4 text-[#F59E0B]" />
                        <span>نقاط الولاء</span>
                      </div>
                      <div className="font-display font-extrabold text-3xl tabular-nums mt-0.5">
                        {user.loyaltyPoints}
                      </div>
                    </div>
                    <button
                      onClick={handleLogout}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-sm font-semibold cursor-pointer"
                    >
                      <LogOut className="w-4 h-4" />
                      <span>خروج</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  {/* Profile Settings */}
                  <form
                    onSubmit={handleSaveProfile}
                    className="bg-white rounded-2xl border border-[#E4E2DC] p-6 space-y-4 h-fit"
                  >
                    <h3 className="font-display font-bold text-xl">إعدادات الحساب والتفضيلات</h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-[#5B5E63]">الاسم الكامل</label>
                        <input required value={profileForm.name} onChange={(e) => setProfileForm({ ...profileForm, name: e.target.value })} className="w-full rounded-xl border border-[#DBD8D0] px-3 py-2 text-sm" />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-[#5B5E63]">رقم الهاتف</label>
                        <input required value={profileForm.phone} onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })} className="w-full rounded-xl border border-[#DBD8D0] px-3 py-2 text-sm" />
                      </div>
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#5B5E63]">اللغة المفضلة</label>
                      <select value={profileForm.preferredLanguage} onChange={(e) => setProfileForm({ ...profileForm, preferredLanguage: e.target.value as 'ar' | 'en' })} className="w-full h-10 rounded-xl border border-[#DBD8D0] px-3 text-sm bg-[#FAFAF8]">
                        <option value="ar">العربية (RTL)</option>
                        <option value="en">English (حفظ التفضيل)</option>
                      </select>
                    </div>
                    <div className="space-y-2 pt-2 border-t border-[#F0EFEA] text-xs font-semibold text-[#3C3F44]">
                      <div className="text-[#5B5E63]">تفضيلات الإشعارات</div>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input type="checkbox" checked={profileForm.notifyOrders} onChange={(e) => setProfileForm({ ...profileForm, notifyOrders: e.target.checked })} />
                        <span>تحديثات حالة الطلبات</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input type="checkbox" checked={profileForm.notifyPromos} onChange={(e) => setProfileForm({ ...profileForm, notifyPromos: e.target.checked })} />
                        <span>العروض والكوبونات الجديدة</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input type="checkbox" checked={profileForm.notifySystem} onChange={(e) => setProfileForm({ ...profileForm, notifySystem: e.target.checked })} />
                        <span>إشعارات الحساب والدعم الفني</span>
                      </label>
                    </div>
                    <button type="submit" className="w-full h-10 rounded-xl bg-[#111315] text-white text-sm font-semibold hover:bg-[#B85A14] transition-colors cursor-pointer">
                      حفظ التعديلات
                    </button>
                  </form>

                  {/* Password Change + Deletion Request */}
                  <div className="space-y-6">
                    <form
                      onSubmit={handleChangePassword}
                      className="bg-white rounded-2xl border border-[#E4E2DC] p-6 space-y-3"
                    >
                      <h3 className="font-display font-bold text-lg">تغيير كلمة المرور</h3>
                      <input required type="password" placeholder="كلمة المرور الحالية" value={passwordForm.currentPassword} onChange={(e) => setPasswordForm({ ...passwordForm, currentPassword: e.target.value })} className="w-full rounded-xl border border-[#DBD8D0] px-3 py-2 text-sm" />
                      <input required minLength={6} type="password" placeholder="كلمة المرور الجديدة (6 أحرف على الأقل)" value={passwordForm.newPassword} onChange={(e) => setPasswordForm({ ...passwordForm, newPassword: e.target.value })} className="w-full rounded-xl border border-[#DBD8D0] px-3 py-2 text-sm" />
                      <button type="submit" className="w-full h-10 rounded-xl bg-[#111315] text-white text-sm font-semibold hover:bg-[#B85A14] cursor-pointer">
                        تحديث كلمة المرور
                      </button>
                    </form>

                    <div className="bg-white rounded-2xl border border-[#FECACA] p-5 space-y-3">
                      <h3 className="font-display font-bold text-base text-[#B91C1C]">طلب حذف الحساب</h3>
                      {user.deletionRequestedAt ? (
                        <p className="text-xs text-[#B91C1C] font-semibold">
                          تم إرسال طلب حذف الحساب بتاريخ {formatDateTime(user.deletionRequestedAt)} وجارٍ مراجعته من الإدارة.
                        </p>
                      ) : (
                        <>
                          <input placeholder="سبب طلب الحذف (اختياري)" value={deletionReason} onChange={(e) => setDeletionReason(e.target.value)} className="w-full rounded-xl border border-[#DBD8D0] px-3 py-2 text-xs" />
                          <button type="button" onClick={handleDeletionRequest} className="px-4 py-2 rounded-xl bg-[#FEF2F2] text-[#B91C1C] text-xs font-bold hover:bg-[#FEE2E2] cursor-pointer">
                            تقديم طلب حذف الحساب
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {/* Available & Used Coupons */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <div className="bg-white rounded-2xl border border-[#E4E2DC] p-6 space-y-3">
                    <h3 className="font-display font-bold text-lg">الكوبونات المتاحة حاليًا</h3>
                    {(homeData?.coupons || []).length === 0 ? (
                      <p className="text-xs text-[#5B5E63]">لا توجد كوبونات نشطة حاليًا.</p>
                    ) : (
                      <div className="space-y-2">
                        {(homeData?.coupons || []).map((c) => (
                          <div key={c.id} className="p-3 rounded-xl border border-[#ECEAE4] bg-[#FAFAF8] flex items-center justify-between gap-2">
                            <div>
                              <code dir="ltr" className="font-mono text-xs font-bold text-[#B85A14]">{c.code}</code>
                              <div className="text-xs font-semibold text-[#111315]">{c.title}</div>
                              <div className="text-[11px] text-[#5B5E63]">أدنى طلب {formatEgp(c.minOrder)} · ينتهي {c.expiresAt}</div>
                            </div>
                            <span className="text-xs font-bold text-[#0F766E]">
                              {c.discountType === 'percentage' ? `${c.discountValue}٪` : formatEgp(c.discountValue)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="bg-white rounded-2xl border border-[#E4E2DC] p-6 space-y-3">
                    <h3 className="font-display font-bold text-lg">سجل الكوبونات المستخدمة</h3>
                    {usedCouponsHistory.length === 0 ? (
                      <p className="text-xs text-[#5B5E63]">لم تستخدم أي كوبون في طلباتك السابقة بعد.</p>
                    ) : (
                      <div className="space-y-2">
                        {usedCouponsHistory.map((u) => (
                          <div key={u.orderId} className="p-3 rounded-xl border border-[#ECEAE4] bg-[#FAFAF8] flex items-center justify-between gap-2 text-xs">
                            <div>
                              <code dir="ltr" className="font-mono font-bold text-[#111315]">{u.couponCode}</code>
                              <div className="text-[#5B5E63]">{u.restaurantName} · طلب {u.orderNumber}</div>
                            </div>
                            <span className="font-bold text-[#0F766E]">-{formatEgp(u.discountAmount)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  {/* Saved Addresses */}
                  <div className="bg-white rounded-2xl border border-[#E4E2DC] p-6 space-y-5">
                    <h3 className="font-display font-bold text-xl">العناوين المحفوظة</h3>
                    <div className="space-y-2.5">
                      {user.addresses.map((addr) => (
                        <div key={addr.id} className="p-3.5 rounded-xl border border-[#ECEAE4] bg-[#FAFAF8] space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <div className="font-bold text-sm text-[#111315]">
                              {addr.label}
                              {addr.isDefault && <span className="mr-2 text-[11px] font-bold text-[#0F766E]">(الافتراضي)</span>}
                            </div>
                            <div className="flex items-center gap-2 text-[11px] font-semibold">
                              {!addr.isDefault && (
                                <button type="button" onClick={() => handleSetDefaultAddress(addr.id)} className="text-[#0F766E] cursor-pointer">
                                  تعيين افتراضي
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingAddressId(addr.id);
                                  setNewAddress({
                                    label: addr.label,
                                    city: addr.city,
                                    area: addr.area,
                                    street: addr.street,
                                    building: addr.building,
                                    apartment: addr.apartment || '',
                                    notes: addr.notes || '',
                                  });
                                }}
                                className="text-[#111315] hover:underline cursor-pointer"
                              >
                                تعديل
                              </button>
                              <button type="button" onClick={() => handleDeleteAddress(addr.id)} className="text-[#B91C1C] cursor-pointer">
                                حذف
                              </button>
                            </div>
                          </div>
                          <div className="text-xs text-[#5B5E63] leading-relaxed">
                            {addr.city} — {addr.area}، {addr.street}، مبنى {addr.building}
                            {addr.apartment ? `، شقة ${addr.apartment}` : ''}
                            {addr.notes ? ` · ${addr.notes}` : ''}
                          </div>
                        </div>
                      ))}
                    </div>
                    <form onSubmit={handleAddAddress} className="grid grid-cols-2 gap-3 pt-3 border-t border-[#F0EFEA]">
                      <input
                        required
                        placeholder="تسمية العنوان (المنزل / العمل)"
                        value={newAddress.label}
                        onChange={(e) => setNewAddress({ ...newAddress, label: e.target.value })}
                        className="rounded-xl border border-[#DBD8D0] px-3 py-2 text-sm"
                      />
                      <input
                        required
                        placeholder="المدينة (مثال: القاهرة)"
                        value={newAddress.city}
                        onChange={(e) => setNewAddress({ ...newAddress, city: e.target.value })}
                        className="rounded-xl border border-[#DBD8D0] px-3 py-2 text-sm"
                      />
                      <input
                        required
                        placeholder="المنطقة"
                        value={newAddress.area}
                        onChange={(e) => setNewAddress({ ...newAddress, area: e.target.value })}
                        className="rounded-xl border border-[#DBD8D0] px-3 py-2 text-sm"
                      />
                      <input
                        required
                        placeholder="الشارع"
                        value={newAddress.street}
                        onChange={(e) => setNewAddress({ ...newAddress, street: e.target.value })}
                        className="rounded-xl border border-[#DBD8D0] px-3 py-2 text-sm"
                      />
                      <input
                        required
                        placeholder="رقم المبنى / العمارة"
                        value={newAddress.building}
                        onChange={(e) => setNewAddress({ ...newAddress, building: e.target.value })}
                        className="rounded-xl border border-[#DBD8D0] px-3 py-2 text-sm"
                      />
                      <input
                        placeholder="الدور / الشقة (اختياري)"
                        value={newAddress.apartment}
                        onChange={(e) => setNewAddress({ ...newAddress, apartment: e.target.value })}
                        className="rounded-xl border border-[#DBD8D0] px-3 py-2 text-sm"
                      />
                      <input
                        placeholder="علامة مميزة أو تعليمات للمندوب (اختياري)"
                        value={newAddress.notes}
                        onChange={(e) => setNewAddress({ ...newAddress, notes: e.target.value })}
                        className="rounded-xl border border-[#DBD8D0] px-3 py-2 text-sm col-span-2"
                      />
                      <button
                        type="submit"
                        className="col-span-2 h-10 rounded-xl bg-[#111315] text-white text-sm font-semibold hover:bg-[#B85A14] transition-colors cursor-pointer"
                      >
                        {editingAddressId ? 'حفظ تعديل العنوان' : 'حفظ العنوان الجديد'}
                      </button>
                      {editingAddressId && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingAddressId(null);
                            setNewAddress({ label: 'المنزل', city: 'أسوان', area: '', street: '', building: '', apartment: '', notes: '' });
                          }}
                          className="col-span-2 h-9 rounded-xl border border-[#DBD8D0] text-xs font-semibold text-[#5B5E63] cursor-pointer"
                        >
                          إلغاء التعديل
                        </button>
                      )}
                    </form>
                  </div>

                  {/* Support & Split Complaints */}
                  <CustomerComplaintsPanel
                    restaurants={homeData?.restaurants || []}
                    orders={orders}
                    complaints={customerComplaints}
                    onUpdated={fetchAccountData}
                    onToast={showToast}
                  />
                </div>
              </>
            )}
          </div>
        )}
      </main>

      {/* Mobile Bottom Thumb Navigation (<=15% sticky height cap) */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-30 h-16 bg-white/95 backdrop-blur-md border-t border-[#E4E2DC] grid grid-cols-4 no-print">
        {[
          { id: 'home' as const, label: 'الرئيسية', icon: Home },
          { id: 'orders' as const, label: 'طلباتي', icon: Clock },
          { id: 'favorites' as const, label: 'المفضلة', icon: Heart },
          { id: 'account' as const, label: 'حسابي', icon: User },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = view === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => (tab.id === 'account' && !user ? setAuthModalOpen(true) : setView(tab.id))}
              className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium cursor-pointer ${
                active ? 'text-[#B85A14]' : 'text-[#5B5E63]'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Dish Customization Modal */}
      {dishModalItem && (
        <DishModal
          item={dishModalItem}
          restaurantName={activeRestaurant?.name || ''}
          onClose={() => setDishModalItem(null)}
          onAdd={handleAddToCart}
        />
      )}

      {/* Slide-over Cart & Checkout Drawer */}
      {cartOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex justify-start animate-fade-in"
          onClick={() => setCartOpen(false)}
        >
          <div
            className="w-full max-w-md bg-white h-full flex flex-col shadow-2xl animate-slide-up"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5 border-b border-[#E4E2DC] flex items-center justify-between">
              <h2 className="font-display font-extrabold text-xl">سلة الطلب وإتمام الشراء</h2>
              <button onClick={() => setCartOpen(false)} className="p-2 rounded-lg hover:bg-[#F5F4F0] cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            {cart.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-[#5B5E63]">
                <ShoppingBag className="w-12 h-12 opacity-30 mb-3" />
                <p className="font-display font-bold text-base text-[#111315]">سلتك فارغة حاليًا</p>
                <p className="text-xs mt-1">أضف وجبتك المفضلة للبدء.</p>
              </div>
            ) : (
              <>
                <div className="flex-1 overflow-y-auto p-5 space-y-5">
                  <div className="text-xs text-[#5B5E63]">
                    الطلب من: <strong className="text-[#111315]">{cartRestaurant?.name}</strong>
                  </div>

                  {cart.some(
                    (l) =>
                      unavailableCartItemIds.includes(l.menuItem.id) ||
                      !l.menuItem.isAvailable ||
                      l.menuItem.isSoldOut === true ||
                      l.menuItem.isActive === false
                  ) && (
                    <div className="rounded-xl bg-[#FEF2F2] border border-[#FCA5A5] text-[#B91C1C] px-3.5 py-2.5 text-xs font-bold leading-relaxed">
                      تنبيه: توجد أصناف في سلتك لم تعد متوفرة (نفد / غير متوفر). يرجى حذفها من السلة لتتمكن من إتمام الطلب.
                    </div>
                  )}

                  {/* Items */}
                  <div className="divide-y divide-[#F0EFEA]">
                    {cart.map((line) => {
                      const lineUnavailable =
                        unavailableCartItemIds.includes(line.menuItem.id) ||
                        !line.menuItem.isAvailable ||
                        line.menuItem.isSoldOut === true ||
                        line.menuItem.isActive === false;
                      return (
                        <div
                          key={line.id}
                          className={`py-3 flex gap-3 rounded-xl px-2 -mx-2 ${
                            lineUnavailable ? 'bg-[#FEF2F2]/60 border border-[#FCA5A5] my-1' : ''
                          }`}
                        >
                          {line.menuItem.imageUrl ? (
                            <ImageWithFallback
                              src={line.menuItem.imageUrl}
                              alt={line.menuItem.name}
                              className={`w-16 h-16 rounded-xl object-cover shrink-0 bg-[#F1F0EC] ${
                                lineUnavailable ? 'grayscale opacity-65' : ''
                              }`}
                            />
                          ) : null}
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-2">
                              <div className="font-bold text-sm text-[#111315] truncate">{line.menuItem.name}</div>
                              {lineUnavailable && (
                                <span className="shrink-0 px-2 py-0.5 rounded bg-[#B91C1C] text-white text-[10px] font-bold">
                                  نفد / غير متوفر
                                </span>
                              )}
                            </div>
                            {line.selectedOptions.length > 0 && (
                              <div className="text-[11px] text-[#5B5E63] mt-0.5 space-y-0.5">
                                {line.selectedOptions.map((o, i) => {
                                  const q = o.quantity ?? 1;
                                  const unit = o.optionUnitPrice ?? (o.kind === 'size' ? line.menuItem.basePrice + o.priceDelta : o.priceDelta);
                                  const tot = o.optionTotal ?? unit * q;
                                  return (
                                    <div key={`${o.optionId}_${i}`} className="tabular-nums">
                                      {o.kind === 'size' ? '• الحجم: ' : '+ '}
                                      <span className="font-medium text-[#111315]">{o.optionName}</span>
                                      {` (${q}× ${formatEgp(unit)} = ${formatEgp(tot)})`}
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                            <div className="flex items-center justify-between mt-2">
                              <span className="font-bold text-sm text-[#B85A14] tabular-nums">
                                {formatEgp(Number.isFinite(line.lineTotal) ? line.lineTotal : line.unitPrice * line.quantity)}
                              </span>
                              <div className="flex items-center gap-1.5">
                                {!line.hasIndependentSizes ? (
                                  <>
                                    <button
                                      onClick={() =>
                                        setCart((prev) =>
                                          prev.map((c) => {
                                            if (c.id !== line.id) return c;
                                            const nextQty = Math.max(1, c.quantity - 1);
                                            const addonSum = c.selectedOptions.reduce((s, o) => s + o.priceDelta * (o.quantity ?? 1), 0);
                                            const nextTotal = Math.round((Math.max(0, c.menuItem.basePrice) * nextQty + addonSum) * 100) / 100;
                                            return { ...c, quantity: nextQty, lineTotal: nextTotal, unitPrice: Math.round((nextTotal / nextQty) * 100) / 100 };
                                          })
                                        )
                                      }
                                      className="w-7 h-7 rounded-lg border border-[#DBD8D0] flex items-center justify-center cursor-pointer"
                                    >
                                      <Minus className="w-3 h-3" />
                                    </button>
                                    <span className="w-5 text-center text-xs font-bold tabular-nums">{line.quantity}</span>
                                    <button
                                      disabled={lineUnavailable}
                                      onClick={() =>
                                        setCart((prev) =>
                                          prev.map((c) => {
                                            if (c.id !== line.id) return c;
                                            const nextQty = c.quantity + 1;
                                            const addonSum = c.selectedOptions.reduce((s, o) => s + o.priceDelta * (o.quantity ?? 1), 0);
                                            const nextTotal = Math.round((Math.max(0, c.menuItem.basePrice) * nextQty + addonSum) * 100) / 100;
                                            return { ...c, quantity: nextQty, lineTotal: nextTotal, unitPrice: Math.round((nextTotal / nextQty) * 100) / 100 };
                                          })
                                        )
                                      }
                                      className="w-7 h-7 rounded-lg border border-[#DBD8D0] flex items-center justify-center cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                    >
                                      <Plus className="w-3 h-3" />
                                    </button>
                                  </>
                                ) : (
                                  <span className="text-[11px] font-bold text-[#5B5E63] tabular-nums px-2 py-0.5 rounded bg-[#FAFAF8] border border-[#E4E2DC]">
                                    {line.quantity} قطعة
                                  </span>
                                )}
                                <button
                                  onClick={() => {
                                    setCart((prev) => prev.filter((c) => c.id !== line.id));
                                    setUnavailableCartItemIds((ids) => ids.filter((id) => id !== line.menuItem.id));
                                    setCheckoutError('');
                                  }}
                                  className="w-7 h-7 rounded-lg text-[#B91C1C] hover:bg-[#FEF2F2] flex items-center justify-center cursor-pointer"
                                  aria-label="حذف"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Recipient Details (Mandatory per order) */}
                  <div className="pt-4 border-t border-[#ECEAE4] space-y-2.5">
                    <div className="text-sm font-bold text-[#111315]">
                      بيانات المستلم وتفاصيل الطلب <span className="text-[#B85A14] text-xs font-semibold">(مطلوب في كل طلب)</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-[#5B5E63]">الاسم الكامل *</label>
                        <input
                          required
                          value={checkoutName}
                          onChange={(e) => setCheckoutName(e.target.value)}
                          placeholder="أدخل اسم المستلم"
                          className="w-full h-10 rounded-xl border border-[#DBD8D0] px-3 text-sm bg-[#FAFAF8]"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-[#5B5E63]">رقم الهاتف *</label>
                        <input
                          required
                          type="tel"
                          value={checkoutPhone}
                          onChange={(e) => setCheckoutPhone(e.target.value)}
                          placeholder="01xxxxxxxxx"
                          className="w-full h-10 rounded-xl border border-[#DBD8D0] px-3 text-sm bg-[#FAFAF8]"
                        />
                      </div>
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#5B5E63]">ملاحظة للمطعم أو التوصيل</label>
                      <textarea
                        value={orderNotes}
                        onChange={(e) => setOrderNotes(e.target.value)}
                        rows={2}
                        placeholder="مثال: بدون بصل، الاتصال عند الوصول لبوابة العمارة..."
                        className="w-full rounded-xl border border-[#DBD8D0] px-3 py-2 text-sm bg-[#FAFAF8]"
                      />
                    </div>
                  </div>

                  {/* Fulfillment */}
                  <div className="pt-4 border-t border-[#ECEAE4] space-y-2.5">
                    <div className="text-sm font-bold text-[#111315]">طريقة الاستلام</div>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setFulfillmentType('restaurant_delivery')}
                        className={`p-3 rounded-xl border text-xs font-semibold cursor-pointer ${
                          fulfillmentType === 'restaurant_delivery'
                            ? 'border-[#111315] bg-[#111315] text-white'
                            : 'border-[#DBD8D0] bg-white text-[#111315]'
                        }`}
                      >
                        توصيل بواسطة المطعم
                      </button>
                      <button
                        type="button"
                        onClick={() => setFulfillmentType('pickup')}
                        className={`p-3 rounded-xl border text-xs font-semibold cursor-pointer ${
                          fulfillmentType === 'pickup'
                            ? 'border-[#111315] bg-[#111315] text-white'
                            : 'border-[#DBD8D0] bg-white text-[#111315]'
                        }`}
                      >
                        استلام من المطعم
                      </button>
                    </div>
                  </div>

                  {/* Full delivery address selector & inline creation */}
                  {fulfillmentType === 'restaurant_delivery' && user && (() => {
                    const selectedAddr =
                      user.addresses.find((a) => a.id === selectedAddressId) || user.addresses[0];
                    return (
                      <div className="space-y-2.5 pt-3 border-t border-[#ECEAE4]">
                        <div className="flex items-center justify-between">
                          <label className="text-sm font-bold text-[#111315] flex items-center gap-1.5">
                            <MapPin className="w-4 h-4 text-[#B85A14]" />
                            <span>عنوان التوصيل</span>
                          </label>
                          <button
                            type="button"
                            onClick={() => setShowCheckoutAddressForm((v) => !v)}
                            className="text-xs font-semibold text-[#B85A14] hover:underline cursor-pointer"
                          >
                            {showCheckoutAddressForm ? 'إلغاء' : '+ إضافة عنوان جديد'}
                          </button>
                        </div>

                        {user.addresses.length > 0 && !showCheckoutAddressForm && (
                          <>
                            <select
                              value={selectedAddr?.id || ''}
                              onChange={(e) => setSelectedAddressId(e.target.value)}
                              className="w-full h-10 rounded-xl border border-[#DBD8D0] px-3 text-sm bg-[#FAFAF8]"
                            >
                              {user.addresses.map((addr) => (
                                <option key={addr.id} value={addr.id}>
                                  {addr.label} — {addr.area}، {addr.street}
                                </option>
                              ))}
                            </select>
                            {selectedAddr && (
                              <div className="rounded-xl border border-[#ECEAE4] bg-[#FAFAF8] p-3 text-xs text-[#3C3F44] space-y-1 leading-relaxed">
                                <div className="font-bold text-[#111315]">{selectedAddr.label}</div>
                                <div>
                                  {selectedAddr.city} — {selectedAddr.area}، شارع {selectedAddr.street}، مبنى{' '}
                                  {selectedAddr.building}
                                  {selectedAddr.apartment ? `، شقة ${selectedAddr.apartment}` : ''}
                                </div>
                                {selectedAddr.notes && (
                                  <div className="text-[#5B5E63]">ملاحظات العنوان: {selectedAddr.notes}</div>
                                )}
                              </div>
                            )}
                          </>
                        )}

                        {(showCheckoutAddressForm || user.addresses.length === 0) && (
                          <form
                            onSubmit={handleAddAddress}
                            className="grid grid-cols-2 gap-2 p-3 rounded-xl border border-[#E4E2DC] bg-[#FAFAF8]"
                          >
                            <input
                              required
                              placeholder="التسمية (المنزل / العمل)"
                              value={newAddress.label}
                              onChange={(e) => setNewAddress({ ...newAddress, label: e.target.value })}
                              className="h-9 rounded-lg border border-[#DBD8D0] bg-white px-2.5 text-xs"
                            />
                            <input
                              required
                              placeholder="المدينة"
                              value={newAddress.city}
                              onChange={(e) => setNewAddress({ ...newAddress, city: e.target.value })}
                              className="h-9 rounded-lg border border-[#DBD8D0] bg-white px-2.5 text-xs"
                            />
                            <input
                              required
                              placeholder="المنطقة"
                              value={newAddress.area}
                              onChange={(e) => setNewAddress({ ...newAddress, area: e.target.value })}
                              className="h-9 rounded-lg border border-[#DBD8D0] bg-white px-2.5 text-xs"
                            />
                            <input
                              required
                              placeholder="الشارع"
                              value={newAddress.street}
                              onChange={(e) => setNewAddress({ ...newAddress, street: e.target.value })}
                              className="h-9 rounded-lg border border-[#DBD8D0] bg-white px-2.5 text-xs"
                            />
                            <input
                              required
                              placeholder="رقم المبنى / العمارة"
                              value={newAddress.building}
                              onChange={(e) => setNewAddress({ ...newAddress, building: e.target.value })}
                              className="h-9 rounded-lg border border-[#DBD8D0] bg-white px-2.5 text-xs"
                            />
                            <input
                              placeholder="الدور / الشقة"
                              value={newAddress.apartment}
                              onChange={(e) => setNewAddress({ ...newAddress, apartment: e.target.value })}
                              className="h-9 rounded-lg border border-[#DBD8D0] bg-white px-2.5 text-xs"
                            />
                            <input
                              placeholder="علامة مميزة أو تعليمات الوصول..."
                              value={newAddress.notes}
                              onChange={(e) => setNewAddress({ ...newAddress, notes: e.target.value })}
                              className="col-span-2 h-9 rounded-lg border border-[#DBD8D0] bg-white px-2.5 text-xs"
                            />
                            <button
                              type="submit"
                              className="col-span-2 h-9 rounded-lg bg-[#111315] hover:bg-[#B85A14] text-white text-xs font-semibold cursor-pointer"
                            >
                              حفظ العنوان واستخدامه
                            </button>
                          </form>
                        )}
                      </div>
                    );
                  })()}

                  {/* Coupon */}
                  <div className="space-y-2 pt-3 border-t border-[#ECEAE4]">
                    <div className="flex gap-2">
                      <input
                        value={couponInput}
                        onChange={(e) => setCouponInput(e.target.value)}
                        placeholder="كود الخصم (مثال: MASR15)"
                        className="flex-1 h-10 rounded-xl border border-[#DBD8D0] px-3 text-sm bg-[#FAFAF8]"
                      />
                      <button
                        type="button"
                        onClick={() => handleApplyCoupon()}
                        className="px-4 h-10 rounded-xl border border-[#111315] text-sm font-semibold hover:bg-[#111315] hover:text-white transition-colors cursor-pointer"
                      >
                        تطبيق
                      </button>
                    </div>
                    {(homeData?.coupons || []).filter((c) => {
                      const rId = cart[0]?.restaurantId;
                      if (!rId) return false;
                      const scope = c.scope || (c.applicableRestaurantIds?.length ? 'specific' : 'all');
                      return scope === 'all' || c.applicableRestaurantIds?.includes(rId);
                    }).length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {(homeData?.coupons || [])
                          .filter((c) => {
                            const rId = cart[0]?.restaurantId;
                            if (!rId) return false;
                            const scope = c.scope || (c.applicableRestaurantIds?.length ? 'specific' : 'all');
                            return scope === 'all' || c.applicableRestaurantIds?.includes(rId);
                          })
                          .slice(0, 4)
                          .map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => handleApplyCoupon(c.code)}
                              className="px-2 py-1 rounded-lg bg-[#FAFAF8] border border-[#DBD8D0] text-[11px] font-bold text-[#B85A14] hover:border-[#B85A14] cursor-pointer"
                            >
                              {c.code}
                            </button>
                          ))}
                      </div>
                    )}
                    {appliedCoupon && (
                      <div className="flex items-center justify-between text-xs text-[#0F766E] font-semibold">
                        <span>تم تطبيق {appliedCoupon.code} — خصم {formatEgp(appliedCoupon.discountAmount)}</span>
                        <button type="button" onClick={() => setAppliedCoupon(null)} className="text-[#B91C1C] cursor-pointer">
                          إزالة
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Payment Methods (Coming Soon Strictly Enforced) */}
                  <div className="pt-4 border-t border-[#ECEAE4] space-y-2.5">
                    <div className="flex items-center gap-2 text-sm font-bold text-[#111315]">
                      <CreditCard className="w-4 h-4 text-[#B85A14]" />
                      <span>طريقة الدفع</span>
                    </div>
                    <div className="space-y-2">
                      {homeData?.paymentMethods.map((pm) => {
                        const selected = paymentMethod === pm.id;
                        return (
                          <button
                            key={pm.id}
                            type="button"
                            onClick={() => handleSelectPayment(pm.id, pm.available, pm.unavailableMessage)}
                            className={`w-full text-right p-3.5 rounded-xl border transition-colors cursor-pointer ${
                              selected
                                ? pm.available
                                  ? 'border-[#111315] bg-[#FAFAF8]'
                                  : 'border-[#B45309] bg-[#FFFBEB]'
                                : 'border-[#E4E2DC] bg-white hover:border-[#C9C5BB]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold text-sm text-[#111315]">{pm.label}</span>
                              {!pm.available && (
                                <span className="text-xs font-bold text-[#B45309]">
                                  {pm.statusTag || 'قريبًا'}
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-[#5B5E63] mt-0.5">{pm.description}</div>
                          </button>
                        );
                      })}
                    </div>
                    {paymentNotice && (
                      <div className="rounded-xl bg-[#FFFBEB] border border-[#F59E0B]/40 text-[#92400E] px-3.5 py-2.5 text-sm font-semibold">
                        {paymentNotice}
                      </div>
                    )}
                  </div>

                  {checkoutError && (
                    <div className="rounded-xl bg-[#FEF2F2] text-[#B91C1C] px-3.5 py-2.5 text-sm font-medium">
                      {checkoutError}
                    </div>
                  )}
                </div>

                <div className="p-5 border-t border-[#E4E2DC] bg-[#FAFAF8] space-y-3">
                  <div className="space-y-1 text-sm">
                    <div className="flex justify-between text-[#5B5E63]">
                      <span>المجموع الفرعي</span>
                      <span className="tabular-nums">{formatEgp(cartSubtotal)}</span>
                    </div>
                    {discountAmount > 0 && (
                      <div className="flex justify-between text-[#0F766E]">
                        <span>خصم الكوبون</span>
                        <span className="tabular-nums">- {formatEgp(discountAmount)}</span>
                      </div>
                    )}
                    <div className="flex justify-between text-[#5B5E63]">
                      <span>رسوم توصيل المطعم</span>
                      <span className="tabular-nums">{deliveryFee === 0 ? 'مجاني' : formatEgp(deliveryFee)}</span>
                    </div>
                    <div className="flex justify-between font-display font-extrabold text-lg text-[#111315] pt-2 border-t border-[#E4E2DC]">
                      <span>الإجمالي النهائي</span>
                      <span className="tabular-nums">{formatEgp(cartTotal)}</span>
                    </div>
                  </div>
                  {(() => {
                    const hasUnavailableInCart = cart.some(
                      (l) =>
                        unavailableCartItemIds.includes(l.menuItem.id) ||
                        !l.menuItem.isAvailable ||
                        l.menuItem.isSoldOut === true ||
                        l.menuItem.isActive === false
                    );
                    const restStatus = getRestOpenInfo(cartRestaurant);
                    const isWaitingMode = restStatus.orderMode === 'waiting_for_opening';
                    return (
                      <div className="space-y-2">
                        {isWaitingMode && (
                          <div className="rounded-lg bg-[#FFFBEB] border border-[#FDE68A] text-[#92400E] px-3 py-2 text-[11px] font-bold">
                            المطعم مغلق يدويًا حاليًا — سيُحفظ طلبك في قائمة انتظار فتح المطعم ولن يُقبل تلقائيًا.
                          </div>
                        )}
                        <button
                          type="button"
                          disabled={placingOrder || !restStatus.canPlaceOrder || hasUnavailableInCart}
                          onClick={handlePlaceOrder}
                          className="w-full h-12 rounded-xl bg-[#B85A14] hover:bg-[#94450B] text-white font-bold text-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                        >
                          {!restStatus.canPlaceOrder
                            ? `${restStatus.labelAr}${restStatus.nextOpeningLabel ? ` — يفتح ${restStatus.nextOpeningLabel}` : ''}`
                            : hasUnavailableInCart
                              ? 'يرجى إزالة الأصناف غير المتوفرة من السلة'
                              : placingOrder
                                ? 'جارٍ إرسال الطلب...'
                                : !user
                                  ? 'سجّل دخولك لإتمام الطلب'
                                  : isWaitingMode
                                    ? 'إرسال الطلب لقائمة انتظار الفتح'
                                    : 'تأكيد وإرسال الطلب'}
                        </button>
                      </div>
                    );
                  })()}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Auth Modal */}
      {authModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in"
          onClick={() => setAuthModalOpen(false)}
        >
          <div
            className="w-full max-w-md bg-white rounded-3xl p-6 sm:p-7 shadow-2xl space-y-5 animate-slide-up"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <BrandMark compact />
              <button onClick={() => setAuthModalOpen(false)} className="p-1.5 rounded-lg hover:bg-[#F5F4F0] cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div>
              <h2 className="font-display font-extrabold text-2xl">
                {authMode === 'register' ? 'إنشاء حساب عميل جديد' : 'تسجيل الدخول'}
              </h2>
              <p className="text-xs text-[#5B5E63] mt-1">
                احفظ عناوينك وتابع طلباتك لحظيًا واكسب نقاط الولاء مع كل طلب.
              </p>
            </div>
            <div className="grid grid-cols-2 p-1 rounded-xl bg-[#F1F0EC]">
              <button
                type="button"
                onClick={() => setAuthMode('register')}
                className={`py-2 rounded-lg text-sm font-semibold cursor-pointer ${authMode === 'register' ? 'bg-white shadow-xs' : 'text-[#5B5E63]'}`}
              >
                حساب جديد
              </button>
              <button
                type="button"
                onClick={() => setAuthMode('login')}
                className={`py-2 rounded-lg text-sm font-semibold cursor-pointer ${authMode === 'login' ? 'bg-white shadow-xs' : 'text-[#5B5E63]'}`}
              >
                دخول
              </button>
            </div>
            <form onSubmit={handleAuthSubmit} className="space-y-3">
              {authMode === 'register' && (
                <>
                  <input
                    required
                    placeholder="الاسم الكامل"
                    value={authForm.name}
                    onChange={(e) => setAuthForm({ ...authForm, name: e.target.value })}
                    className="w-full h-11 rounded-xl border border-[#DBD8D0] px-3.5 text-sm"
                  />
                  <input
                    required
                    placeholder="رقم الهاتف (01xxxxxxxxx)"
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
                placeholder="كلمة المرور"
                value={authForm.password}
                onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })}
                className="w-full h-11 rounded-xl border border-[#DBD8D0] px-3.5 text-sm"
              />
              {authError && (
                <div className="rounded-xl bg-[#FEF2F2] text-[#B91C1C] px-3.5 py-2 text-xs font-medium">
                  {authError}
                </div>
              )}
              <button
                type="submit"
                className="w-full h-12 rounded-xl bg-[#111315] hover:bg-[#B85A14] text-white font-bold text-sm transition-colors cursor-pointer"
              >
                {authMode === 'register' ? 'إنشاء الحساب والمتابعة' : 'تسجيل الدخول'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 px-5 py-3 rounded-xl bg-[#111315] text-white text-sm font-semibold shadow-xl animate-slide-up whitespace-nowrap">
          {toast}
        </div>
      )}
    </div>
  );
}
