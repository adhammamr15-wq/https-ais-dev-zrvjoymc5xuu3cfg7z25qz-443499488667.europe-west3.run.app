import SwiftUI
import WebKit

/// بدّل الرابط ده برابط تطبيق العميل المنشور عندك قبل الرفع على App Store أو TestFlight.
enum AppConfig {
    static let customerAppURL = URL(string: "https://service-97070.ai.studio/customer")!
}

struct ContentView: View {
    @State private var isLoading = true
    @State private var hasError = false
    @State private var reloadTrigger = 0
    @State private var canGoBack = false

    var body: some View {
        ZStack {
            Color(red: 0.965, green: 0.965, blue: 0.953)
                .ignoresSafeArea()

            CustomerWebView(
                url: AppConfig.customerAppURL,
                reloadTrigger: reloadTrigger,
                isLoading: $isLoading,
                hasError: $hasError,
                canGoBack: $canGoBack
            )
            .ignoresSafeArea(edges: .bottom)
            .opacity(hasError ? 0 : 1)

            if isLoading && !hasError {
                VStack(spacing: 12) {
                    ProgressView()
                        .scaleEffect(1.2)
                        .tint(Color(red: 0.72, green: 0.35, blue: 0.08))
                    Text("جاري تحميل مطاعم مصر...")
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundColor(Color(red: 0.36, green: 0.37, blue: 0.39))
                }
                .padding(.horizontal, 24)
                .padding(.vertical, 18)
                .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 16))
            }

            if hasError {
                VStack(spacing: 14) {
                    Image(systemName: "wifi.slash")
                        .font(.system(size: 40, weight: .medium))
                        .foregroundColor(Color(red: 0.72, green: 0.35, blue: 0.08))

                    Text("تعذر الاتصال بالإنترنت")
                        .font(.system(size: 20, weight: .bold))
                        .foregroundColor(Color(red: 0.07, green: 0.08, blue: 0.09))

                    Text("تأكد من اتصالك بالإنترنت ثم حاول مرة أخرى.")
                        .font(.system(size: 14))
                        .foregroundColor(Color(red: 0.36, green: 0.37, blue: 0.39))
                        .multilineTextAlignment(.center)

                    Button {
                        hasError = false
                        isLoading = true
                        reloadTrigger += 1
                    } label: {
                        Text("إعادة المحاولة")
                            .font(.system(size: 15, weight: .bold))
                            .foregroundColor(.white)
                            .padding(.horizontal, 28)
                            .padding(.vertical, 12)
                            .background(Color(red: 0.72, green: 0.35, blue: 0.08))
                            .clipShape(RoundedRectangle(cornerRadius: 12))
                    }
                    .padding(.top, 4)
                }
                .padding(28)
            }
        }
    }
}

struct CustomerWebView: UIViewRepresentable {
    let url: URL
    let reloadTrigger: Int
    @Binding var isLoading: Bool
    @Binding var hasError: Bool
    @Binding var canGoBack: Bool

    func makeCoordinator() -> Coordinator {
        Coordinator(self)
    }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.defaultWebpagePreferences.allowsContentJavaScript = true
        config.websiteDataStore = .default()

        let webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = context.coordinator
        webView.uiDelegate = context.coordinator
        webView.allowsBackForwardNavigationGestures = true
        webView.scrollView.bounces = true
        webView.backgroundColor = UIColor(red: 0.965, green: 0.965, blue: 0.953, alpha: 1.0)
        webView.isOpaque = false

        let refreshControl = UIRefreshControl()
        refreshControl.tintColor = UIColor(red: 0.72, green: 0.35, blue: 0.08, alpha: 1.0)
        refreshControl.addTarget(
            context.coordinator,
            action: #selector(Coordinator.handleRefresh(_:)),
            for: .valueChanged
        )
        webView.scrollView.refreshControl = refreshControl

        context.coordinator.webView = webView
        context.coordinator.lastReloadTrigger = reloadTrigger
        webView.load(URLRequest(url: url, cachePolicy: .useProtocolCachePolicy, timeoutInterval: 25))
        return webView
    }

    func updateUIView(_ webView: WKWebView, context: Context) {
        context.coordinator.parent = self
        if context.coordinator.lastReloadTrigger != reloadTrigger {
            context.coordinator.lastReloadTrigger = reloadTrigger
            webView.load(URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 25))
        }
    }

    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate {
        var parent: CustomerWebView
        weak var webView: WKWebView?
        var lastReloadTrigger = 0

        init(_ parent: CustomerWebView) {
            self.parent = parent
        }

        @objc func handleRefresh(_ sender: UIRefreshControl) {
            webView?.reload()
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) {
                sender.endRefreshing()
            }
        }

        func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
            DispatchQueue.main.async {
                self.parent.isLoading = true
                self.parent.hasError = false
            }
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            DispatchQueue.main.async {
                self.parent.isLoading = false
                self.parent.hasError = false
                self.parent.canGoBack = webView.canGoBack
                webView.scrollView.refreshControl?.endRefreshing()
            }
        }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            let nsError = error as NSError
            if nsError.code == NSURLErrorCancelled { return }
            DispatchQueue.main.async {
                self.parent.isLoading = false
                self.parent.hasError = true
                webView.scrollView.refreshControl?.endRefreshing()
            }
        }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            let nsError = error as NSError
            if nsError.code == NSURLErrorCancelled { return }
            DispatchQueue.main.async {
                self.parent.isLoading = false
                self.parent.hasError = true
                webView.scrollView.refreshControl?.endRefreshing()
            }
        }

        func webView(
            _ webView: WKWebView,
            decidePolicyFor navigationAction: WKNavigationAction,
            decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
        ) {
            guard let targetURL = navigationAction.request.url else {
                decisionHandler(.allow)
                return
            }

            let scheme = targetURL.scheme?.lowercased() ?? ""
            let host = targetURL.host?.lowercased() ?? ""

            if ["tel", "mailto", "whatsapp", "sms"].contains(scheme) || host.contains("wa.me") || host.contains("api.whatsapp.com") {
                UIApplication.shared.open(targetURL, options: [:], completionHandler: nil)
                decisionHandler(.cancel)
                return
            }

            if navigationAction.targetFrame == nil {
                UIApplication.shared.open(targetURL, options: [:], completionHandler: nil)
                decisionHandler(.cancel)
                return
            }

            decisionHandler(.allow)
        }

        func webView(
            _ webView: WKWebView,
            createWebViewWith configuration: WKWebViewConfiguration,
            for navigationAction: WKNavigationAction,
            windowFeatures: WKWindowFeatures
        ) -> WKWebView? {
            if let url = navigationAction.request.url {
                UIApplication.shared.open(url, options: [:], completionHandler: nil)
            }
            return nil
        }
    }
}
