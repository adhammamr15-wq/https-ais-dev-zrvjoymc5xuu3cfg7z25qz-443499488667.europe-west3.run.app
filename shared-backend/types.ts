export type UserRole =
  | 'customer'
  | 'restaurant_owner'
  | 'restaurant_manager'
  | 'restaurant_staff'
  | 'admin';

export type OrderStatus =
  | 'pending'
  | 'waiting_for_opening'
  | 'accepted'
  | 'rejected'
  | 'completed'
  | 'cancelled';

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  pending: 'بانتظار المراجعة',
  waiting_for_opening: 'بانتظار فتح المطعم',
  accepted: 'مقبول',
  rejected: 'مرفوض',
  completed: 'مكتمل',
  cancelled: 'ملغي',
};

export const ORDER_FLOW: OrderStatus[] = [
  'waiting_for_opening',
  'pending',
  'accepted',
  'completed',
];

export type FulfillmentType = 'restaurant_delivery' | 'pickup';

export type PaymentMethod =
  | 'cash_on_delivery'
  | 'pay_at_pickup'
  | 'electronic_coming_soon';

export type PaymentSystemMode =
  | 'disabled'
  | 'coming_soon'
  | 'active'
  | 'failure'
  | 'maintenance';

export type PaymentProviderKey =
  | 'paymob'
  | 'fawry'
  | 'visa_mastercard'
  | 'egyptian_wallets';

export interface UserRecord {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: UserRole;
  restaurantId?: string;
  permissions?: string[];
  passwordHash: string;
  passwordSalt: string;
  loyaltyPoints: number;
  membershipTier: 'برونزي' | 'فضي' | 'ذهبي' | 'بلاتيني';
  favoriteRestaurantIds: string[];
  addresses: CustomerAddress[];
  isRestricted: boolean;
  preferredLanguage?: 'ar' | 'en';
  notificationPrefs?: {
    orders: boolean;
    promos: boolean;
    system: boolean;
  };
  deletionRequestedAt?: string;
  deletionReason?: string;
  createdAt: string;
}

export interface SafeUser {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: UserRole;
  restaurantId?: string;
  permissions?: string[];
  loyaltyPoints: number;
  membershipTier: 'برونزي' | 'فضي' | 'ذهبي' | 'بلاتيني';
  favoriteRestaurantIds: string[];
  addresses: CustomerAddress[];
  isRestricted: boolean;
  preferredLanguage?: 'ar' | 'en';
  notificationPrefs?: {
    orders: boolean;
    promos: boolean;
    system: boolean;
  };
  deletionRequestedAt?: string;
  deletionReason?: string;
  createdAt: string;
}

export interface CustomerAddress {
  id: string;
  label: string;
  city: string;
  area: string;
  street: string;
  building: string;
  apartment?: string;
  notes?: string;
  isDefault: boolean;
}

export interface CustomizationOption {
  id: string;
  name: string;
  priceDelta: number;
  isAvailable: boolean;
}

export interface CustomizationGroup {
  id: string;
  name: string;
  type: 'single' | 'multiple';
  required: boolean;
  minSelect: number;
  maxSelect: number;
  options: CustomizationOption[];
}

export interface MenuItem {
  id: string;
  restaurantId: string;
  category: string;
  name: string;
  description: string;
  basePrice: number;
  imageUrl: string;
  galleryUrls: string[];
  isAvailable: boolean;
  isActive?: boolean; // undefined or true = visible/active on menu; false = deactivated/hidden
  isSoldOut?: boolean; // true = explicitly marked "نفد" (Sold Out) while remaining visible
  updatedAt?: string;
  isFeatured: boolean;
  stockCount: number;
  lowStockThreshold: number;
  prepMinutes: number;
  calories?: number;
  customizationGroups: CustomizationGroup[];
}

export interface Branch {
  id: string;
  restaurantId: string;
  name: string;
  city: string;
  area: string;
  address: string;
  phone: string;
  openingHours: string;
  isOpen: boolean;
  deliveryFee: number;
  minOrder: number;
  prepMinutes: number;
  deliveryAreas: string[];
  supportsPickup: boolean;
  supportsDelivery: boolean;
}

export type DayOfWeekKey = 'sat' | 'sun' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri';

export interface WorkingPeriod {
  open: string; // HH:MM (24-hour, Africa/Cairo)
  close: string; // HH:MM (24-hour, Africa/Cairo); close < open means past midnight
}

export interface RestaurantWorkingDay {
  day: DayOfWeekKey;
  isDayOff: boolean;
  periods: WorkingPeriod[];
}

export type RestaurantOpenReason =
  | 'open'
  | 'open_no_schedule'
  | 'outside_hours'
  | 'day_off'
  | 'manually_closed'
  | 'suspended_by_admin';

