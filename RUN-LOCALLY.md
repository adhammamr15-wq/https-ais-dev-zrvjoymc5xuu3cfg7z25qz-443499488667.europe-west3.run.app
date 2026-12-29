# MAT3AM MASR | مطاعم مصر — Local Setup & Run Guide (دليل التشغيل على اللابتوب)

---

## العربية — خطوات التشغيل على جهازك (Windows / macOS / Linux)

### 1) المتطلبات الأساسية
- **Node.js 20 أو أحدث** (ومعه `npm`): https://nodejs.org
- **اختياري (لتطبيق الأندرويد فقط):** Android Studio (مع Android SDK 35 و JDK 17)

### 2) فك الضغط وتثبيت الحزم
افتح Terminal / PowerShell داخل مجلد المشروع بعد فك ضغط `mat3am-masr-all.zip`:

```bash
npm install
```

### 3) إعداد ملف البيئة `.env`
انسخ ملف `.env.example` إلى `.env`:

- **Windows PowerShell:**
  ```powershell
  Copy-Item .env.example .env
  ```
- **macOS / Linux:**
  ```bash
  cp .env.example .env
  ```

عدّل المتغيرات المطلوبة داخل `.env` (لا تشارك ملف `.env` أو ترفعه إلى GitHub):
- `ADMIN_EMAIL` و `ADMIN_PASSCODE`: مطلوبان لتفعيل أول حساب أدمن على السيرفر (`/admin`).
- `DATA_DIR`: اختياري لتحديد مجلد حفظ بيانات JSON المحلية (الافتراضي `./data`).
- `SUPABASE_URL` / `SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY`: اختياري — لا يُستخدم إلا عند ربط مشروع Supabase فعلي لاحقًا (لا تضع `SERVICE_ROLE_KEY` في الواجهة الأمامية أو الأندرويد أبدًا).

### 4) تشغيل نسخة التطوير (Dev Mode)
```bash
npm run dev
```

سيعمل السيرفر على المنفذ **`3000`** عبر:
- **واجهة العملاء (الويب):** `http://localhost:3000/` أو `http://localhost:3000/customer`
- **منصة إدارة المطعم (ويب):** `http://localhost:3000/restaurant`
- **لوحة تحكم الأدمن (ويب):** `http://localhost:3000/admin`
- **النسخة التجريبية المعزولة (Demo Sandbox):**
  - `http://localhost:3000/demo`
  - `http://localhost:3000/demo/customer`
  - `http://localhost:3000/demo/restaurant`
  - `http://localhost:3000/demo/admin`
- **صفحة التحميلات:** `http://localhost:3000/downloads`
- **فحص السيرفر:** `http://localhost:3000/api/health`

### 5) تشغيل نسخة الإنتاج (Production Build)
```bash
npm run build
npm start
```

> ملاحظة: تأكد من تشغيل السيرفر عبر `npm start` (`node server.ts`) — يمكنك استخدام `tsx` إذا لم يكن Node لديك يدعم TypeScript مباشرة، أو تشغيل `npx tsx server.ts`.

### 6) فحص الأنواع (TypeScript Check)
```bash
npx tsc --noEmit
```

### 7) تطبيق الأندرويد للعملاء (`customer-android/`)
1. افتح Android Studio ثم اختر **Open** وحدد مجلد `customer-android/`.
2. انتظر مزامنة Gradle.
3. لتجربة التطبيق ضد سيرفر محلي أو نطاقك الخاص، راجع الرابط المستخدم داخل `customer-android/app/src/main/java/com/mat3ammasr/customer/MainActivity.kt` وملف `customer-android/app/build.gradle.kts`.
4. لبناء ملف APK: من القائمة العلوية اختر **Build → Build Bundle(s) / APK(s) → Build APK(s)**.
   - المنصتان `/restaurant` و `/admin` هما **تطبيقات ويب** وليستا تطبيقي أندرويد.

### 8) ربط Supabase (اختياري لاحقًا)
المشروع يعمل افتراضيًا بقاعدة بيانات JSON محلية داخل `data/mat3am-masr-db.json` (يتم إنشاؤها تلقائيًا عند التشغيل إن لم تكن موجودة).  
عند جاهزية مشروع Supabase خاص بك، راجع الملفات الجاهزة داخل مجلد `supabase/`:
1. `supabase/schema.sql` — الجداول + القيود + سياسات RLS + التريجرز + Realtime.
2. `supabase/storage.sql` — سياسات التخزين للصور (`mat3am-media`).
3. `supabase/README-SUPABASE-AR.md` — خطوات التفعيل بالتفصيل.

---

## English — Quick Start on Your Laptop

### 1) Prerequisites
- **Node.js 20+** (includes `npm`)
- **Optional (Android wrapper only):** Android Studio with Android SDK 35 & JDK 17

### 2) Install Dependencies
Extract `mat3am-masr-all.zip`, open a terminal inside the project root, and run:

```bash
npm install
```

### 3) Configure Environment
Copy `.env.example` to `.env`:

```bash
cp .env.example .env
# Windows PowerShell: Copy-Item .env.example .env
```

Set `ADMIN_EMAIL` and `ADMIN_PASSCODE` before claiming the first Admin account on `/admin`. Never commit `.env` or expose `SUPABASE_SERVICE_ROLE_KEY` in client/Android code.

### 4) Run Development Server
```bash
npm run dev
```

App URLs on `http://localhost:3000`:
- Customer Web App: `/` and `/customer`
- Restaurant Web Platform: `/restaurant`
- Admin Control Panel: `/admin`
- Isolated Demo Sandbox: `/demo`, `/demo/customer`, `/demo/restaurant`, `/demo/admin`
- Downloads Hub: `/downloads`
- Health Check: `/api/health`

### 5) Build & Run Production
```bash
npm run build
npm start
```
(Or `npx tsx server.ts` if running TypeScript directly.)

### 6) Type Check
```bash
npx tsc --noEmit
```

### 7) Customer Android App (`customer-android/`)
Open `customer-android/` in Android Studio, let Gradle sync, update the production URL if needed in `customer-android/app/src/main/java/com/mat3ammasr/customer/MainActivity.kt`, and run **Build → Build Bundle(s) / APK(s) → Build APK(s)**.
Note: Only the Customer app has an Android wrapper; Restaurant and Admin are web applications.

### 8) Important Distinction: Demo vs Production
- **Demo (`/demo`, `/demo-api/*`)**: Fully isolated sandbox using in-memory sample data so anyone can test Customer, Restaurant, and Admin workflows safely without touching real orders or financial records.
- **Production (`/`, `/restaurant`, `/admin`, `/api/*`)**: Uses the configured backend database (currently local JSON `data/mat3am-masr-db.json`).
  - Electronic payments are intentionally disabled (`electronic_coming_soon`).
  - No platform driver dispatch system (`driverSystemEnabled: false`).
  - Supabase SQL/RLS/Storage files are prepared in `supabase/` but **not connected to a live Supabase project yet**.
