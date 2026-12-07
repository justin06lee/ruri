import SwiftUI
import UIKit
import WebKit

/// A screen on the Mac, live and full screen: the Mac's own page for it
/// (server/desks.ts serveDeskView) in a web view, over a line pinned to the
/// Mac's certificate as every other one is, with the app's own controls
/// over it — the page's bar is hidden and tells the app what it would
/// have said (server/deskTouch.ts DESK_PHONE_SCRIPT). A tap clicks, a drag
/// drags, two fingers pinch to zoom or scroll; the keyboard button brings
/// up the phone's keyboard, whose keys go to the screen. Using it takes it
/// over: an agent on that desk waits until it is handed back.
struct ScreenView: View {
    let route: ScreenRoute
    @Environment(RuriModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @Environment(\.palette) private var palette
    @State private var page: ScreenPage?
    @State private var problem: String?
    @State private var typing = false
    @State private var web = ScreenWeb()
    /// What the page says of its stream.
    @State private var live = ScreenLive()
    /// Something the screen said, shown a moment over the picture.
    @State private var notice: String?
    @State private var shown = false

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            if let page, problem == nil {
                ScreenWebView(page: page, web: web) { problem = $0 } said: { hear($0) }
                    .ignoresSafeArea()
                    .opacity(live.state == "live" ? 1 : 0)
                    .accessibilityIdentifier("screen.page")
            }
            if let problem {
                words(problem)
                    .transition(.opacity)
                    .accessibilityIdentifier("screen.problem")
            } else if live.state != "live" {
                VStack(spacing: 12) {
                    ProgressView().tint(.white)
                    words(live.state == "error" ? (live.error ?? "Can't show this screen.") : live.retrying ? "Reconnecting…" : "Connecting…")
                }
                .transition(.opacity)
            }
            // the phone's keyboard, its keys sent on to the screen
            KeyCatcher(active: $typing, web: web)
                .frame(width: 1, height: 1)
                .opacity(0.01)
                .accessibilityHidden(true)
        }
        .overlay(alignment: .top) { bar }
        .overlay(alignment: .bottom) { foot }
        .opacity(shown ? 1 : 0)
        .animation(.easeOut(duration: 0.24), value: live)
        .animation(.easeOut(duration: 0.24), value: problem)
        .animation(.easeOut(duration: 0.24), value: notice)
        .environment(\.colorScheme, .dark)
        .onAppear { withAnimation(.easeOut(duration: 0.2)) { shown = true } }
        .task {
            do {
                let found = try await model.screenPage(route.handle)
                page = ScreenPage(url: found.url, fingerprint: found.fingerprint)
            } catch {
                problem = Self.words(for: error)
            }
        }
        .task(id: notice) {
            guard notice != nil else { return }
            try? await Task.sleep(for: .seconds(4))
            notice = nil
        }
    }

    // MARK: the controls over it

    /// The keyboard, which screen this is and how it is coming, and close:
    /// the picture viewer's corners, with the screen's name between.
    private var bar: some View {
        HStack(spacing: 12) {
            Button {
                typing.toggle()
            } label: {
                mark(typing ? "keyboard.chevron.compact.down" : "keyboard")
                    .contentTransition(.symbolEffect(.replace))
            }
            .disabled(live.state != "live")
            .opacity(live.state == "live" ? 1 : 0.4)
            .accessibilityLabel(typing ? "Hide Keyboard" : "Keyboard")
            .accessibilityIdentifier("screen.keyboard")
            Spacer(minLength: 0)
            VStack(spacing: 1) {
                Text(route.title)
                    .font(.ruri(.subheadline, .medium))
                    .foregroundStyle(.white)
                    .lineLimit(1)
                Text(status)
                    .font(.ruri(.caption))
                    .foregroundStyle(.white.opacity(0.62))
                    .monospacedDigit()
                    .contentTransition(.numericText())
                    .lineLimit(1)
            }
            .padding(.horizontal, 16)
            .frame(minHeight: 40)
            .glass(Capsule(), interactive: false, fallback: Color(white: 0.16))
            .accessibilityElement(children: .combine)
            .accessibilityIdentifier("screen.title")
            Spacer(minLength: 0)
            Button {
                withAnimation(.easeOut(duration: 0.18)) { shown = false } completion: { dismiss() }
            } label: {
                mark("xmark")
            }
            .accessibilityLabel("Close")
            .accessibilityIdentifier("screen.done")
        }
        .buttonStyle(.plain)
        .padding(.horizontal, 16)
        .padding(.top, 6)
    }

    /// What the screen said, then the one action: take it, or give it back.
    private var foot: some View {
        VStack(spacing: 10) {
            if let notice {
                Text(notice)
                    .font(.ruri(.footnote))
                    .foregroundStyle(.white)
                    .multilineTextAlignment(.center)
                    .padding(.horizontal, 16)
                    .padding(.vertical, 10)
                    .glass(Capsule(), interactive: false, fallback: Color(white: 0.16))
                    .transition(.move(edge: .bottom).combined(with: .opacity))
            }
            if live.state == "live" {
                Button {
                    live.held ? web.handBack() : web.take()
                } label: {
                    Label(live.held ? "Hand Back" : "Take Over", systemImage: live.held ? "hand.raised.slash" : "hand.raised")
                        .font(.ruri(.subheadline, .medium))
                        .foregroundStyle(.white)
                        .contentTransition(.opacity)
                        .padding(.horizontal, 20)
                        .frame(minHeight: 44)
                        .glass(Capsule(), tint: live.held ? palette.accent : nil, fallback: live.held ? palette.accent : Color(white: 0.22))
                }
                .buttonStyle(.plain)
                .transition(.opacity)
                .accessibilityIdentifier("screen.takeover")
            }
        }
        .padding(.horizontal, 24)
        .padding(.bottom, 12)
    }

    private var status: String {
        switch live.state {
        case "live": live.fps > 0 ? "Live · \(live.fps) fps" : "Live"
        case "error": "Can't show it"
        case "closed": "Closed"
        default: live.retrying ? "Reconnecting…" : "Connecting…"
        }
    }

    private func mark(_ symbol: String) -> some View {
        Image(systemName: symbol)
            .font(.system(size: 16, weight: .semibold))
            .foregroundStyle(.white)
            .frame(width: 40, height: 40)
            .glass(Circle(), fallback: Color(white: 0.22))
            // a thumb's worth of room round a small mark
            .frame(width: 44, height: 44)
            .contentShape(.rect)
    }

    private func words(_ text: String) -> some View {
        Text(text)
            .font(.ruri(.callout))
            .foregroundStyle(.white.opacity(0.7))
            .multilineTextAlignment(.center)
            .padding(32)
    }

    private func hear(_ said: ScreenSaid) {
        switch said {
        case .state(let state, let error, let retrying):
            live.state = state
            live.error = error
            live.retrying = retrying
            if state != "live" { typing = false }
        case .fps(let fps): live.fps = fps
        case .held(let held): live.held = held
        case .notice(let text): if !text.isEmpty { notice = text }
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

/// The stream as the page tells it.
struct ScreenLive: Equatable {
    var state = "connecting"
    var error: String?
    var retrying = false
    var fps = 0
    var held = false
}

/// What the page says (server/deskTouch.ts DESK_PHONE_SCRIPT).
enum ScreenSaid {
    case state(String, error: String?, retrying: Bool)
    case fps(Int)
    case held(Bool)
    case notice(String)

    init?(_ body: Any) {
        guard let m = body as? [String: Any], let kind = m["kind"] as? String else { return nil }
        switch kind {
        case "state":
            guard let state = m["state"] as? String else { return nil }
            self = .state(state, error: m["error"] as? String, retrying: (m["retrying"] as? Bool) ?? false)
        case "fps": self = .fps((m["fps"] as? Int) ?? 0)
        case "held": self = .held((m["held"] as? Bool) ?? false)
        case "notice": self = .notice((m["message"] as? String) ?? "")
        default: return nil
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

    /// Take the screen, or give it back.
    func take() { view?.evaluateJavaScript("window.ruriTake && ruriTake()") }
    func handBack() { view?.evaluateJavaScript("window.ruriHandBack && ruriHandBack()") }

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
    let said: (ScreenSaid) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(fingerprint: page.fingerprint, failed: failed, said: said) }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        // what the page says of its stream, in place of its own bar; held
        // weakly, since the page's controller keeps what it is handed
        config.userContentController.add(WeakHandler(context.coordinator), name: "ruri")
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
        view.configuration.userContentController.removeScriptMessageHandler(forName: "ruri")
        view.stopLoading()
        view.loadHTMLString("", baseURL: nil)
    }

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate, WKScriptMessageHandler {
        let fingerprint: String
        let failed: (String) -> Void
        let said: (ScreenSaid) -> Void

        init(fingerprint: String, failed: @escaping (String) -> Void, said: @escaping (ScreenSaid) -> Void) {
            self.fingerprint = fingerprint
            self.failed = failed
            self.said = said
        }

        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            if let heard = ScreenSaid(message.body) { said(heard) }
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

/// A message handler that doesn't keep what it hands on alive.
private final class WeakHandler: NSObject, WKScriptMessageHandler {
    weak var to: (any WKScriptMessageHandler)?

    init(_ to: any WKScriptMessageHandler) { self.to = to }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        to?.userContentController(controller, didReceive: message)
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