export type OrderMode = 'normal' | 'waiting_for_opening' | 'blocked';

export interface RestaurantOpenStatus {
  isOpen: boolean;
  canPlaceOrder: boolean;
  orderMode: OrderMode;
  isManuallyClosed: boolean;
  isWithinSchedule: boolean;
  reason: RestaurantOpenReason;
  labelAr: string;
  nextOpeningLabel?: string;
  nextOpeningDay?: DayOfWeekKey;
  nextOpeningTime?: string;
  timezone: 'Africa/Cairo';
  currentCairoTime: string;
  currentDay: DayOfWeekKey;
  todayPeriods: WorkingPeriod[];
}

export interface RestaurantSocialLinks {
  facebook?: string;
  instagram?: string;
  tiktok?: string;
  website?: string;
}

export interface RestaurantCategory {
  id: string;
  nameAr: string;
  nameEn?: string;
  imageUrl?: string;
  displayOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Restaurant {
  id: string;
  name: string;
  slug: string;
  category: string;
  categoryId?: string;
  categoryIds?: string[];
  categoryNamesAr?: string[];
  categories?: Array<{ id: string; nameAr: string; nameEn?: string; imageUrl?: string }>;
  cuisineTags: string[];
  description: string;
  primaryPhone?: string;
  secondaryPhone?: string;
  address?: string;
  city?: string;
  district?: string;
  whatsapp?: string;
  email?: string;
  socialLinks?: RestaurantSocialLinks;
  additionalInfo?: string;
  logoUrl: string;
  coverUrl: string;
  galleryUrls: string[];
  rating: number;
  reviewCount: number;
  priceTier: 'اقتصادي' | 'متوسط' | 'فاخر';
  openingHours: string;
  workingHours?: RestaurantWorkingDay[];
  openStatus?: RestaurantOpenStatus;
  prepMinutes: number;
  minOrder: number;
  deliveryFee: number;
  governorateId?: string;
  governorate?: string;
  status: 'pending' | 'active' | 'suspended' | 'rejected';
  isManuallyClosed?: boolean; // independent manual close toggle (within schedule -> waiting_for_opening)
  acceptingOrders?: boolean; // legacy mirror of !isManuallyClosed
  walletBalance?: number; // available prepaid commission wallet balance
  customMenuCategories?: string[];
  isFeatured: boolean;
  isPopular: boolean;
  isNew: boolean;
  commissionRate: number; // default 5%
  ownerUserId?: string;
  accessCode?: string;
  accessCodeUsed?: boolean;
  accessCodeIssuedAt?: string;
  accessCodeUsedAt?: string;
  accessCodeUsedByEmail?: string;
  documentsStatus: 'مكتملة' | 'قيد المراجعة' | 'ناقصة';
  branches: Branch[];
  createdAt: string;
}

export interface OrderSelectedOption {
  groupId: string;
  groupName: string;
  optionId: string;
  optionName: string;
  priceDelta: number;
  quantity?: number;
  kind?: 'size' | 'addon' | 'option';
  optionUnitPrice?: number;
  optionTotal?: number;
}

export interface OrderItem {
  id: string;
  menuItemId: string;
  name: string;
  imageUrl: string;
  basePrice: number;
  quantity: number;
  selectedOptions: OrderSelectedOption[];
  unitPrice: number;
  lineTotal: number;
  notes?: string;
}

export interface OrderTimelineEntry {
  status: OrderStatus;
  label: string;
  at: string;
  actorRole: UserRole | 'system';
  actorName: string;
  note?: string;
}

export interface Order {
  id: string;
  orderNumber: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  restaurantId: string;
  restaurantName: string;
  branchId: string;
  branchName: string;
  fulfillmentType: FulfillmentType;
  address?: CustomerAddress;
  scheduledFor?: string;
  items: OrderItem[];
  orderNotes?: string;
  paymentMethod: PaymentMethod;
  paymentStatus: 'unpaid' | 'pending_cod' | 'paid' | 'refunded';
  couponCode?: string;
  appliedOfferId?: string;
  appliedOfferTitle?: string;
  discountFundingSource?: DiscountFundingSource;
  platformDiscountShare?: number;
  restaurantDiscountShare?: number;
  subtotal: number;
  discountAmount: number;
  deliveryFee: number;
  serviceFee: number;
  total: number;
  commissionRate: number;
  commissionBasisAmount?: number;
  commissionAmount: number;
  commissionDeducted?: boolean;
  commissionDeductedAt?: string;
  commissionWalletTxId?: string;
  platformNetRevenue?: number;
  restaurantNetAmount: number;
  loyaltyPointsEarned: number;
  status: OrderStatus;
  rejectionReason?: string;
  cancellationReason?: string;
  cancelledByRole?: UserRole;
  cancelledByName?: string;
  cancelledAt?: string;
  completedAt?: string;
  customerConfirmationStatus?: CustomerOrderConfirmationStatus;
  customerConfirmedAt?: string;
  customerConfirmationNote?: string;
  needsAdminReview?: boolean;
  estimatedPrepMinutes: number;
  timeline: OrderTimelineEntry[];
  createdAt: string;
  updatedAt: string;
}

export type CustomerOrderConfirmationStatus = 'awaiting' | 'confirmed' | 'not_received';

export type DiscountFundingSource = 'platform' | 'restaurant' | 'shared';

export interface Coupon {
  id: string;
  code: string;
  title: string;
  description: string;
  discountType: 'percentage' | 'fixed';
  discountValue: number;
  minOrder: number;
  maxDiscount: number;
  usageLimit: number;
  usedCount: number;
  maxUsagePerCustomer?: number;
  firstOrderOnly?: boolean;
  scope?: 'all' | 'specific';
  applicableRestaurantIds?: string[];
  fundingSource?: DiscountFundingSource;
  platformSharePercent?: number; // 0-100 when fundingSource === 'shared'
  createdByRole?: 'admin' | 'restaurant';
  ownerRestaurantId?: string;
  isActive: boolean;
  startsAt?: string;
  expiresAt: string;
  updatedAt?: string;
}

export interface Offer {
  id: string;
  title: string;
  description: string;
  imageUrl?: string;
  discountType: 'percentage' | 'fixed';
  discountValue: number;
  scope: 'all' | 'specific';
  restaurantIds: string[];
  menuItemIds: string[];
  categoryName?: string;
  isFeatured: boolean;
  isActive: boolean;
  startsAt?: string;
  expiresAt: string;
  fundingSource: DiscountFundingSource;
  platformSharePercent?: number;
  createdByRole: 'admin' | 'restaurant';
  ownerRestaurantId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Banner {
  id: string;
  title: string;
  subtitle: string;
  ctaText: string;
  imageUrl: string;
  targetRestaurantId?: string;
  isActive: boolean;
  order: number;
}

export interface Review {
  id: string;
  restaurantId: string;
  orderId?: string;
  customerId: string;
  customerName: string;
  rating: number;
  comment: string;
  createdAt: string;
}

export type ComplaintType = 'restaurant' | 'platform';

export type ComplaintTopic =
  | 'app'
  | 'registration_login'
  | 'account'
  | 'technical'
  | 'platform_service'
  | 'other';

export const COMPLAINT_TOPIC_LABELS: Record<ComplaintTopic, string> = {
  app: 'مشكلة في التطبيق',
  registration_login: 'التسجيل أو تسجيل الدخول',
  account: 'مشكلة في الحساب',
  technical: 'عطل فني',
  platform_service: 'خدمة المنصة',
  other: 'موضوع آخر',
};

export type ComplaintStatusKey = 'new' | 'under_review' | 'replied' | 'resolved';

export const COMPLAINT_STATUS_LABELS: Record<ComplaintStatusKey, string> = {
  new: 'جديدة',
  under_review: 'قيد المراجعة',
  replied: 'تم الرد',
  resolved: 'تم الحل',
};

export interface ComplaintReply {
  id: string;
  authorId: string;
  authorName: string;
  authorRole: UserRole;
  message: string;
  createdAt: string;
}

export interface ComplaintStatusHistoryEntry {
  status: ComplaintStatusKey;
  label: string;
  changedById: string;
  changedByName: string;
  changedByRole: UserRole;
  note?: string;
  at: string;
}

export interface Complaint {
  id: string;
  complaintType?: ComplaintType;
  topic?: ComplaintTopic;
  orderId?: string;
  orderNumber?: string;
  customerId: string;
  customerName: string;
  restaurantId?: string;
  restaurantName?: string;
  subject: string;
  message: string;
  status: ComplaintStatusKey | 'مفتوحة' | 'قيد المعالجة' | 'تم الحل';
  adminReply?: string;
  restaurantReply?: string;
  replies?: ComplaintReply[];
  statusHistory?: ComplaintStatusHistoryEntry[];
  createdAt: string;
  updatedAt: string;
}

export type LedgerPaymentChannel = 'cash' | 'vodafone_cash' | 'instapay' | 'bank_transfer' | 'other';

export interface FinancialLedgerEntry {
  id: string;
  type:
    | 'order_commission'
    | 'restaurant_earning'
    | 'settlement_payout'
    | 'manual_collection'
    | 'refund'
    | 'reversal';
  restaurantId: string;
  restaurantName: string;
  orderId?: string;
  orderNumber?: string;
  grossAmount: number;
  commissionAmount: number;
  netAmount: number;
  direction: 'credit' | 'debit';
  paymentChannel?: LedgerPaymentChannel;
  referenceNumber?: string;
  note: string;
  recordedBy: string;
  reversedAt?: string;
  reversedBy?: string;
  reversalReason?: string;
  reversedEntryId?: string;
  createdAt: string;
}

export interface RestaurantBalanceSummary {
  restaurantId: string;
  restaurantName: string;
  commissionRate: number;
  completedOrdersCount: number;
  grossSales: number;
  totalCommissions: number;
  collectedCommissions: number;
  commissionDue: number;
  netEarnings: number;
  settlementsPaid: number;
  refundsTotal: number;
  settlementRemaining: number;
}

export interface NotificationItem {
  id: string;
  audience: 'all' | 'customer' | 'restaurant' | 'admin';
  targetUserId?: string;
  restaurantId?: string;
  title: string;
  body: string;
  type: 'order' | 'promo' | 'system' | 'finance';
  orderId?: string;
  read: boolean;
  createdAt: string;
}

export interface PaymentProviderConfig {
  key: PaymentProviderKey;
  name: string;
  enabled: boolean;
  configured: boolean;
  connectionStatus: 'غير مُهيأ' | 'جاهز للربط' | 'متصل' | 'خطأ اتصال';
  environment: 'sandbox' | 'production';
}

export interface PaymentConfiguration {
  mode: PaymentSystemMode;
  electronicEnabled: boolean;
  displayLabel: string;
  unavailableMessage: string;
  providers: PaymentProviderConfig[];
  failedTransactionsCount: number;
  refundsCount: number;
  lastUpdatedAt: string;
  updatedBy: string;
}

export interface AuditLog {
  id: string;
  actorId: string;
  actorName: string;
  actorRole: UserRole;
  action: string;
  entityType: string;
  entityId: string;
  details: string;
  createdAt: string;
}

export interface PlatformSettings {
  platformName: string;
  supportPhone: string;
  supportEmail: string;
  defaultCommissionRate: number;
  serviceFeeAmount: number;
  serviceAreas: string[];
  restaurantCategories: string[];
  foodCategories: string[];
  loyaltyPointsPerTenEgp: number;
}

export interface UploadedAsset {
  id: string;
  url: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  restaurantId?: string;
  uploadedBy: string;
  createdAt: string;
}

export interface Governorate {
  id: string;
  nameAr: string;
  nameEn?: string;
  isActive: boolean;
  displayOrder: number;
  createdAt: string;
  updatedAt: string;
}

export type WalletTransactionType = 'top_up' | 'commission_deduction' | 'adjustment';

export interface WalletTransaction {
  id: string;
  restaurantId: string;
  restaurantName: string;
  type: WalletTransactionType;
  amount: number; // positive for top_up, negative for commission_deduction
  previousBalance: number;
  newBalance: number;
  orderId?: string;
  orderNumber?: string;
  topUpRequestId?: string;
  receiptNumber?: string;
  referenceNumber?: string;
  note: string;
  recordedBy: string;
  createdAt: string;
}

export type WalletTopUpStatus = 'pending' | 'approved' | 'rejected';

export interface WalletTopUpRequest {
  id: string;
  restaurantId: string;
  restaurantName: string;
  requestedAmount: number;
  confirmedAmount?: number;
  paymentReference?: string;
  restaurantNote?: string;
  adminNote?: string;
  status: WalletTopUpStatus;
  receiptNumber?: string;
  walletTransactionId?: string;
  previousBalance?: number;
  newBalance?: number;
  reviewedBy?: string;
  reviewedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface RestaurantWalletSummary {
  restaurantId: string;
  restaurantName: string;
  logoUrl?: string;
  status: Restaurant['status'];
  commissionRate: number;
  currentBalance: number;
  totalCommissionsCharged: number;
  totalTopUps: number;
  pendingTopUpRequestsCount: number;
  pendingOrdersCount: number;
  blockedByBalanceOrdersCount: number;
}

export interface DatabaseState {
  users: UserRecord[];
  restaurants: Restaurant[];
  governorates?: Governorate[];
  restaurantCategories?: RestaurantCategory[];
  menuItems: MenuItem[];
  orders: Order[];
  coupons: Coupon[];
  offers?: Offer[];
  banners: Banner[];
  reviews: Review[];
  complaints: Complaint[];
  ledger: FinancialLedgerEntry[];
  walletTransactions?: WalletTransaction[];
  walletTopUpRequests?: WalletTopUpRequest[];
  notifications: NotificationItem[];
  paymentConfig: PaymentConfiguration;
  auditLogs: AuditLog[];
  settings: PlatformSettings;
  uploads: UploadedAsset[];
}
