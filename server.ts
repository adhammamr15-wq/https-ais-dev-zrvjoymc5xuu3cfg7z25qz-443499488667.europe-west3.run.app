import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import fs from 'fs';
import helmet from 'helmet';
import http from 'http';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { WebSocket, WebSocketServer } from 'ws';
import { z } from 'zod';
import {
  consumeWsTicket,
  getConfiguredAdminEnv,
  getSessionAnyMode,
  hashPassword,
  issueSession,
  issueWsTicket,
  parseBearerToken,
  revokeAllDemoSessions,
  revokeSession,
  revokeSessionsForUsers,
  safeStringEqual,
  sanitizeUser,
  verifyAdminEnvCredentials,
  verifyPassword,
  type WsChannel,
} from './shared-backend/auth.ts';
import {
  assertPaymentMethodAllowed,
  ELECTRONIC_UNAVAILABLE_MESSAGE,
  getAvailableCheckoutPaymentMethods,
} from './shared-backend/payments.ts';
import {
  createBackup,
  getBackupStatus,
  restoreBackup,
  startDailyBackupScheduler,
  verifyBackup,
} from './shared-backend/backup.ts';
import {
  approveWalletTopUp,
  rechargeRestaurantWallet,
  calculateOrderFinancials,
  computeTier,
  DATA_DIR,
  deductOrderCommissionFromWallet,
  generateRestaurantAccessCode,
  getActiveDatabase,
  getRestaurantWalletSummary,
  isDemoMode,
  isTerminalStatus,
  loadDatabase,
  loadDemoDatabase,
  nextOrderNumber,
  normalizeComplaintStatus,
  recordOrderCompletionLedger,
  reloadLiveDatabaseFromDisk,
  resetDemoDatabase,
  roundMoney,
  runWithDbMode,
  saveDatabase,
  uid,
  UPLOADS_DIR,
} from './shared-backend/store.ts';
import {
  CAIRO_TIMEZONE,
  computeRestaurantOpenStatus,
  formatWorkingHoursSummary,
  sanitizeWorkingHours,
} from './shared-backend/workingHours.ts';
import {
  deleteMenuItemFromSupabase,
  getSupabaseConfigStatus,
  syncMenuItemToSupabase,
  syncRestaurantCategoriesToSupabase,
  uploadImageToSupabaseStorage,
} from './shared-backend/supabase.ts';
import {
  COMPLAINT_STATUS_LABELS,
  COMPLAINT_TOPIC_LABELS,
  ORDER_STATUS_LABELS,
  type Complaint,
  type ComplaintStatusKey,
  type ComplaintTopic,
  type ComplaintType,
  type Coupon,
  type DiscountFundingSource,
  type FinancialLedgerEntry,
  type LedgerPaymentChannel,
  type MenuItem,
  type NotificationItem,
  type Offer,
  type Order,
  type OrderStatus,
  type PaymentMethod,
  type Restaurant,
  type RestaurantBalanceSummary,
  type RestaurantCategory,
  type UserRecord,
  type UserRole,
} from './shared-backend/types.ts';

function normalizeMenuItem(item: MenuItem): MenuItem {
  const isActive = item.isActive !== false;
  const isSoldOut = typeof item.isSoldOut === 'boolean' ? item.isSoldOut : !item.isAvailable;
  return {
    ...item,
    isActive,
    isSoldOut,
    isAvailable: isActive && !isSoldOut,
  };
}

function getRestaurantMenuCategories(restaurant: Restaurant): string[] {
  const set = new Set<string>();
  for (const c of db.settings.foodCategories || []) {
    const t = String(c).trim();
    if (t) set.add(t);
  }
  for (const c of restaurant.customMenuCategories || []) {
    const t = String(c).trim();
    if (t) set.add(t);
  }
  for (const m of db.menuItems) {
    if (m.restaurantId === restaurant.id && m.category?.trim()) {
      set.add(m.category.trim());
    }
  }
  return Array.from(set);
}

function isSafeMediaUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1000) return false;
  if (trimmed.includes('..') || trimmed.includes('\\')) return false;
  if (trimmed.startsWith('/uploads/') || trimmed.startsWith('/src/assets/')) {
    return /^\/(uploads|src\/assets)\/[a-zA-Z0-9._\-/]+$/.test(trimmed);
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isSafeExternalLink(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function getSortedRestaurantCategories(activeOnly = false): RestaurantCategory[] {
  const list = Array.isArray(db.restaurantCategories) ? [...db.restaurantCategories] : [];
  const filtered = activeOnly ? list.filter((c) => c.isActive) : list;
  return filtered.sort((a, b) => a.displayOrder - b.displayOrder || a.nameAr.localeCompare(b.nameAr, 'ar'));
}

function syncLegacyRestaurantCategoryNames(): void {
  const active = getSortedRestaurantCategories(true);
  db.settings.restaurantCategories = active.map((c) => c.nameAr);
}

function getRestaurantCategoryIds(r: Restaurant): string[] {
  const raw = Array.isArray(r.categoryIds)
    ? r.categoryIds.map((id) => String(id || '').trim()).filter(Boolean)
    : [];
  const deduped = Array.from(new Set(raw));
  if (deduped.length > 0) return deduped;
  if (r.categoryId && String(r.categoryId).trim()) return [String(r.categoryId).trim()];
  if (r.category?.trim()) {
    const matched = (db.restaurantCategories || []).find((c) => c.nameAr.trim() === r.category.trim());
    if (matched) return [matched.id];
  }
  return [];
}

function enrichRestaurantCategories(r: Restaurant): {
  categoryIds: string[];
  categoryNamesAr: string[];
  categories: Array<{ id: string; nameAr: string; nameEn?: string; imageUrl?: string }>;
} {
  const catMap = new Map((db.restaurantCategories || []).map((c) => [c.id, c]));
  const ids = getRestaurantCategoryIds(r);
  const resolved = ids
    .map((id) => catMap.get(id))
    .filter((c): c is RestaurantCategory => Boolean(c));
  return {
    categoryIds: ids,
    categoryNamesAr: resolved.length > 0 ? resolved.map((c) => c.nameAr) : r.category ? [r.category] : [],
    categories: resolved.map((c) => ({
      id: c.id,
      nameAr: c.nameAr,
      nameEn: c.nameEn,
      imageUrl: c.imageUrl,
    })),
  };
}

function enrichComplaintForResponse(cmp: Complaint): Complaint {
  const complaintType: ComplaintType = cmp.complaintType || (cmp.restaurantId ? 'restaurant' : 'platform');
  const restaurantName =
    complaintType === 'restaurant'
      ? cmp.restaurantName || db.restaurants.find((r) => r.id === cmp.restaurantId)?.name
      : undefined;
  return {
    ...cmp,
    complaintType,
    restaurantName,
    status: normalizeComplaintStatus(cmp.status),
    replies: Array.isArray(cmp.replies) ? cmp.replies : [],
    statusHistory: Array.isArray(cmp.statusHistory) ? cmp.statusHistory : [],
  };
}

const ORDER_IDEMPOTENCY_TTL_MS = 5 * 60 * 1000;
const recentOrderIdempotency = new Map<string, { orderId: string; expiresAt: number }>();

function pruneIdempotencyCache(): void {
  const now = Date.now();
  for (const [k, v] of recentOrderIdempotency.entries()) {
    if (now > v.expiresAt) recentOrderIdempotency.delete(k);
  }
}

function computeRestaurantBalance(
  rest: Restaurant,
  orders: Order[],
  ledger: FinancialLedgerEntry[]
): RestaurantBalanceSummary {
  const restCompleted = orders.filter((o) => o.restaurantId === rest.id && o.status === 'completed');
  const activeLedger = ledger.filter(
    (l) => l.restaurantId === rest.id && !l.reversedAt && l.type !== 'reversal'
  );
  const grossSales = roundMoney(restCompleted.reduce((s, o) => s + o.total, 0));
  const totalCommissions = roundMoney(restCompleted.reduce((s, o) => s + o.commissionAmount, 0));
  const netEarnings = roundMoney(restCompleted.reduce((s, o) => s + o.restaurantNetAmount, 0));
  const collectedCommissions = roundMoney(
    activeLedger
      .filter((l) => l.type === 'manual_collection')
      .reduce((s, l) => s + (l.commissionAmount > 0 ? l.commissionAmount : l.netAmount), 0)
  );
  const settlementsPaid = roundMoney(
    activeLedger
      .filter((l) => l.type === 'settlement_payout')
      .reduce((s, l) => s + l.netAmount, 0)
  );
  const refundsTotal = roundMoney(
    activeLedger
      .filter((l) => l.type === 'refund')
      .reduce((s, l) => s + l.netAmount, 0)
  );
  return {
    restaurantId: rest.id,
    restaurantName: rest.name,
    commissionRate: rest.commissionRate,
    completedOrdersCount: restCompleted.length,
    grossSales,
    totalCommissions,
    collectedCommissions,
    commissionDue: roundMoney(totalCommissions - collectedCommissions),
    netEarnings,
    settlementsPaid,
    refundsTotal,
    settlementRemaining: roundMoney(netEarnings - settlementsPaid - refundsTotal),
  };
}

function sanitizePublicRestaurant(r: Restaurant): Restaurant {
  const {
    accessCode: _code,
    accessCodeUsed: _used,
    accessCodeIssuedAt: _issuedAt,
    accessCodeUsedAt: _usedAt,
    accessCodeUsedByEmail: _usedBy,
    walletBalance: _wb,
    ...rest
  } = r;
  const openStatus = computeRestaurantOpenStatus(r);
  const catInfo = enrichRestaurantCategories(r);
  return {
    ...rest,
    ...catInfo,
    isManuallyClosed: openStatus.isManuallyClosed,
    acceptingOrders: !openStatus.isManuallyClosed,
    openStatus,
  };
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const isProduction = process.env.NODE_ENV === 'production';
const demoOnlyPublic =
  typeof process.env.DEMO_ONLY_PUBLIC === 'string' && process.env.DEMO_ONLY_PUBLIC.trim() !== ''
    ? process.env.DEMO_ONLY_PUBLIC.trim().toLowerCase() === 'true'
    : isProduction;
const PORT = Number(process.env.PORT || 3000);

const liveDb = loadDatabase();
loadDemoDatabase();

const db = new Proxy(liveDb, {
  get(_target, prop) {
    const active = getActiveDatabase();
    return Reflect.get(active, prop, active);
  },
  set(_target, prop, value) {
    const active = getActiveDatabase();
    return Reflect.set(active, prop, value, active);
  },
  has(_target, prop) {
    return Reflect.has(getActiveDatabase(), prop);
  },
  ownKeys() {
    return Reflect.ownKeys(getActiveDatabase());
  },
  getOwnPropertyDescriptor(_target, prop) {
    return Reflect.getOwnPropertyDescriptor(getActiveDatabase(), prop);
  },
});

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(
  helmet({
    // Keep preview iframe & Android WebView embedding working smoothly
    frameguard: false,
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    hsts: isProduction ? { maxAge: 15552000, includeSubDomains: true } : false,
  })
);
app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self), payment=()');
  next();
});
app.use(express.json({ limit: '2mb' }));

// Route /demo-api/* to the isolated demo sandbox database and auth realm
app.use((req: Request, res: Response, next: NextFunction) => {
  if (req.url === '/demo-api' || req.url.startsWith('/demo-api/')) {
    req.url = '/api' + req.url.slice('/demo-api'.length);
    res.locals.isDemo = true;
    runWithDbMode('demo', () => next());
    return;
  }
  const lowerPath = req.path.toLowerCase();
  if (
    demoOnlyPublic &&
    (lowerPath === '/api' || lowerPath.startsWith('/api/')) &&
    lowerPath !== '/api/health'
  ) {
    res.status(403).json({
      error: 'هذه النسخة العامة مخصصة للتجربة المعزولة فقط عبر /demo.',
      code: 'DEMO_ONLY_PUBLIC',
    });
    return;
  }
  runWithDbMode('live', () => next());
});

// Static uploaded assets with safe confinement
fs.mkdirSync(UPLOADS_DIR, { recursive: true });
app.get('/uploads/:filename', (req: Request, res: Response) => {
  const safeName = path.basename(String(req.params.filename || ''));
  if (!safeName || !/^[a-zA-Z0-9._-]+$/.test(safeName)) {
    res.status(400).json({ error: 'اسم الملف غير صالح.' });
    return;
  }
  const resolved = path.resolve(UPLOADS_DIR, safeName);
  if (!resolved.startsWith(path.resolve(UPLOADS_DIR) + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'الملف غير موجود.' });
    return;
  }
  res.sendFile(resolved);
});

const DOWNLOADS_DIR = path.resolve(process.cwd(), 'data', 'downloads');
const ALLOWED_DOWNLOAD_ARCHIVES = new Set([
  'mat3am-masr-customer.zip',
  'mat3am-masr-customer-web.zip',
  'mat3am-masr-customer-android.zip',
  'mat3am-masr-customer-ios.zip',
  'mat3am-masr-restaurant-android.zip',
  'mat3am-masr-admin-android.zip',
  'mat3am-masr-restaurant.zip',
  'mat3am-masr-admin.zip',
  'mat3am-masr-backend.zip',
  'mat3am-masr-all.zip',
  'mat3am-masr-admin-code.txt',
  'mat3am-masr-customer-code.txt',
  'mat3am-masr-restaurant-code.txt',
  'mat3am-masr-backend-code.txt',
  'Customer_App.zip',
  'Restaurant_Management.zip',
  'Admin_Dashboard.zip',
  'MAT3AM_MASR_COMPLETE_PROJECT.zip',
  'MAT3AM_MASR_DEMO.zip',
  'MAT3AM_MASR_LINKS.zip',
]);

app.get('/downloads', (_req: Request, res: Response) => {
  const allItems: Array<{ file: string; label: string; group: string; desc: string }> = [
    { file: 'Customer_App.zip', label: 'تطبيق العميل — إنتاج فقط (Web + Android + iOS)', group: 'إنتاج نظيف (بدون تجريبي)', desc: 'تصنيفات المطاعم + المحافظات + الأحجام والإضافات + صور وجبات اختيارية + حالة الفتح/الإغلاق بتوقيت القاهرة — خالي تمامًا من التجريبي' },
    { file: 'Restaurant_Management.zip', label: 'منصة إدارة المطاعم — إنتاج فقط (Web)', group: 'إنتاج نظيف (بدون تجريبي)', desc: 'منيو أخضر مع أحجام وإضافات وصور اختيارية + محفظة للعرض فقط + معلومات مطعم بدون وسائل تواصل عامة — خالي من التجريبي' },
    { file: 'Admin_Dashboard.zip', label: 'لوحة تحكم الأدمن — إنتاج فقط (Web)', group: 'إنتاج نظيف (بدون تجريبي)', desc: 'شحن مباشر للمحافظ بواسطة الأدمن فقط + إيصالات PDF + مراقبة المبيعات + تصنيفات المطاعم والمحافظات — خالي من التجريبي' },
    { file: 'mat3am-masr-backend.zip', label: 'السيرفر المشترك + Supabase — إنتاج فقط', group: 'إنتاج نظيف (بدون تجريبي)', desc: 'server.ts + shared-backend + supabase/schema.sql — شحن محافظ حصري للأدمن ومنع طلبات الشحن من المطاعم — بدون تجريبي' },
    { file: 'MAT3AM_MASR_COMPLETE_PROJECT.zip', label: 'المشروع الكامل — إنتاج فقط (Complete Project)', group: 'إنتاج نظيف (بدون تجريبي)', desc: 'الويب + Android + iOS + السيرفر + Supabase SQL — خالي تمامًا من الملفات والكود التجريبي' },
    { file: 'mat3am-masr-customer-web.zip', label: 'واجهة العميل منفصلة — Web (بدون تجريبي)', group: 'ملفات منفصلة (ويب وموبايل)', desc: 'كود موقع العميل فقط + أنواع البيانات المشتركة بدون تجريبي' },
    { file: 'mat3am-masr-customer-android.zip', label: 'تطبيق العميل منفصل — Android', group: 'ملفات منفصلة (ويب وموبايل)', desc: 'سورس Android Studio جاهز للعميل (ليس APK مجمّع — بدون تجريبي)' },
    { file: 'mat3am-masr-customer-ios.zip', label: 'تطبيق العميل منفصل — iOS (Xcode)', group: 'ملفات منفصلة (ويب وموبايل)', desc: 'سورس Xcode SwiftUI + WKWebView جاهز للعميل (ليس IPA مجمّع — بدون تجريبي)' },
    { file: 'mat3am-masr-restaurant-android.zip', label: 'تطبيق المطعم منفصل — Android', group: 'ملفات منفصلة (ويب وموبايل)', desc: 'سورس Android Studio جاهز للمطاعم (بدون تجريبي)' },
    { file: 'mat3am-masr-admin-android.zip', label: 'تطبيق الأدمن منفصل — Android', group: 'ملفات منفصلة (ويب وموبايل)', desc: 'سورس Android Studio جاهز للأدمن (بدون تجريبي)' },
    { file: 'MAT3AM_MASR_DEMO.zip', label: 'الملف التجريبي المنفصل (Demo Sandbox ZIP)', group: 'تجريبي منفصل (معزول)', desc: 'مركز التجربة + شرائط DemoBanner + قاعدة البيانات التجريبية المعزولة + مرجع مسارات /demo-api ودليل التشغيل' },
    { file: 'mat3am-masr-customer-code.txt', label: 'الكود النصي للعميل (TXT — بدون تجريبي)', group: 'أكواد نصية نظيفة', desc: 'كل كود العميل والـ Android في ملف نصي واحد بدون تجريبي' },
    { file: 'mat3am-masr-restaurant-code.txt', label: 'الكود النصي للمطاعم (TXT — بدون تجريبي)', group: 'أكواد نصية نظيفة', desc: 'كل كود منصة المطاعم في ملف نصي واحد بدون تجريبي' },
    { file: 'mat3am-masr-admin-code.txt', label: 'الكود النصي للأدمن (TXT — بدون تجريبي)', group: 'أكواد نصية نظيفة', desc: 'كل كود لوحة الأدمن في ملف نصي واحد بدون تجريبي' },
    { file: 'mat3am-masr-backend-code.txt', label: 'الكود النصي للسيرفر و Supabase (TXT — بدون تجريبي)', group: 'أكواد نصية نظيفة', desc: 'كل كود الخادم وملفات SQL في ملف نصي واحد بدون تجريبي' },
  ];
  const items = demoOnlyPublic ? allItems.filter((it) => it.file === 'MAT3AM_MASR_DEMO.zip') : allItems;

  const fmtSize = (bytes: number) =>
    bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(2)} MB` : `${(bytes / 1024).toFixed(1)} KB`;

  const rows = items
    .map((it) => {
      const fullPath = path.resolve(DOWNLOADS_DIR, it.file);
      if (!fs.existsSync(fullPath)) return '';
      const stat = fs.statSync(fullPath);
      const href = it.file.endsWith('.txt') ? `/downloads/${it.file}?dl=1` : `/downloads/${it.file}`;
      const isAll = it.file === 'mat3am-masr-all.zip';
      return `<div style="background:${isAll ? '#FFFBF7' : '#fff'};border:1px solid ${isAll ? '#B85A14' : '#E4E2DC'};border-radius:16px;padding:16px 20px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;">
        <div style="min-width:220px;flex:1;">
          <div style="font-size:11px;font-weight:700;color:#B85A14;margin-bottom:4px;">${it.group}</div>
          <div style="font-size:15px;font-weight:800;color:#111315;">${it.label}</div>
          <div style="font-size:12px;color:#5B5E63;margin-top:3px;">${it.desc}</div>
          <div style="font-size:11px;color:#6B7280;margin-top:4px;font-family:monospace;direction:ltr;text-align:right;">${it.file} · ${fmtSize(stat.size)}</div>
        </div>
        <a href="${href}" download="${it.file}" style="display:inline-flex;align-items:center;justify-content:center;padding:10px 18px;border-radius:10px;background:${isAll ? '#B85A14' : '#111315'};color:#fff;text-decoration:none;font-weight:700;font-size:13px;white-space:nowrap;">تحميل الآن</a>
      </div>`;
    })
    .join('\n');

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>مركز تحميل ملفات MAT3AM MASR</title></head>
<body style="margin:0;background:#F6F6F3;font-family:system-ui,-apple-system,'Segoe UI',Tahoma,sans-serif;color:#111315;">
<main style="max-width:860px;margin:0 auto;padding:32px 16px;">
  <h1 style="margin:0 0 6px;font-size:24px;font-weight:900;">مركز تحميل مشاريع MAT3AM MASR | مطاعم مصر</h1>
  <p style="margin:0 0 20px;font-size:14px;color:#5B5E63;line-height:1.7;">اضغط «تحميل الآن» أمام أي مشروع لتنزيل النسخة النظيفة والأحدث مباشرة (خالية من المفاتيح السرية وقاعدة البيانات الخاصة). لو بتفتح من جهاز آخر، يُنصح بتصدير المشروع إلى GitHub من زر GitHub في المحادثة.</p>
  <div style="display:flex;flex-direction:column;gap:12px;">${rows}</div>
  <p style="margin-top:24px;font-size:12px;color:#6B7280;">الروابط الرئيسية: ${
    demoOnlyPublic
      ? '<a href="/demo" style="color:#B85A14;">مركز التجربة المعزول</a> · <a href="/demo/customer" style="color:#B85A14;">العميل التجريبي</a> · <a href="/demo/restaurant" style="color:#B85A14;">المطعم التجريبي</a> · <a href="/demo/admin" style="color:#B85A14;">الإدارة التجريبية</a>'
      : '<a href="/" style="color:#B85A14;">تطبيق العميل</a> · <a href="/restaurant" style="color:#B85A14;">منصة المطاعم</a> · <a href="/admin" style="color:#B85A14;">لوحة الأدمن</a>'
  }</p>
</main></body></html>`);
});

app.get('/downloads/:filename', (req: Request, res: Response) => {
  const safeName = path.basename(String(req.params.filename || ''));
  if (!ALLOWED_DOWNLOAD_ARCHIVES.has(safeName)) {
    res.status(404).json({ error: 'الملف المطلوب غير متاح للتحميل.' });
    return;
  }
  if (demoOnlyPublic && safeName !== 'MAT3AM_MASR_DEMO.zip') {
    res.status(403).json({
      error: 'هذا الملف غير متاح للتحميل في النسخة العامة التجريبية.',
      code: 'DEMO_ONLY_PUBLIC',
    });
    return;
  }
  const resolved = path.resolve(DOWNLOADS_DIR, safeName);
  if (!resolved.startsWith(DOWNLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'الملف غير موجود على الخادم.' });
    return;
  }
  if (safeName.endsWith('.txt')) {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    if (req.query.dl === '1') {
      res.download(resolved, safeName);
    } else {
      res.sendFile(resolved);
    }
    return;
  }
  res.setHeader('Content-Type', 'application/zip');
  res.download(resolved, safeName);
});

// Serve src/assets/images and public PWA assets in both dev and prod safely
app.use('/src/assets/images', express.static(path.resolve(__dirname, 'src/assets/images')));
app.use(
  express.static(path.resolve(__dirname, 'public'), {
    setHeaders: (res, filePath) => {
      if (filePath.endsWith('.webmanifest')) {
        res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
      } else if (filePath.endsWith('admin-sw.js')) {
        res.setHeader('Service-Worker-Allowed', '/admin');
        res.setHeader('Cache-Control', 'no-cache');
      } else if (filePath.endsWith('restaurant-sw.js')) {
        res.setHeader('Service-Worker-Allowed', '/restaurant');
        res.setHeader('Cache-Control', 'no-cache');
      }
    },
  })
);

// WebSocket hub — strictly authenticated via single-use short-lived tickets (never raw session tokens in URL)
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

interface SocketMeta {
  ws: WebSocket;
  sessionToken: string;
  userId: string;
  role: UserRole;
  channel: WsChannel;
  mode: 'live' | 'demo';
  restaurantId?: string;
}

const clients = new Set<SocketMeta>();

function closeSocketsForMode(mode: 'live' | 'demo'): void {
  for (const client of Array.from(clients)) {
    if (client.mode === mode) {
      try {
        client.ws.close(4001, 'Session reset');
      } catch {
        // ignore
      }
      clients.delete(client);
    }
  }
}

wss.on('connection', (ws, req) => {
  const url = new URL(req.url || '/ws', `http://localhost:${PORT}`);
  // Reject any attempt to pass raw session tokens via URL query string
  if (url.searchParams.has('token')) {
    ws.close(4001, 'Use single-use ticket');
    return;
  }
  const ticket = url.searchParams.get('ticket');
  const verified = consumeWsTicket(ticket);
  if (!verified) {
    ws.close(4001, 'Unauthorized');
    return;
  }
  if (demoOnlyPublic && verified.mode !== 'demo') {
    ws.close(4003, 'Demo mode only');
    return;
  }

  const meta: SocketMeta = {
    ws,
    sessionToken: verified.sessionToken,
    userId: verified.userId,
    role: verified.role,
    channel: verified.channel,
    mode: verified.mode,
    restaurantId: verified.restaurantId,
  };
  clients.add(meta);

  ws.send(
    JSON.stringify({
      event: 'ws:connected',
      payload: { channel: meta.channel, mode: meta.mode, time: new Date().toISOString() },
    })
  );

  ws.on('close', () => {
    clients.delete(meta);
  });
  ws.on('error', () => {
    clients.delete(meta);
  });
});

function broadcastEvent(
  event: string,
  payload: unknown,
  scope?: { restaurantId?: string; userId?: string; channels?: WsChannel[]; mode?: SocketMeta['mode'] }
): void {
  const targetMode: SocketMeta['mode'] = scope?.mode || (isDemoMode() ? 'demo' : 'live');
  const isPrivateOrderOrNotification =
    event === 'order:created' ||
    event === 'order:updated' ||
    event === 'notification:created' ||
    event === 'complaint:updated';
  const isPrivateRestaurantOnly = event === 'ledger:updated';
  const isRestaurantScopedCatalog = event === 'menu:updated';
  const message = JSON.stringify({ event, payload, at: new Date().toISOString() });

  for (const client of Array.from(clients)) {
    if (client.ws.readyState !== WebSocket.OPEN) {
      clients.delete(client);
      continue;
    }
    if (client.mode !== targetMode) continue;

    // Immediately disconnect sockets whose session expired or was revoked
    if (!getSessionAnyMode(client.sessionToken)) {
      try {
        client.ws.close(4001, 'Session expired');
      } catch {
        // ignore
      }
      clients.delete(client);
      continue;
    }

    if (scope?.channels && !scope.channels.includes(client.channel)) continue;

    if (client.channel === 'admin') {
      client.ws.send(message);
      continue;
    }

    if (client.channel === 'restaurant') {
      if (isPrivateOrderOrNotification || isPrivateRestaurantOnly || isRestaurantScopedCatalog) {
        if (!scope?.restaurantId || !client.restaurantId || client.restaurantId !== scope.restaurantId) {
          continue;
        }
      }
      client.ws.send(message);
      continue;
    }

    if (client.channel === 'customer') {
      if (isPrivateRestaurantOnly) {
        continue;
      }
      if (isPrivateOrderOrNotification) {
        if (!scope?.userId || !client.userId || client.userId !== scope.userId) {
          continue;
        }
      }
      client.ws.send(message);
    }
  }
}

function addNotification(entry: Omit<NotificationItem, 'id' | 'read' | 'createdAt'>): NotificationItem {
  const item: NotificationItem = {
    ...entry,
    id: uid('ntf'),
    read: false,
    createdAt: new Date().toISOString(),
  };
  db.notifications.unshift(item);
  if (db.notifications.length > 200) db.notifications = db.notifications.slice(0, 200);
  const channels: WsChannel[] | undefined =
    item.audience === 'all' ? undefined : [item.audience as WsChannel];
  broadcastEvent('notification:created', item, {
    restaurantId: item.restaurantId,
    userId: item.targetUserId,
    channels,
  });
  return item;
}

