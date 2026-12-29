# دليل بناء تطبيق أندرويد — مطاعم مصر (APK & AAB)

المشروع الأصلي جاهز داخل المجلد `customer-android/` باستخدام **Kotlin + Jetpack Compose** وبمعرّف الحزمة `com.mat3ammasr.customer` واسم التطبيق العربي **مطاعم مصر**.

## متطلبات البناء
- JDK 17
- Android Studio Ladybug أو أحدث
- Android SDK 35

## إعداد ملف التوقيع (Release Keystore)
أنشئ مفتاح التوقيع خارج مستودع الكود ولا ترفعه إلى Git:
```bash
keytool -genkey -v -keystore mat3am-masr-release.jks -alias mat3am_masr -keyalg RSA -keysize 2048 -validity 10000
```
ثم أنشئ ملف `customer-android/keystore.properties`:
```properties
storeFile=/path/to/mat3am-masr-release.jks
storePassword=YOUR_STORE_PASSWORD
keyAlias=mat3am_masr
keyPassword=YOUR_KEY_PASSWORD
```

## توليد APK للتثبيت والاختبار
```bash
cd customer-android
./gradlew assembleRelease
```
المسار الناتج: `customer-android/app/build/outputs/apk/release/app-release.apk`

## توليد AAB للنشر على Google Play
```bash
cd customer-android
./gradlew bundleRelease
```
المسار الناتج: `customer-android/app/build/outputs/bundle/release/app-release.aab`

## خطوات الرفع على Google Play Console
1. أنشئ تطبيقًا جديدًا باسم **مطاعم مصر** واللغة الافتراضية **العربية**.
2. فعّل Google Play App Signing.
3. ارفع ملف `app-release.aab` إلى مسار Internal Testing ثم Production.
4. أرفق سياسة الخصوصية ولقطات الشاشة ووصف التطبيق.
