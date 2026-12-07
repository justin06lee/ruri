import SwiftUI
import UIKit
import WebKit

/// A screen on the Mac, live and full screen: the Mac's own page for it
/// (server/desks.ts serveDeskView) in a web view, over a line pinned to the
/// Mac's certificate as every other one is. A tap clicks, a drag drags, two
/// fingers pinch to zoom or scroll (server/deskTouch.ts); the keyboard
/// button brings up the phone's keyboard, whose keys go to the screen.
/// Using it takes it over: an agent on that desk waits until it is handed
/// back, from the bar the page shows.
struct ScreenView: View {
    let route: ScreenRoute
    @Environment(RuriModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var page: ScreenPage?
    @State private var problem: String?
    @State private var typing = false
    @State private var web = ScreenWeb()

    var body: some View {
        NavigationStack {
            ZStack {
                Color.black.ignoresSafeArea()
                if let problem {
                    Text(problem)
                        .font(.ruri(.callout))
                        .foregroundStyle(.white.opacity(0.7))
                        .multilineTextAlignment(.center)
                        .padding(32)
                        .transition(.opacity)
                        .accessibilityIdentifier("screen.problem")
                } else if let page {
                    ScreenWebView(page: page, web: web) { problem = $0 }
                        .ignoresSafeArea(.container, edges: [.bottom, .horizontal])
                        .transition(.opacity)
                        .accessibilityIdentifier("screen.page")
                } else {
                    ProgressView().tint(.white)
                }
                // the phone's keyboard, its keys sent on to the screen
                KeyCatcher(active: $typing, web: web)
                    .frame(width: 1, height: 1)
                    .opacity(0.01)
                    .accessibilityHidden(true)
            }
            .animation(.easeInOut(duration: 0.25), value: page != nil)
            .animation(.easeInOut(duration: 0.25), value: problem)
            .navigationTitle(route.title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbarBackground(.black, for: .navigationBar)
            .toolbarColorScheme(.dark, for: .navigationBar)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button { dismiss() } label: {
                        Text("Done").foregroundStyle(.white)
                    }
                    .accessibilityIdentifier("screen.done")
                }
                ToolbarItem(placement: .primaryAction) {
                    Button {
                        typing.toggle()
                    } label: {
                        Image(systemName: typing ? "keyboard.chevron.compact.down" : "keyboard")
                            .foregroundStyle(.white.opacity(page == nil ? 0.35 : 1))
                            .contentTransition(.symbolEffect(.replace))
                    }
                    .disabled(page == nil)
                    .accessibilityLabel(typing ? "Hide Keyboard" : "Keyboard")
                    .accessibilityIdentifier("screen.keyboard")
                }
            }
        }
        .preferredColorScheme(.dark)
        .task {
            do {
                let found = try await model.screenPage(route.handle)
                page = ScreenPage(url: found.url, fingerprint: found.fingerprint)
            } catch {
                problem = Self.words(for: error)
            }
        }
    }

    static func words(for error: any Error) -> String {
        switch error as? MacError {
        case .readOnly, .newer, .outdated:
            "This computer's ruri can't show its screen to a phone yet. Update ruri there."
        case .notPaired:
            "This phone isn't paired with this computer anymore."
        default:
            "Couldn't reach this computer."
        }
    }
}

/// Where a screen's page is, and the certificate its line is pinned to.
struct ScreenPage: Equatable {
    var url: URL
    var fingerprint: String
}

/// The web view showing a screen, for what is sent into its page.
@MainActor
final class ScreenWeb {
    weak var view: WKWebView?

    /// Text typed on the phone, as keys on the screen.
    func type(_ text: String) { call("ruriType", text) }

    /// One key by the name a browser gives it ("Backspace", "Enter").
    func key(_ name: String) { call("ruriKey", name) }

    private func call(_ function: String, _ argument: String) {
        guard let data = try? JSONEncoder().encode(argument), let quoted = String(data: data, encoding: .utf8)
        else { return }
        view?.evaluateJavaScript("window.\(function) && \(function)(\(quoted))")
    }
}