function addAudit(
  actor: UserRecord | { id: string; name: string; role: UserRole },
  action: string,
  entityType: string,
  entityId: string,
  details: string
): void {
  db.auditLogs.unshift({
    id: uid('aud'),
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    action,
    entityType,
    entityId,
    details,
    createdAt: new Date().toISOString(),
  });
  if (db.auditLogs.length > 300) db.auditLogs = db.auditLogs.slice(0, 300);
}

// Auth middleware
interface AuthedRequest extends Request {
  authUser?: UserRecord;
  authToken?: string;
}

function attachUser(req: AuthedRequest, _res: Response, next: NextFunction): void {
  const token = parseBearerToken(req.headers.authorization);
  if (!token) {
    next();
    return;
  }
  const session = getSessionSafe(token);
  if (!session) {
    next();
    return;
  }
  const user = db.users.find((u) => u.id === session.userId);
  if (user && !user.isRestricted) {
    req.authUser = user;
    req.authToken = token;
  }
  next();
}

import { getSession as getSessionSafe } from './shared-backend/auth.ts';
app.use(attachUser);

function requireAuth(roles?: UserRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ error: 'يرجى تسجيل الدخول أولاً للمتابعة.' });
      return;
    }
    if (roles && !roles.includes(req.authUser.role)) {
      res.status(403).json({ error: 'ليست لديك الصلاحية لتنفيذ هذا الإجراء.' });
      return;
    }
    next();
  };
}

// Validation & security helpers
const ALLOWED_MIME = new Map<string, string>([
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp'],
]);

function detectImageMagicBytes(
  buffer: Buffer
): { mime: 'image/jpeg' | 'image/png' | 'image/webp'; ext: '.jpg' | '.png' | '.webp' } | null {
  if (!buffer || buffer.length < 12) return null;
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mime: 'image/jpeg', ext: '.jpg' };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { mime: 'image/png', ext: '.png' };
  }
  // WebP: "RIFF"...."WEBP"
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mime: 'image/webp', ext: '.webp' };
  }
  return null;
}

function isCouponExpired(expiresAt?: string, now = new Date()): boolean {
  if (!expiresAt || !expiresAt.trim()) return true;
  const trimmed = expiresAt.trim();
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? Date.parse(`${trimmed}T23:59:59.999Z`)
    : Date.parse(trimmed);
  if (Number.isNaN(parsed)) return true;
  return now.getTime() > parsed;
}

function isDateStarted(startsAt?: string, now = new Date()): boolean {
  if (!startsAt || !startsAt.trim()) return true;
  const trimmed = startsAt.trim();
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? Date.parse(`${trimmed}T00:00:00.000Z`)
    : Date.parse(trimmed);
  if (Number.isNaN(parsed)) return true;
  return now.getTime() >= parsed;
}

function isValidDateString(value?: string): boolean {
  if (!value || !value.trim()) return false;
  const trimmed = value.trim();
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? Date.parse(`${trimmed}T12:00:00.000Z`)
    : Date.parse(trimmed);
  return !Number.isNaN(parsed);
}

function isCouponApplicableToRestaurant(coupon: Coupon, restaurantId?: string): boolean {
  const scope = coupon.scope || (coupon.applicableRestaurantIds && coupon.applicableRestaurantIds.length > 0 ? 'specific' : 'all');
  if (scope === 'all') return true;
  if (!restaurantId) return false;
  return Array.isArray(coupon.applicableRestaurantIds) && coupon.applicableRestaurantIds.includes(restaurantId);
}

function isOfferCurrentlyActive(offer: Offer, now = new Date()): boolean {
  return offer.isActive && isDateStarted(offer.startsAt, now) && !isCouponExpired(offer.expiresAt, now);
}

function isOfferApplicableToRestaurant(offer: Offer, restaurantId: string): boolean {
  if (offer.scope === 'all') return true;
  return Array.isArray(offer.restaurantIds) && offer.restaurantIds.includes(restaurantId);
}

function evaluateCouponForOrder(params: {
  code: string;
  subtotal: number;
  restaurantId?: string;
  customerId?: string;
}):
  | {
      ok: true;
      coupon: Coupon;
      discountAmount: number;
      fundingSource: DiscountFundingSource;
      platformSharePercent: number;
    }
  | { ok: false; status: number; error: string } {
  const normalizedCode = params.code.trim().toUpperCase();
  const coupon = db.coupons.find((c) => c.code.toUpperCase() === normalizedCode);
  if (!coupon) {
    return { ok: false, status: 404, error: 'كود الخصم غير موجود. تأكد من كتابته بشكل صحيح.' };
  }
  if (!coupon.isActive) {
    return { ok: false, status: 400, error: 'هذا الكوبون موقوف حاليًا وغير قابل للاستخدام.' };
  }
  if (!isDateStarted(coupon.startsAt)) {
    return { ok: false, status: 400, error: `هذا الكوبون غير سارٍ بعد. يبدأ في ${coupon.startsAt}.` };
  }
  if (isCouponExpired(coupon.expiresAt)) {
    return { ok: false, status: 400, error: 'انتهت صلاحية هذا الكوبون.' };
  }
  if (coupon.usedCount >= coupon.usageLimit) {
    return { ok: false, status: 400, error: 'تم استنفاد الحد الأقصى لاستخدام هذا الكوبون.' };
  }
  if (params.restaurantId && !isCouponApplicableToRestaurant(coupon, params.restaurantId)) {
    return { ok: false, status: 400, error: 'هذا الكوبون غير متاح لهذا المطعم. يرجى اختيار مطعم مشارك في العرض.' };
  }
  if (params.customerId) {
    const customerOrders = db.orders.filter(
      (o) => o.customerId === params.customerId && o.status !== 'cancelled' && o.status !== 'rejected'
    );
    if (coupon.firstOrderOnly && customerOrders.length > 0) {
      return { ok: false, status: 400, error: 'هذا الكوبون مخصص لأول طلب فقط.' };
    }
    if (coupon.maxUsagePerCustomer && coupon.maxUsagePerCustomer > 0) {
      const usedByCustomer = customerOrders.filter(
        (o) => o.couponCode?.toUpperCase() === normalizedCode
      ).length;
      if (usedByCustomer >= coupon.maxUsagePerCustomer) {
        return {
          ok: false,
          status: 400,
          error: `وصلت للحد الأقصى لاستخدام هذا الكوبون (${coupon.maxUsagePerCustomer} مرة لكل عميل).`,
        };
      }
    }
  }
  if (params.subtotal < coupon.minOrder) {
    return {
      ok: false,
      status: 400,
      error: `الحد الأدنى للطلب لتطبيق هذا الكوبون هو ${coupon.minOrder} ج.م.`,
    };
  }
  const rawDiscount =
    coupon.discountType === 'percentage'
      ? (params.subtotal * coupon.discountValue) / 100
      : coupon.discountValue;
  const effectiveCap =
    coupon.discountType === 'percentage' && coupon.maxDiscount > 0
      ? coupon.maxDiscount
      : params.subtotal;
  const discountAmount = roundMoney(Math.max(0, Math.min(rawDiscount, effectiveCap, params.subtotal)));
  const fundingSource: DiscountFundingSource = coupon.fundingSource || (coupon.createdByRole === 'restaurant' ? 'restaurant' : 'platform');
  const platformSharePercent =
    fundingSource === 'shared'
      ? Math.max(0, Math.min(100, Number(coupon.platformSharePercent ?? 50)))
      : fundingSource === 'platform'
        ? 100
        : 0;
  return { ok: true, coupon, discountAmount, fundingSource, platformSharePercent };
}

function getOptionalAuthUser(req: Request): UserRecord | undefined {
  const token = parseBearerToken(req.headers.authorization);
  if (!token) return undefined;
  const session = getSessionAnyMode(token);
  if (!session || session.mode !== (isDemoMode() ? 'demo' : 'live')) return undefined;
  return db.users.find((u) => u.id === session.userId);
}

function computeBestOfferForOrder(
  restaurantId: string,
  items: Array<{ menuItemId: string; category: string; lineTotal: number }>
): { offer: Offer; discountAmount: number } | null {
  const activeOffers = (db.offers || []).filter(
    (o) => isOfferCurrentlyActive(o) && isOfferApplicableToRestaurant(o, restaurantId)
  );
  let best: { offer: Offer; discountAmount: number } | null = null;
  for (const offer of activeOffers) {
    let eligibleSubtotal = 0;
    for (const line of items) {
      const matchItem = !offer.menuItemIds?.length || offer.menuItemIds.includes(line.menuItemId);
      const matchCategory = !offer.categoryName || offer.categoryName === line.category;
      if (matchItem && matchCategory) {
        eligibleSubtotal += line.lineTotal;
      }
    }
    if (eligibleSubtotal <= 0) continue;
    const raw =
      offer.discountType === 'percentage'
        ? (eligibleSubtotal * offer.discountValue) / 100
        : offer.discountValue;
    const disc = roundMoney(Math.min(raw, eligibleSubtotal));
    if (disc > 0 && (!best || disc > best.discountAmount)) {
      best = { offer, discountAmount: disc };
    }
  }
  return best;
}

function createLimiter(windowMs: number, max: number, message: string) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: message },
  });
}

// Balanced rate limits to stop abuse without blocking normal users or shared NAT IPs
const loginLimiter = createLimiter(
  15 * 60 * 1000,
  25,
  'تم تجاوز الحد المسموح به لمحاولات تسجيل الدخول. يرجى المحاولة بعد قليل.'
);
const registerLimiter = createLimiter(
  60 * 60 * 1000,
  10,
  'تم تجاوز الحد المسموح به لإنشاء الحسابات الجديدة. يرجى المحاولة بعد ساعة.'
);
const claimLimiter = createLimiter(
  15 * 60 * 1000,
  10,
  'تم تجاوز الحد المسموح به لمحاولات التفعيل. يرجى المحاولة بعد ١٥ دقيقة.'
);
const uploadLimiter = createLimiter(
  15 * 60 * 1000,
  30,
  'تم تجاوز الحد المسموح به لرفع الصور مؤقتًا. يرجى المحاولة بعد قليل.'
);
const couponValidateLimiter = createLimiter(
  15 * 60 * 1000,
  40,
  'تم تجاوز الحد المسموح به للتحقق من الكوبونات. يرجى المحاولة بعد قليل.'
);

const uploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 6 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIME.has(file.mimetype)) {
      cb(new Error('صيغة الصورة غير مدعومة. الصيغ المسموحة: JPEG و PNG و WebP فقط.'));
      return;
    }
    cb(null, true);
  },
});

// ============================================================
// DEMO SANDBOX ENDPOINTS (strictly unavailable on live /api/*)
// ============================================================
app.get('/api/demo/info', (_req, res) => {
  if (!isDemoMode()) {
    res.status(404).json({ error: 'غير متاح خارج النسخة التجريبية.' });
    return;
  }
  res.json({
    ok: true,
    mode: 'demo',
    demoOnlyPublic,
    counts: {
      restaurants: db.restaurants.length,
      menuItems: db.menuItems.length,
      orders: db.orders.length,
      coupons: db.coupons.length,
    },
    coupons: db.coupons
      .filter((c) => c.isActive && !isCouponExpired(c.expiresAt))
      .map((c) => ({ code: c.code, title: c.title, minOrder: c.minOrder })),
    accounts: {
      customer: { email: 'customer@demo.mat3ammasr.com', name: 'كريم عبد الرحمن (تجريبي)' },
      restaurant: { email: 'restaurant@demo.mat3ammasr.com', name: 'حرافيش النيل للمشويات' },
      admin: { email: 'admin@demo.mat3ammasr.com', name: 'مدير المنصة (تجريبي)' },
    },
  });
});

app.post('/api/demo/auto-login', (req, res) => {
  if (!isDemoMode()) {
    res.status(404).json({ error: 'غير متاح خارج النسخة التجريبية.' });
    return;
  }
  const roleParam = String(req.body?.role || '');
  const targetUser =
    roleParam === 'admin'
      ? db.users.find((u) => u.role === 'admin')
      : roleParam === 'restaurant'
      ? db.users.find((u) => u.role === 'restaurant_owner')
      : roleParam === 'customer'
      ? db.users.find((u) => u.role === 'customer')
      : undefined;

  if (!targetUser) {
    res.status(400).json({ error: 'نوع الحساب التجريبي غير صالح.' });
    return;
  }
  const token = issueSession(targetUser);
  res.json({ token, user: sanitizeUser(targetUser), mode: 'demo' });
});

app.post('/api/demo/reset', (_req, res) => {
  if (!isDemoMode()) {
    res.status(404).json({ error: 'غير متاح خارج النسخة التجريبية.' });
    return;
  }
  revokeAllDemoSessions();
  const fresh = resetDemoDatabase();
  broadcastEvent('demo:reset', { at: new Date().toISOString() }, { mode: 'demo' });
  closeSocketsForMode('demo');
  res.json({
    ok: true,
    counts: {
      restaurants: fresh.restaurants.length,
      menuItems: fresh.menuItems.length,
      orders: fresh.orders.length,
      coupons: fresh.coupons.length,
    },
  });
});

// ============================================================
// HEALTH & SETUP STATUS
// ============================================================
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    mode: isDemoMode() ? 'demo' : 'live',
    service: isDemoMode() ? 'مطاعم مصر - النسخة التجريبية المعزولة' : 'مطاعم مصر - الخادم المركزي',
    driverSystemEnabled: false,
    electronicPaymentMode: db.paymentConfig.mode,
    electronicPaymentEnabled: db.paymentConfig.electronicEnabled,
  });
});

app.get('/api/auth/setup-status', (_req, res) => {
  const hasAdmin = db.users.some((u) => u.role === 'admin');
  const hasRestaurantOwner = db.users.some((u) => u.role === 'restaurant_owner');
  const adminSetupConfigured = Boolean(getConfiguredAdminEnv());
  res.json({
    hasAdmin,
    hasRestaurantOwner,
    adminEnvOverride: adminSetupConfigured,
    adminSetupConfigured,
  });
});

// ============================================================
// AUTHENTICATION ROUTES
// ============================================================
const registerSchema = z.object({
  name: z.string().min(2).max(80),
  email: z.string().email().max(120),
  phone: z.string().min(8).max(20),
  password: z.string().min(6).max(128),
});

app.post('/api/auth/register', registerLimiter, (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'يرجى التأكد من صحة الاسم والبريد الإلكتروني ورقم الهاتف وكلمة المرور (٦ أحرف على الأقل).' });
    return;
  }
  const emailLower = parsed.data.email.trim().toLowerCase();
  if (db.users.some((u) => u.email.toLowerCase() === emailLower)) {
    res.status(409).json({ error: 'هذا البريد الإلكتروني مسجل بالفعل.' });
    return;
  }
  const { hash, salt } = hashPassword(parsed.data.password);
  const newUser: UserRecord = {
    id: uid('usr'),
    name: parsed.data.name.trim(),
    email: emailLower,
    phone: parsed.data.phone.trim(),
    role: 'customer',
    passwordHash: hash,
    passwordSalt: salt,
    loyaltyPoints: 120,
    membershipTier: 'برونزي',
    favoriteRestaurantIds: ['rest_nil_grill'],
    addresses: [
      {
        id: uid('addr'),
        label: 'المنزل',
        city: 'القاهرة',
        area: 'المعادي',
        street: 'شارع ٩',
        building: '١٤',
        apartment: '٣',
        isDefault: true,
      },
    ],
    isRestricted: false,
    createdAt: new Date().toISOString(),
  };
  db.users.push(newUser);
  saveDatabase();
  const token = issueSession(newUser);
  res.status(201).json({ token, user: sanitizeUser(newUser) });
});

const claimSchema = z.object({
  name: z.string().min(2).max(80),
  email: z.string().email().max(120),
  phone: z.string().min(8).max(20).optional(),
  password: z.string().min(6).max(128),
  restaurantId: z.string().optional(),
  accessCode: z.string().max(40).optional(),
  adminPasscode: z.string().max(128).optional(),
});

app.post('/api/auth/claim-admin', claimLimiter, (req, res) => {
  if (db.users.some((u) => u.role === 'admin')) {
    res.status(403).json({ error: 'تم إعداد حساب المدير الرئيسي بالفعل. يرجى تسجيل الدخول.' });
    return;
  }
  const configuredAdmin = getConfiguredAdminEnv();
  if (!configuredAdmin) {
    res.status(403).json({
      error: 'تهيئة المدير الرئيسي مغلقة حاليًا. يرجى ضبط ADMIN_EMAIL وADMIN_PASSCODE على السيرفر أولًا.',
    });
    return;
  }
  const parsed = claimSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'يرجى إدخال بيانات المدير بشكل صحيح (كلمة المرور ٦ أحرف على الأقل).' });
    return;
  }
  const submittedPasscode = (parsed.data.adminPasscode || '').trim();
  if (!submittedPasscode) {
    res.status(400).json({ error: 'يرجى إدخال رمز التهيئة الإداري المطلوب.' });
    return;
  }
  const emailLower = parsed.data.email.trim().toLowerCase();
  if (!verifyAdminEnvCredentials(emailLower, submittedPasscode)) {
    res.status(403).json({ error: 'بيانات تهيئة المدير الرئيسي غير مصرح بها.' });
    return;
  }
  if (db.users.some((u) => u.email.toLowerCase() === emailLower)) {
    res.status(409).json({ error: 'هذا البريد الإلكتروني مرتبط بحساب موجود بالفعل.' });
    return;
  }
  const { hash, salt } = hashPassword(parsed.data.password);
  const admin: UserRecord = {
    id: uid('adm'),
    name: parsed.data.name.trim(),
    email: configuredAdmin.email,
    phone: parsed.data.phone?.trim() || '01000000000',
    role: 'admin',
    passwordHash: hash,
    passwordSalt: salt,
    loyaltyPoints: 0,
    membershipTier: 'بلاتيني',
    favoriteRestaurantIds: [],
    addresses: [],
    isRestricted: false,
    createdAt: new Date().toISOString(),
  };
  db.users.push(admin);
  addAudit(admin, 'admin_claimed', 'user', admin.id, 'تم تفعيل حساب المدير الرئيسي الأول بعد التحقق من تصريح السيرفر.');
  saveDatabase();
  const token = issueSession(admin);
  res.status(201).json({ token, user: sanitizeUser(admin) });
});

app.post('/api/auth/claim-restaurant', claimLimiter, (req, res) => {
  const parsed = claimSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'يرجى إدخال بيانات حساب المطعم بشكل صحيح.' });
    return;
  }
  const submittedCode = (parsed.data.accessCode || '').trim().toUpperCase();
  if (submittedCode.length < 4) {
    res.status(400).json({ error: 'يرجى إدخال كود التفعيل الصادر من الإدارة.' });
    return;
  }
  // Automatically identify the restaurant solely from its unique access code (no restaurant selector needed).
  // Compare against every restaurant in constant time to avoid timing leaks.
  let matchedRestaurant: Restaurant | undefined;
  for (const candidate of db.restaurants) {
    const expectedCode = (candidate.accessCode || '').trim().toUpperCase();
    if (expectedCode && safeStringEqual(submittedCode, expectedCode)) {
      matchedRestaurant = candidate;
    }
  }
  if (!matchedRestaurant) {
    res.status(403).json({
      error: 'كود التفعيل غير صحيح. يرجى استلام الكود الخاص بمطعمك من إدارة المنصة.',
    });
    return;
  }
  const restaurant = matchedRestaurant;
  if (restaurant.accessCodeUsed) {
    res.status(403).json({
      error: 'تم استخدام كود التفعيل هذا بالفعل. اطلب من الإدارة إصدار كود جديد أو سجّل الدخول.',
    });
    return;
  }
  const emailLower = parsed.data.email.trim().toLowerCase();
  if (db.users.some((u) => u.email.toLowerCase() === emailLower)) {
    res.status(409).json({ error: 'هذا البريد الإلكتروني مسجل بالفعل. يرجى تسجيل الدخول.' });
    return;
  }
  if (db.users.some((u) => u.role === 'restaurant_owner' && u.restaurantId === restaurant.id)) {
    res.status(403).json({ error: 'تم تفعيل حساب مالك هذا المطعم بالفعل. يرجى تسجيل الدخول.' });
    return;
  }
  const { hash, salt } = hashPassword(parsed.data.password);
  const now = new Date().toISOString();
  const owner: UserRecord = {
    id: uid('own'),
    name: parsed.data.name.trim(),
    email: emailLower,
    phone: parsed.data.phone?.trim() || restaurant.branches[0]?.phone || '01001234561',
    role: 'restaurant_owner',
    restaurantId: restaurant.id,
    permissions: ['orders', 'menu', 'images', 'branches', 'finance', 'employees'],
    passwordHash: hash,
    passwordSalt: salt,
    loyaltyPoints: 0,
    membershipTier: 'برونزي',
    favoriteRestaurantIds: [],
    addresses: [],
    isRestricted: false,
    createdAt: now,
  };
  restaurant.ownerUserId = owner.id;
  restaurant.accessCodeUsed = true;
  restaurant.accessCodeUsedAt = now;
  restaurant.accessCodeUsedByEmail = emailLower;
  db.users.push(owner);
  addAudit(
    owner,
    'restaurant_owner_claimed',
    'restaurant',
    restaurant.id,
    `تم تفعيل حساب مالك المطعم بكود الإدارة: ${restaurant.name}`
  );
  saveDatabase();
  const token = issueSession(owner);
  res.status(201).json({ token, user: sanitizeUser(owner) });
});

const loginSchema = z.object({
  email: z.string().email().max(120),
  password: z.string().min(1).max(128),
  portal: z.enum(['customer', 'restaurant', 'admin']).optional(),
});

app.post('/api/auth/login', loginLimiter, (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'يرجى إدخال البريد الإلكتروني وكلمة المرور.' });
    return;
  }
  const emailLower = parsed.data.email.trim().toLowerCase();
  const user = db.users.find((u) => u.email.toLowerCase() === emailLower);

  // Env ADMIN_PASSCODE override is strictly bound to ADMIN_EMAIL using timingSafeEqual
  if (parsed.data.portal === 'admin' && getConfiguredAdminEnv()) {
    const envVerified = verifyAdminEnvCredentials(emailLower, parsed.data.password);
    if (envVerified) {
      const existingAdmin = db.users.find((u) => u.role === 'admin');
      if (existingAdmin) {
        if (!safeStringEqual(existingAdmin.email.trim().toLowerCase(), emailLower)) {
          res.status(403).json({ error: 'بيانات الدخول غير مصرح بها لحساب المدير الحالي.' });
          return;
        }
        if (existingAdmin.isRestricted) {
          res.status(403).json({ error: 'تم تقييد هذا الحساب. يرجى التواصل مع دعم مطاعم مصر.' });
          return;
        }
        const token = issueSession(existingAdmin);
        res.json({ token, user: sanitizeUser(existingAdmin) });
        return;
      }
      if (user) {
        res.status(409).json({ error: 'هذا البريد الإلكتروني مرتبط بحساب موجود بالفعل.' });
        return;
      }
      const configuredAdmin = getConfiguredAdminEnv()!;
      const { hash, salt } = hashPassword(parsed.data.password);
      const admin: UserRecord = {
        id: uid('adm'),
        name: 'المدير الرئيسي',
        email: configuredAdmin.email,
        phone: '01000000000',
        role: 'admin',
        passwordHash: hash,
        passwordSalt: salt,
        loyaltyPoints: 0,
        membershipTier: 'بلاتيني',
        favoriteRestaurantIds: [],
        addresses: [],
        isRestricted: false,
        createdAt: new Date().toISOString(),
      };
      db.users.push(admin);
      addAudit(admin, 'admin_claimed', 'user', admin.id, 'تم تهيئة حساب المدير الرئيسي الأول عبر متغيرات السيرفر.');
      saveDatabase();
      const token = issueSession(admin);
      res.json({ token, user: sanitizeUser(admin) });
      return;
    }
  }

  if (!user || !verifyPassword(parsed.data.password, user.passwordHash, user.passwordSalt)) {
    res.status(401).json({ error: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.' });
    return;
  }
  if (user.isRestricted) {
    res.status(403).json({ error: 'تم تقييد هذا الحساب. يرجى التواصل مع دعم مطاعم مصر.' });
    return;
  }
  if (parsed.data.portal === 'admin' && user.role !== 'admin') {
    res.status(403).json({ error: 'هذا الحساب غير مخول للدخول إلى لوحة الإدارة الرئيسية.' });
    return;
  }
  if (
    parsed.data.portal === 'restaurant' &&
    !['restaurant_owner', 'restaurant_manager', 'restaurant_staff'].includes(user.role)
  ) {
    res.status(403).json({ error: 'هذا الحساب غير مرتبط ببوابة المطاعم.' });
    return;
  }
  const token = issueSession(user);
  res.json({ token, user: sanitizeUser(user) });
});

