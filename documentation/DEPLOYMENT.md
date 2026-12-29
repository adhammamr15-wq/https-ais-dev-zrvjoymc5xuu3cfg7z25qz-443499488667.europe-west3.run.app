# دليل الفصل والنشر المستقل — منظومة مطاعم مصر

المنظومة مفصولة إلى **ثلاثة مشاريع واجهات مستقلة تمامًا** + **خادم خلفي مشترك**:

| المشروع | المجلد | الدومين المقترح | أمر البناء المستقل |
|---|---|---|---|
| تطبيق العملاء (أندرويد أصلي) | `customer-android/` | Google Play / APK | `./gradlew assembleRelease` و `./gradlew bundleRelease` |
| واجهة عملاء الويب | الجذر (`index.html`, `src/apps/customer/`) | `customer.mat3ammasr.com` | `npm run build` |
| بوابة إدارة المطاعم | `restaurant-platform/` | `restaurant.mat3ammasr.com` | `npm run build --prefix restaurant-platform` |
| لوحة الإدارة الرئيسية | `admin-platform/` | `admin.mat3ammasr.com` | `npm run build --prefix admin-platform` |
| الخادم المركزي و WebSocket | `shared-backend/` + `server.ts` | `api.mat3ammasr.com` | `npm start` |

## تأكيد الفصل التام
- لا توجد أي لوحة مشتركة أو تبويبات تجمع المنصات الثلاث.
- كل منصة تملك `package.json` و `vite.config.ts` و `tsconfig.json` و `index.html` وتصميم وشاشة دخول وصلاحيات مستقلة.
- جميع المنصات تتصل بنفس الخادم المركزي عبر `/api/*` و `/ws` ونفس قاعدة البيانات في `data/mat3am-masr-db.json` ومجلد الصور `data/uploads/`.
- في بيئة المعاينة الحالية على منفذ `3000`:
  - `/` و `/customer` يفتحان تطبيق العملاء المستقل فقط (بدون روابط للمطاعم أو الإدارة).
  - `/restaurant` يفتح مشروع `restaurant-platform` المستقل.
  - `/admin` يفتح مشروع `admin-platform` المستقل.
