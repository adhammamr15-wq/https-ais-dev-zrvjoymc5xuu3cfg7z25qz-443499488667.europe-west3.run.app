# تطبيق مطاعم مصر للآيفون (`customer-ios`)

هذا المجلد يحتوي على **مشروع Xcode كامل (كود مصدري SwiftUI + WKWebView)** لتطبيق العميل على نظام **iOS** (ليس ملف `IPA` مجمّع مسبقًا، بل سورس جاهز للبناء والتوقيع داخل Xcode على جهاز macOS).

## المزايا المضمّنة
- اتجاه عربي **RTL** كامل واسم التطبيق **مطاعم مصر**
- إيماءات السحب للرجوع والتقدم داخل التطبيق
- سحب لأسفل لتحديث الصفحة (Pull-to-Refresh)
- شاشة إعادة محاولة عربية عند انقطاع الإنترنت
- فتح روابط الاتصال (`tel:`) والواتساب (`wa.me` / `whatsapp:`) والبريد خارجيًا تلقائيًا
- أيقونة التطبيق جاهزة داخل `Assets.xcassets/AppIcon.appiconset`

## خطوات إخراج ملف `IPA` أو الرفع على App Store / TestFlight
1. افتح الملف `MAT3AMMASR.xcodeproj` داخل **Xcode** على جهاز **macOS**.
2. افتح الملف `MAT3AMMASR/ContentView.swift` وبدّل قيمة `AppConfig.customerAppURL` برابط تطبيق العميل المنشور عندك (مثلاً `https://yourdomain.com/customer`).
3. من إعدادات المشروع → **Signing & Capabilities**، اختر حساب Apple Developer Team الخاص بك.
4. حدّث `Bundle Identifier` إذا أردت معرّفًا خاصًا بدلاً من `com.mat3ammasr.customer`.
5. للتجربة على جهاز آيفون حقيقي: اضغط **Run**.
6. للرفع على **App Store / TestFlight**: اختر `Product → Archive` ثم **Distribute App**.

> **ملاحظة:** يمكنك أيضًا تثبيت تطبيق العميل فورًا على iPhone بدون Xcode عبر متصفح **Safari** → زر المشاركة (**Share**) → **Add to Home Screen (إضافة إلى الشاشة الرئيسية)** كـ **PWA**.