app.post('/api/auth/logout', (req: AuthedRequest, res) => {
  revokeSession(req.authToken);
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth(), (req: AuthedRequest, res) => {
  res.json({ user: sanitizeUser(req.authUser!) });
});

app.post('/api/ws-ticket', requireAuth(), (req: AuthedRequest, res) => {
  const token = parseBearerToken(req.headers.authorization);
  const issued = token ? issueWsTicket(token) : null;
  if (!issued) {
    res.status(401).json({ error: 'تعذر إصدار تذكرة الاتصال اللحظي. يرجى إعادة تسجيل الدخول.' });
    return;
  }
  res.json(issued);
});

// ============================================================
// PUBLIC CATALOG (CUSTOMER APP)
// ============================================================
app.get('/api/public/restaurant-categories', (_req, res) => {
  res.json({
    categories: getSortedRestaurantCategories(true),
  });
});

app.get('/api/public/home', (req, res) => {
  const area = String(req.query.area || '').trim();
  const activeRestaurants = db.restaurants.filter((r) => {
    if (r.status !== 'active') return false;
    if (!area || area === 'الكل') return true;
    return r.branches.some((b) => b.area === area || b.deliveryAreas.includes(area));
  });

  const featuredItems = db.menuItems
    .map(normalizeMenuItem)
    .filter(
      (m) =>
        m.isFeatured &&
        m.isActive !== false &&
        !m.isSoldOut &&
        m.isAvailable &&
        activeRestaurants.some((r) => r.id === m.restaurantId)
    );

  const activeOffers = (db.offers || []).filter(
    (o) =>
      isOfferCurrentlyActive(o) &&
      (o.scope === 'all' || activeRestaurants.some((r) => o.restaurantIds.includes(r.id)))
  );

  const restaurantCategories = getSortedRestaurantCategories(true);
  const governorates = (db.governorates || [])
    .filter((g) => g.isActive)
    .sort((a, b) => a.displayOrder - b.displayOrder);

  res.json({
    banners: db.banners.filter((b) => b.isActive).sort((a, b) => a.order - b.order),
    restaurants: activeRestaurants.map(sanitizePublicRestaurant),
    featuredItems,
    restaurantCategories,
    governorates,
    categories: restaurantCategories.length > 0 ? restaurantCategories.map((c) => c.nameAr) : db.settings.restaurantCategories,
    foodCategories: db.settings.foodCategories,
    serviceAreas: db.settings.serviceAreas,
    timezone: CAIRO_TIMEZONE,
    coupons: db.coupons.filter(
      (c) => c.isActive && isDateStarted(c.startsAt) && !isCouponExpired(c.expiresAt)
    ),
    offers: activeOffers,
    featuredOffers: activeOffers.filter((o) => o.isFeatured),
    paymentMethods: getAvailableCheckoutPaymentMethods(db.paymentConfig),
    paymentConfigSummary: {
      mode: db.paymentConfig.mode,
      electronicEnabled: db.paymentConfig.electronicEnabled,
      displayLabel: db.paymentConfig.displayLabel,
      unavailableMessage: db.paymentConfig.unavailableMessage,
    },
    serviceFeeAmount: 0,
    reviews: db.reviews.slice(0, 20),
  });
});

app.get('/api/public/restaurants', (req, res) => {
  const search = String(req.query.search || '').trim().toLowerCase();
  const category = String(req.query.category || '').trim();
  const categoryId = String(req.query.categoryId || '').trim();
  const area = String(req.query.area || '').trim();
  const minRating = Number(req.query.minRating || 0);
  const priceTier = String(req.query.priceTier || '').trim();
  const sort = String(req.query.sort || 'rating');

  // Keep closed restaurants visible in search results (only exclude admin non-active restaurants)
  let list = db.restaurants.filter((r) => r.status === 'active');
  if (categoryId && categoryId !== 'all') {
    list = list.filter((r) => getRestaurantCategoryIds(r).includes(categoryId));
  } else if (category && category !== 'الكل') {
    list = list.filter((r) => {
      const catInfo = enrichRestaurantCategories(r);
      return (
        r.category === category ||
        r.categoryId === category ||
        catInfo.categoryIds.includes(category) ||
        catInfo.categoryNamesAr.includes(category)
      );
    });
  }
  const governorateId = String(req.query.governorateId || '').trim();
  if (governorateId && governorateId !== 'all') {
    list = list.filter((r) => r.governorateId === governorateId || r.governorate === governorateId || r.city === governorateId);
  }
  if (area && area !== 'الكل') {
    list = list.filter((r) => r.branches.some((b) => b.area === area || b.deliveryAreas.includes(area) || b.city === area));
  }
  if (minRating > 0) {
    list = list.filter((r) => r.rating >= minRating);
  }
  if (priceTier && priceTier !== 'الكل') {
    list = list.filter((r) => r.priceTier === priceTier);
  }
  if (search) {
    list = list.filter((r) => {
      const catInfo = enrichRestaurantCategories(r);
      const restMatch =
        r.name.toLowerCase().includes(search) ||
        r.category.toLowerCase().includes(search) ||
        catInfo.categoryNamesAr.some((c) => c.toLowerCase().includes(search)) ||
        r.description.toLowerCase().includes(search) ||
        r.cuisineTags.some((t) => t.toLowerCase().includes(search));
      const itemMatch = db.menuItems.some(
        (m) => m.restaurantId === r.id && (m.name.toLowerCase().includes(search) || m.description.toLowerCase().includes(search))
      );
      return restMatch || itemMatch;
    });
  }

  if (sort === 'delivery') list.sort((a, b) => a.deliveryFee - b.deliveryFee);
  else if (sort === 'time') list.sort((a, b) => a.prepMinutes - b.prepMinutes);
  else if (sort === 'newest') list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  else list.sort((a, b) => b.rating - a.rating);

  res.json({ restaurants: list.map(sanitizePublicRestaurant), timezone: CAIRO_TIMEZONE });
});

app.get('/api/public/restaurants/:id', (req, res) => {
  const restaurant = db.restaurants.find((r) => r.id === req.params.id && r.status === 'active');
  if (!restaurant) {
    res.status(404).json({ error: 'المطعم غير متاح حاليًا.' });
    return;
  }
  const menuItems = db.menuItems
    .filter((m) => m.restaurantId === restaurant.id)
    .map(normalizeMenuItem)
    .filter((m) => m.isActive !== false);
  const menuCategories = getRestaurantMenuCategories(restaurant);
  const reviews = db.reviews.filter((rv) => rv.restaurantId === restaurant.id);
  const offers = (db.offers || []).filter(
    (o) => isOfferCurrentlyActive(o) && isOfferApplicableToRestaurant(o, restaurant.id)
  );
  const coupons = db.coupons.filter(
    (c) =>
      c.isActive &&
      isDateStarted(c.startsAt) &&
      !isCouponExpired(c.expiresAt) &&
      isCouponApplicableToRestaurant(c, restaurant.id)
  );
  res.json({
    restaurant: sanitizePublicRestaurant(restaurant),
    menuItems,
    menuCategories,
    reviews,
    offers,
    coupons,
  });
});

app.get('/api/public/sync-status', (_req, res) => {
  const status = getSupabaseConfigStatus();
  res.json({
    storageMode: isDemoMode() ? 'demo_isolated' : status.storageMode,
    supabaseConfigured: status.configured,
    missingEnvVars: status.missingEnvVars,
    storageBucket: status.storageBucket,
    realtimeTransport: status.realtimeTransport,
  });
});

app.post('/api/public/coupons/validate', couponValidateLimiter, (req, res) => {
  const code = String(req.body?.code || '').trim().toUpperCase();
  const subtotal = Number(req.body?.subtotal || 0);
  const restaurantId = req.body?.restaurantId ? String(req.body.restaurantId).trim() : undefined;
  const authUser = getOptionalAuthUser(req);
  const result = evaluateCouponForOrder({
    code,
    subtotal,
    restaurantId,
    customerId: authUser?.role === 'customer' ? authUser.id : undefined,
  });
  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.json({
    coupon: {
      code: result.coupon.code,
      title: result.coupon.title,
      discountType: result.coupon.discountType,
      discountValue: result.coupon.discountValue,
      minOrder: result.coupon.minOrder,
      maxDiscount: result.coupon.maxDiscount,
      discountAmount: result.discountAmount,
      fundingSource: result.fundingSource,
      platformSharePercent: result.platformSharePercent,
      scope: result.coupon.scope || 'all',
    },
  });
});

// ============================================================
// CUSTOMER ACCOUNT & ORDERS
// ============================================================
app.post('/api/customer/favorites/:restaurantId', requireAuth(['customer']), (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const restId = String(req.params.restaurantId);
  const exists = user.favoriteRestaurantIds.includes(restId);
  if (exists) {
    user.favoriteRestaurantIds = user.favoriteRestaurantIds.filter((id) => id !== restId);
  } else {
    user.favoriteRestaurantIds.push(restId);
  }
  saveDatabase();
  res.json({ favoriteRestaurantIds: user.favoriteRestaurantIds });
});

const addressSchema = z.object({
  label: z.string().min(1).max(40),
  city: z.string().min(2).max(40),
  area: z.string().min(2).max(60),
  street: z.string().min(2).max(120),
  building: z.string().min(1).max(40),
  apartment: z.string().max(40).optional(),
  notes: z.string().max(200).optional(),
  isDefault: z.boolean().optional(),
});

app.post('/api/customer/addresses', requireAuth(['customer']), (req: AuthedRequest, res) => {
  const parsed = addressSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'يرجى استكمال بيانات العنوان بشكل صحيح.' });
    return;
  }
  const user = req.authUser!;
  if (parsed.data.isDefault) {
    user.addresses.forEach((a) => (a.isDefault = false));
  }
  const addr = {
    id: uid('addr'),
    label: parsed.data.label,
    city: parsed.data.city,
    area: parsed.data.area,
    street: parsed.data.street,
    building: parsed.data.building,
    apartment: parsed.data.apartment,
    notes: parsed.data.notes,
    isDefault: Boolean(parsed.data.isDefault || user.addresses.length === 0),
  };
  user.addresses.push(addr);
  saveDatabase();
  res.status(201).json({ addresses: user.addresses });
});

app.patch('/api/customer/addresses/:id', requireAuth(['customer']), (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const addr = user.addresses.find((a) => a.id === req.params.id);
  if (!addr) {
    res.status(404).json({ error: 'العنوان غير موجود.' });
    return;
  }
  const parsed = addressSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'بيانات العنوان غير صالحة.' });
    return;
  }
  if (parsed.data.isDefault) {
    user.addresses.forEach((a) => (a.isDefault = false));
  }
  Object.assign(addr, parsed.data);
  saveDatabase();
  res.json({ addresses: user.addresses });
});

app.delete('/api/customer/addresses/:id', requireAuth(['customer']), (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const idx = user.addresses.findIndex((a) => a.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'العنوان غير موجود.' });
    return;
  }
  const [removed] = user.addresses.splice(idx, 1);
  if (removed.isDefault && user.addresses.length > 0) {
    user.addresses[0].isDefault = true;
  }
  saveDatabase();
  res.json({ addresses: user.addresses });
});

app.patch('/api/customer/profile', requireAuth(['customer']), (req: AuthedRequest, res) => {
  const schema = z.object({
    name: z.string().trim().min(2).max(80).optional(),
    phone: z.string().trim().min(8).max(20).optional(),
    preferredLanguage: z.enum(['ar', 'en']).optional(),
    notificationPrefs: z
      .object({
        orders: z.boolean(),
        promos: z.boolean(),
        system: z.boolean(),
      })
      .optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'يرجى إدخال بيانات الحساب بشكل صحيح.' });
    return;
  }
  const user = req.authUser!;
  if (parsed.data.name !== undefined) user.name = parsed.data.name;
  if (parsed.data.phone !== undefined) user.phone = parsed.data.phone;
  if (parsed.data.preferredLanguage !== undefined) user.preferredLanguage = parsed.data.preferredLanguage;
  if (parsed.data.notificationPrefs !== undefined) user.notificationPrefs = parsed.data.notificationPrefs;
  addAudit(user, 'customer_profile_updated', 'user', user.id, 'تحديث بيانات وإعدادات حساب العميل');
  saveDatabase();
  res.json({ user: sanitizeUser(user) });
});

app.post('/api/customer/change-password', requireAuth(['customer']), (req: AuthedRequest, res) => {
  const schema = z.object({
    currentPassword: z.string().min(1),
    newPassword: z.string().min(6).max(128),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'يجب أن لا تقل كلمة المرور الجديدة عن 6 أحرف.' });
    return;
  }
  const user = req.authUser!;
  if (!verifyPassword(parsed.data.currentPassword, user.passwordHash, user.passwordSalt)) {
    res.status(400).json({ error: 'كلمة المرور الحالية غير صحيحة.' });
    return;
  }
  const next = hashPassword(parsed.data.newPassword);
  user.passwordHash = next.hash;
  user.passwordSalt = next.salt;
  addAudit(user, 'customer_password_changed', 'user', user.id, 'تغيير كلمة مرور حساب العميل');
  saveDatabase();
  res.json({ ok: true, message: 'تم تغيير كلمة المرور بنجاح.' });
});

app.post('/api/customer/deletion-request', requireAuth(['customer']), (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const reason = String(req.body?.reason || '').trim().slice(0, 300);
  user.deletionRequestedAt = new Date().toISOString();
  user.deletionReason = reason || 'طلب حذف الحساب من العميل';
  addNotification({
    audience: 'admin',
    title: `طلب حذف حساب عميل: ${user.name}`,
    body: `العميل (${user.email}) قدّم طلب حذف حساب. السبب: ${user.deletionReason}`,
    type: 'system',
  });
  addAudit(user, 'customer_deletion_requested', 'user', user.id, user.deletionReason);
  saveDatabase();
  res.status(201).json({ user: sanitizeUser(user), message: 'تم تسجيل طلب حذف الحساب وإرساله للإدارة للمراجعة.' });
});

app.get('/api/customer/coupons', requireAuth(['customer']), (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const available = db.coupons.filter(
    (c) =>
      c.isActive &&
      isDateStarted(c.startsAt) &&
      !isCouponExpired(c.expiresAt) &&
      c.usedCount < c.usageLimit
  );
  const used = db.orders
    .filter((o) => o.customerId === user.id && o.couponCode && o.status !== 'cancelled' && o.status !== 'rejected')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((o) => ({
      orderId: o.id,
      orderNumber: o.orderNumber,
      restaurantName: o.restaurantName,
      couponCode: o.couponCode!,
      discountAmount: o.discountAmount,
      orderTotal: o.total,
      createdAt: o.createdAt,
    }));
  res.json({ available, used });
});

app.get('/api/customer/orders', requireAuth(['customer']), (req: AuthedRequest, res) => {
  const orders = db.orders
    .filter((o) => o.customerId === req.authUser!.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  res.json({ orders });
});

app.get('/api/customer/notifications', requireAuth(['customer']), (req: AuthedRequest, res) => {
  const list = db.notifications.filter(
    (n) => n.audience === 'all' || (n.audience === 'customer' && (!n.targetUserId || n.targetUserId === req.authUser!.id))
  );
  res.json({ notifications: list });
});

app.patch('/api/customer/notifications/read', requireAuth(['customer']), (req: AuthedRequest, res) => {
  const user = req.authUser!;
  db.notifications.forEach((n) => {
    if (n.audience === 'all' || (n.audience === 'customer' && (!n.targetUserId || n.targetUserId === user.id))) {
      n.read = true;
    }
  });
  saveDatabase();
  res.json({ ok: true });
});

const createOrderSchema = z.object({
  restaurantId: z.string().min(1),
  branchId: z.string().min(1),
  fulfillmentType: z.enum(['restaurant_delivery', 'pickup']),
  customerName: z.string().trim().min(2).max(80),
  customerPhone: z.string().trim().min(8).max(20),
  addressId: z.string().optional(),
  customAddress: addressSchema.optional(),
  scheduledFor: z.string().optional(),
  orderNotes: z.string().max(400).optional(),
  paymentMethod: z.enum(['cash_on_delivery', 'pay_at_pickup', 'electronic_coming_soon']),
  couponCode: z.string().max(40).optional(),
  items: z
    .array(
      z.object({
        menuItemId: z.string().min(1),
        quantity: z.number().int().min(1).max(100),
        selectedOptionIds: z.array(z.string()).default([]),
        selectedOptions: z
          .array(
            z.object({
              optionId: z.string().min(1),
              quantity: z.number().int().min(1).max(50).default(1),
            })
          )
          .optional(),
        notes: z.string().max(250).optional(),
      })
    )
    .min(1),
});

app.post('/api/orders', requireAuth(['customer']), (req: AuthedRequest, res) => {
  const parsed = createOrderSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'بيانات الطلب غير مكتملة. يرجى مراجعة السلة.' });
    return;
  }

  // Deduplicate retries using optional X-Idempotency-Key header or body.idempotencyKey
  pruneIdempotencyCache();
  const rawIdempKey = String(req.headers['x-idempotency-key'] || req.body?.idempotencyKey || '').trim().slice(0, 128);
  const idempCacheKey = rawIdempKey ? `${isDemoMode() ? 'demo' : 'live'}:${req.authUser!.id}:${rawIdempKey}` : '';
  if (idempCacheKey) {
    const existing = recentOrderIdempotency.get(idempCacheKey);
    if (existing) {
      const existingOrder = db.orders.find((o) => o.id === existing.orderId && o.customerId === req.authUser!.id);
      if (existingOrder) {
        res.status(200).json({ order: existingOrder, deduplicated: true });
        return;
      }
    }
  }

  const input = parsed.data;
  const paymentCheck = assertPaymentMethodAllowed(input.paymentMethod as PaymentMethod, db.paymentConfig);
  if (!paymentCheck.ok) {
    res.status(400).json({
      error: paymentCheck.message || ELECTRONIC_UNAVAILABLE_MESSAGE,
      code: 'ELECTRONIC_PAYMENT_UNAVAILABLE',
    });
    return;
  }

  const restaurant = db.restaurants.find((r) => r.id === input.restaurantId && r.status === 'active');
  if (!restaurant) {
    res.status(404).json({ error: 'المطعم غير متاح لاستقبال الطلبات حاليًا.' });
    return;
  }
  const openStatus = computeRestaurantOpenStatus(restaurant);
  if (!openStatus.canPlaceOrder) {
    const nextHint = openStatus.nextOpeningLabel ? ` يفتح ${openStatus.nextOpeningLabel}.` : '';
    res.status(400).json({
      error: `${openStatus.labelAr} ولا يستقبل طلبات جديدة حاليًا.${nextHint}`,
      code: 'RESTAURANT_OUTSIDE_HOURS',
      openStatus,
    });
    return;
  }
  const initialOrderStatus: OrderStatus =
    openStatus.orderMode === 'waiting_for_opening' ? 'waiting_for_opening' : 'pending';

  const branch = restaurant.branches.find((b) => b.id === input.branchId);
  if (!branch || !branch.isOpen) {
    res.status(400).json({ error: 'الفرع المحدد مغلق حاليًا.' });
    return;
  }

  if (input.fulfillmentType === 'restaurant_delivery' && !branch.supportsDelivery) {
    res.status(400).json({ error: 'هذا الفرع لا يدعم التوصيل حاليًا.' });
    return;
  }
  if (input.fulfillmentType === 'pickup' && !branch.supportsPickup) {
    res.status(400).json({ error: 'هذا الفرع لا يدعم الاستلام من الفرع حاليًا.' });
    return;
  }

  // Revalidate menu items, prices, stock, and required customizations on server
  const orderItems: Order['items'] = [];
  let subtotal = 0;

  for (const line of input.items) {
    const rawMenuItem = db.menuItems.find(
      (m) => m.id === line.menuItemId && m.restaurantId === restaurant.id
    );
    const menuItem = rawMenuItem ? normalizeMenuItem(rawMenuItem) : undefined;
    if (!menuItem || menuItem.isActive === false) {
      res.status(400).json({
        error: menuItem
          ? `الصنف "${menuItem.name}" لم يعد متاحًا في القائمة. يرجى إزالته من السلة.`
          : 'أحد الأصناف في السلة تم حذفه أو لم يعد متاحًا. يرجى تحديث السلة.',
        code: 'ITEM_UNAVAILABLE',
        unavailableItemIds: [line.menuItemId],
      });
      return;
    }
    if (menuItem.isSoldOut || !menuItem.isAvailable) {
      res.status(400).json({
        error: `الصنف "${menuItem.name}" نفد حاليًا وغير متوفر للطلب. يرجى حذفه من السلة للمتابعة.`,
        code: 'ITEM_SOLD_OUT',
        unavailableItemIds: [menuItem.id],
      });
      return;
    }

    const selectedOptions: Order['items'][number]['selectedOptions'] = [];
    // Build qty map supporting both new selectedOptions ([{optionId, quantity}]) and legacy selectedOptionIds (string[])
    const qtyByOptionId = new Map<string, number>();
    if (Array.isArray(line.selectedOptions) && line.selectedOptions.length > 0) {
      for (const sel of line.selectedOptions) {
        const q = Math.max(1, Math.min(50, Math.floor(Number(sel.quantity) || 1)));
        qtyByOptionId.set(sel.optionId, (qtyByOptionId.get(sel.optionId) || 0) + q);
      }
    } else {
      for (const optId of line.selectedOptionIds) {
        qtyByOptionId.set(optId, (qtyByOptionId.get(optId) || 0) + 1);
      }
    }

    const isSizeGroupFn = (g: { id: string; name: string }) =>
      g.id.startsWith('sizes_') || g.name.includes('الحجم') || g.name.includes('المقاس') || g.name.includes('أحجام');
    const isAddonGroupFn = (g: { id: string; name: string; type: 'single' | 'multiple' }) =>
      !isSizeGroupFn(g) && (g.type === 'multiple' || g.id.startsWith('extras_') || g.name.includes('إضاف'));

    let hasSizeGroupSelection = false;
    let totalSizeQty = 0;
    let sizeTotalSum = 0;
    let addonTotalSum = 0;
    let regularSingleDeltaSum = 0;

    for (const group of menuItem.customizationGroups) {
      const isSizeGrp = isSizeGroupFn(group);
      const isAddonGrp = isAddonGroupFn(group);
      const pickedEntries = group.options
        .filter((opt) => qtyByOptionId.has(opt.id) && opt.isAvailable !== false)
        .map((opt) => ({ opt, qty: qtyByOptionId.get(opt.id)! }));

      const pickedQtySum = pickedEntries.reduce((s, e) => s + e.qty, 0);
      const minSel = Number.isFinite(Number(group.minSelect)) ? Number(group.minSelect) : (group.required ? 1 : 0);
      const maxSel = Number.isFinite(Number(group.maxSelect)) ? Number(group.maxSelect) : (group.type === 'multiple' ? Math.max(1, group.options.length) : 1);
      if (group.required && pickedQtySum < Math.max(1, minSel)) {
        res.status(400).json({
          error: `يرجى تحديد الاختيار المطلوب "${group.name}" للصنف "${menuItem.name}".`,
        });
        return;
      }
      // Allow multiple independent sizes and multiple quantities of add-ons!
      // Only enforce maxSelect on non-size, non-addon single-choice groups.
      if (!isSizeGrp && !isAddonGrp && pickedEntries.length > Math.max(1, maxSel)) {
        res.status(400).json({
          error: `تجاوزت الحد الأقصى للاختيارات في "${group.name}".`,
        });
        return;
      }

      for (const { opt, qty } of pickedEntries) {
        if (isSizeGrp) {
          hasSizeGroupSelection = true;
          const sizeUnitPrice = roundMoney(Math.max(0, menuItem.basePrice + opt.priceDelta));
          const optTotal = roundMoney(sizeUnitPrice * qty);
          totalSizeQty += qty;
          sizeTotalSum = roundMoney(sizeTotalSum + optTotal);
          selectedOptions.push({
            groupId: group.id,
            groupName: group.name,
            optionId: opt.id,
            optionName: opt.name,
            priceDelta: opt.priceDelta,
            quantity: qty,
            kind: 'size',
            optionUnitPrice: sizeUnitPrice,
            optionTotal: optTotal,
          });
        } else if (isAddonGrp) {
          const addonUnitPrice = roundMoney(Math.max(0, opt.priceDelta));
          const optTotal = roundMoney(addonUnitPrice * qty);
          addonTotalSum = roundMoney(addonTotalSum + optTotal);
          selectedOptions.push({
            groupId: group.id,
            groupName: group.name,
            optionId: opt.id,
            optionName: opt.name,
            priceDelta: opt.priceDelta,
            quantity: qty,
            kind: 'addon',
            optionUnitPrice: addonUnitPrice,
            optionTotal: optTotal,
          });
        } else {
          regularSingleDeltaSum = roundMoney(regularSingleDeltaSum + opt.priceDelta * qty);
          selectedOptions.push({
            groupId: group.id,
            groupName: group.name,
            optionId: opt.id,
            optionName: opt.name,
            priceDelta: opt.priceDelta,
            quantity: qty,
            kind: 'option',
            optionUnitPrice: opt.priceDelta,
            optionTotal: roundMoney(opt.priceDelta * qty),
          });
        }
      }
    }

    let finalQty: number;
    let lineTotal: number;
    let unitPrice: number;
    if (hasSizeGroupSelection && totalSizeQty > 0) {
      // Independent size quantities: lineTotal = sum(sizePrice * sizeQty) + sum(addonPrice * addonQty) + regular deltas
      finalQty = totalSizeQty;
      lineTotal = roundMoney(sizeTotalSum + addonTotalSum + regularSingleDeltaSum);
      unitPrice = roundMoney(lineTotal / finalQty);
    } else {
      finalQty = line.quantity;
      const baseAndRegular = roundMoney(Math.max(0, menuItem.basePrice) * finalQty);
      lineTotal = roundMoney(baseAndRegular + addonTotalSum + regularSingleDeltaSum);
      unitPrice = roundMoney(lineTotal / finalQty);
    }
    subtotal = roundMoney(subtotal + lineTotal);

    orderItems.push({
      id: uid('oi'),
      menuItemId: menuItem.id,
      name: menuItem.name,
      imageUrl: menuItem.imageUrl,
      basePrice: menuItem.basePrice,
      quantity: finalQty,
      selectedOptions,
      unitPrice,
      lineTotal,
      notes: line.notes,
    });
  }

  if (subtotal < branch.minOrder) {
    res.status(400).json({ error: `الحد الأدنى للطلب من هذا الفرع هو ${branch.minOrder} ج.م.` });
    return;
  }

  const customer = req.authUser!;
  // Strict coupon & offer revalidation (prevents double-stacking conflicting discounts)
  let discountAmount = 0;
  let appliedCouponCode: string | undefined;
  let appliedOfferId: string | undefined;
  let appliedOfferTitle: string | undefined;
  let discountFundingSource: DiscountFundingSource = 'restaurant';
  let platformSharePercent = 0;

  if (input.couponCode && input.couponCode.trim()) {
    const evalRes = evaluateCouponForOrder({
      code: input.couponCode,
      subtotal,
      restaurantId: restaurant.id,
      customerId: customer.id,
    });
    if (!evalRes.ok) {
      res.status(evalRes.status).json({ error: evalRes.error });
      return;
    }
    discountAmount = evalRes.discountAmount;
    evalRes.coupon.usedCount += 1;
    appliedCouponCode = evalRes.coupon.code;
    discountFundingSource = evalRes.fundingSource;
    platformSharePercent = evalRes.platformSharePercent;
  } else {
    const offerRes = computeBestOfferForOrder(
      restaurant.id,
      orderItems.map((oi) => ({
        menuItemId: oi.menuItemId,
        category: db.menuItems.find((m) => m.id === oi.menuItemId)?.category || '',
        lineTotal: oi.lineTotal,
      }))
    );
    if (offerRes) {
      discountAmount = offerRes.discountAmount;
      appliedOfferId = offerRes.offer.id;
      appliedOfferTitle = offerRes.offer.title;
      discountFundingSource = offerRes.offer.fundingSource;
      platformSharePercent = offerRes.offer.platformSharePercent ?? (discountFundingSource === 'platform' ? 100 : discountFundingSource === 'shared' ? 50 : 0);
    }
  }

  // Resolve address
  let resolvedAddress = customer.addresses.find((a) => a.id === input.addressId);
  if (!resolvedAddress && input.customAddress) {
    resolvedAddress = {
      id: uid('addr'),
      ...input.customAddress,
      isDefault: false,
    };
  }
  if (input.fulfillmentType === 'restaurant_delivery' && !resolvedAddress) {
    res.status(400).json({ error: 'يرجى تحديد عنوان التوصيل.' });
    return;
  }

  const deliveryFee = input.fulfillmentType === 'restaurant_delivery' ? branch.deliveryFee : 0;
  const serviceFee = 0;
  const financials = calculateOrderFinancials({
    subtotal,
    discountAmount,
    deliveryFee,
    serviceFee,
    commissionRate: restaurant.commissionRate,
    fundingSource: discountFundingSource,
    platformSharePercent,
  });

  const now = new Date().toISOString();
  const loyaltyPointsEarned = Math.max(
    1,
    Math.floor((financials.total / 10) * db.settings.loyaltyPointsPerTenEgp)
  );

  const orderCustomerName = input.customerName.trim();
  const orderCustomerPhone = input.customerPhone.trim();

  const order: Order = {
    id: uid('ord'),
    orderNumber: nextOrderNumber(db),
    customerId: customer.id,
    customerName: orderCustomerName,
    customerPhone: orderCustomerPhone,
    restaurantId: restaurant.id,
    restaurantName: restaurant.name,
    branchId: branch.id,
    branchName: branch.name,
    fulfillmentType: input.fulfillmentType,
    address: input.fulfillmentType === 'restaurant_delivery' ? resolvedAddress : undefined,
    scheduledFor: input.scheduledFor,
    items: orderItems,
    orderNotes: input.orderNotes,
    paymentMethod: input.paymentMethod,
    paymentStatus: 'pending_cod',
    couponCode: appliedCouponCode,
    appliedOfferId,
    appliedOfferTitle,
    discountFundingSource: financials.discountFundingSource,
    platformDiscountShare: financials.platformDiscountShare,
    restaurantDiscountShare: financials.restaurantDiscountShare,
    subtotal,
    discountAmount,
    deliveryFee,
    serviceFee,
    total: financials.total,
    commissionRate: restaurant.commissionRate,
    commissionBasisAmount: roundMoney(Math.max(0, subtotal - financials.restaurantDiscountShare)),
    commissionAmount: financials.commissionAmount,
    commissionDeducted: false,
    platformNetRevenue: financials.platformNetRevenue,
    restaurantNetAmount: financials.restaurantNetAmount,
    loyaltyPointsEarned,
    status: initialOrderStatus,
    estimatedPrepMinutes: branch.prepMinutes,
    timeline: [
      {
        status: initialOrderStatus,
        label: ORDER_STATUS_LABELS[initialOrderStatus],
        at: now,
        actorRole: 'customer',
        actorName: customer.name,
        note:
          initialOrderStatus === 'waiting_for_opening'
            ? 'تم تسجيل الطلب في قائمة الانتظار لأن المطعم مغلق يدويًا حاليًا.'
            : undefined,
      },
    ],
    createdAt: now,
    updatedAt: now,
  };

  db.orders.unshift(order);

  addNotification({
    audience: 'restaurant',
    restaurantId: restaurant.id,
    title:
      initialOrderStatus === 'waiting_for_opening'
        ? `طلب انتظار جديد رقم ${order.orderNumber}`
        : `طلب جديد رقم ${order.orderNumber}`,
    body: `طلب من ${orderCustomerName} (${orderCustomerPhone}) بقيمة ${order.total} ج.م — ${order.fulfillmentType === 'pickup' ? 'استلام من الفرع' : 'توصيل المطعم'}.`,
    type: 'order',
    orderId: order.id,
  });

  addNotification({
    audience: 'customer',
    targetUserId: customer.id,
    title: `تم استلام طلبك ${order.orderNumber}`,
    body:
      initialOrderStatus === 'waiting_for_opening'
        ? `المطعم ${restaurant.name} مغلق حاليًا، وتم وضع طلبك في قائمة الانتظار لحين فتح المطعم.`
        : `طلبك في انتظار مراجعة وقبول مطعم ${restaurant.name}.`,
    type: 'order',
    orderId: order.id,
  });

  addAudit(customer, 'order_created', 'order', order.id, `إنشاء الطلب ${order.orderNumber} بقيمة ${order.total} ج.م.`);
  saveDatabase();
  if (idempCacheKey) {
    recentOrderIdempotency.set(idempCacheKey, {
      orderId: order.id,
      expiresAt: Date.now() + ORDER_IDEMPOTENCY_TTL_MS,
    });
  }

  broadcastEvent('order:created', order, { restaurantId: restaurant.id, userId: customer.id });
  res.status(201).json({ order });
});

