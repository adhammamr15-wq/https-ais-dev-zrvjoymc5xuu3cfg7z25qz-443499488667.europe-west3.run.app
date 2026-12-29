# دليل التشغيل والاستضافة النهائي — MAT3AM MASR (مطاعم مصر)

يشرح هذا الدليل خطوة بخطوة تشغيل مشروع **مطاعم مصر** على جهازك أو رفعه إلى استضافة سحابية إنتاجية (مثل **Railway** أو **Render**)، وربط الدومين وHTTPS، وإخراج ملف التطبيق **AAB** لمتجر Google Play.

> **تذكير معماري مهم:**
> - المنصات الثلاث (العميل `/` و`/customer`، المطاعم `/restaurant`، الإدارة `/admin`) تعمل جميعها على **سيرفر واحد مشترك وقاعدة بيانات واحدة موحدة**.
> - **لا يوجد نظام مناديب تابع للمنصة** — كل مطعم مسؤول عن توصيل طلباته بنفسه.
> - **الدفع الإلكتروني غير مفعل حاليًا** (الدفع عند الاستلام أو عند الاستلام من المطعم فقط).
> - **كل طلب يرتبط بمطعم واحد فقط**.

---

## 1. فك ضغط المشروع
1. نزّل الملف الكامل **`mat3am-masr-all.zip`**.
2. فك الضغط في مجلد واضح على جهازك (مثل `C:\mat3am-masr` على ويندوز أو `~/mat3am-masr` على ماك/لينكس).
3. تأكد أن المجلد يحتوي على: `server.ts` و`shared-backend/` و`src/` و`restaurant-platform/` و`admin-platform/` و`customer-android/` و`package.json` و`.env.example`.

---

## 2. تثبيت Node.js والاعتماديات
1. ثبّت **Node.js 20 LTS أو 22 LTS** من الموقع الرسمي (`nodejs.org`).
2. افتح الطرفية (Terminal / PowerShell) داخل مجلد المشروع ونفّذ:
   ```bash
   node -v
   npm install
   ```

---

## 3. أوامر البناء والتشغيل
- **تطوير محلي:**
  ```bash
  npm run dev
  ```
- **فحص الأنواع (TypeScript):**
  ```bash
  npm run lint
  ```
- **بناء الإنتاج (يبني المنصات الثلاث معًا: العميل + المطاعم + الإدارة):**
  ```bash
  npm run build
  ```
- **تشغيل الإنتاج:**
  ```bash
  NODE_ENV=production npm start
  ```
- الروابط بعد التشغيل:
  - العميل: `/customer` أو `/`
  - المطاعم: `/restaurant`
  - الإدارة: `/admin`
  - *(لا تستخدم `/demo` لبيانات العملاء الحقيقيين — بيئة التجربة معزولة عن البيانات الحية.)*

---

## 4. إعداد `DATA_DIR` والتخزين الدائم
يستخدم السيرفر متغير `DATA_DIR` لتحديد مكان حفظ:
- قاعدة البيانات: `mat3am-masr-db.json`
- صور المنيو المرفوعة: `uploads/`
- الجلسات المشفرة (SHA-256 فقط): `sessions.json`
- النسخ الاحتياطية وسجلها: `backups/` و`backup-log.json`

**على الاستضافة السحابية:**
1. أضف **Persistent Volume / Disk** واربِطه بالمسار `/data`.
2. اضبط متغير البيئة: `DATA_DIR=/data`.
3. **تنبيه مهم:** إذا كان `/data` فارغًا وتوجد قاعدة بيانات في مجلد `data/` الافتراضي، سيوقف السيرفر نفسه عمدًا لحمايتك من إنشاء قاعدة فارغة بالخطأ. انسخ بياناتك إلى `/data/` أولًا (أو اضبط `ALLOW_FRESH_DATA_DIR=true` فقط عند البدء من الصفر عن قصد).
4. شغّل **نسخة سيرفر واحدة فقط (`Replicas = 1`)** طالما تستخدم قاعدة JSON.

---

## 5. إعداد النسخ الاحتياطية والاستعادة
- يأخذ السيرفر **نسخة احتياطية يومية تلقائية** عند التشغيل وكل 24 ساعة داخل `$DATA_DIR/backups/`، ويحتفظ بآخر `BACKUP_RETENTION_COUNT` نسخة سليمة (افتراضيًا `14`) دون حذف آخر نسخة سليمة أبدًا.
- **عبر لوحة الإدارة (حساب مدير حقيقي فقط):**
  - عرض النسخ والسجل: `GET /api/admin/backups`
  - إنشاء نسخة يدوية: `POST /api/admin/backups`
  - فحص بصمة نسخة: `POST /api/admin/backups/:id/verify`
  - استعادة آمنة: `POST /api/admin/backups/:id/restore` مع إرسال:
    ```json
    { "confirm": true, "confirmationText": "RESTORE" }
    ```
    *(ينشئ السيرفر تلقائيًا نسخة أمان `pre-restore` قبل الاستبدال.)*
