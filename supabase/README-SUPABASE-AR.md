# دليل ربط MAT3AM MASR بقاعدة بيانات Supabase (حقيقي وآمن)

> **تنبيه صريح ومهم:**  
> المشروع الحالي يعمل حاليًا على قاعدة بيانات JSON محلية (`data/mat3am-masr-db.json`)، **ولم يتم ربطه تلقائيًا بمشروع Supabase حقيقي** لأن حساب Supabase ومفاتيحه غير متوفرة هنا.  
> بمجرد إنشاء مشروعك في Supabase وتنفيذ الخطوات التالية، يمكنك تزويدنا بالمفاتيح لإكمال الربط البرمجي الفعلي واختباره على البيانات الحقيقية.

---

## 1. إنشاء مشروع Supabase
1. ادخل إلى [https://supabase.com](https://supabase.com) وأنشئ مشروعًا جديدًا باسم `mat3am-masr`.
2. اختر المنطقة الأقرب لمصر (مثل Frankfurt أو Europe Central).
3. احفظ كلمة مرور قاعدة البيانات في مكان آمن.

## 2. إنشاء الجداول والصلاحيات والحماية على مستوى قاعدة البيانات
1. من القائمة الجانبية افتح **SQL Editor**.
2. انسخ محتوى الملف **`supabase/schema.sql`** بالكامل وشغّله (**Run**).
   - ينشئ جميع الجداول (`restaurants`, `branches`, `menu_items`, `orders`, `order_items`, `profiles`, `coupons`, `reviews`, `complaints`, `financial_ledger`, `notifications`, `audit_logs`, `platform_settings`).
   - يفعّل عمود `accepting_orders` (`مفتوح` / `مغلق`) مع **Trigger على مستوى قاعدة البيانات** يمنع إنشاء أي طلب لمطعم مغلق أو فرع مغلق حتى لو تم تجاوز الواجهة.
   - يفرض **سياسة مطعم واحد لكل طلب** على مستوى قاعدة البيانات.
   - يفعّل **RLS (Row Level Security)** لعزل كل مطعم عن الآخر وحماية بيانات العملاء والإدارة.
   - يحجب حقل `access_code_hash` عن العامة عبر View آمنة (`public_restaurants`).

## 3. إنشاء مساحة حفظ الصور (Storage)
1. في **SQL Editor** شغّل محتوى الملف **`supabase/storage.sql`**.
2. يتم إنشاء Bucket باسم `mat3am-media` يقبل صور **JPEG / PNG / WebP** بحد أقصى **6 ميجا**، ويسمح لكل مطعم برفع وحذف الصور داخل مجلده فقط (`restaurants/{restaurant_id}/`).

## 4. المتغيرات المطلوبة (لا تشارك `SERVICE_ROLE_KEY` في الواجهة أو Android!)
من **Project Settings → API** انسخ القيم التالية وأضفها في **Secrets / Environment Variables** على السيرفر فقط:

```env
SUPABASE_URL="https://YOUR-PROJECT.supabase.co"
SUPABASE_ANON_KEY="YOUR_ANON_KEY"
SUPABASE_SERVICE_ROLE_KEY="YOUR_SERVICE_ROLE_KEY"   # سري على السيرفر فقط! ممنوع وضعه في Frontend أو Android
```

### تحذير أمني أساسي
- **ممنوع** وضع `SUPABASE_SERVICE_ROLE_KEY` داخل `customer-android/` أو أي ملف React/Vite (`VITE_*`).
- عند الربط الكامل، يتصل الخادم المركزي (`server.ts`) بـ Supabase باستخدام `SUPABASE_SERVICE_ROLE_KEY` للعمليات الإدارية وتفعيل المطاعم بالكود، بينما تستخدم الواجهات `SUPABASE_ANON_KEY` فقط (إن لزم) مع RLS.
- تظل قواعد **لا يوجد مندوب تابع للمنصة** و**الدفع الإلكتروني غير مفعل حاليًا** محمية في السيرفر وقاعدة البيانات معًا.

## 5. إنشاء أول مدير ومراجعة الحسابات
بعد الربط، يمكنك ضبط `ADMIN_EMAIL` و`ADMIN_PASSCODE` في متغيرات السيرفر لتفعيل حساب المدير الرئيسي الأول بطريقة آمنة (`POST /api/auth/claim-admin`).