app.post('/api/orders/:id/cancel', requireAuth(['customer']), (req: AuthedRequest, res) => {
  const order = db.orders.find((o) => o.id === req.params.id && o.customerId === req.authUser!.id);
  if (!order) {
    res.status(404).json({ error: 'الطلب غير موجود.' });
    return;
  }
  if (!['pending', 'waiting_for_opening'].includes(order.status)) {
    res.status(400).json({ error: 'لا يمكن إلغاء الطلب بعد قبوله.' });
    return;
  }
  const now = new Date().toISOString();
  order.status = 'cancelled';
  order.commissionAmount = 0;
  order.restaurantNetAmount = 0;
  order.platformNetRevenue = 0;
  if (order.couponCode) {
    const usedCpn = db.coupons.find((c) => c.code.toUpperCase() === order.couponCode!.toUpperCase());
    if (usedCpn && usedCpn.usedCount > 0) usedCpn.usedCount -= 1;
  }
  order.cancellationReason = String(req.body?.reason || 'إلغاء بناءً على رغبة العميل').trim().slice(0, 500) || 'إلغاء بناءً على رغبة العميل';
  order.cancelledByRole = 'customer';
  order.cancelledByName = req.authUser!.name;
  order.cancelledAt = now;
  order.updatedAt = now;
  order.timeline.push({
    status: 'cancelled',
    label: ORDER_STATUS_LABELS.cancelled,
    at: now,
    actorRole: 'customer',
    actorName: req.authUser!.name,
    note: order.cancellationReason,
  });
  addNotification({
    audience: 'restaurant',
    restaurantId: order.restaurantId,
    title: `إلغاء الطلب ${order.orderNumber}`,
    body: `ألغى العميل الطلب: ${order.cancellationReason}`,
    type: 'order',
    orderId: order.id,
  });
  addNotification({
    audience: 'admin',
    title: `طلب ملغي ${order.orderNumber}`,
    body: `ألغى العميل (${req.authUser!.name}) الطلب لدى ${order.restaurantName}. السبب: ${order.cancellationReason}`,
    type: 'order',
    orderId: order.id,
  });
  addAudit(req.authUser!, 'order_cancelled', 'order', order.id, `${order.orderNumber} — ألغاه العميل: ${order.cancellationReason}`);
  saveDatabase();
  broadcastEvent('order:updated', order, { restaurantId: order.restaurantId, userId: order.customerId });
  res.json({ order });
});

app.post('/api/orders/:id/confirm-receipt', requireAuth(['customer']), (req: AuthedRequest, res) => {
  const order = db.orders.find((o) => o.id === req.params.id && o.customerId === req.authUser!.id);
  if (!order) {
    res.status(404).json({ error: 'الطلب غير موجود.' });
    return;
  }
  if (order.status !== 'completed') {
    res.status(400).json({ error: 'لا يمكن تأكيد الاستلام قبل أن يقوم المطعم بإتمام الطلب.' });
    return;
  }
  if (order.customerConfirmationStatus === 'confirmed') {
    res.status(409).json({ error: 'تم تأكيد استلام هذا الطلب بالفعل.' });
    return;
  }
  const statusVal = String(req.body?.status || '');
  if (statusVal !== 'confirmed' && statusVal !== 'not_received') {
    res.status(400).json({ error: 'حالة التأكيد غير صالحة.' });
    return;
  }
  const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 500) : '';
  const now = new Date().toISOString();
  order.customerConfirmationStatus = statusVal;
  order.customerConfirmedAt = now;
  order.customerConfirmationNote = note || undefined;
  order.needsAdminReview = statusVal === 'not_received';
  order.updatedAt = now;

  order.timeline.push({
    status: 'completed',
    label: statusVal === 'confirmed' ? 'تم تأكيد استلام الطلب من العميل' : 'أبلغ العميل عن عدم استلام الطلب',
    at: now,
    actorRole: 'customer',
    actorName: req.authUser!.name,
    note: note || undefined,
  });

  if (statusVal === 'not_received') {
    addNotification({
      audience: 'admin',
      title: `تنبيه: عدم استلام الطلب ${order.orderNumber}`,
      body: `أبلغ العميل (${req.authUser!.name}) عن عدم استلام الطلب من ${order.restaurantName}${note ? ` — ${note}` : ''}. يحتاج مراجعة الإدارة.`,
      type: 'order',
      orderId: order.id,
    });
    addNotification({
      audience: 'restaurant',
      restaurantId: order.restaurantId,
      title: `بلاغ عدم استلام الطلب ${order.orderNumber}`,
      body: `أبلغ العميل عن عدم استلام الطلب${note ? `: ${note}` : '.'}`,
      type: 'order',
      orderId: order.id,
    });
  } else {
    addNotification({
      audience: 'admin',
      title: `تأكيد استلام الطلب ${order.orderNumber}`,
      body: `أكد العميل (${req.authUser!.name}) استلام طلبه من ${order.restaurantName}.`,
      type: 'order',
      orderId: order.id,
    });
    addNotification({
      audience: 'restaurant',
      restaurantId: order.restaurantId,
      title: `تأكيد استلام الطلب ${order.orderNumber}`,
      body: `أكد العميل استلام الطلب بنجاح.`,
      type: 'order',
      orderId: order.id,
    });
  }

  addAudit(
    req.authUser!,
    statusVal === 'confirmed' ? 'order_receipt_confirmed' : 'order_receipt_not_received',
    'order',
    order.id,
    `${order.orderNumber} ← ${statusVal === 'confirmed' ? 'تم تأكيد الاستلام' : `لم يتم الاستلام${note ? `: ${note}` : ''}`}`
  );
  saveDatabase();
  broadcastEvent('order:updated', order, { restaurantId: order.restaurantId, userId: order.customerId });
  res.json({ order });
});

app.post('/api/customer/reviews', requireAuth(['customer']), (req: AuthedRequest, res) => {
  const schema = z.object({
    restaurantId: z.string().min(1),
    orderId: z.string().optional(),
    rating: z.number().int().min(1).max(5),
    comment: z.string().min(3).max(500),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'يرجى اختيار التقييم وكتابة تعليق واضح.' });
    return;
  }
  const rest = db.restaurants.find((r) => r.id === parsed.data.restaurantId);
  if (!rest) {
    res.status(404).json({ error: 'المطعم غير موجود.' });
    return;
  }
  const review = {
    id: uid('rev'),
    restaurantId: rest.id,
    orderId: parsed.data.orderId,
    customerId: req.authUser!.id,
    customerName: req.authUser!.name,
    rating: parsed.data.rating,
    comment: parsed.data.comment.trim(),
    createdAt: new Date().toISOString(),
  };
  db.reviews.unshift(review);
  const restReviews = db.reviews.filter((r) => r.restaurantId === rest.id);
  const avg = restReviews.reduce((s, r) => s + r.rating, 0) / restReviews.length;
  rest.rating = Math.round(avg * 10) / 10;
  rest.reviewCount += 1;
  saveDatabase();
  res.status(201).json({ review });
});

app.get('/api/customer/complaints', requireAuth(['customer']), (req: AuthedRequest, res) => {
  const list = db.complaints
    .filter((c) => c.customerId === req.authUser!.id)
    .map(enrichComplaintForResponse)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  res.json({ complaints: list });
});

app.post('/api/customer/complaints', requireAuth(['customer']), (req: AuthedRequest, res) => {
  const schema = z.object({
    complaintType: z.enum(['restaurant', 'platform']).default('platform'),
    restaurantId: z.string().trim().optional(),
    orderId: z.string().trim().optional(),
    topic: z
      .enum(['app', 'registration_login', 'account', 'technical', 'platform_service', 'other'])
      .optional(),
    subject: z.string().trim().min(3).max(120),
    message: z.string().trim().min(5).max(1200),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'يرجى استكمال نوع الشكوى وعنوانها وتفاصيلها بشكل صحيح.' });
    return;
  }

  const now = new Date().toISOString();
  const { complaintType, restaurantId, orderId, topic, subject, message } = parsed.data;

  if (complaintType === 'restaurant') {
    const order = orderId
      ? db.orders.find((o) => o.id === orderId && o.customerId === req.authUser!.id)
      : undefined;
    if (orderId && !order) {
      res.status(404).json({ error: 'الطلب المحدد غير موجود ضمن طلباتك.' });
      return;
    }
    const targetRestId = restaurantId || order?.restaurantId;
    const restaurant = targetRestId ? db.restaurants.find((r) => r.id === targetRestId) : undefined;
    if (!restaurant) {
      res.status(400).json({ error: 'يرجى اختيار المطعم المقصود بالشكوى.' });
      return;
    }
    if (order && order.restaurantId !== restaurant.id) {
      res.status(400).json({ error: 'الطلب المحدد لا يتبع هذا المطعم.' });
      return;
    }

    const complaint: Complaint = {
      id: uid('cmp'),
      complaintType: 'restaurant',
      orderId: order?.id,
      orderNumber: order?.orderNumber,
      customerId: req.authUser!.id,
      customerName: req.authUser!.name,
      restaurantId: restaurant.id,
      restaurantName: restaurant.name,
      subject,
      message,
      status: 'new',
      replies: [],
      statusHistory: [
        {
          status: 'new',
          label: COMPLAINT_STATUS_LABELS.new,
          changedById: req.authUser!.id,
          changedByName: req.authUser!.name,
          changedByRole: req.authUser!.role,
          at: now,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };
    db.complaints.unshift(complaint);
    addNotification({
      audience: 'restaurant',
      restaurantId: restaurant.id,
      title: 'شكوى عميل جديدة',
      body: `${req.authUser!.name}: ${complaint.subject}${order ? ` (${order.orderNumber})` : ''}`,
      type: 'system',
      orderId: order?.id,
    });
    broadcastEvent(
      'complaint:updated',
      { complaint: enrichComplaintForResponse(complaint) },
      { restaurantId: restaurant.id, userId: req.authUser!.id, channels: ['restaurant', 'customer', 'admin'] }
    );
    saveDatabase();
    res.status(201).json({ complaint: enrichComplaintForResponse(complaint) });
    return;
  }

  // Platform complaint → Super Admin ONLY (never exposed to any restaurant!)
  const resolvedTopic: ComplaintTopic = topic || 'other';
  const complaint: Complaint = {
    id: uid('cmp'),
    complaintType: 'platform',
    topic: resolvedTopic,
    customerId: req.authUser!.id,
    customerName: req.authUser!.name,
    subject,
    message,
    status: 'new',
    replies: [],
    statusHistory: [
      {
        status: 'new',
        label: COMPLAINT_STATUS_LABELS.new,
        changedById: req.authUser!.id,
        changedByName: req.authUser!.name,
        changedByRole: req.authUser!.role,
        at: now,
      },
    ],
    createdAt: now,
    updatedAt: now,
  };
  db.complaints.unshift(complaint);
  addNotification({
    audience: 'admin',
    title: `شكوى منصة جديدة (${COMPLAINT_TOPIC_LABELS[resolvedTopic]})`,
    body: `${req.authUser!.name}: ${complaint.subject}`,
    type: 'system',
  });
  broadcastEvent(
    'complaint:updated',
    { complaint: enrichComplaintForResponse(complaint) },
    { userId: req.authUser!.id, channels: ['customer', 'admin'] }
  );
  saveDatabase();
  res.status(201).json({ complaint: enrichComplaintForResponse(complaint) });
});

// ============================================================
// SHARED IMAGE UPLOAD PIPELINE (JPEG / PNG / WebP)
// ============================================================
app.post(
  '/api/uploads',
  uploadLimiter,
  requireAuth(['restaurant_owner', 'restaurant_manager', 'restaurant_staff', 'admin']),
  (req: AuthedRequest, res: Response) => {
    uploadMiddleware.single('image')(req, res, (err: unknown) => {
      if (err) {
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
          res.status(413).json({ error: 'حجم الصورة يتجاوز الحد الأقصى المسموح به (6 ميجابايت).' });
          return;
        }
        const msg = err instanceof Error ? err.message : 'فشل رفع الصورة.';
        res.status(400).json({ error: msg });
        return;
      }
      if (!req.file || !req.file.buffer) {
        res.status(400).json({ error: 'لم يتم اختيار ملف صورة.' });
        return;
      }
      // Verify real binary signature (Magic Bytes) and match declared MIME type
      const detected = detectImageMagicBytes(req.file.buffer);
      if (!detected || detected.mime !== req.file.mimetype) {
        res.status(400).json({
          error: 'محتوى الملف لا يطابق صورة حقيقية صالحة. الصيغ المسموحة: JPEG و PNG و WebP فقط.',
        });
        return;
      }
      const filename = `${uid('img')}${detected.ext}`;
      const resolvedUploadsDir = path.resolve(UPLOADS_DIR);
      const targetPath = path.resolve(resolvedUploadsDir, filename);
      if (!targetPath.startsWith(resolvedUploadsDir + path.sep)) {
        res.status(400).json({ error: 'مسار حفظ الصورة غير صالح.' });
        return;
      }
      const safeOriginalName = path.basename(String(req.file.originalname || filename)).slice(0, 120);
      const fileBuffer = req.file.buffer;
      const finalizeLocal = (storageWarning?: string) => {
        fs.writeFileSync(targetPath, fileBuffer);
        const asset = {
          id: uid('asset'),
          url: `/uploads/${filename}`,
          originalName: safeOriginalName,
          mimeType: detected.mime,
          sizeBytes: fileBuffer.length,
          restaurantId: req.authUser?.restaurantId,
          uploadedBy: req.authUser!.id,
          createdAt: new Date().toISOString(),
          storageProvider: 'local' as const,
          ...(storageWarning ? { storageWarning } : {}),
        };
        db.uploads.unshift(asset);
        saveDatabase();
        res.status(201).json({ asset });
      };

      const supaStatus = getSupabaseConfigStatus();
      if (!isDemoMode() && supaStatus.configured) {
        uploadImageToSupabaseStorage({
          buffer: fileBuffer,
          filename,
          mimeType: detected.mime,
          restaurantId: req.authUser?.restaurantId,
        })
          .then((result) => {
            if (result.uploaded && result.publicUrl) {
              const asset = {
                id: uid('asset'),
                url: result.publicUrl,
                originalName: safeOriginalName,
                mimeType: detected.mime,
                sizeBytes: fileBuffer.length,
                restaurantId: req.authUser?.restaurantId,
                uploadedBy: req.authUser!.id,
                createdAt: new Date().toISOString(),
                storageProvider: 'supabase' as const,
              };
              db.uploads.unshift(asset);
              saveDatabase();
              res.status(201).json({ asset });
            } else {
              finalizeLocal(result.error);
            }
          })
          .catch((e) => finalizeLocal(e instanceof Error ? e.message : String(e)));
        return;
      }

      finalizeLocal();
    });
  }
);

// ============================================================
// RESTAURANT MANAGEMENT PORTAL API (ISOLATED PER RESTAURANT)
// ============================================================
const restaurantRoles: UserRole[] = ['restaurant_owner', 'restaurant_manager', 'restaurant_staff'];

