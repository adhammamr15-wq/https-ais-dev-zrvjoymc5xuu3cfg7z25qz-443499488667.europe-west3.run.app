# تطبيق منصة المطاعم للأندرويد (`restaurant-android`)

المشروع ده بيفتح **منصة المطاعم** داخل تطبيق أندرويد مستقل تمامًا باسم **منصة المطاعم** ومعرّف خاص (`com.mat3ammasr.restaurant`) عشان يتثبّت جنب تطبيق العميل (`com.mat3ammasr.customer`) وتطبيق الإدارة (`com.mat3ammasr.admin`) بدون أي تعارض.

## خطوات إخراج ملف `APK` أو `AAB` على جهازك

1. افتح مجلد `restaurant-android` داخل **Android Studio**.
2. انتظر تحميل Gradle Sync.
3. الرابط مضبوط جاهز على `https://service-97070.ai.studio/restaurant` داخل `app/build.gradle.kts` (لو غيّرت الدومين بعدين، بدّل قيمة `RESTAURANT_APP_URL`).
4. لتجربة ملف **APK**: `Build → Build Bundle(s) / APK(s) → Build APK(s)`.
5. لنسخة موقعة: `Build → Generate Signed Bundle / APK`.

> **أو فورًا بدون Android Studio:** افتح الرابط `https://service-97070.ai.studio/restaurant` من Chrome على تليفونك واضغط **⋮ ← تثبيت التطبيق** وهينزل بأيقونة **«منصة المطاعم»** فورًا.
