# Keep WebView and Compose runtime essentials for release builds
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
