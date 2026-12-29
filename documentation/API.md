# توثيق واجهات الخادم المركزي — مطاعم مصر

## المنصات المستقلة الثلاث
- تطبيق العملاء: `/customer` (`customer.mat3ammasr.com`) + `customer-android/`
- بوابة المطاعم: `/restaurant` (`restaurant.mat3ammasr.com`)
- لوحة الإدارة الرئيسية: `/admin` (`admin.mat3ammasr.com`)
- الخادم المركزي و WebSocket: `/api/*` و `/ws` (`api.mat3ammasr.com`)

## أهم نقاط النهاية
- `GET /api/health` — فحص حالة الخادم، وضع الدفع الإلكتروني، والتأكد من عدم وجود نظام سائقين.
- `POST /api/auth/register` / `POST /api/auth/login` / `POST /api/auth/claim-admin` / `POST /api/auth/claim-restaurant`.
- `GET /api/public/home` / `GET /api/public/restaurants` / `GET /api/public/restaurants/:id`.
- `POST /api/public/coupons/validate`.
- `POST /api/orders` — يعيد حساب الأسعار والتخصيصات والكوبون والعمولة على الخادم ويرفض الدفع الإلكتروني أثناء تعطيله بعبارة «الدفع الإلكتروني سيكون متاحًا قريبًا.».
- `POST /api/uploads` — رفع صور JPEG / PNG / WebP وتخزينها بشكل دائم تحت `/uploads/*`.
- `POST /api/restaurant/orders/:id/status` — تحديث حالة الطلب وبثها لحظيًا عبر WebSocket مع تقييد القيود المالية عند الإكمال.
- `PATCH /api/admin/payment-config` — التحكم بوضع الدفع الإلكتروني (`coming_soon`, `disabled`, `maintenance`, `failure`, `active`).