- **عبر الطرفية (Shell على الاستضافة):**
  ```bash
  npx tsx shared-backend/backup-cli.ts status
  npx tsx shared-backend/backup-cli.ts create
  npx tsx shared-backend/backup-cli.ts verify <BACKUP_ID>
  npx tsx shared-backend/backup-cli.ts restore <BACKUP_ID> --confirm
  # للاختبار المعزول في مجلد منفصل دون لمس البيانات الحية:
  npx tsx shared-backend/backup-cli.ts restore <BACKUP_ID> --confirm --target /tmp/test-restore
  ```
- **أفضل ممارسة:** نزّل نسخة من `$DATA_DIR/backups/` إلى جهازك أو تخزين خارجي (Google Drive / S3) أسبوعيًا لحماية إضافية ضد تلف القرص السحابي نفسه.

---

## 6. إعداد `ADMIN_EMAIL` و`ADMIN_PASSCODE`
تهيئة المدير الرئيسي الأول **مغلقة للعامة** ولا يمكن لأي شخص إنشاء مدير بمجرد فتح `/admin`.
1. اضبط متغيري البيئة معًا على السيرفر:
   ```env
   ADMIN_EMAIL=your-real-email@example.com
   ADMIN_PASSCODE=رمز_عشوائي_قوي_16_حرف_أو_أكثر
   ```
2. أعد تشغيل السيرفر ثم افتح `/admin`.
3. اختر تبويب **«تهيئة المدير الأول»** وأدخل نفس `ADMIN_EMAIL` و`ADMIN_PASSCODE` وكلمة مرور قوية خاصة بك لحساب الإدارة.
4. بعد إنشاء أول مدير يُغلق مسار إنشاء أي مدير إضافي تلقائيًا (`403`).

---

## 7. نشر السيرفر والموقعين على استضافة سحابية (Railway أو Render)
- **Build Command:** `npm install && npm run build`
- **Start Command:** `npm start`
- **Node Version:** `20` أو `22`
- **Instances / Replicas:** **`1` فقط**
- **Persistent Disk / Volume:** مربوط على `/data`
- **Health Check Path:** `/api/health`
- **Environment Variables:** راجع ملف `documentation/ENV-VARIABLES-AR.md` و`.env.example`.

---

## 8. ربط الدومين وHTTPS
1. أضف دومينك الخاص (مثل `app.mat3ammasr.com`) داخل إعدادات Domains في Railway أو Render.
2. أنشئ سجل DNS (CNAME أو A) لدى مزود الدومين وفق القيم التي تعرضها الاستضافة.
3. انتظر تفعيل شهادة **SSL / HTTPS** التلقائية (يُفعّل السيرفر `HSTS` تلقائيًا في `NODE_ENV=production`).
4. حدّث متغير `APP_URL` إلى رابطك النهائي بصيغة `https://...`.

---

## 9. ضبط عنوان API في تطبيق Android
افتح مشروع **`customer-android`** في Android Studio، ثم افتح الملف:
`customer-android/app/build.gradle.kts`

وحدّث القيم الثلاث برابطك الرسمي النهائي بصيغة `https://` و`wss://`:
```kotlin
buildConfigField("String", "CUSTOMER_APP_URL", "\"https://YOUR-DOMAIN.com/customer\"")
buildConfigField("String", "API_BASE_URL", "\"https://YOUR-DOMAIN.com\"")
buildConfigField("String", "WS_BASE_URL", "\"wss://YOUR-DOMAIN.com/ws\"")
```
- يستخدم التطبيق الاتصال اللحظي الآمن عبر تذاكر `POST /api/ws-ticket` المؤقتة (60 ثانية للاستخدام مرة واحدة) تلقائيًا، ولا يرسل أي توكن في رابط WebSocket.
- لا يحتوي المشروع على أي روابط تجريبية (`/demo`) أو اتصالات غير مشفرة (`usesCleartextTraffic="false"`).
- إذا أردت أيضًا بناء تطبيق للمطاعم أو الإدارة، اتبع نفس الخطوة في `restaurant-android/app/build.gradle.kts` أو `admin-android/app/build.gradle.kts`.

---

## 10. إنشاء ملف Android App Bundle بصيغة AAB (Google Play)
1. افتح **`customer-android`** في **Android Studio** وانتظر اكتمال Gradle Sync.
2. تأكد من وجود ملف `app/proguard-rules.pro` (متوفر الآن داخل المشروع).
3. من القائمة العلوية اختر:
   `Build` → `Generate Signed Bundle / APK` → **`Android App Bundle`**
4. أنشئ **Upload Keystore** جديدة واحفظها وكلمات مرورها في مكان آمن جدًا خارج المشروع (لا تضعها داخل أي ZIP أو Git).
5. اختر Build Variant: **`release`** واضغط **Create**.
6. ستحصل على ملف **`app-release.aab`** جاهز للرفع إلى Google Play Console.

> **تنبيه قبل رفع المتجر:** راجع أذونات `CAMERA` و`READ_MEDIA_IMAGES` في `AndroidManifest.xml`؛ إن لم تستخدم ميزة الكاميرا/المعرض في الإصدار الأول، احذفها قبل الرفع لتسهيل مراجعة Google Play.