app.get('/api/restaurant/dashboard', requireAuth(restaurantRoles), (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const restId = user.restaurantId;
  const restaurant = db.restaurants.find((r) => r.id === restId);
  if (!restaurant) {
    res.status(404).json({ error: 'لم يتم العثور على المطعم المرتبط بهذا الحساب.' });
    return;
  }

  const orders = db.orders
    .filter((o) => o.restaurantId === restId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const menuItems = db.menuItems
    .filter((m) => m.restaurantId === restId)
    .map(normalizeMenuItem);
  const foodCategories = getRestaurantMenuCategories(restaurant);
  const syncStatus = getSupabaseConfigStatus();
  const employees = db.users
    .filter((u) => u.restaurantId === restId && u.role !== 'customer')
    .map(sanitizeUser);
  const ledger = db.ledger.filter((l) => l.restaurantId === restId);
  const notifications = db.notifications.filter(
    (n) => n.audience === 'restaurant' && n.restaurantId === restId
  );

  const completed = orders.filter((o) => o.status === 'completed');
  const cancelled = orders.filter((o) => o.status === 'cancelled' || o.status === 'rejected');
  const pending = orders.filter((o) => o.status === 'pending');
  const waitingForOpening = orders.filter((o) => o.status === 'waiting_for_opening');
  const active = orders.filter((o) => o.status === 'accepted');
  const balance = computeRestaurantBalance(restaurant, orders, ledger);
  const walletSummary = getRestaurantWalletSummary(db, restaurant);
  const walletTransactions = (db.walletTransactions || [])
    .filter((t) => t.restaurantId === restId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const topUpRequests = (db.walletTopUpRequests || [])
    .filter((r) => r.restaurantId === restId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const averageOrderValue = completed.length > 0 ? roundMoney(balance.grossSales / completed.length) : 0;

  const canViewFinance = user.role === 'restaurant_owner' || user.permissions?.includes('finance');

  res.json({
    restaurant: {
      ...sanitizePublicRestaurant(restaurant),
      walletBalance: walletSummary.currentBalance,
      commissionRate: restaurant.commissionRate,
    },
    metrics: {
      totalOrders: orders.length,
      pendingOrders: pending.length,
      waitingForOpeningOrders: waitingForOpening.length,
      activeOrders: active.length,
      completedOrders: completed.length,
      cancelledOrders: cancelled.length,
      grossSales: canViewFinance ? balance.grossSales : 0,
      totalCommissions: canViewFinance ? walletSummary.totalCommissionsCharged : 0,
      walletBalance: canViewFinance ? walletSummary.currentBalance : 0,
      totalTopUps: canViewFinance ? walletSummary.totalTopUps : 0,
      collectedCommissions: canViewFinance ? balance.collectedCommissions : 0,
      commissionDue: canViewFinance ? balance.commissionDue : 0,
      settlementsPaid: canViewFinance ? balance.settlementsPaid : 0,
      refundsTotal: canViewFinance ? balance.refundsTotal : 0,
      netEarnings: canViewFinance ? balance.netEarnings : 0,
      outstandingBalance: canViewFinance ? balance.settlementRemaining : 0,
      averageOrderValue: canViewFinance ? averageOrderValue : 0,
      lowStockItems: menuItems.filter((m) => m.stockCount <= m.lowStockThreshold).length,
    },
    walletSummary,
    walletTransactions: canViewFinance ? walletTransactions : [],
    topUpRequests: canViewFinance ? topUpRequests : [],
    orders,
    waitingOrders: waitingForOpening,
    menuItems,
    employees,
    ledger: canViewFinance ? ledger : [],
    complaints: db.complaints
      .filter((c) => (c.complaintType || (c.restaurantId ? 'restaurant' : 'platform')) === 'restaurant' && c.restaurantId === restId)
      .map(enrichComplaintForResponse)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    notifications,
    foodCategories,
    syncStatus: {
      storageMode: isDemoMode() ? 'demo_isolated' : syncStatus.storageMode,
      supabaseConfigured: syncStatus.configured,
      missingEnvVars: syncStatus.missingEnvVars,
      realtimeTransport: syncStatus.realtimeTransport,
    },
    timezone: CAIRO_TIMEZONE,
    canViewFinance,
  });
});

// Coupons & Promotions management removed from Restaurant Platform ONLY (Super Admin exclusive)
const rejectRestaurantPromotions = (_req: AuthedRequest, res: Response) => {
  res.status(403).json({
    error: 'إدارة الكوبونات والعروض الترويجية مخصصة حصريًا للوحة الإدارة الرئيسية (Super Admin) فقط.',
    code: 'SUPER_ADMIN_ONLY',
  });
};
app.post('/api/restaurant/coupons', requireAuth(['restaurant_owner', 'restaurant_manager']), rejectRestaurantPromotions);
app.patch('/api/restaurant/coupons/:id', requireAuth(['restaurant_owner', 'restaurant_manager']), rejectRestaurantPromotions);
app.delete('/api/restaurant/coupons/:id', requireAuth(['restaurant_owner', 'restaurant_manager']), rejectRestaurantPromotions);
app.post('/api/restaurant/offers', requireAuth(['restaurant_owner', 'restaurant_manager']), rejectRestaurantPromotions);
app.patch('/api/restaurant/offers/:id', requireAuth(['restaurant_owner', 'restaurant_manager']), rejectRestaurantPromotions);
app.delete('/api/restaurant/offers/:id', requireAuth(['restaurant_owner', 'restaurant_manager']), rejectRestaurantPromotions);

// Restaurant-scoped Customer Complaints API (strictly own restaurant complaints only)
app.get('/api/restaurant/complaints', requireAuth(restaurantRoles), (req: AuthedRequest, res) => {
  const restId = req.authUser!.restaurantId!;
  const complaints = db.complaints
    .filter((c) => (c.complaintType || (c.restaurantId ? 'restaurant' : 'platform')) === 'restaurant' && c.restaurantId === restId)
    .map(enrichComplaintForResponse)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  res.json({ complaints });
});

app.post('/api/restaurant/complaints/:id/reply', requireAuth(['restaurant_owner', 'restaurant_manager']), (req: AuthedRequest, res) => {
  const restId = req.authUser!.restaurantId!;
  const complaint = db.complaints.find(
    (c) =>
      c.id === req.params.id &&
      (c.complaintType || (c.restaurantId ? 'restaurant' : 'platform')) === 'restaurant' &&
      c.restaurantId === restId
  );
  if (!complaint) {
    res.status(404).json({ error: 'الشكوى غير موجودة أو لا تخص هذا المطعم.' });
    return;
  }
  const message = String(req.body?.message || '').trim();
  if (message.length < 2 || message.length > 1200) {
    res.status(400).json({ error: 'يرجى كتابة رد واضح للعميل (من ٢ إلى ١٢٠٠ حرف).' });
    return;
  }
  const now = new Date().toISOString();
  if (!Array.isArray(complaint.replies)) complaint.replies = [];
  complaint.replies.push({
    id: uid('creply'),
    authorId: req.authUser!.id,
    authorName: req.authUser!.name,
    authorRole: req.authUser!.role,
    message,
    createdAt: now,
  });
  complaint.restaurantReply = message;
  const currentNorm = normalizeComplaintStatus(complaint.status);
  if (currentNorm === 'new' || currentNorm === 'under_review') {
    complaint.status = 'replied';
    if (!Array.isArray(complaint.statusHistory)) complaint.statusHistory = [];
    complaint.statusHistory.push({
      status: 'replied',
      label: COMPLAINT_STATUS_LABELS.replied,
      changedById: req.authUser!.id,
      changedByName: req.authUser!.name,
      changedByRole: req.authUser!.role,
      note: 'تم الرد من إدارة المطعم',
      at: now,
    });
  }
  complaint.updatedAt = now;
  const enriched = enrichComplaintForResponse(complaint);
  addNotification({
    audience: 'customer',
    targetUserId: complaint.customerId,
    title: `رد من مطعم ${enriched.restaurantName || 'المطعم'} على شكواك`,
    body: `${complaint.subject}: ${message.slice(0, 90)}`,
    type: 'system',
    orderId: complaint.orderId,
  });
  addAudit(req.authUser!, 'restaurant_complaint_replied', 'complaint', complaint.id, `رد المطعم على الشكوى ${complaint.id}`);
  broadcastEvent(
    'complaint:updated',
    { complaint: enriched },
    { restaurantId: restId, userId: complaint.customerId, channels: ['restaurant', 'customer', 'admin'] }
  );
  saveDatabase();
  res.json({ complaint: enriched });
});

app.patch('/api/restaurant/complaints/:id/status', requireAuth(['restaurant_owner', 'restaurant_manager']), (req: AuthedRequest, res) => {
  const restId = req.authUser!.restaurantId!;
  const complaint = db.complaints.find(
    (c) =>
      c.id === req.params.id &&
      (c.complaintType || (c.restaurantId ? 'restaurant' : 'platform')) === 'restaurant' &&
      c.restaurantId === restId
  );
  if (!complaint) {
    res.status(404).json({ error: 'الشكوى غير موجودة أو لا تخص هذا المطعم.' });
    return;
  }
  const nextStatus = String(req.body?.status || '').trim() as ComplaintStatusKey;
  if (!['new', 'under_review', 'replied', 'resolved'].includes(nextStatus)) {
    res.status(400).json({ error: 'حالة الشكوى غير صالحة.' });
    return;
  }
  const now = new Date().toISOString();
  complaint.status = nextStatus;
  if (!Array.isArray(complaint.statusHistory)) complaint.statusHistory = [];
  complaint.statusHistory.push({
    status: nextStatus,
    label: COMPLAINT_STATUS_LABELS[nextStatus],
    changedById: req.authUser!.id,
    changedByName: req.authUser!.name,
    changedByRole: req.authUser!.role,
    note: typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 240) : undefined,
    at: now,
  });
  complaint.updatedAt = now;
  const enriched = enrichComplaintForResponse(complaint);
  addNotification({
    audience: 'customer',
    targetUserId: complaint.customerId,
    title: `تحديث حالة شكواك: ${COMPLAINT_STATUS_LABELS[nextStatus]}`,
    body: `${enriched.restaurantName || 'المطعم'} — ${complaint.subject}`,
    type: 'system',
    orderId: complaint.orderId,
  });
  addAudit(req.authUser!, 'restaurant_complaint_status_updated', 'complaint', complaint.id, `الحالة: ${nextStatus}`);
  broadcastEvent(
    'complaint:updated',
    { complaint: enriched },
    { restaurantId: restId, userId: complaint.customerId, channels: ['restaurant', 'customer', 'admin'] }
  );
  saveDatabase();
  res.json({ complaint: enriched });
});

app.get('/api/restaurant/profile', requireAuth(restaurantRoles), (req: AuthedRequest, res) => {
  const restaurant = db.restaurants.find((r) => r.id === req.authUser!.restaurantId);
  if (!restaurant) {
    res.status(404).json({ error: 'المطعم غير موجود.' });
    return;
  }
  res.json({ restaurant: sanitizePublicRestaurant(restaurant), timezone: CAIRO_TIMEZONE });
});

app.patch('/api/restaurant/profile', requireAuth(['restaurant_owner', 'restaurant_manager']), (req: AuthedRequest, res) => {
  const restaurant = db.restaurants.find((r) => r.id === req.authUser!.restaurantId);
  if (!restaurant) {
    res.status(404).json({ error: 'المطعم غير موجود.' });
    return;
  }
  const body = req.body || {};

  // Strictly block restaurants from modifying Super Admin-exclusive fields
  const forbiddenKeys = ['category', 'categoryId', 'categoryIds', 'status', 'commissionRate', 'isFeatured', 'isPopular', 'isNew', 'documentsStatus'];
  const attemptedForbidden = forbiddenKeys.filter((k) => Object.prototype.hasOwnProperty.call(body, k));
  if (attemptedForbidden.length > 0) {
    addAudit(
      req.authUser!,
      'restaurant_forbidden_profile_edit',
      'restaurant',
      restaurant.id,
      `محاولة مرفوضة لتعديل حقول خاصة بالإدارة: ${attemptedForbidden.join(', ')}`
    );
    saveDatabase();
    res.status(403).json({
      error: 'لا يمكن للمطعم تعديل حقول الإدارة الرئيسية (مثل التصنيف، حالة المطعم، أو نسبة العمولة).',
      forbiddenFields: attemptedForbidden,
    });
    return;
  }

  const {
    name,
    description,
    primaryPhone,
    secondaryPhone,
    address,
    city,
    district,
    whatsapp,
    email,
    socialLinks,
    additionalInfo,
    openingHours,
    workingHours,
    logoUrl,
    coverUrl,
    galleryUrls,
    deliveryFee,
    minOrder,
    prepMinutes,
    acceptingOrders,
  } = body;

  if (typeof name === 'string') {
    const t = name.trim();
    if (t.length < 2 || t.length > 100) {
      res.status(400).json({ error: 'اسم المطعم يجب أن يكون بين حرفين و١٠٠ حرف.' });
      return;
    }
    restaurant.name = t;
  }
  if (typeof description === 'string') restaurant.description = description.trim().slice(0, 1200);
  if (typeof primaryPhone === 'string') restaurant.primaryPhone = primaryPhone.trim().slice(0, 30);
  if (typeof secondaryPhone === 'string') restaurant.secondaryPhone = secondaryPhone.trim().slice(0, 30);
  if (typeof address === 'string') restaurant.address = address.trim().slice(0, 240);
  if (typeof city === 'string') restaurant.city = city.trim().slice(0, 80);
  if (typeof district === 'string') restaurant.district = district.trim().slice(0, 80);
  if (typeof whatsapp === 'string') restaurant.whatsapp = whatsapp.trim().slice(0, 30);
  if (typeof email === 'string') {
    const em = email.trim().slice(0, 120);
    if (em && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) {
      res.status(400).json({ error: 'صيغة البريد الإلكتروني غير صحيحة.' });
      return;
    }
    restaurant.email = em;
  }
  if (socialLinks && typeof socialLinks === 'object') {
    const nextSocial: NonNullable<Restaurant['socialLinks']> = {};
    for (const key of ['facebook', 'instagram', 'tiktok', 'website'] as const) {
      const val = (socialLinks as Record<string, unknown>)[key];
      if (typeof val === 'string' && val.trim()) {
        if (!isSafeExternalLink(val)) {
          res.status(400).json({ error: `رابط ${key} غير صالح. يجب أن يبدأ بـ https:// أو http://.` });
          return;
        }
        nextSocial[key] = val.trim();
      }
    }
    restaurant.socialLinks = nextSocial;
  }
  if (typeof additionalInfo === 'string') restaurant.additionalInfo = additionalInfo.trim().slice(0, 1000);

  if (typeof logoUrl === 'string' && logoUrl.trim()) {
    if (!isSafeMediaUrl(logoUrl)) {
      res.status(400).json({ error: 'رابط شعار المطعم غير صالح.' });
      return;
    }
    restaurant.logoUrl = logoUrl.trim();
  }
  if (typeof coverUrl === 'string' && coverUrl.trim()) {
    if (!isSafeMediaUrl(coverUrl)) {
      res.status(400).json({ error: 'رابط صورة الغلاف غير صالح.' });
      return;
    }
    restaurant.coverUrl = coverUrl.trim();
  }
  if (Array.isArray(galleryUrls)) {
    const safeGallery = galleryUrls.filter((u) => isSafeMediaUrl(u)).map((u) => u.trim()).slice(0, 16);
    restaurant.galleryUrls = safeGallery;
  }

  if (typeof deliveryFee === 'number' && Number.isFinite(deliveryFee) && deliveryFee >= 0) {
    restaurant.deliveryFee = roundMoney(deliveryFee);
  }
  if (typeof minOrder === 'number' && Number.isFinite(minOrder) && minOrder >= 0) {
    restaurant.minOrder = roundMoney(minOrder);
  }
  if (typeof prepMinutes === 'number' && Number.isFinite(prepMinutes) && prepMinutes >= 5) {
    restaurant.prepMinutes = Math.round(prepMinutes);
  }

  if (workingHours !== undefined) {
    const whResult = sanitizeWorkingHours(workingHours);
    if (!whResult.ok) {
      res.status(400).json({ error: whResult.error });
      return;
    }
    restaurant.workingHours = whResult.value;
    restaurant.openingHours = formatWorkingHoursSummary(whResult.value);
  } else if (typeof openingHours === 'string') {
    restaurant.openingHours = openingHours.trim().slice(0, 120);
  }

  if (typeof acceptingOrders === 'boolean') {
    const wasClosed = restaurant.isManuallyClosed === true || restaurant.acceptingOrders === false;
    restaurant.isManuallyClosed = !acceptingOrders;
    restaurant.acceptingOrders = acceptingOrders;

    // When reopening manually, move waiting_for_opening orders into normal pending queue (NEVER auto-accept!)
    if (wasClosed && acceptingOrders) {
      const nowOpen = new Date().toISOString();
      for (const ord of db.orders) {
        if (ord.restaurantId === restaurant.id && ord.status === 'waiting_for_opening') {
          ord.status = 'pending';
          ord.updatedAt = nowOpen;
          ord.timeline.push({
            status: 'pending',
            label: 'نُقل للطلبات الواردة بعد فتح المطعم',
            at: nowOpen,
            actorRole: req.authUser!.role,
            actorName: req.authUser!.name,
          });
          broadcastEvent('order:updated', ord, { restaurantId: restaurant.id, userId: ord.customerId });
        }
      }
    }

    addAudit(
      req.authUser!,
      acceptingOrders ? 'restaurant_opened_orders' : 'restaurant_closed_orders',
      'restaurant',
      restaurant.id,
      acceptingOrders
        ? `فتح المطعم يدويًا: ${restaurant.name}`
        : `أغلق المطعم يدويًا: ${restaurant.name}`
    );
  } else {
    addAudit(
      req.authUser!,
      'restaurant_info_updated',
      'restaurant',
      restaurant.id,
      `تحديث معلومات وساعات عمل المطعم: ${restaurant.name}`
    );
  }

  saveDatabase();
  const sanitized = sanitizePublicRestaurant(restaurant);
  broadcastEvent('catalog:updated', {
    restaurantId: restaurant.id,
    type: 'restaurant_info',
    acceptingOrders: !sanitized.isManuallyClosed,
    isManuallyClosed: sanitized.isManuallyClosed,
    openStatus: sanitized.openStatus,
  });
  res.json({ restaurant: sanitized });
});

// Dedicated Manual Open/Close Toggle (independent from working hours schedule)
app.post('/api/restaurant/toggle-open', requireAuth(restaurantRoles), (req: AuthedRequest, res) => {
  const restaurant = db.restaurants.find((r) => r.id === req.authUser!.restaurantId);
  if (!restaurant) {
    res.status(404).json({ error: 'المطعم غير موجود.' });
    return;
  }
  const nextClosed =
    typeof req.body?.isManuallyClosed === 'boolean'
      ? req.body.isManuallyClosed
      : !(restaurant.isManuallyClosed === true);
  const wasClosed = restaurant.isManuallyClosed === true;
  restaurant.isManuallyClosed = nextClosed;
  restaurant.acceptingOrders = !nextClosed;

  let movedCount = 0;
  const nowOpen = new Date().toISOString();
  if (wasClosed && !nextClosed) {
    for (const ord of db.orders) {
      if (ord.restaurantId === restaurant.id && ord.status === 'waiting_for_opening') {
        ord.status = 'pending';
        ord.updatedAt = nowOpen;
        ord.timeline.push({
          status: 'pending',
          label: 'نُقل للطلبات الواردة بعد فتح المطعم',
          at: nowOpen,
          actorRole: req.authUser!.role,
          actorName: req.authUser!.name,
        });
        addNotification({
          audience: 'customer',
          targetUserId: ord.customerId,
          title: `تم فتح المطعم — طلبك ${ord.orderNumber}`,
          body: `فتح مطعم ${restaurant.name} الآن وانتقل طلبك للمراجعة.`,
          type: 'order',
          orderId: ord.id,
        });
        broadcastEvent('order:updated', ord, { restaurantId: restaurant.id, userId: ord.customerId });
        movedCount++;
      }
    }
  }

  const openStatus = computeRestaurantOpenStatus(restaurant);
  addAudit(
    req.authUser!,
    nextClosed ? 'restaurant_manual_close' : 'restaurant_manual_open',
    'restaurant',
    restaurant.id,
    nextClosed
      ? `إغلاق يدوي للمطعم: ${restaurant.name}`
      : `فتح يدوي للمطعم: ${restaurant.name}${movedCount > 0 ? ` (تم نقل ${movedCount} طلب انتظار)` : ''}`
  );
  saveDatabase();
  broadcastEvent('catalog:updated', {
    restaurantId: restaurant.id,
    isManuallyClosed: restaurant.isManuallyClosed,
    openStatus,
  });
  res.json({
    isManuallyClosed: restaurant.isManuallyClosed,
    movedWaitingOrdersCount: movedCount,
    openStatus,
  });
});

app.post('/api/restaurant/orders/:id/status', requireAuth(restaurantRoles), (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const restaurant = db.restaurants.find((r) => r.id === user.restaurantId);
  if (!restaurant) {
    res.status(404).json({ error: 'المطعم غير موجود.' });
    return;
  }
  const order = db.orders.find((o) => o.id === req.params.id && o.restaurantId === user.restaurantId);
  if (!order) {
    res.status(404).json({ error: 'الطلب غير موجود ضمن طلبات مطعمك.' });
    return;
  }
  if (isTerminalStatus(order.status)) {
    res.status(400).json({ error: 'لا يمكن تعديل حالة طلب مكتمل أو ملغي أو مرفوض.' });
    return;
  }

  const nextStatus = req.body?.status as OrderStatus;
  const prepMinutes = Number(req.body?.prepMinutes || 0);
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : undefined;

  const allowed: OrderStatus[] = [
    'pending',
    'accepted',
    'rejected',
    'completed',
    'cancelled',
  ];
  if (!allowed.includes(nextStatus)) {
    res.status(400).json({ error: 'حالة الطلب غير صالحة. الحالات المسموحة: بانتظار المراجعة، مقبول، مرفوض، مكتمل، ملغي.' });
    return;
  }
  if ((nextStatus === 'rejected' || nextStatus === 'cancelled') && !reason) {
    res.status(400).json({ error: 'يرجى تحديد سبب رفض أو إلغاء الطلب.' });
    return;
  }

  // Idempotency guard when accepting an already-accepted order
  if (nextStatus === 'accepted' && order.status === 'accepted') {
    res.json({ order, walletBalance: roundMoney(restaurant.walletBalance ?? 0), alreadyAccepted: true });
    return;
  }

  // Atomic 5% commission deduction ONLY when accepting an order (blocks accept if wallet balance insufficient!)
  if (nextStatus === 'accepted') {
    const walletCheck = deductOrderCommissionFromWallet(db, restaurant, order, user.name);
    if (!walletCheck.ok) {
      res.status(400).json({
        error: `رصيد المحفظة غير كافٍ لقبول الطلب. العمولة المطلوبة: ${walletCheck.required} ج.م، الرصيد المتاح: ${walletCheck.available} ج.م. يرجى شحن المحفظة أولًا.`,
        code: 'INSUFFICIENT_WALLET_BALANCE',
        requiredCommission: walletCheck.required,
        availableBalance: walletCheck.available,
      });
      return;
    }
  }

  const prevStatus = order.status;
  const now = new Date().toISOString();
  order.status = nextStatus;
  order.updatedAt = now;
  if (prepMinutes >= 5) order.estimatedPrepMinutes = prepMinutes;
  if (nextStatus === 'rejected' || nextStatus === 'cancelled') {
    if (order.couponCode && prevStatus !== 'rejected' && prevStatus !== 'cancelled') {
      const usedCpn = db.coupons.find((c) => c.code.toUpperCase() === order.couponCode!.toUpperCase());
      if (usedCpn && usedCpn.usedCount > 0) usedCpn.usedCount -= 1;
    }
    order.commissionAmount = 0;
    order.restaurantNetAmount = 0;
    order.platformNetRevenue = 0;
    order.cancelledByRole = user.role;
    order.cancelledByName = user.name;
    order.cancelledAt = now;
    if (nextStatus === 'rejected') order.rejectionReason = reason;
    order.cancellationReason = reason;
  }

  if (nextStatus === 'completed') {
    order.paymentStatus = 'paid';
    order.completedAt = now;
    if (!order.customerConfirmationStatus) {
      order.customerConfirmationStatus = 'awaiting';
    }
    recordOrderCompletionLedger(db, order, user.name);
    const customer = db.users.find((u) => u.id === order.customerId);
    if (customer) {
      customer.loyaltyPoints += order.loyaltyPointsEarned;
      customer.membershipTier = computeTier(customer.loyaltyPoints);
    }
  }

  order.timeline.push({
    status: nextStatus,
    label: ORDER_STATUS_LABELS[nextStatus],
    at: now,
    actorRole: user.role,
    actorName: user.name,
    note: reason || (prepMinutes >= 5 ? `وقت التجهيز المقدر: ${prepMinutes} دقيقة` : undefined),
  });

  if (nextStatus === 'completed') {
    addNotification({
      audience: 'customer',
      targetUserId: order.customerId,
      title: `هل استلمت طلبك ${order.orderNumber}؟`,
      body: `قام ${order.restaurantName} بتحديث الطلب كمكتمل. يرجى فتح تفاصيل الطلب وتأكيد الاستلام أو الإبلاغ عن عدم الاستلام.`,
      type: 'order',
      orderId: order.id,
    });
  } else {
    addNotification({
      audience: 'customer',
      targetUserId: order.customerId,
      title: `تحديث الطلب ${order.orderNumber}`,
      body: `${ORDER_STATUS_LABELS[nextStatus]}${reason ? ` — ${reason}` : ''}`,
      type: 'order',
      orderId: order.id,
    });
  }

  if (nextStatus === 'rejected' || nextStatus === 'cancelled') {
    addNotification({
      audience: 'admin',
      title: `${nextStatus === 'rejected' ? 'طلب مرفوض' : 'طلب ملغي'} ${order.orderNumber}`,
      body: `بواسطة ${user.name} (${order.restaurantName}). السبب: ${reason}`,
      type: 'order',
      orderId: order.id,
    });
  }

  addAudit(user, 'order_status_updated', 'order', order.id, `${order.orderNumber} ← ${ORDER_STATUS_LABELS[nextStatus]}${reason ? ` (${reason})` : ''}`);
  saveDatabase();
  broadcastEvent('order:updated', order, { restaurantId: order.restaurantId, userId: order.customerId });
  if (nextStatus === 'accepted') {
    broadcastEvent('ledger:updated', { restaurantId: restaurant.id, walletBalance: restaurant.walletBalance });
  }
  res.json({ order, walletBalance: roundMoney(restaurant.walletBalance ?? 0) });
});

// ============================================================
// RESTAURANT WALLET & TOP-UP REQUESTS API
// ============================================================
app.get('/api/restaurant/wallet', requireAuth(restaurantRoles), (req: AuthedRequest, res) => {
  const restId = req.authUser!.restaurantId;
  const restaurant = db.restaurants.find((r) => r.id === restId);
  if (!restaurant) {
    res.status(404).json({ error: 'المطعم غير موجود.' });
    return;
  }
  const summary = getRestaurantWalletSummary(db, restaurant);
  const transactions = (db.walletTransactions || [])
    .filter((t) => t.restaurantId === restId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const topUpRequests = (db.walletTopUpRequests || [])
    .filter((r) => r.restaurantId === restId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  res.json({ summary, transactions, topUpRequests });
});

app.post('/api/restaurant/wallet/topup-requests', requireAuth(restaurantRoles), (_req: AuthedRequest, res) => {
  res.status(403).json({
    error: 'تم إلغاء طلبات شحن المحفظة من لوحة المطعم. شحن الرصيد يتم حصريًا عن طريق الإدارة الرئيسية فقط.',
    code: 'WALLET_RECHARGE_ADMIN_ONLY',
  });
});

app.get('/api/restaurant/wallet/receipt/:txId', requireAuth(restaurantRoles), (req: AuthedRequest, res) => {
  const tx = (db.walletTransactions || []).find(
    (t) => t.id === req.params.txId && t.restaurantId === req.authUser!.restaurantId && t.type === 'top_up'
  );
  if (!tx) {
    res.status(404).json({ error: 'الإيصال غير موجود.' });
    return;
  }
  res.json({
    receipt: {
      brand: 'MAT3AM MASR | مطاعم مصر',
      receiptNumber: tx.receiptNumber || tx.id,
      restaurantName: tx.restaurantName,
      amountReceived: tx.amount,
      previousBalance: tx.previousBalance,
      newBalance: tx.newBalance,
      referenceNumber: tx.referenceNumber || '',
      note: tx.note,
      confirmedBy: tx.recordedBy,
      status: 'مؤكد',
      createdAt: tx.createdAt,
    },
  });
});

// Menu Management (real-time synced & cloud-ready)
function normalizeMenuCustomizationGroups(raw: unknown): MenuItem['customizationGroups'] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((g) => g && typeof g === 'object' && typeof (g as { name?: unknown }).name === 'string' && (g as { name: string }).name.trim())
    .map((g, gi) => {
      const grp = g as {
        id?: string;
        name: string;
        type?: 'single' | 'multiple';
        required?: boolean;
        minSelect?: number;
        maxSelect?: number;
        options?: Array<{ id?: string; name?: string; priceDelta?: number; isAvailable?: boolean }>;
      };
      const type: 'single' | 'multiple' = grp.type === 'multiple' ? 'multiple' : 'single';
      const required = Boolean(grp.required);
      const options = Array.isArray(grp.options)
        ? grp.options
            .filter((o) => o && typeof o.name === 'string' && o.name.trim())
            .map((o, oi) => ({
              id: typeof o.id === 'string' && o.id.trim() ? o.id.trim() : uid(`opt_${gi}_${oi}`),
              name: o.name!.trim(),
              priceDelta: Number.isFinite(Number(o.priceDelta)) ? roundMoney(Number(o.priceDelta)) : 0,
              isAvailable: o.isAvailable !== false,
            }))
        : [];
      const minSelect = Number.isFinite(Number(grp.minSelect))
        ? Math.max(0, Math.floor(Number(grp.minSelect)))
        : required
        ? 1
        : 0;
      const maxSelect = Number.isFinite(Number(grp.maxSelect))
        ? Math.max(1, Math.floor(Number(grp.maxSelect)))
        : type === 'multiple'
        ? Math.max(1, options.length)
        : 1;
      return {
        id: typeof grp.id === 'string' && grp.id.trim() ? grp.id.trim() : uid(`grp_${gi}`),
        name: grp.name.trim(),
        type,
        required,
        minSelect,
        maxSelect,
        options,
      };
    });
}

app.post('/api/restaurant/menu', requireAuth(['restaurant_owner', 'restaurant_manager']), async (req: AuthedRequest, res) => {
  const b = req.body || {};
  const restId = req.authUser!.restaurantId!;
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  const priceNum = Number(b.basePrice);
  if (!name || !Number.isFinite(priceNum) || priceNum <= 0) {
    res.status(400).json({ error: 'يرجى إدخال اسم الصنف وسعر صحيح.' });
    return;
  }
  const category = String(b.category || 'أطباق رئيسية').trim() || 'أطباق رئيسية';
  const isActive = typeof b.isActive === 'boolean' ? b.isActive : true;
  const isSoldOut =
    typeof b.isSoldOut === 'boolean'
      ? b.isSoldOut
      : typeof b.isAvailable === 'boolean'
      ? !b.isAvailable
      : false;
  const rawImageUrl = typeof b.imageUrl === 'string' ? b.imageUrl.trim() : '';
  if (rawImageUrl && !isSafeMediaUrl(rawImageUrl)) {
    res.status(400).json({ error: 'رابط الصورة غير صالح أو غير آمن.' });
    return;
  }
  const safeGalleryUrls =
    Array.isArray(b.galleryUrls) && b.galleryUrls.length > 0
      ? b.galleryUrls.filter(isSafeMediaUrl)
      : rawImageUrl
      ? [rawImageUrl]
      : [];
  const nowIso = new Date().toISOString();
  const item: MenuItem = {
    id: uid('item'),
    restaurantId: restId,
    category,
    name,
    description: String(b.description || '').trim(),
    basePrice: roundMoney(priceNum),
    imageUrl: rawImageUrl,
    galleryUrls: safeGalleryUrls,
    isActive,
    isSoldOut,
    isAvailable: isActive && !isSoldOut,
    updatedAt: nowIso,
    isFeatured: Boolean(b.isFeatured),
    stockCount: Number.isFinite(Number(b.stockCount)) ? Math.max(0, Number(b.stockCount)) : 25,
    lowStockThreshold: Number.isFinite(Number(b.lowStockThreshold)) ? Math.max(0, Number(b.lowStockThreshold)) : 5,
    prepMinutes: Number.isFinite(Number(b.prepMinutes)) ? Math.max(1, Number(b.prepMinutes)) : 20,
    calories: Number.isFinite(Number(b.calories)) ? Number(b.calories) : undefined,
    customizationGroups: normalizeMenuCustomizationGroups(b.customizationGroups),
  };
  db.menuItems.unshift(item);
  saveDatabase();
  const cloudSync = !isDemoMode() ? await syncMenuItemToSupabase(item) : { synced: false, skippedReason: 'demo_mode' };
  broadcastEvent('menu:updated', { action: 'created', restaurantId: item.restaurantId, itemId: item.id, item }, { restaurantId: item.restaurantId });
  broadcastEvent('catalog:updated', { restaurantId: item.restaurantId });
  res.status(201).json({ item, cloudSync });
});

async function handleUpdateRestaurantMenuItem(req: AuthedRequest, res: Response) {
  const item = db.menuItems.find(
    (m) => m.id === req.params.id && m.restaurantId === req.authUser!.restaurantId
  );
  if (!item) {
    res.status(404).json({ error: 'الصنف غير موجود.' });
    return;
  }
  const b = req.body || {};
  if (typeof b.name === 'string' && b.name.trim()) item.name = b.name.trim();
  if (typeof b.description === 'string') item.description = b.description.trim();
  if (typeof b.category === 'string' && b.category.trim()) item.category = b.category.trim();
  if (b.basePrice !== undefined) {
    const p = Number(b.basePrice);
    if (!Number.isFinite(p) || p <= 0) {
      res.status(400).json({ error: 'يرجى إدخال سعر صحيح أكبر من صفر.' });
      return;
    }
    item.basePrice = roundMoney(p);
  }
  if (typeof b.imageUrl === 'string') {
    const trimmedImg = b.imageUrl.trim();
    if (trimmedImg && !isSafeMediaUrl(trimmedImg)) {
      res.status(400).json({ error: 'رابط الصورة غير صالح أو غير آمن.' });
      return;
    }
    item.imageUrl = trimmedImg;
    if (!Array.isArray(b.galleryUrls)) {
      item.galleryUrls = trimmedImg ? [trimmedImg] : [];
    }
  }
  if (Array.isArray(b.galleryUrls)) {
    item.galleryUrls = b.galleryUrls.filter(isSafeMediaUrl);
  }
  if (typeof b.isFeatured === 'boolean') item.isFeatured = b.isFeatured;
  if (b.stockCount !== undefined && Number.isFinite(Number(b.stockCount)) && Number(b.stockCount) >= 0) {
    item.stockCount = Number(b.stockCount);
  }
  if (b.prepMinutes !== undefined && Number.isFinite(Number(b.prepMinutes)) && Number(b.prepMinutes) >= 1) {
    item.prepMinutes = Number(b.prepMinutes);
  }
  if (Array.isArray(b.customizationGroups)) item.customizationGroups = normalizeMenuCustomizationGroups(b.customizationGroups);

  const currentIsActive = item.isActive !== false;
  const currentIsSoldOut = typeof item.isSoldOut === 'boolean' ? item.isSoldOut : !item.isAvailable;
  const nextIsActive = typeof b.isActive === 'boolean' ? b.isActive : currentIsActive;
  let nextIsSoldOut = typeof b.isSoldOut === 'boolean' ? b.isSoldOut : currentIsSoldOut;
  if (typeof b.isSoldOut !== 'boolean' && typeof b.isAvailable === 'boolean') {
    nextIsSoldOut = !b.isAvailable;
  }
  item.isActive = nextIsActive;
  item.isSoldOut = nextIsSoldOut;
  item.isAvailable = nextIsActive && !nextIsSoldOut;
  item.updatedAt = new Date().toISOString();

  saveDatabase();
  const cloudSync = !isDemoMode() ? await syncMenuItemToSupabase(item) : { synced: false, skippedReason: 'demo_mode' };
  broadcastEvent('menu:updated', { action: 'updated', restaurantId: item.restaurantId, itemId: item.id, item }, { restaurantId: item.restaurantId });
  broadcastEvent('catalog:updated', { restaurantId: item.restaurantId });
  res.json({ item, cloudSync });
}

app.put('/api/restaurant/menu/:id', requireAuth(['restaurant_owner', 'restaurant_manager']), handleUpdateRestaurantMenuItem);
app.patch('/api/restaurant/menu/:id', requireAuth(['restaurant_owner', 'restaurant_manager']), handleUpdateRestaurantMenuItem);

app.delete('/api/restaurant/menu/:id', requireAuth(['restaurant_owner', 'restaurant_manager']), async (req: AuthedRequest, res) => {
  const idx = db.menuItems.findIndex(
    (m) => m.id === req.params.id && m.restaurantId === req.authUser!.restaurantId
  );
  if (idx === -1) {
    res.status(404).json({ error: 'الصنف غير موجود.' });
    return;
  }
  const [removed] = db.menuItems.splice(idx, 1);
  saveDatabase();
  const cloudSync = !isDemoMode()
    ? await deleteMenuItemFromSupabase(removed.id, removed.restaurantId)
    : { synced: false, skippedReason: 'demo_mode' };
  broadcastEvent('menu:updated', { action: 'deleted', restaurantId: removed.restaurantId, itemId: removed.id }, { restaurantId: removed.restaurantId });
  broadcastEvent('catalog:updated', { restaurantId: removed.restaurantId });
  res.json({ ok: true, cloudSync });
});

// Restaurant Menu Category Management
app.post('/api/restaurant/menu-categories', requireAuth(['restaurant_owner', 'restaurant_manager']), async (req: AuthedRequest, res) => {
  const restId = req.authUser!.restaurantId!;
  const restaurant = db.restaurants.find((r) => r.id === restId);
  if (!restaurant) {
    res.status(404).json({ error: 'المطعم غير موجود.' });
    return;
  }
  const name = String(req.body?.name || '').trim();
  if (name.length < 2 || name.length > 60) {
    res.status(400).json({ error: 'اسم التصنيف يجب أن يكون بين حرفين و٦٠ حرفًا.' });
    return;
  }
  const existing = getRestaurantMenuCategories(restaurant);
  if (existing.includes(name)) {
    res.status(400).json({ error: 'هذا التصنيف موجود بالفعل.' });
    return;
  }
  restaurant.customMenuCategories = [...(restaurant.customMenuCategories || []), name];
  saveDatabase();
  const cloudSync = !isDemoMode()
    ? await syncRestaurantCategoriesToSupabase(restId, restaurant.customMenuCategories)
    : { synced: false, skippedReason: 'demo_mode' };
  const categories = getRestaurantMenuCategories(restaurant);
  broadcastEvent('menu:updated', { action: 'categories_updated', restaurantId: restId, categories }, { restaurantId: restId });
  broadcastEvent('catalog:updated', { restaurantId: restId });
  res.status(201).json({ categories, cloudSync });
});

app.patch('/api/restaurant/menu-categories', requireAuth(['restaurant_owner', 'restaurant_manager']), async (req: AuthedRequest, res) => {
  const restId = req.authUser!.restaurantId!;
  const restaurant = db.restaurants.find((r) => r.id === restId);
  if (!restaurant) {
    res.status(404).json({ error: 'المطعم غير موجود.' });
    return;
  }
  const oldName = String(req.body?.oldName || '').trim();
  const newName = String(req.body?.newName || '').trim();
  if (!oldName || newName.length < 2 || newName.length > 60) {
    res.status(400).json({ error: 'يرجى إدخال اسم تصنيف جديد صالح.' });
    return;
  }
  const custom = (restaurant.customMenuCategories || []).filter((c) => c !== oldName);
  if (!custom.includes(newName)) custom.push(newName);
  restaurant.customMenuCategories = custom;
  const affected: MenuItem[] = [];
  for (const m of db.menuItems) {
    if (m.restaurantId === restId && m.category === oldName) {
      m.category = newName;
      m.updatedAt = new Date().toISOString();
      affected.push(m);
    }
  }
  saveDatabase();
  const cloudSync = !isDemoMode()
    ? await syncRestaurantCategoriesToSupabase(restId, restaurant.customMenuCategories)
    : { synced: false, skippedReason: 'demo_mode' };
  if (!isDemoMode() && affected.length > 0) {
    for (const m of affected) await syncMenuItemToSupabase(m);
  }
  const categories = getRestaurantMenuCategories(restaurant);
  broadcastEvent('menu:updated', { action: 'categories_updated', restaurantId: restId, categories }, { restaurantId: restId });
  broadcastEvent('catalog:updated', { restaurantId: restId });
  res.json({ categories, updatedItems: affected.length, cloudSync });
});

app.delete('/api/restaurant/menu-categories', requireAuth(['restaurant_owner', 'restaurant_manager']), async (req: AuthedRequest, res) => {
  const restId = req.authUser!.restaurantId!;
  const restaurant = db.restaurants.find((r) => r.id === restId);
  if (!restaurant) {
    res.status(404).json({ error: 'المطعم غير موجود.' });
    return;
  }
  const name = String(req.body?.name || req.query?.name || '').trim();
  if (!name) {
    res.status(400).json({ error: 'يرجى تحديد اسم التصنيف.' });
    return;
  }
  const usedCount = db.menuItems.filter((m) => m.restaurantId === restId && m.category === name).length;
  if (usedCount > 0) {
    res.status(400).json({
      error: `لا يمكن حذف التصنيف "${name}" لأنه يحتوي على ${usedCount} صنف. انقل الأصناف لتصنيف آخر أولًا.`,
    });
    return;
  }
  restaurant.customMenuCategories = (restaurant.customMenuCategories || []).filter((c) => c !== name);
  saveDatabase();
  const cloudSync = !isDemoMode()
    ? await syncRestaurantCategoriesToSupabase(restId, restaurant.customMenuCategories)
    : { synced: false, skippedReason: 'demo_mode' };
  const categories = getRestaurantMenuCategories(restaurant);
  broadcastEvent('menu:updated', { action: 'categories_updated', restaurantId: restId, categories }, { restaurantId: restId });
  broadcastEvent('catalog:updated', { restaurantId: restId });
  res.json({ categories, cloudSync });
});

// Branch Management
app.post('/api/restaurant/branches', requireAuth(['restaurant_owner', 'restaurant_manager']), (req: AuthedRequest, res) => {
  const restaurant = db.restaurants.find((r) => r.id === req.authUser!.restaurantId);
  if (!restaurant) {
    res.status(404).json({ error: 'المطعم غير موجود.' });
    return;
  }
  const b = req.body || {};
  if (!b.name || !b.area || !b.city) {
    res.status(400).json({ error: 'يرجى إدخال اسم الفرع والمدينة والمنطقة.' });
    return;
  }
  const branch = {
    id: uid('br'),
    restaurantId: restaurant.id,
    name: String(b.name).trim(),
    city: String(b.city).trim(),
    area: String(b.area).trim(),
    address: String(b.address || '').trim(),
    phone: String(b.phone || '').trim(),
    openingHours: String(b.openingHours || restaurant.openingHours),
    isOpen: b.isOpen !== false,
    deliveryFee: Number(b.deliveryFee ?? restaurant.deliveryFee),
    minOrder: Number(b.minOrder ?? restaurant.minOrder),
    prepMinutes: Number(b.prepMinutes ?? restaurant.prepMinutes),
    deliveryAreas: Array.isArray(b.deliveryAreas) ? b.deliveryAreas : [String(b.area)],
    supportsPickup: b.supportsPickup !== false,
    supportsDelivery: b.supportsDelivery !== false,
  };
  restaurant.branches.push(branch);
  saveDatabase();
  broadcastEvent('catalog:updated', { restaurantId: restaurant.id });
  res.status(201).json({ branch });
});

app.patch('/api/restaurant/branches/:branchId', requireAuth(['restaurant_owner', 'restaurant_manager']), (req: AuthedRequest, res) => {
  const restaurant = db.restaurants.find((r) => r.id === req.authUser!.restaurantId);
  const branch = restaurant?.branches.find((br) => br.id === req.params.branchId);
  if (!branch) {
    res.status(404).json({ error: 'الفرع غير موجود.' });
    return;
  }
  const b = req.body || {};
  if (typeof b.isOpen === 'boolean') branch.isOpen = b.isOpen;
  if (typeof b.deliveryFee === 'number' && b.deliveryFee >= 0) branch.deliveryFee = b.deliveryFee;
  if (typeof b.minOrder === 'number' && b.minOrder >= 0) branch.minOrder = b.minOrder;
  if (typeof b.prepMinutes === 'number' && b.prepMinutes >= 5) branch.prepMinutes = b.prepMinutes;
  if (Array.isArray(b.deliveryAreas)) branch.deliveryAreas = b.deliveryAreas;
  saveDatabase();
  broadcastEvent('catalog:updated', { restaurantId: restaurant!.id });
  res.json({ branch });
});

// Employee Management
app.post('/api/restaurant/employees', requireAuth(['restaurant_owner']), (req: AuthedRequest, res) => {
  const schema = z.object({
    name: z.string().min(2).max(80),
    email: z.string().email().max(120),
    phone: z.string().min(8).max(20),
    password: z.string().min(6).max(128),
    role: z.enum(['restaurant_manager', 'restaurant_staff']),
    permissions: z.array(z.string()).default(['orders']),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'بيانات الموظف غير مكتملة.' });
    return;
  }
  const emailLower = parsed.data.email.trim().toLowerCase();
  if (db.users.some((u) => u.email.toLowerCase() === emailLower)) {
    res.status(409).json({ error: 'البريد الإلكتروني مسجل بالفعل.' });
    return;
  }
  const { hash, salt } = hashPassword(parsed.data.password);
  const employee: UserRecord = {
    id: uid('emp'),
    name: parsed.data.name.trim(),
    email: emailLower,
    phone: parsed.data.phone.trim(),
    role: parsed.data.role,
    restaurantId: req.authUser!.restaurantId,
    permissions: parsed.data.permissions,
    passwordHash: hash,
    passwordSalt: salt,
    loyaltyPoints: 0,
    membershipTier: 'برونزي',
    favoriteRestaurantIds: [],
    addresses: [],
    isRestricted: false,
    createdAt: new Date().toISOString(),
  };
  db.users.push(employee);
  addAudit(req.authUser!, 'employee_created', 'user', employee.id, `إضافة موظف: ${employee.name} (${employee.role})`);
  saveDatabase();
  res.status(201).json({ employee: sanitizeUser(employee) });
});

// ============================================================
// ADMIN MAIN CONTROL PANEL API
// ============================================================
app.get('/api/admin/dashboard', requireAuth(['admin']), (_req, res) => {
  const totalOrders = db.orders.length;
  const activeOrders = db.orders.filter((o) => !isTerminalStatus(o.status)).length;
  const completedOrders = db.orders.filter((o) => o.status === 'completed');
  const cancelledOrders = db.orders.filter((o) => ['cancelled', 'rejected'].includes(o.status)).length;
  const restaurantBalances = db.restaurants.map((r) => computeRestaurantBalance(r, db.orders, db.ledger));
  const gmv = roundMoney(restaurantBalances.reduce((s, b) => s + b.grossSales, 0));
  const totalCommissions = roundMoney(restaurantBalances.reduce((s, b) => s + b.totalCommissions, 0));
  const collectedCommissions = roundMoney(restaurantBalances.reduce((s, b) => s + b.collectedCommissions, 0));
  const commissionsDue = roundMoney(restaurantBalances.reduce((s, b) => s + b.commissionDue, 0));
  const totalSettlements = roundMoney(restaurantBalances.reduce((s, b) => s + b.settlementsPaid, 0));
  const totalRefunds = roundMoney(restaurantBalances.reduce((s, b) => s + b.refundsTotal, 0));
  const liabilities = roundMoney(restaurantBalances.reduce((s, b) => s + b.settlementRemaining, 0));
  const totalBranches = db.restaurants.reduce((s, r) => s + r.branches.length, 0);

  res.json({
    metrics: {
      totalCustomers: db.users.filter((u) => u.role === 'customer').length,
      totalRestaurants: db.restaurants.length,
      activeRestaurants: db.restaurants.filter((r) => r.status === 'active').length,
      pendingRestaurants: db.restaurants.filter((r) => r.status === 'pending').length,
      totalBranches,
      totalOrders,
      activeOrders,
      completedOrdersCount: completedOrders.length,
      cancelledOrders,
      grossTransactionValue: gmv,
      platformRevenue: totalCommissions,
      totalCommissions,
      collectedCommissions,
      commissionsDue,
      totalSettlements,
      totalRefunds,
      restaurantLiabilities: liabilities,
    },
    restaurantBalances,
    restaurants: db.restaurants.map((r) => ({
      ...r,
      ...enrichRestaurantCategories(r),
      openStatus: computeRestaurantOpenStatus(r),
    })),
    restaurantCategories: getSortedRestaurantCategories(false).map((c) => ({
      ...c,
      restaurantCount: db.restaurants.filter((r) => getRestaurantCategoryIds(r).includes(c.id)).length,
    })),
    customers: db.users.filter((u) => u.role === 'customer').map(sanitizeUser),
    orders: [...db.orders]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((o) =>
        o.status === 'cancelled' || o.status === 'rejected'
          ? { ...o, commissionAmount: 0, restaurantNetAmount: 0, platformNetRevenue: 0 }
          : o
      ),
    ledger: db.ledger,
    coupons: db.coupons,
    offers: db.offers || [],
    banners: db.banners,
    complaints: db.complaints.map(enrichComplaintForResponse),
    platformComplaints: db.complaints
      .filter((c) => (c.complaintType || (c.restaurantId ? 'restaurant' : 'platform')) === 'platform')
      .map(enrichComplaintForResponse)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    restaurantComplaints: db.complaints
      .filter((c) => (c.complaintType || (c.restaurantId ? 'restaurant' : 'platform')) === 'restaurant')
      .map(enrichComplaintForResponse)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    paymentConfig: db.paymentConfig,
    auditLogs: db.auditLogs.slice(0, 60),
    settings: db.settings,
    notifications: db.notifications.filter((n) => n.audience === 'admin').slice(0, 30),
  });
});

// Super Admin: Restaurant Sales & Order Monitoring (strictly computed from real order records)
app.get('/api/admin/sales-monitoring', requireAuth(['admin']), (req, res) => {
  const restaurantIdFilter = String(req.query.restaurantId || '').trim();
  const fromDate = String(req.query.fromDate || '').trim();
  const toDate = String(req.query.toDate || '').trim();
  const statusFilter = String(req.query.status || '').trim();
  const confirmationFilter = String(req.query.confirmationStatus || '').trim();

  const fromMs = fromDate ? Date.parse(`${fromDate}T00:00:00.000Z`) : NaN;
  const toMs = toDate ? Date.parse(`${toDate}T23:59:59.999Z`) : NaN;

  const userById = new Map(db.users.map((u) => [u.id, u]));

  const enrichOrder = (o: Order) => {
    const isCancel = o.status === 'cancelled' || o.status === 'rejected';
    const isCompleted = o.status === 'completed';
    const customer = userById.get(o.customerId);
    const cancelTimeline = isCancel
      ? [...(o.timeline || [])].reverse().find((t) => t.status === 'cancelled' || t.status === 'rejected')
      : undefined;
    const confirmationStatus = isCompleted ? o.customerConfirmationStatus || 'awaiting' : undefined;
    return {
      ...o,
      commissionAmount: isCancel ? 0 : isCompleted ? roundMoney(o.commissionAmount) : 0,
      effectiveCommission: isCompleted ? roundMoney(o.commissionAmount) : 0,
      restaurantNetAmount: isCancel ? 0 : o.restaurantNetAmount,
      platformNetRevenue: isCancel ? 0 : o.platformNetRevenue,
      customerEmail: customer?.email || '',
      confirmationStatus,
      needsAdminReview: confirmationStatus === 'not_received' || Boolean(o.needsAdminReview),
      cancelledByRole: o.cancelledByRole || (cancelTimeline?.actorRole as UserRole | undefined),
      cancelledByName: o.cancelledByName || cancelTimeline?.actorName,
      cancelledAt: o.cancelledAt || cancelTimeline?.at,
      cancellationReasonDisplay: o.cancellationReason || o.rejectionReason || cancelTimeline?.note || '',
    };
  };

  const inDateRange = (o: Order) => {
    const t = Date.parse(o.createdAt);
    if (!Number.isNaN(fromMs) && t < fromMs) return false;
    if (!Number.isNaN(toMs) && t > toMs) return false;
    return true;
  };

  const dateScopedOrders = db.orders.filter(inDateRange).map(enrichOrder);

  const filteredOrders = dateScopedOrders
    .filter((o) => {
      if (restaurantIdFilter && restaurantIdFilter !== 'all' && o.restaurantId !== restaurantIdFilter) return false;
      if (statusFilter && statusFilter !== 'all') {
        if (statusFilter === 'cancelled_or_rejected') {
          if (o.status !== 'cancelled' && o.status !== 'rejected') return false;
        } else if (o.status !== statusFilter) {
          return false;
        }
      }
      if (confirmationFilter && confirmationFilter !== 'all') {
        if (o.status !== 'completed' || o.confirmationStatus !== confirmationFilter) return false;
      }
      return true;
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const salesPeriodLabel =
    fromDate && toDate
      ? `من ${fromDate} إلى ${toDate}`
      : fromDate
        ? `من ${fromDate} حتى اليوم`
        : toDate
          ? `حتى ${toDate}`
          : 'كل الفترات (مباشر)';

  // Every registered restaurant MUST appear automatically (even with 0 orders)
  const restaurants = db.restaurants
    .filter((r) => !restaurantIdFilter || restaurantIdFilter === 'all' || r.id === restaurantIdFilter)
    .map((r) => {
      const restOrders = filteredOrders.filter((o) => o.restaurantId === r.id);
      const accepted = restOrders.filter((o) => o.status === 'accepted');
      const rejected = restOrders.filter((o) => o.status === 'rejected');
      const cancelledOnly = restOrders.filter((o) => o.status === 'cancelled');
      const completed = restOrders.filter((o) => o.status === 'completed');
      const cancelled = restOrders.filter((o) => o.status === 'cancelled' || o.status === 'rejected');
      const totalSales = roundMoney(completed.reduce((s, o) => s + o.total, 0));
      const totalCommission = roundMoney(
        restOrders
          .filter((o) => o.status === 'accepted' || o.status === 'completed')
          .reduce((s, o) => s + (o.commissionDeducted ? o.commissionAmount : o.effectiveCommission), 0)
      );
      const confirmedCount = completed.filter((o) => o.confirmationStatus === 'confirmed').length;
      const awaitingCount = completed.filter((o) => o.confirmationStatus === 'awaiting').length;
      const notReceivedCount = completed.filter((o) => o.confirmationStatus === 'not_received').length;
      return {
        id: r.id,
        name: r.name,
        logoUrl: r.logoUrl,
        status: r.status,
        commissionRate: r.commissionRate,
        walletBalance: roundMoney(Math.max(0, Number(r.walletBalance ?? 0))),
        totalOrders: restOrders.length,
        acceptedOrders: accepted.length,
        rejectedOrders: rejected.length,
        cancelledOnlyOrders: cancelledOnly.length,
        completedOrders: completed.length,
        cancelledOrders: cancelled.length,
        totalSales,
        totalCommission,
        confirmedCount,
        awaitingCount,
        notReceivedCount,
        salesPeriodLabel,
      };
    });

  const completedAll = filteredOrders.filter((o) => o.status === 'completed');
  const cancelledAll = filteredOrders.filter((o) => o.status === 'cancelled' || o.status === 'rejected');
  const totals = {
    totalRestaurants: db.restaurants.length,
    totalOrders: filteredOrders.length,
    acceptedOrders: filteredOrders.filter((o) => o.status === 'accepted').length,
    rejectedOrders: filteredOrders.filter((o) => o.status === 'rejected').length,
    completedOrders: completedAll.length,
    cancelledOrders: cancelledAll.length,
    totalSales: roundMoney(completedAll.reduce((s, o) => s + o.total, 0)),
    totalCommission: roundMoney(completedAll.reduce((s, o) => s + o.effectiveCommission, 0)),
    confirmedCount: completedAll.filter((o) => o.confirmationStatus === 'confirmed').length,
    awaitingCount: completedAll.filter((o) => o.confirmationStatus === 'awaiting').length,
    notReceivedCount: completedAll.filter((o) => o.confirmationStatus === 'not_received').length,
    salesPeriodLabel,
  };

  res.json({
    salesPeriodLabel,
    totals,
    restaurants,
    orders: filteredOrders,
    walletTransactions: (db.walletTransactions || [])
      .filter((t) => !restaurantIdFilter || restaurantIdFilter === 'all' || t.restaurantId === restaurantIdFilter)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    topUpRequests: (db.walletTopUpRequests || [])
      .filter((t) => !restaurantIdFilter || restaurantIdFilter === 'all' || t.restaurantId === restaurantIdFilter)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    allRestaurants: db.restaurants.map((r) => ({ id: r.id, name: r.name })),
  });
});

// ============================================================
// SUPER ADMIN: GOVERNORATES MANAGEMENT
// ============================================================
app.get('/api/admin/governorates', requireAuth(['admin']), (_req, res) => {
  const governorates = [...(db.governorates || [])]
    .sort((a, b) => a.displayOrder - b.displayOrder)
    .map((g) => ({
      ...g,
      restaurantCount: db.restaurants.filter((r) => r.governorateId === g.id || r.governorate === g.nameAr).length,
    }));
  res.json({ governorates });
});

app.post('/api/admin/governorates', requireAuth(['admin']), (req: AuthedRequest, res) => {
  const nameAr = String(req.body?.nameAr || '').trim();
  const nameEn = String(req.body?.nameEn || '').trim();
  if (nameAr.length < 2 || nameAr.length > 60) {
    res.status(400).json({ error: 'اسم المحافظة مطلوب (حرفان على الأقل).' });
    return;
  }
  if (!Array.isArray(db.governorates)) db.governorates = [];
  if (db.governorates.some((g) => g.nameAr.trim() === nameAr)) {
    res.status(409).json({ error: 'هذه المحافظة موجودة بالفعل.' });
    return;
  }
  const now = new Date().toISOString();
  const gov = {
    id: uid('gov'),
    nameAr,
    nameEn: nameEn || undefined,
    isActive: req.body?.isActive !== false,
    displayOrder: db.governorates.length + 1,
    createdAt: now,
    updatedAt: now,
  };
  db.governorates.push(gov);
  addAudit(req.authUser!, 'governorate_created', 'governorate', gov.id, `إضافة محافظة: ${gov.nameAr}`);
  saveDatabase();
  broadcastEvent('catalog:updated', { type: 'governorate' });
  res.status(201).json({ governorate: gov });
});

app.patch('/api/admin/governorates/:id', requireAuth(['admin']), (req: AuthedRequest, res) => {
  const gov = (db.governorates || []).find((g) => g.id === req.params.id);
  if (!gov) {
    res.status(404).json({ error: 'المحافظة غير موجودة.' });
    return;
  }
  if (typeof req.body?.nameAr === 'string' && req.body.nameAr.trim().length >= 2) {
    const nextName = req.body.nameAr.trim().slice(0, 60);
    for (const r of db.restaurants) {
      if (r.governorateId === gov.id) {
        r.governorate = nextName;
        r.city = nextName;
      }
    }
    gov.nameAr = nextName;
  }
  if (typeof req.body?.nameEn === 'string') gov.nameEn = req.body.nameEn.trim() || undefined;
  if (typeof req.body?.isActive === 'boolean') gov.isActive = req.body.isActive;
  gov.updatedAt = new Date().toISOString();
  saveDatabase();
  broadcastEvent('catalog:updated', { type: 'governorate' });
  res.json({ governorate: gov });
});

app.delete('/api/admin/governorates/:id', requireAuth(['admin']), (req: AuthedRequest, res) => {
  const gov = (db.governorates || []).find((g) => g.id === req.params.id);
  if (!gov) {
    res.status(404).json({ error: 'المحافظة غير موجودة.' });
    return;
  }
  const usedCount = db.restaurants.filter((r) => r.governorateId === gov.id).length;
  if (usedCount > 0) {
    res.status(400).json({ error: `لا يمكن حذف محافظة "${gov.nameAr}" لأنها مرتبطة بعدد ${usedCount} مطعم.` });
    return;
  }
  db.governorates = (db.governorates || []).filter((g) => g.id !== gov.id);
  addAudit(req.authUser!, 'governorate_deleted', 'governorate', gov.id, `حذف محافظة: ${gov.nameAr}`);
  saveDatabase();
  broadcastEvent('catalog:updated', { type: 'governorate' });
  res.json({ ok: true });
});

// ============================================================
// SUPER ADMIN: RESTAURANT WALLETS & TOP-UP REQUESTS
// ============================================================
app.get('/api/admin/wallets', requireAuth(['admin']), (_req, res) => {
  const wallets = db.restaurants.map((r) => getRestaurantWalletSummary(db, r));
  const transactions = [...(db.walletTransactions || [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const topUpRequests = [...(db.walletTopUpRequests || [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  res.json({ wallets, transactions, topUpRequests });
});

app.get('/api/admin/wallet-topup-requests', requireAuth(['admin']), (_req, res) => {
  const requests = [...(db.walletTopUpRequests || [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  res.json({ requests });
});

app.post('/api/admin/wallets/:restaurantId/recharge', requireAuth(['admin']), (req: AuthedRequest, res) => {
  const restaurant = db.restaurants.find((r) => r.id === req.params.restaurantId);
  if (!restaurant) {
    res.status(404).json({ error: 'المطعم غير موجود.' });
    return;
  }
  const amount = Number(req.body?.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1000000) {
    res.status(400).json({ error: 'يرجى إدخال مبلغ شحن صحيح أكبر من صفر.' });
    return;
  }
  const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 400) : '';
  const referenceNumber =
    typeof req.body?.referenceNumber === 'string' ? req.body.referenceNumber.trim().slice(0, 120) : '';

  const transaction = rechargeRestaurantWallet(
    db,
    restaurant,
    amount,
    req.authUser!.name,
    note || undefined,
    referenceNumber || undefined
  );

  addNotification({
    audience: 'restaurant',
    restaurantId: restaurant.id,
    title: `تم شحن محفظة مطعمك (+${transaction.amount} ج.م)`,
    body: `تمت إضافة ${transaction.amount} ج.م بواسطة الإدارة. رصيدك الحالي: ${transaction.newBalance} ج.م. رقم الإيصال: ${transaction.receiptNumber}.`,
    type: 'finance',
  });
  addAudit(
    req.authUser!,
    'wallet_recharged_by_admin',
    'wallet_transaction',
    transaction.id,
    `شحن مباشر لمحفظة ${restaurant.name} بمبلغ ${transaction.amount} ج.م (السابق: ${transaction.previousBalance} → الجديد: ${transaction.newBalance})`
  );
  saveDatabase();
  broadcastEvent('ledger:updated', {
    type: 'admin_recharge',
    restaurantId: restaurant.id,
    walletBalance: transaction.newBalance,
  });

  res.status(201).json({
    transaction,
    walletBalance: transaction.newBalance,
    receipt: {
      brand: 'MAT3AM MASR | مطاعم مصر',
      receiptNumber: transaction.receiptNumber || transaction.id,
      restaurantName: restaurant.name,
      amountReceived: transaction.amount,
      previousBalance: transaction.previousBalance,
      newBalance: transaction.newBalance,
      referenceNumber: transaction.referenceNumber || '',
      note: transaction.note,
      confirmedBy: req.authUser!.name,
      status: 'مؤكد',
      createdAt: transaction.createdAt,
    },
  });
});

app.post('/api/admin/wallet-topup-requests/:id/approve', requireAuth(['admin']), (req: AuthedRequest, res) => {
  const topUpReq = (db.walletTopUpRequests || []).find((r) => r.id === req.params.id);
  if (!topUpReq) {
    res.status(404).json({ error: 'طلب الشحن غير موجود.' });
    return;
  }
  if (topUpReq.status !== 'pending') {
    res.status(409).json({ error: 'تمت معالجة طلب الشحن هذا مسبقًا.' });
    return;
  }
  const restaurant = db.restaurants.find((r) => r.id === topUpReq.restaurantId);
  if (!restaurant) {
    res.status(404).json({ error: 'المطعم غير موجود.' });
    return;
  }
  const confirmedAmount = Number(req.body?.confirmedAmount ?? topUpReq.requestedAmount);
  if (!Number.isFinite(confirmedAmount) || confirmedAmount <= 0 || confirmedAmount > 1000000) {
    res.status(400).json({ error: 'يرجى إدخال مبلغ مؤكد صحيح.' });
    return;
  }
  const adminNote = typeof req.body?.adminNote === 'string' ? req.body.adminNote.trim().slice(0, 400) : '';
  const { transaction, request } = approveWalletTopUp(db, topUpReq, restaurant, confirmedAmount, req.authUser!.name, adminNote);

  addNotification({
    audience: 'restaurant',
    restaurantId: restaurant.id,
    title: `تم اعتماد شحن المحفظة (+${transaction.amount} ج.م)`,
    body: `رصيدك الجديد: ${transaction.newBalance} ج.م. رقم الإيصال: ${transaction.receiptNumber}.`,
    type: 'finance',
  });
  addAudit(req.authUser!, 'wallet_topup_approved', 'wallet_topup_request', request.id, `اعتماد شحن ${restaurant.name} بمبلغ ${transaction.amount} ج.م (إيصال ${transaction.receiptNumber})`);
  saveDatabase();
  broadcastEvent('ledger:updated', { type: 'topup_approved', restaurantId: restaurant.id, walletBalance: transaction.newBalance });
  res.json({
    request,
    transaction,
    walletBalance: transaction.newBalance,
    receipt: {
      brand: 'MAT3AM MASR | مطاعم مصر',
      receiptNumber: transaction.receiptNumber || transaction.id,
      restaurantName: restaurant.name,
      amountReceived: transaction.amount,
      previousBalance: transaction.previousBalance,
      newBalance: transaction.newBalance,
      referenceNumber: transaction.referenceNumber || '',
      note: transaction.note,
      confirmedBy: req.authUser!.name,
      status: 'مؤكد',
      createdAt: transaction.createdAt,
    },
  });
});

app.post('/api/admin/wallet-topup-requests/:id/reject', requireAuth(['admin']), (req: AuthedRequest, res) => {
  const topUpReq = (db.walletTopUpRequests || []).find((r) => r.id === req.params.id);
  if (!topUpReq) {
    res.status(404).json({ error: 'طلب الشحن غير موجود.' });
    return;
  }
  if (topUpReq.status !== 'pending') {
    res.status(409).json({ error: 'تمت معالجة طلب الشحن هذا مسبقًا.' });
    return;
  }
  const adminNote = String(req.body?.adminNote || '').trim().slice(0, 400);
  if (!adminNote) {
    res.status(400).json({ error: 'يرجى إدخال سبب رفض طلب الشحن.' });
    return;
  }
  const now = new Date().toISOString();
  topUpReq.status = 'rejected';
  topUpReq.adminNote = adminNote;
  topUpReq.reviewedBy = req.authUser!.name;
  topUpReq.reviewedAt = now;
  topUpReq.updatedAt = now;

  addNotification({
    audience: 'restaurant',
    restaurantId: topUpReq.restaurantId,
    title: 'تم رفض طلب شحن المحفظة',
    body: `السبب: ${adminNote}`,
    type: 'finance',
  });
  addAudit(req.authUser!, 'wallet_topup_rejected', 'wallet_topup_request', topUpReq.id, `رفض طلب شحن ${topUpReq.restaurantName}: ${adminNote}`);
  saveDatabase();
  broadcastEvent('ledger:updated', { type: 'topup_rejected', restaurantId: topUpReq.restaurantId });
  res.json({ request: topUpReq });
});

app.get('/api/admin/wallet/receipt/:txId', requireAuth(['admin']), (req, res) => {
  const tx = (db.walletTransactions || []).find((t) => t.id === req.params.txId && t.type === 'top_up');
  if (!tx) {
    res.status(404).json({ error: 'الإيصال غير موجود.' });
    return;
  }
  res.json({
    receipt: {
      brand: 'MAT3AM MASR | مطاعم مصر',
      receiptNumber: tx.receiptNumber || tx.id,
      restaurantName: tx.restaurantName,
      amountReceived: tx.amount,
      previousBalance: tx.previousBalance,
      newBalance: tx.newBalance,
      referenceNumber: tx.referenceNumber || '',
      note: tx.note,
      confirmedBy: tx.recordedBy,
      status: 'مؤكد',
      createdAt: tx.createdAt,
    },
  });
});

// Super Admin: Restaurant Categories Management (completely separate from menu item categories)
app.get('/api/admin/restaurant-categories', requireAuth(['admin']), (_req, res) => {
  const categories = getSortedRestaurantCategories(false).map((c) => ({
    ...c,
    restaurantCount: db.restaurants.filter((r) => getRestaurantCategoryIds(r).includes(c.id)).length,
  }));
  res.json({ categories });
});

app.post('/api/admin/restaurant-categories', requireAuth(['admin']), (req: AuthedRequest, res) => {
  const schema = z.object({
    nameAr: z.string().trim().min(2, 'اسم التصنيف بالعربية مطلوب (حرفان على الأقل).').max(60),
    nameEn: z.string().trim().max(60).optional(),
    imageUrl: z.string().trim().optional(),
    displayOrder: z.number().int().min(0).max(9999).optional(),
    isActive: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'بيانات التصنيف غير مكتملة.' });
    return;
  }
  if (parsed.data.imageUrl && !isSafeMediaUrl(parsed.data.imageUrl)) {
    res.status(400).json({ error: 'رابط صورة التصنيف غير صالح.' });
    return;
  }
  if (!Array.isArray(db.restaurantCategories)) db.restaurantCategories = [];
  if (db.restaurantCategories.some((c) => c.nameAr.trim() === parsed.data.nameAr)) {
    res.status(409).json({ error: 'يوجد تصنيف مطاعم بنفس الاسم بالفعل.' });
    return;
  }
  const now = new Date().toISOString();
  const nextOrder =
    typeof parsed.data.displayOrder === 'number'
      ? parsed.data.displayOrder
      : db.restaurantCategories.reduce((m, c) => Math.max(m, c.displayOrder), 0) + 1;
  const category: RestaurantCategory = {
    id: uid('rcat'),
    nameAr: parsed.data.nameAr,
    nameEn: parsed.data.nameEn || undefined,
    imageUrl: parsed.data.imageUrl || undefined,
    displayOrder: nextOrder,
    isActive: parsed.data.isActive !== false,
    createdAt: now,
    updatedAt: now,
  };
  db.restaurantCategories.push(category);
  syncLegacyRestaurantCategoryNames();
  addAudit(req.authUser!, 'restaurant_category_created', 'restaurant_category', category.id, `إنشاء تصنيف مطاعم: ${category.nameAr}`);
  saveDatabase();
  broadcastEvent('catalog:updated', { type: 'restaurant_categories' });
  res.status(201).json({ category });
});

app.patch('/api/admin/restaurant-categories/:id', requireAuth(['admin']), (req: AuthedRequest, res) => {
  if (!Array.isArray(db.restaurantCategories)) db.restaurantCategories = [];
  const cat = db.restaurantCategories.find((c) => c.id === req.params.id);
  if (!cat) {
    res.status(404).json({ error: 'تصنيف المطاعم غير موجود.' });
    return;
  }
  const b = req.body || {};
  const oldName = cat.nameAr;
  if (typeof b.nameAr === 'string') {
    const trimmed = b.nameAr.trim();
    if (trimmed.length < 2 || trimmed.length > 60) {
      res.status(400).json({ error: 'اسم التصنيف بالعربية يجب أن يكون بين حرفين و٦٠ حرفًا.' });
      return;
    }
    if (db.restaurantCategories.some((other) => other.id !== cat.id && other.nameAr.trim() === trimmed)) {
      res.status(409).json({ error: 'يوجد تصنيف مطاعم آخر بنفس الاسم.' });
      return;
    }
    cat.nameAr = trimmed;
    if (trimmed !== oldName) {
      for (const r of db.restaurants) {
        const ids = getRestaurantCategoryIds(r);
        if (r.categoryId === cat.id || ids.includes(cat.id) || r.category === oldName) {
          if (r.categoryId === cat.id || !r.categoryId || r.category === oldName) {
            r.categoryId = cat.id;
            r.category = trimmed;
          }
          if (!Array.isArray(r.categoryIds) || r.categoryIds.length === 0) {
            r.categoryIds = ids.includes(cat.id) ? ids : [cat.id];
          }
          const catInfo = enrichRestaurantCategories(r);
          r.cuisineTags = catInfo.categoryNamesAr;
        }
      }
    }
  }
  if (b.nameEn === '' || b.nameEn === null) cat.nameEn = undefined;
  else if (typeof b.nameEn === 'string') cat.nameEn = b.nameEn.trim().slice(0, 60) || undefined;
  if (b.imageUrl === '' || b.imageUrl === null) cat.imageUrl = undefined;
  else if (typeof b.imageUrl === 'string') {
    if (!isSafeMediaUrl(b.imageUrl)) {
      res.status(400).json({ error: 'رابط صورة التصنيف غير صالح.' });
      return;
    }
    cat.imageUrl = b.imageUrl.trim();
  }
  if (typeof b.displayOrder === 'number' && Number.isInteger(b.displayOrder) && b.displayOrder >= 0) {
    cat.displayOrder = b.displayOrder;
  }
  if (typeof b.isActive === 'boolean') {
    cat.isActive = b.isActive;
  }
  cat.updatedAt = new Date().toISOString();
  syncLegacyRestaurantCategoryNames();
  addAudit(req.authUser!, 'restaurant_category_updated', 'restaurant_category', cat.id, `تحديث تصنيف مطاعم: ${cat.nameAr}`);
  saveDatabase();
  broadcastEvent('catalog:updated', { type: 'restaurant_categories' });
  res.json({ category: cat });
});

app.delete('/api/admin/restaurant-categories/:id', requireAuth(['admin']), (req: AuthedRequest, res) => {
  if (!Array.isArray(db.restaurantCategories)) db.restaurantCategories = [];
  const idx = db.restaurantCategories.findIndex((c) => c.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'تصنيف المطاعم غير موجود.' });
    return;
  }
  const cat = db.restaurantCategories[idx];
  const assignedCount = db.restaurants.filter((r) => getRestaurantCategoryIds(r).includes(cat.id)).length;
  if (assignedCount > 0) {
    res.status(409).json({
      error: `لا يمكن حذف هذا التصنيف لأنه مرتبط بـ ${assignedCount} مطعم. قم بنقل المطاعم إلى تصنيف آخر أولًا أو تعطيل التصنيف بدلًا من حذفه.`,
      assignedCount,
    });
    return;
  }
  db.restaurantCategories.splice(idx, 1);
  syncLegacyRestaurantCategoryNames();
  addAudit(req.authUser!, 'restaurant_category_deleted', 'restaurant_category', cat.id, `حذف تصنيف مطاعم: ${cat.nameAr}`);
  saveDatabase();
  broadcastEvent('catalog:updated', { type: 'restaurant_categories' });
  res.json({ deletedId: cat.id });
});

app.patch('/api/admin/restaurants/:id', requireAuth(['admin']), (req: AuthedRequest, res) => {
  const rest = db.restaurants.find((r) => r.id === req.params.id);
  if (!rest) {
    res.status(404).json({ error: 'المطعم غير موجود.' });
    return;
  }
  const b = req.body || {};
  if (typeof b.name === 'string') {
    const trimmedName = b.name.trim();
    if (trimmedName.length < 2 || trimmedName.length > 100) {
      res.status(400).json({ error: 'اسم المطعم يجب أن يكون بين حرفين و١٠٠ حرف.' });
      return;
    }
    rest.name = trimmedName;
  }
  if (typeof b.city === 'string' && b.city.trim()) {
    rest.city = b.city.trim().slice(0, 80);
  }
  if (typeof b.phone === 'string') {
    rest.primaryPhone = b.phone.trim().slice(0, 30);
  }
  if (['pending', 'active', 'suspended', 'rejected'].includes(b.status)) {
    rest.status = b.status;
  }
  if (typeof b.commissionRate === 'number' && b.commissionRate >= 0 && b.commissionRate <= 40) {
    rest.commissionRate = b.commissionRate;
  }
  if (Array.isArray(b.categoryIds)) {
    const requestedIds = Array.from(
      new Set<string>(b.categoryIds.map((id: unknown) => String(id || '').trim()).filter(Boolean))
    );
    const currentIds = new Set(getRestaurantCategoryIds(rest));
    const catMap = new Map((db.restaurantCategories || []).map((c) => [c.id, c]));
    const resolvedCats: RestaurantCategory[] = [];
    for (const id of requestedIds) {
      const cat = catMap.get(id);
      if (!cat) {
        res.status(400).json({ error: 'أحد تصنيفات المطعم المحددة غير موجود.' });
        return;
      }
      if (!cat.isActive && !currentIds.has(cat.id)) {
        res.status(400).json({ error: `لا يمكن تعيين تصنيف معطل لمطعم: ${cat.nameAr}` });
        return;
      }
      resolvedCats.push(cat);
    }
    if (resolvedCats.length === 0) {
      res.status(400).json({ error: 'يجب تعيين تصنيف واحد على الأقل للمطعم.' });
      return;
    }
    rest.categoryIds = resolvedCats.map((c) => c.id);
    rest.categoryId = resolvedCats[0].id;
    rest.category = resolvedCats[0].nameAr;
    rest.cuisineTags = resolvedCats.map((c) => c.nameAr);
  } else if (typeof b.categoryId === 'string' && b.categoryId.trim()) {
    const cat = (db.restaurantCategories || []).find((c) => c.id === b.categoryId.trim());
    if (!cat) {
      res.status(400).json({ error: 'تصنيف المطعم المحدد غير موجود.' });
      return;
    }
    const currentIds = new Set(getRestaurantCategoryIds(rest));
    if (!cat.isActive && !currentIds.has(cat.id)) {
      res.status(400).json({ error: 'لا يمكن تعيين تصنيف معطل لمطعم.' });
      return;
    }
    rest.categoryId = cat.id;
    rest.categoryIds = [cat.id];
    rest.category = cat.nameAr;
    rest.cuisineTags = [cat.nameAr];
  }
  if (typeof b.governorateId === 'string' && b.governorateId.trim()) {
    const gov = (db.governorates || []).find((g) => g.id === b.governorateId.trim());
    if (gov) {
      rest.governorateId = gov.id;
      rest.governorate = gov.nameAr;
      rest.city = gov.nameAr;
    }
  }
  if (typeof b.logoUrl === 'string' && b.logoUrl.trim() && isSafeMediaUrl(b.logoUrl.trim())) {
    rest.logoUrl = b.logoUrl.trim();
  }
  if (typeof b.isFeatured === 'boolean') rest.isFeatured = b.isFeatured;
  if (typeof b.isPopular === 'boolean') rest.isPopular = b.isPopular;
  if (typeof b.documentsStatus === 'string') {
    rest.documentsStatus = b.documentsStatus as Restaurant['documentsStatus'];
  }
  const catInfo = enrichRestaurantCategories(rest);
  addAudit(req.authUser!, 'restaurant_updated', 'restaurant', rest.id, `تحديث ${rest.name} — الحالة: ${rest.status}، التصنيفات: ${catInfo.categoryNamesAr.join('، ')}، العمولة: ${rest.commissionRate}٪`);
  saveDatabase();
  broadcastEvent('catalog:updated', { restaurantId: rest.id, openStatus: computeRestaurantOpenStatus(rest) });
  res.json({ restaurant: { ...rest, ...catInfo, openStatus: computeRestaurantOpenStatus(rest) } });
});

const createRestaurantSchema = z.object({
  name: z.string().trim().min(2, 'اسم المطعم يجب أن يكون حرفين على الأقل.').max(80),
  categoryIds: z.array(z.string().trim().min(1)).optional(),
  categoryId: z.string().trim().min(1).optional(),
  category: z.string().trim().min(2, 'اختر تصنيف المطعم.').max(50).optional(),
  governorateId: z.string().trim().optional(),
  city: z.string().trim().min(2).max(50).optional(),
  area: z.string().trim().max(60).optional(),
  phone: z.string().trim().max(25).optional(),
  logoUrl: z.string().trim().optional(),
  commissionRate: z.number().min(0).max(50).optional(),
});

app.post('/api/admin/restaurants', requireAuth(['admin']), (req: AuthedRequest, res) => {
  const parsed = createRestaurantSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'بيانات المطعم غير مكتملة.' });
    return;
  }
  const { name, categoryIds, categoryId, category, governorateId, city, area, phone, logoUrl, commissionRate } = parsed.data;
  const activeCats = getSortedRestaurantCategories(true);
  let selectedCats: RestaurantCategory[] = [];
  if (Array.isArray(categoryIds) && categoryIds.length > 0) {
    const uniqueIds = Array.from(new Set(categoryIds));
    selectedCats = uniqueIds
      .map((id) => activeCats.find((c) => c.id === id))
      .filter((c): c is RestaurantCategory => Boolean(c));
    if (selectedCats.length !== uniqueIds.length) {
      res.status(400).json({ error: 'يجب اختيار تصنيفات مطاعم مفعلة فقط للمطعم الجديد.' });
      return;
    }
  } else if (categoryId) {
    const found = activeCats.find((c) => c.id === categoryId);
    if (found) selectedCats = [found];
  } else if (category) {
    const found = activeCats.find((c) => c.nameAr === category);
    if (found) selectedCats = [found];
  }
  if (selectedCats.length === 0) {
    res.status(400).json({ error: 'يجب اختيار تصنيف مطاعم مفعل واحد على الأقل للمطعم الجديد.' });
    return;
  }
  const primaryCat = selectedCats[0];
  const resolvedGov = governorateId
    ? (db.governorates || []).find((g) => g.id === governorateId)
    : undefined;

  const now = new Date().toISOString();
  const id = `rest_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const slugBase = name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  const slug = `${slugBase || 'restaurant'}-${Date.now().toString(36).slice(-4)}`;
  const existingCodes = new Set(
    db.restaurants.map((r) => r.accessCode?.toUpperCase()).filter(Boolean)
  );
  let accessCode = generateRestaurantAccessCode();
  while (existingCodes.has(accessCode)) {
    accessCode = generateRestaurantAccessCode();
  }
  const branchCity = resolvedGov?.nameAr || city || 'القاهرة';
  const branchArea = area || branchCity;
  const defaultLogo = 'https://images.unsplash.com/photo-1555396273-367ea4eb4db5?auto=format&fit=crop&w=400&q=80';
  const defaultCover = 'https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?auto=format&fit=crop&w=1200&q=80';
  const safeLogo = logoUrl && isSafeMediaUrl(logoUrl) ? logoUrl : defaultLogo;
  const newRest: Restaurant = {
    id,
    name,
    slug,
    category: primaryCat.nameAr,
    categoryId: primaryCat.id,
    categoryIds: selectedCats.map((c) => c.id),
    cuisineTags: selectedCats.map((c) => c.nameAr),
    description: '',
    primaryPhone: phone || '',
    governorateId: resolvedGov?.id,
    governorate: branchCity,
    city: branchCity,
    district: branchArea,
    address: branchArea,
    logoUrl: safeLogo,
    coverUrl: defaultCover,
    galleryUrls: [],
    rating: 5,
    reviewCount: 0,
    priceTier: 'متوسط',
    openingHours: '10:00 ص - 12:00 ص',
    prepMinutes: 30,
    minOrder: 50,
    deliveryFee: 20,
    status: 'pending',
    isManuallyClosed: false,
    walletBalance: 0,
    isFeatured: false,
    isPopular: false,
    isNew: true,
    commissionRate:
      typeof commissionRate === 'number' && !Number.isNaN(commissionRate)
        ? commissionRate
        : 5,
    accessCode,
    accessCodeUsed: false,
    accessCodeIssuedAt: now,
    documentsStatus: 'قيد المراجعة',
    branches: [
      {
        id: `br_${Date.now().toString(36)}`,
        restaurantId: id,
        name: `الفرع الرئيسي - ${branchCity}`,
        city: branchCity,
        area: branchArea,
        address: branchArea,
        phone: phone || '',
        openingHours: '10:00 ص - 12:00 ص',
        isOpen: true,
        deliveryFee: 20,
        minOrder: 50,
        prepMinutes: 30,
        deliveryAreas: [branchArea],
        supportsPickup: true,
        supportsDelivery: true,
      },
    ],
    createdAt: now,
  };
  db.restaurants.unshift(newRest);
  addAudit(
    req.authUser!,
    'restaurant_created',
    'restaurant',
    newRest.id,
    `إضافة مطعم جديد: ${newRest.name} وإصدار كود التفعيل`
  );
  saveDatabase();
  broadcastEvent('catalog:updated', { restaurantId: newRest.id });
  res.status(201).json({ restaurant: { ...newRest, ...enrichRestaurantCategories(newRest), openStatus: computeRestaurantOpenStatus(newRest) } });
});

app.post('/api/admin/restaurants/:id/issue-code', requireAuth(['admin']), (req: AuthedRequest, res) => {
  const rest = db.restaurants.find((r) => r.id === req.params.id);
  if (!rest) {
    res.status(404).json({ error: 'المطعم غير موجود.' });
    return;
  }
  const existingCodes = new Set(
    db.restaurants.filter((r) => r.id !== rest.id).map((r) => r.accessCode?.toUpperCase()).filter(Boolean)
  );
  let newCode = generateRestaurantAccessCode();
  while (existingCodes.has(newCode)) {
    newCode = generateRestaurantAccessCode();
  }
  rest.accessCode = newCode;
  rest.accessCodeUsed = false;
  rest.accessCodeIssuedAt = new Date().toISOString();
  rest.accessCodeUsedAt = undefined;
  rest.accessCodeUsedByEmail = undefined;
  addAudit(
    req.authUser!,
    'restaurant_access_code_issued',
    'restaurant',
    rest.id,
    `إصدار كود تفعيل جديد للمطعم ${rest.name}`
  );
  saveDatabase();
  res.json({ restaurant: rest });
});

app.delete('/api/admin/restaurants/:id', requireAuth(['admin']), (req: AuthedRequest, res) => {
  const idx = db.restaurants.findIndex((r) => r.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'المطعم غير موجود.' });
    return;
  }
  const [removed] = db.restaurants.splice(idx, 1);

  const prevMenuCount = db.menuItems.length;
  db.menuItems = db.menuItems.filter((item) => item.restaurantId !== removed.id);
  const removedMenuItems = prevMenuCount - db.menuItems.length;

  db.notifications = db.notifications.filter((n) => n.restaurantId !== removed.id);

  const removedUserIds: string[] = [];
  db.users = db.users.filter((u) => {
    if (u.restaurantId === removed.id && u.role !== 'admin') {
      removedUserIds.push(u.id);
      return false;
    }
    if (u.favoriteRestaurantIds?.includes(removed.id)) {
      u.favoriteRestaurantIds = u.favoriteRestaurantIds.filter((fid) => fid !== removed.id);
    }
    return true;
  });
  revokeSessionsForUsers(removedUserIds);

  addAudit(
    req.authUser!,
    'restaurant_deleted',
    'restaurant',
    removed.id,
    `حذف المطعم نهائيًا: ${removed.name} (أصناف محذوفة: ${removedMenuItems}، حسابات مطعم محذوفة: ${removedUserIds.length}) مع الاحتفاظ بسجل الطلبات والقيود المالية`
  );
  saveDatabase();
  broadcastEvent('catalog:updated', { restaurantId: removed.id, deleted: true });
  res.json({
    ok: true,
    deletedId: removed.id,
    deletedName: removed.name,
    removedMenuItems,
    removedUsers: removedUserIds.length,
  });
});

app.patch('/api/admin/customers/:id', requireAuth(['admin']), (req: AuthedRequest, res) => {
  const customer = db.users.find((u) => u.id === req.params.id && u.role === 'customer');
  if (!customer) {
    res.status(404).json({ error: 'العميل غير موجود.' });
    return;
  }
  if (typeof req.body?.isRestricted === 'boolean') {
    customer.isRestricted = req.body.isRestricted;
    addAudit(
      req.authUser!,
      'customer_restriction_changed',
      'user',
      customer.id,
      `${customer.name} — مقيد: ${customer.isRestricted ? 'نعم' : 'لا'}`
    );
    saveDatabase();
  }
  res.json({ customer: sanitizeUser(customer) });
});

app.get('/api/admin/complaints', requireAuth(['admin']), (_req, res) => {
  const enriched = db.complaints.map(enrichComplaintForResponse);
  res.json({
    platformComplaints: enriched
      .filter((c) => c.complaintType === 'platform')
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    restaurantComplaints: enriched
      .filter((c) => c.complaintType === 'restaurant')
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
  });
});

app.post('/api/admin/complaints/:id/reply', requireAuth(['admin']), (req: AuthedRequest, res) => {
  const complaint = db.complaints.find((c) => c.id === req.params.id);
  if (!complaint) {
    res.status(404).json({ error: 'الشكوى غير موجودة.' });
    return;
  }
  const type: ComplaintType = complaint.complaintType || (complaint.restaurantId ? 'restaurant' : 'platform');
  if (type === 'restaurant') {
    res.status(403).json({
      error: 'شكاوى المطاعم مخصصة للمتابعة والإشراف فقط في لوحة الإدارة. الرد عليها من مسؤولية المطعم نفسه.',
      code: 'OVERSIGHT_ONLY',
    });
    return;
  }
  const message = String(req.body?.message || '').trim();
  if (message.length < 2 || message.length > 1200) {
    res.status(400).json({ error: 'يرجى كتابة رد واضح للعميل (من ٢ إلى ١٢٠٠ حرف).' });
    return;
  }
  const now = new Date().toISOString();
  if (!Array.isArray(complaint.replies)) complaint.replies = [];
  complaint.replies.push({
    id: uid('creply'),
    authorId: req.authUser!.id,
    authorName: req.authUser!.name,
    authorRole: 'admin',
    message,
    createdAt: now,
  });
  complaint.adminReply = message;
  const currentNorm = normalizeComplaintStatus(complaint.status);
  if (currentNorm === 'new' || currentNorm === 'under_review') {
    complaint.status = 'replied';
    if (!Array.isArray(complaint.statusHistory)) complaint.statusHistory = [];
    complaint.statusHistory.push({
      status: 'replied',
      label: COMPLAINT_STATUS_LABELS.replied,
      changedById: req.authUser!.id,
      changedByName: req.authUser!.name,
      changedByRole: 'admin',
      note: 'تم الرد من إدارة المنصة',
      at: now,
    });
  }
  complaint.updatedAt = now;
  const enriched = enrichComplaintForResponse(complaint);
  addNotification({
    audience: 'customer',
    targetUserId: complaint.customerId,
    title: 'رد من إدارة منصة مطاعم مصر على شكواك',
    body: `${complaint.subject}: ${message.slice(0, 90)}`,
    type: 'system',
  });
  addAudit(req.authUser!, 'platform_complaint_replied', 'complaint', complaint.id, `رد الإدارة على شكوى المنصة ${complaint.id}`);
  broadcastEvent(
    'complaint:updated',
    { complaint: enriched },
    { userId: complaint.customerId, channels: ['customer', 'admin'] }
  );
  saveDatabase();
  res.json({ complaint: enriched });
});

app.patch('/api/admin/complaints/:id', requireAuth(['admin']), (req: AuthedRequest, res) => {
  const complaint = db.complaints.find((c) => c.id === req.params.id);
  if (!complaint) {
    res.status(404).json({ error: 'الشكوى غير موجودة.' });
    return;
  }
  const type: ComplaintType = complaint.complaintType || (complaint.restaurantId ? 'restaurant' : 'platform');
  if (type === 'restaurant') {
    res.status(403).json({
      error: 'شكاوى المطاعم مخصصة للمتابعة والإشراف فقط في لوحة الإدارة. تعديل حالتها أو الرد عليها من مسؤولية المطعم نفسه.',
      code: 'OVERSIGHT_ONLY',
    });
    return;
  }
  const now = new Date().toISOString();
  const statusMap: Record<string, ComplaintStatusKey> = {
    new: 'new',
    under_review: 'under_review',
    replied: 'replied',
    resolved: 'resolved',
    'مفتوحة': 'new',
    'قيد المعالجة': 'under_review',
    'تم الحل': 'resolved',
  };
  if (req.body?.status && statusMap[String(req.body.status)]) {
    const nextStatus = statusMap[String(req.body.status)];
    complaint.status = nextStatus;
    if (!Array.isArray(complaint.statusHistory)) complaint.statusHistory = [];
    complaint.statusHistory.push({
      status: nextStatus,
      label: COMPLAINT_STATUS_LABELS[nextStatus],
      changedById: req.authUser!.id,
      changedByName: req.authUser!.name,
      changedByRole: 'admin',
      at: now,
    });
    addNotification({
      audience: 'customer',
      targetUserId: complaint.customerId,
      title: `تحديث حالة شكوى المنصة: ${COMPLAINT_STATUS_LABELS[nextStatus]}`,
      body: complaint.subject,
      type: 'system',
    });
  }
  if (typeof req.body?.adminReply === 'string' && req.body.adminReply.trim()) {
    const msg = req.body.adminReply.trim();
    complaint.adminReply = msg;
    if (!Array.isArray(complaint.replies)) complaint.replies = [];
    complaint.replies.push({
      id: uid('creply'),
      authorId: req.authUser!.id,
      authorName: req.authUser!.name,
      authorRole: 'admin',
      message: msg,
      createdAt: now,
    });
  }
  complaint.updatedAt = now;
  const enriched = enrichComplaintForResponse(complaint);
  addAudit(req.authUser!, 'complaint_updated', 'complaint', complaint.id, `تحديث شكوى المنصة: ${enriched.status}`);
  broadcastEvent(
    'complaint:updated',
    { complaint: enriched },
    { userId: complaint.customerId, channels: ['customer', 'admin'] }
  );
  saveDatabase();
  res.json({ complaint: enriched });
});

app.post('/api/admin/ledger', requireAuth(['admin']), (req: AuthedRequest, res) => {
  const schema = z.object({
    restaurantId: z.string().min(1),
    type: z.enum(['settlement_payout', 'manual_collection', 'refund']),
    amount: z.number().finite().positive().max(10_000_000),
    paymentChannel: z
      .enum(['cash', 'vodafone_cash', 'instapay', 'bank_transfer', 'other'])
      .default('cash'),
    referenceNumber: z.string().max(80).optional(),
    note: z.string().min(3).max(300),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'يرجى إدخال بيانات القيد المالي بشكل صحيح (المبلغ أكبر من صفر والبيان 3 أحرف على الأقل).' });
    return;
  }
  const rest = db.restaurants.find((r) => r.id === parsed.data.restaurantId);
  if (!rest) {
    res.status(404).json({ error: 'المطعم غير موجود.' });
    return;
  }
  const amt = roundMoney(parsed.data.amount);
  const isCollection = parsed.data.type === 'manual_collection';
  const entry: FinancialLedgerEntry = {
    id: uid('led'),
    type: parsed.data.type,
    restaurantId: rest.id,
    restaurantName: rest.name,
    grossAmount: 0,
    commissionAmount: isCollection ? amt : 0,
    netAmount: isCollection ? 0 : amt,
    direction: isCollection ? 'credit' : 'debit',
    paymentChannel: parsed.data.paymentChannel as LedgerPaymentChannel,
    referenceNumber: parsed.data.referenceNumber?.trim() || undefined,
    note: parsed.data.note.trim(),
    recordedBy: req.authUser!.name,
    createdAt: new Date().toISOString(),
  };
  db.ledger.unshift(entry);
  if (entry.type === 'refund') db.paymentConfig.refundsCount += 1;
  addAudit(
    req.authUser!,
    'ledger_recorded',
    'ledger',
    entry.id,
    `${rest.name}: ${entry.type} — ${amt} ج.م (${entry.paymentChannel}) — ${entry.note}`
  );
  saveDatabase();
  broadcastEvent('ledger:updated', { entryId: entry.id, restaurantId: rest.id }, { restaurantId: rest.id });
  res.status(201).json({ entry });
});

app.post('/api/admin/ledger/:id/reverse', requireAuth(['admin']), (req: AuthedRequest, res) => {
  const schema = z.object({
    reason: z.string().min(3).max(240),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'يرجى كتابة سبب الإلغاء (3 أحرف على الأقل).' });
    return;
  }
  const original = db.ledger.find((l) => l.id === req.params.id);
  if (!original) {
    res.status(404).json({ error: 'القيد المالي غير موجود.' });
    return;
  }
  if (original.type === 'order_commission') {
    res.status(400).json({ error: 'لا يمكن إلغاء قيد عمولة طلب مكتمل تلقائيًا. سجّل استردادًا ماليًا مرتبطًا بالطلب بدلًا من ذلك.' });
    return;
  }
  if (original.type === 'reversal') {
    res.status(400).json({ error: 'لا يمكن إلغاء قيد عكسي.' });
    return;
  }
  if (original.reversedAt) {
    res.status(400).json({ error: 'تم إلغاء هذا القيد مسبقًا بقيد عكسي.' });
    return;
  }
  const now = new Date().toISOString();
  const reason = parsed.data.reason.trim();
  original.reversedAt = now;
  original.reversedBy = req.authUser!.name;
  original.reversalReason = reason;
  if (original.type === 'refund' && db.paymentConfig.refundsCount > 0) {
    db.paymentConfig.refundsCount -= 1;
  }
  const amt = original.type === 'manual_collection'
    ? (original.commissionAmount > 0 ? original.commissionAmount : original.netAmount)
    : original.netAmount;
  const reversalEntry: FinancialLedgerEntry = {
    id: uid('led'),
    type: 'reversal',
    restaurantId: original.restaurantId,
    restaurantName: original.restaurantName,
    grossAmount: 0,
    commissionAmount: original.type === 'manual_collection' ? -amt : 0,
    netAmount: original.type === 'manual_collection' ? 0 : -amt,
    direction: original.direction === 'credit' ? 'debit' : 'credit',
    paymentChannel: original.paymentChannel,
    referenceNumber: original.referenceNumber,
    reversedEntryId: original.id,
    note: `قيد عكسي لإلغاء (${original.note}) — السبب: ${reason}`,
    recordedBy: req.authUser!.name,
    createdAt: now,
  };
  db.ledger.unshift(reversalEntry);
  addAudit(
    req.authUser!,
    'ledger_reversed',
    'ledger',
    original.id,
    `${original.restaurantName}: إلغاء قيد بمبلغ ${amt} ج.م — ${reason}`
  );
  saveDatabase();
  broadcastEvent('ledger:updated', { entryId: reversalEntry.id, restaurantId: original.restaurantId }, { restaurantId: original.restaurantId });
  res.status(201).json({ original, reversalEntry });
});

app.post('/api/admin/coupons', requireAuth(['admin']), (req: AuthedRequest, res) => {
  const schema = z.object({
    code: z.string().min(3).max(20),
    title: z.string().min(3).max(100),
    description: z.string().max(240).optional(),
    discountType: z.enum(['percentage', 'fixed']),
    discountValue: z.number().positive(),
    minOrder: z.number().min(0),
    maxDiscount: z.number().min(0).optional(),
    usageLimit: z.number().int().positive(),
    maxUsagePerCustomer: z.number().int().positive().optional(),
    firstOrderOnly: z.boolean().optional(),
    scope: z.enum(['all', 'specific']).default('all'),
    applicableRestaurantIds: z.array(z.string()).default([]),
    fundingSource: z.enum(['platform', 'restaurant', 'shared']).default('platform'),
    platformSharePercent: z.number().min(0).max(100).optional(),
    startsAt: z.string().optional(),
    expiresAt: z.string().min(4),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'يرجى استكمال بيانات الكوبون بشكل صحيح.' });
    return;
  }
  if (!isValidDateString(parsed.data.expiresAt)) {
    res.status(400).json({ error: 'تاريخ انتهاء صلاحية الكوبون غير صالح.' });
    return;
  }
  const normalizedCode = parsed.data.code.trim().toUpperCase();
  if (db.coupons.some((c) => c.code.toUpperCase() === normalizedCode)) {
    res.status(409).json({ error: 'كود الكوبون مستخدم بالفعل. اختر كودًا آخر.' });
    return;
  }
  const validRestaurantIds =
    parsed.data.scope === 'specific'
      ? parsed.data.applicableRestaurantIds.filter((id) => db.restaurants.some((r) => r.id === id))
      : [];
  if (parsed.data.scope === 'specific' && validRestaurantIds.length === 0) {
    res.status(400).json({ error: 'يرجى اختيار مطعم واحد على الأقل أو تحديد "جميع المطاعم".' });
    return;
  }
  const coupon: Coupon = {
    id: uid('cpn'),
    code: normalizedCode,
    title: parsed.data.title.trim(),
    description: parsed.data.description?.trim() || '',
    discountType: parsed.data.discountType,
    discountValue: parsed.data.discountValue,
    minOrder: parsed.data.minOrder,
    maxDiscount:
      parsed.data.discountType === 'fixed'
        ? parsed.data.discountValue
        : parsed.data.maxDiscount && parsed.data.maxDiscount > 0
          ? parsed.data.maxDiscount
          : 500,
    usageLimit: parsed.data.usageLimit,
    usedCount: 0,
    maxUsagePerCustomer: parsed.data.maxUsagePerCustomer,
    firstOrderOnly: Boolean(parsed.data.firstOrderOnly),
    scope: parsed.data.scope,
    applicableRestaurantIds: validRestaurantIds,
    fundingSource: parsed.data.fundingSource,
    platformSharePercent:
      parsed.data.fundingSource === 'shared' ? parsed.data.platformSharePercent ?? 50 : undefined,
    createdByRole: 'admin',
    isActive: true,
    startsAt: parsed.data.startsAt?.trim() || undefined,
    expiresAt: parsed.data.expiresAt.trim(),
    updatedAt: new Date().toISOString(),
  };
  db.coupons.unshift(coupon);
  addAudit(req.authUser!, 'coupon_created', 'coupon', coupon.id, `إنشاء كوبون ${coupon.code} (${coupon.scope === 'all' ? 'كل المطاعم' : `${validRestaurantIds.length} مطعم`})`);
  saveDatabase();
  broadcastEvent('catalog:updated', { type: 'coupon' });
  res.status(201).json({ coupon });
});

app.patch('/api/admin/coupons/:id', requireAuth(['admin']), (req: AuthedRequest, res) => {
  const cpn = db.coupons.find((c) => c.id === req.params.id);
  if (!cpn) {
    res.status(404).json({ error: 'الكوبون غير موجود.' });
    return;
  }
  const b = req.body || {};
  if (typeof b.isActive === 'boolean') cpn.isActive = b.isActive;
  if (typeof b.title === 'string' && b.title.trim().length >= 3) cpn.title = b.title.trim();
  if (typeof b.description === 'string') cpn.description = b.description.trim();
  if (b.discountType === 'percentage' || b.discountType === 'fixed') cpn.discountType = b.discountType;
  if (typeof b.discountValue === 'number' && b.discountValue > 0) cpn.discountValue = b.discountValue;
  if (typeof b.minOrder === 'number' && b.minOrder >= 0) cpn.minOrder = b.minOrder;
  if (typeof b.maxDiscount === 'number' && b.maxDiscount > 0) cpn.maxDiscount = b.maxDiscount;
  if (typeof b.usageLimit === 'number' && b.usageLimit >= 1) cpn.usageLimit = Math.floor(b.usageLimit);
  if (b.maxUsagePerCustomer === null || b.maxUsagePerCustomer === undefined || (typeof b.maxUsagePerCustomer === 'number' && b.maxUsagePerCustomer >= 1)) {
    if (b.maxUsagePerCustomer !== undefined) cpn.maxUsagePerCustomer = b.maxUsagePerCustomer === null ? undefined : Math.floor(b.maxUsagePerCustomer);
  }
  if (typeof b.firstOrderOnly === 'boolean') cpn.firstOrderOnly = b.firstOrderOnly;
  if (typeof b.startsAt === 'string') cpn.startsAt = b.startsAt.trim() || undefined;
  if (typeof b.expiresAt === 'string' && isValidDateString(b.expiresAt)) cpn.expiresAt = b.expiresAt.trim();
  if (b.fundingSource === 'platform' || b.fundingSource === 'restaurant' || b.fundingSource === 'shared') {
    cpn.fundingSource = b.fundingSource;
    if (b.fundingSource === 'shared' && typeof b.platformSharePercent === 'number') {
      cpn.platformSharePercent = Math.max(0, Math.min(100, b.platformSharePercent));
    }
  }
  if (b.scope === 'all' || b.scope === 'specific') {
    if (b.scope === 'specific') {
      const ids = Array.isArray(b.applicableRestaurantIds)
        ? b.applicableRestaurantIds.filter((id: unknown) => typeof id === 'string' && db.restaurants.some((r) => r.id === id))
        : [];
      if (ids.length === 0) {
        res.status(400).json({ error: 'يرجى اختيار مطعم واحد على الأقل أو تحديد "جميع المطاعم".' });
        return;
      }
      cpn.scope = 'specific';
      cpn.applicableRestaurantIds = ids;
    } else {
      cpn.scope = 'all';
      cpn.applicableRestaurantIds = [];
    }
  }
  cpn.updatedAt = new Date().toISOString();
  addAudit(
    req.authUser!,
    'coupon_updated',
    'coupon',
    cpn.id,
    `${cpn.code} — نشط: ${cpn.isActive ? 'نعم' : 'لا'} · نطاق: ${cpn.scope || 'all'}`
  );
  saveDatabase();
  broadcastEvent('catalog:updated', { type: 'coupon' });
  res.json({ coupon: cpn });
});

app.delete('/api/admin/coupons/:id', requireAuth(['admin']), (req: AuthedRequest, res) => {
  const idx = db.coupons.findIndex((c) => c.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'الكوبون غير موجود.' });
    return;
  }
  const [removed] = db.coupons.splice(idx, 1);
  addAudit(req.authUser!, 'coupon_deleted', 'coupon', removed.id, `حذف كوبون ${removed.code}`);
  saveDatabase();
  broadcastEvent('catalog:updated', { type: 'coupon' });
  res.json({ deletedId: removed.id });
});

app.post('/api/admin/offers', requireAuth(['admin']), (req: AuthedRequest, res) => {
  const schema = z.object({
    title: z.string().min(3).max(120),
    description: z.string().max(300).optional(),
    imageUrl: z.string().max(500).optional(),
    discountType: z.enum(['percentage', 'fixed']),
    discountValue: z.number().positive(),
    scope: z.enum(['all', 'specific']).default('all'),
    restaurantIds: z.array(z.string()).default([]),
    menuItemIds: z.array(z.string()).default([]),
    categoryName: z.string().max(80).optional(),
    isFeatured: z.boolean().default(false),
    startsAt: z.string().optional(),
    expiresAt: z.string().min(4),
    fundingSource: z.enum(['platform', 'restaurant', 'shared']).default('platform'),
    platformSharePercent: z.number().min(0).max(100).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success || !isValidDateString(parsed.data.expiresAt)) {
    res.status(400).json({ error: 'يرجى استكمال بيانات العرض وتاريخ الانتهاء بشكل صحيح.' });
    return;
  }
  const validRestaurantIds =
    parsed.data.scope === 'specific'
      ? parsed.data.restaurantIds.filter((id) => db.restaurants.some((r) => r.id === id))
      : [];
  if (parsed.data.scope === 'specific' && validRestaurantIds.length === 0) {
    res.status(400).json({ error: 'يرجى اختيار مطعم مشارك واحد على الأقل أو تحديد "جميع المطاعم".' });
    return;
  }
  const now = new Date().toISOString();
  const offer: Offer = {
    id: uid('off'),
    title: parsed.data.title.trim(),
    description: parsed.data.description?.trim() || '',
    imageUrl: parsed.data.imageUrl?.trim() || undefined,
    discountType: parsed.data.discountType,
    discountValue: parsed.data.discountValue,
    scope: parsed.data.scope,
    restaurantIds: validRestaurantIds,
    menuItemIds: parsed.data.menuItemIds,
    categoryName: parsed.data.categoryName?.trim() || undefined,
    isFeatured: parsed.data.isFeatured,
    isActive: true,
    startsAt: parsed.data.startsAt?.trim() || undefined,
    expiresAt: parsed.data.expiresAt.trim(),
    fundingSource: parsed.data.fundingSource,
    platformSharePercent:
      parsed.data.fundingSource === 'shared' ? parsed.data.platformSharePercent ?? 50 : undefined,
    createdByRole: 'admin',
    createdAt: now,
    updatedAt: now,
  };
  if (!Array.isArray(db.offers)) db.offers = [];
  db.offers.unshift(offer);
  addAudit(req.authUser!, 'offer_created', 'offer', offer.id, offer.title);
  saveDatabase();
  broadcastEvent('catalog:updated', { type: 'offer' });
  res.status(201).json({ offer });
});

app.patch('/api/admin/offers/:id', requireAuth(['admin']), (req: AuthedRequest, res) => {
  const offer = (db.offers || []).find((o) => o.id === req.params.id);
  if (!offer) {
    res.status(404).json({ error: 'العرض غير موجود.' });
    return;
  }
  const b = req.body || {};
  if (typeof b.isActive === 'boolean') offer.isActive = b.isActive;
  if (typeof b.isFeatured === 'boolean') offer.isFeatured = b.isFeatured;
  if (typeof b.title === 'string' && b.title.trim().length >= 3) offer.title = b.title.trim();
  if (typeof b.description === 'string') offer.description = b.description.trim();
  if (typeof b.imageUrl === 'string') offer.imageUrl = b.imageUrl.trim() || undefined;
  if (b.discountType === 'percentage' || b.discountType === 'fixed') offer.discountType = b.discountType;
  if (typeof b.discountValue === 'number' && b.discountValue > 0) offer.discountValue = b.discountValue;
  if (typeof b.startsAt === 'string') offer.startsAt = b.startsAt.trim() || undefined;
  if (typeof b.expiresAt === 'string' && isValidDateString(b.expiresAt)) offer.expiresAt = b.expiresAt.trim();
  if (b.fundingSource === 'platform' || b.fundingSource === 'restaurant' || b.fundingSource === 'shared') {
    offer.fundingSource = b.fundingSource;
    if (b.fundingSource === 'shared' && typeof b.platformSharePercent === 'number') {
      offer.platformSharePercent = Math.max(0, Math.min(100, b.platformSharePercent));
    }
  }
  if (b.scope === 'all' || b.scope === 'specific') {
    if (b.scope === 'specific') {
      const ids = Array.isArray(b.restaurantIds)
        ? b.restaurantIds.filter((id: unknown) => typeof id === 'string' && db.restaurants.some((r) => r.id === id))
        : [];
      if (ids.length === 0) {
        res.status(400).json({ error: 'يرجى اختيار مطعم مشارك واحد على الأقل.' });
        return;
      }
      offer.scope = 'specific';
      offer.restaurantIds = ids;
    } else {
      offer.scope = 'all';
      offer.restaurantIds = [];
    }
  }
  offer.updatedAt = new Date().toISOString();
  saveDatabase();
  broadcastEvent('catalog:updated', { type: 'offer' });
  res.json({ offer });
});

app.delete('/api/admin/offers/:id', requireAuth(['admin']), (req: AuthedRequest, res) => {
  if (!Array.isArray(db.offers)) db.offers = [];
  const idx = db.offers.findIndex((o) => o.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'العرض غير موجود.' });
    return;
  }
  const [removed] = db.offers.splice(idx, 1);
  addAudit(req.authUser!, 'offer_deleted', 'offer', removed.id, removed.title);
  saveDatabase();
  broadcastEvent('catalog:updated', { type: 'offer' });
  res.json({ deletedId: removed.id });
});

app.patch('/api/admin/payment-config', requireAuth(['admin']), (req: AuthedRequest, res) => {
  const b = req.body || {};
  const allowedModes = ['disabled', 'coming_soon', 'active', 'failure', 'maintenance'];
  if (allowedModes.includes(b.mode)) {
    db.paymentConfig.mode = b.mode;
  }
  if (typeof b.electronicEnabled === 'boolean') {
    // Only allow enabling if at least one provider is marked configured & mode is active
    if (b.electronicEnabled && !db.paymentConfig.providers.some((p) => p.configured)) {
      res.status(400).json({
        error: 'لا يمكن تفعيل الدفع الإلكتروني قبل تهيئة مزوّد دفع واحد على الأقل والتحقق من اتصاله.',
      });
      return;
    }
    db.paymentConfig.electronicEnabled = b.electronicEnabled;
  }
  if (Array.isArray(b.providers)) {
    for (const incoming of b.providers) {
      const target = db.paymentConfig.providers.find((p) => p.key === incoming.key);
      if (target) {
        if (typeof incoming.enabled === 'boolean') target.enabled = incoming.enabled;
        if (typeof incoming.environment === 'string' && ['sandbox', 'production'].includes(incoming.environment)) {
          target.environment = incoming.environment;
        }
      }
    }
  }
  db.paymentConfig.displayLabel =
    db.paymentConfig.electronicEnabled && db.paymentConfig.mode === 'active'
      ? 'الدفع الإلكتروني'
      : 'الدفع الإلكتروني — قريبًا';
  db.paymentConfig.lastUpdatedAt = new Date().toISOString();
  db.paymentConfig.updatedBy = req.authUser!.name;

  addAudit(
    req.authUser!,
    'payment_config_updated',
    'payment_config',
    'global',
    `الوضع: ${db.paymentConfig.mode} — مفعل: ${db.paymentConfig.electronicEnabled ? 'نعم' : 'لا'}`
  );
  saveDatabase();
  broadcastEvent('payment:updated', db.paymentConfig);
  res.json({ paymentConfig: db.paymentConfig });
});

app.patch('/api/admin/settings', requireAuth(['admin']), (req: AuthedRequest, res) => {
  const b = req.body || {};
  if (typeof b.defaultCommissionRate === 'number' && b.defaultCommissionRate >= 0 && b.defaultCommissionRate <= 40) {
    db.settings.defaultCommissionRate = b.defaultCommissionRate;
  }
  db.settings.serviceFeeAmount = 0;
  if (typeof b.supportPhone === 'string') db.settings.supportPhone = b.supportPhone.trim();
  if (typeof b.supportEmail === 'string') db.settings.supportEmail = b.supportEmail.trim();
  addAudit(req.authUser!, 'settings_updated', 'settings', 'global', 'تحديث إعدادات المنصة العامة.');
  saveDatabase();
  res.json({ settings: db.settings });
});

// ============================================================
// ADMIN BACKUPS & SAFE RESTORE (LIVE MODE ONLY)
// ============================================================
app.get('/api/admin/backups', requireAuth(['admin']), (_req: AuthedRequest, res) => {
  if (isDemoMode()) {
    res.status(403).json({ error: 'إدارة النسخ الاحتياطية غير متاحة داخل الوضع التجريبي.' });
    return;
  }
  res.json(getBackupStatus());
});

app.post('/api/admin/backups', requireAuth(['admin']), (req: AuthedRequest, res) => {
  if (isDemoMode()) {
    res.status(403).json({ error: 'إنشاء النسخ الاحتياطية غير متاح داخل الوضع التجريبي.' });
    return;
  }
  try {
    const manifest = createBackup('manual');
    addAudit(req.authUser!, 'backup_created', 'backup', manifest.id, `تم إنشاء نسخة احتياطية يدوية (${manifest.counts.orders} طلب).`);
    saveDatabase();
    res.status(201).json({ backup: manifest });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'فشل إنشاء النسخة الاحتياطية.' });
  }
});

app.post('/api/admin/backups/:id/verify', requireAuth(['admin']), (req: AuthedRequest, res) => {
  if (isDemoMode()) {
    res.status(403).json({ error: 'فحص النسخ الاحتياطية غير متاح داخل الوضع التجريبي.' });
    return;
  }
  try {
    const result = verifyBackup(String(req.params.id));
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'تعذر فحص النسخة الاحتياطية.' });
  }
});

app.post('/api/admin/backups/:id/restore', requireAuth(['admin']), (req: AuthedRequest, res) => {
  if (isDemoMode()) {
    res.status(403).json({ error: 'استعادة النسخ الاحتياطية غير متاحة داخل الوضع التجريبي.' });
    return;
  }
  const confirmed = req.body?.confirm === true && String(req.body?.confirmationText || '').trim().toUpperCase() === 'RESTORE';
  if (!confirmed) {
    res.status(400).json({
      error: 'لتأكيد الاستعادة وحماية البيانات الحالية، يجب إرسال confirm: true و confirmationText: "RESTORE".',
    });
    return;
  }
  try {
    const result = restoreBackup({ backupId: String(req.params.id), confirm: true });
    reloadLiveDatabaseFromDisk();
    addAudit(
      req.authUser!,
      'backup_restored',
      'backup',
      result.backupId,
      `تمت استعادة نسخة احتياطية بعد حفظ نسخة أمان (${result.preRestoreBackupId || 'بدون'}).`
    );
    saveDatabase();
    broadcastEvent('catalog:updated', { type: 'restore' }, { mode: 'live' });
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'فشل استعادة النسخة الاحتياطية.' });
  }
});

// ============================================================
// FRONTEND ROUTING — 3 STRICTLY SEPARATED INDEPENDENT PROJECTS
// ============================================================
async function setupFrontend(): Promise<void> {
  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'custom',
    });
    // HMR is disabled in this environment; prevent @vite/client from opening a dead WebSocket to port 24678
    // while keeping updateStyle/removeStyle/createHotContext intact for Tailwind CSS and ESM modules.
    app.get('/@vite/client', async (_req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result) {
          next();
          return;
        }
        const patched = result.code
          .replace(
            'transport.connect(createHMRHandler(handleMessage));',
            '/* HMR WebSocket disabled */'
          )
          .replace(
            'else throw new SendBeforeConnectError("send was called before connect");',
            'else return;'
          );
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(patched);
      } catch (err) {
        next(err);
      }
    });
    app.use(vite.middlewares);

    const serveIsolatedHtml =
      (htmlFile: string, scriptRewrite?: [string, string]) =>
      async (req: Request, res: Response, next: NextFunction) => {
        try {
          const filePath = path.resolve(__dirname, htmlFile);
          let template = fs.readFileSync(filePath, 'utf-8');
          if (scriptRewrite) {
            template = template.replace(scriptRewrite[0], scriptRewrite[1]);
          }
          let html = await vite.transformIndexHtml(req.originalUrl, template);
          if (htmlFile !== 'index.html' && htmlFile !== 'customer.html') {
            html = html
              .replace(/<link\s+rel=["']manifest["']\s+href=["']\/manifest\.webmanifest["']\s*\/?>/gi, '')
              .replace(/<script\s+id=["']vite-plugin-pwa:register-dev-sw["'][\s\S]*?<\/script>/gi, '');
          }
          res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
        } catch (e) {
          next(e);
        }
      };

    app.get(
      ['/demo/restaurant', '/demo/restaurant/*'],
      serveIsolatedHtml('restaurant-platform/index.html', ['src="/src/main.tsx"', 'src="/restaurant-platform/src/main.tsx"'])
    );
    app.get(
      ['/demo/admin', '/demo/admin/*'],
      serveIsolatedHtml('admin-platform/index.html', ['src="/src/main.tsx"', 'src="/admin-platform/src/main.tsx"'])
    );
    app.get(['/demo/customer', '/demo/customer/*'], serveIsolatedHtml('customer.html'));
    app.get(['/demo', '/demo/'], serveIsolatedHtml('demo.html'));

    if (demoOnlyPublic) {
      app.get(
        ['/', '/index.html', '/customer', '/customer/*', '/restaurant', '/restaurant/*', '/admin', '/admin/*'],
        (_req, res) => res.redirect(302, '/demo')
      );
    } else {
      app.get(
        ['/restaurant', '/restaurant/*'],
        serveIsolatedHtml('restaurant-platform/index.html', ['src="/src/main.tsx"', 'src="/restaurant-platform/src/main.tsx"'])
      );
      app.get(
        ['/admin', '/admin/*'],
        serveIsolatedHtml('admin-platform/index.html', ['src="/src/main.tsx"', 'src="/admin-platform/src/main.tsx"'])
      );
      app.get(['/customer', '/customer/*'], serveIsolatedHtml('customer.html'));
      app.get(['/', '/index.html'], serveIsolatedHtml('index.html'));
    }
  } else {
    const customerDist = path.resolve(__dirname, 'dist');
    const restaurantDist = path.resolve(__dirname, 'restaurant-platform/dist');
    const adminDist = path.resolve(__dirname, 'admin-platform/dist');

    const blockNonDemoHtml = (req: Request, res: Response, next: NextFunction) => {
      const lp = req.path.toLowerCase();
      if (demoOnlyPublic && (lp === '/' || lp === '' || lp.endsWith('.html'))) {
        res.redirect(302, '/demo');
        return;
      }
      next();
    };

    app.use('/restaurant', blockNonDemoHtml, express.static(restaurantDist, { redirect: false, index: false }));
    app.get(['/demo/restaurant', '/demo/restaurant/*'], (_req, res) =>
      res.sendFile(path.join(restaurantDist, 'index.html'))
    );
    app.get(['/restaurant', '/restaurant/*'], (_req, res) =>
      demoOnlyPublic ? res.redirect(302, '/demo') : res.sendFile(path.join(restaurantDist, 'index.html'))
    );

    app.use('/admin', blockNonDemoHtml, express.static(adminDist, { redirect: false, index: false }));
    app.get(['/demo/admin', '/demo/admin/*'], (_req, res) =>
      res.sendFile(path.join(adminDist, 'index.html'))
    );
    app.get(['/admin', '/admin/*'], (_req, res) =>
      demoOnlyPublic ? res.redirect(302, '/demo') : res.sendFile(path.join(adminDist, 'index.html'))
    );

    app.use(
      blockNonDemoHtml,
      express.static(customerDist, {
        index: false,
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.webmanifest')) {
            res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
          } else if (filePath.endsWith('sw.js')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get(['/demo', '/demo/'], (_req, res) =>
      res.sendFile(path.join(customerDist, 'demo.html'))
    );
    app.get(['/demo/customer', '/demo/customer/*'], (_req, res) =>
      res.sendFile(path.join(customerDist, 'customer.html'))
    );
    app.get(['/customer', '/customer/*'], (_req, res) =>
      demoOnlyPublic ? res.redirect(302, '/demo') : res.sendFile(path.join(customerDist, 'customer.html'))
    );
    app.get('*', (_req, res) =>
      demoOnlyPublic ? res.redirect(302, '/demo') : res.sendFile(path.join(customerDist, 'index.html'))
    );
  }
}

setupFrontend().then(() => {
  loadDatabase();
  startDailyBackupScheduler();
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`MAT3AM MASR shared backend listening on http://localhost:${PORT}`);
    console.log(`- Mode:                  ${demoOnlyPublic ? 'DEMO ONLY PUBLIC (/demo)' : 'FULL ACCESS'}`);
    console.log(`- Data directory:        ${DATA_DIR}`);
    if (!demoOnlyPublic) {
      console.log(`- Customer (isolated):   http://localhost:${PORT}/`);
      console.log(`- Restaurant (isolated): http://localhost:${PORT}/restaurant`);
      console.log(`- Admin (isolated):      http://localhost:${PORT}/admin`);
    }
    console.log(`- Demo sandbox hub:      http://localhost:${PORT}/demo`);
  });
});