/// The page in a WKWebView that keeps nothing (its key goes as a cookie
/// for the page's own loads, never to disk), lets in only the pinned
/// certificate, and neither scrolls nor zooms itself — the page does that.
private struct ScreenWebView: UIViewRepresentable {
    let page: ScreenPage
    let web: ScreenWeb
    let failed: (String) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(fingerprint: page.fingerprint, failed: failed) }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        let view = WKWebView(frame: .zero, configuration: config)
        view.isOpaque = false
        view.backgroundColor = .black
        view.scrollView.backgroundColor = .black
        view.scrollView.isScrollEnabled = false
        view.scrollView.bounces = false
        view.scrollView.contentInsetAdjustmentBehavior = .never
        view.allowsLinkPreview = false
        view.navigationDelegate = context.coordinator
        web.view = view
        view.load(URLRequest(url: page.url))
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {}

    static func dismantleUIView(_ view: WKWebView, coordinator: Coordinator) {
        // the stream closes with the page, not whenever the view is freed
        view.stopLoading()
        view.loadHTMLString("", baseURL: nil)
    }

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate {
        let fingerprint: String
        let failed: (String) -> Void

        init(fingerprint: String, failed: @escaping (String) -> Void) {
            self.fingerprint = fingerprint
            self.failed = failed
        }

        func webView(
            _ webView: WKWebView,
            didReceive challenge: URLAuthenticationChallenge,
            completionHandler: @escaping @MainActor (URLSession.AuthChallengeDisposition, URLCredential?) -> Void
        ) {
            guard challenge.protectionSpace.authenticationMethod == NSURLAuthenticationMethodServerTrust,
                  let trust = challenge.protectionSpace.serverTrust
            else { return completionHandler(.performDefaultHandling, nil) }
            guard Pinning.holds(trust, fingerprint: fingerprint) else {
                return completionHandler(.cancelAuthenticationChallenge, nil)
            }
            completionHandler(.useCredential, URLCredential(trust: trust))
        }

        func webView(
            _ webView: WKWebView,
            decidePolicyFor response: WKNavigationResponse,
            decisionHandler: @escaping @MainActor (WKNavigationResponsePolicy) -> Void
        ) {
            switch (response.response as? HTTPURLResponse)?.statusCode {
            case 401?: failed(ScreenView.words(for: MacError.notPaired))
            case 403?: failed(ScreenView.words(for: MacError.readOnly))
            default: return decisionHandler(.allow)
            }
            decisionHandler(.cancel)
        }

        // the page itself goes nowhere else: a link on it stays unfollowed
        func webView(
            _ webView: WKWebView,
            decidePolicyFor action: WKNavigationAction,
            decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void
        ) {
            decisionHandler(action.navigationType == .linkActivated ? .cancel : .allow)
        }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: any Error) {
            guard (error as NSError).code != NSURLErrorCancelled else { return }
            failed(ScreenView.words(for: MacError.unreachable))
        }
    }
}

/// An invisible field that holds the phone's keyboard up while `active`,
/// and sends what is typed on it to the screen.
private struct KeyCatcher: UIViewRepresentable {
    @Binding var active: Bool
    let web: ScreenWeb

    func makeUIView(context: Context) -> KeyView {
        let view = KeyView()
        view.web = web
        view.ended = { [$active] in DispatchQueue.main.async { $active.wrappedValue = false } }
        return view
    }

    func updateUIView(_ view: KeyView, context: Context) {
        view.ended = { [$active] in DispatchQueue.main.async { $active.wrappedValue = false } }
        if active, !view.isFirstResponder {
            DispatchQueue.main.async { view.becomeFirstResponder() }
        } else if !active, view.isFirstResponder {
            view.resignFirstResponder()
        }
    }

    final class KeyView: UIView, UIKeyInput {
        var web: ScreenWeb?
        var ended: (() -> Void)?

        // a keyboard for a computer: nothing corrected, capitalised or curled
        var autocorrectionType: UITextAutocorrectionType = .no
        var autocapitalizationType: UITextAutocapitalizationType = .none
        var spellCheckingType: UITextSpellCheckingType = .no
        var smartQuotesType: UITextSmartQuotesType = .no
        var smartDashesType: UITextSmartDashesType = .no
        var smartInsertDeleteType: UITextSmartInsertDeleteType = .no
        var keyboardAppearance: UIKeyboardAppearance = .dark

        override var canBecomeFirstResponder: Bool { true }
        var hasText: Bool { true }

        func insertText(_ text: String) { web?.type(text) }

        func deleteBackward() { web?.key("Backspace") }

        override func resignFirstResponder() -> Bool {
            let done = super.resignFirstResponder()
            if done { ended?() }
            return done
        }
    }
}
