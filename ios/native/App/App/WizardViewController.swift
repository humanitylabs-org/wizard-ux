import UIKit
import WebKit
import AVFoundation
import Network
import Capacitor

/// The Wizard this app talks to. An iPhone can't run WizardOS, so the app is a client of a Wizard running elsewhere
/// (like the Android app): it opens that Wizard's `/wizard-os-home/` and Wizard UX picks its phone shell from the
/// iPhone user agent.
enum WizardAddress {
    static let key = "wizardOrigin"
    static let shellPath = "wizard-os-home/"

    /// Built in at compile time (`WIZARD_ORIGIN` build setting → Info.plist `WizardOrigin`). May be empty.
    static var bundled: String {
        (Bundle.main.object(forInfoDictionaryKey: "WizardOrigin") as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// The address saved in the app (Connect / Change Wizard), else the built-in one.
    static var current: URL? { normalized(UserDefaults.standard.string(forKey: key) ?? bundled) }

    static var home: URL? { current.flatMap { URL(string: shellPath, relativeTo: $0)?.absoluteURL } }

    /// Saved or built-in value → `https://host[:port]/`. Same rules as Android (WizardOrigin); older saves had a slash.
    static func normalized(_ raw: String) -> URL? {
        WizardOrigin.typed(raw).flatMap { URL(string: $0 + "/") }
    }

    /// Only an address that passed the shell check is saved (WizardProbe; Android CONNECT.md).
    static func save(origin: String) {
        UserDefaults.standard.set(origin + "/", forKey: key)
        WizardPushPairing.ensure()   // a new Wizard: pair with it for sealed push previews (issue 3063)
    }

    // A Setup QR code or `wizard://connect` link waiting on the connect screen, and whether that screen should show
    // instead of the Wizard on the next start (Change Wizard, a link while a Wizard is set).
    static var pendingPair: String?
    static var pendingError: String?
    static var showConnect = false
    /// The saved Wizard didn't open in time (UnreachableWatch): the next start shows the connect screen's Tailscale
    /// guide for it, not Change Wizard.
    static var showUnreachable = false

    /// `wizard://connect?origin=…` from the Camera app, Safari or another app. Returns true when it was ours; other
    /// `wizard://` routes (Store install links) return false so Capacitor delivers them to the Wizard's pages.
    @discardableResult
    static func receive(_ url: URL) -> Bool {
        guard WizardOrigin.isConnectLink(url) else { return false }
        if let origin = WizardOrigin.parse(url.absoluteString) { pendingPair = origin; pendingError = nil }
        else { pendingPair = nil; pendingError = "That link isn't a Wizard address." }
        showConnect = true
        return true
    }

    /// True for https pages of this Wizard (same host and port).
    static func isWizard(host: String?, port: Int?, scheme: String?) -> Bool {
        guard let wizard = current, let host, scheme?.lowercased() == "https" else { return false }
        let p = (port == nil || port == 0) ? 443 : port!
        let wp = wizard.port ?? 443
        return host.lowercased() == wizard.host?.lowercased() && p == wp
    }
}

/// Capacitor's bridge view, pointed at the Wizard instead of the bundled `www/`.
///
/// - With an address, the web view opens `https://<wizard>/wizard-os-home/`. Pages of that host are the app; links to
///   other sites open in Safari (Capacitor's navigation rules). Capacitor's plugins (push, share, camera, haptics…)
///   are available to the Wizard's pages as `window.Capacitor.Plugins.*`.
/// - Without one, or when the Wizard can't be reached (`server.errorPath`), the bundled `www/index.html` shows the
///   connect screen, which uses the `WizardShell` plugin below.
///
/// Deliberately no `wizardNative` message handler: Wizard UX treats that name as Wizard for Mac (desktop shell).
final class WizardViewController: CAPBridgeViewController {
    private var mediaGate: MediaGate?
    /// True when this start shows the bundled connect screen (no Wizard yet, Change Wizard, or a pairing link).
    private(set) var connectMode = false
    /// This start shows the connect screen because the saved Wizard didn't open (not Change Wizard).
    private(set) var unreachableMode = false
    private var unreachableTimer: Timer?
    private var loadingCover: WKWebView?
    private var observers: [NSObjectProtocol] = []
    /// Set when this web view was pointed at the built-in Tailscale.
    private var throughNode = false
    private var network: NWPathMonitor?
    private var wasInBackground = false
    /// The phone's own media player for Music and Podcasts (wizard-ux issues 1661 and 1664).
    private var audioBridge: WizardAudioBridge?

    override func instanceDescriptor() -> InstanceDescriptor {
        let descriptor = super.instanceDescriptor()
        let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0"
        // Mirrors the Android app's `WizardOS-Android/<version>` so Wizard UX can tell the native app from Safari.
        descriptor.appendedUserAgentString = "WizardOS-iOS/\(version)"
        connectMode = WizardAddress.showConnect || WizardAddress.home == nil
        unreachableMode = connectMode && WizardAddress.showUnreachable && WizardAddress.home != nil
        WizardAddress.showConnect = false
        WizardAddress.showUnreachable = false
        if !connectMode, let home = WizardAddress.home, let host = WizardAddress.current?.host {
            throughNode = WizardTailnet.carries(home.absoluteString)
            WizardTailnet.routeWeb(to: home.absoluteString)
            descriptor.serverURL = home.absoluteString
            // Every page of this Wizard (not only /wizard-os-home/) stays in the app, e.g. hosted apps and deep links.
            descriptor.allowedNavigationHostnames = [host]
        }
        return descriptor
    }

    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(WizardShellPlugin())
        guard let web = webView else { return }

        web.allowsBackForwardNavigationGestures = false // Back belongs to Wizard UX
        // Left-edge swipe = one in-app Back step, what Android's Back does.
        let edge = UIScreenEdgePanGestureRecognizer(target: self, action: #selector(edgeBack(_:)))
        edge.edges = .left
        web.addGestureRecognizer(edge)

        // Capacitor grants microphone/camera to every origin; only this Wizard's pages (and the bundled screen) get it.
        if let inner = web.uiDelegate {
            let gate = MediaGate(inner: inner)
            mediaGate = gate
            web.uiDelegate = gate
        }

        injectPluginProxies(into: web)
        if !connectMode { audioBridge = WizardAudioBridge.install(on: web) }
        if !connectMode { watchUnreachable(web) }

        observers.append(NotificationCenter.default.addObserver(
            forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main
        ) { [weak self] _ in
            self?.wasInBackground = true
        })
        observers.append(NotificationCenter.default.addObserver(
            forName: UIApplication.willEnterForegroundNotification, object: nil, queue: .main
        ) { [weak self] _ in
            // iOS also sends this on the way into a fresh launch: only a real return counts.
            guard let self, self.wasInBackground else { return }
            self.wasInBackground = false
            self.returned()
        })
        if throughNode { watchNetwork() }
        #if DEBUG
        if connectMode && ProcessInfo.processInfo.environment["WIZARD_TEST_TAP"] != nil { autoTap(web) }
        #endif
    }

    private func returned() {
        let resume = { [weak self] in
            _ = self?.webView?.evaluateJavaScript("window.dispatchEvent(new Event('wos-native-resume'))")
        }
        // The connect screen checks through the proxy too, e.g. after fetching a sign-in code from another app.
        guard !connectMode, let wizard = WizardAddress.current else { WizardTailnet.relisten(); resume(); return }
        // The Tailscale app was switched on or off while we were away: take the other route.
        if WizardTailnet.carries(wizard.absoluteString) != throughNode { WizardViewController.restart(from: self); return }
        guard throughNode else { resume(); return }
        WizardTailnet.resume(port: wizard.port ?? 443) { [weak self] in
            self?.checkPage()
            resume()
        }
    }

    /// After a resume: a page that can't reach its Wizard any more is loaded again.
    private func checkPage() {
        guard let web = webView, let home = WizardAddress.home else { return }
        let request = "const r = await fetch('/wizard/health', {cache: 'no-store', signal: AbortSignal.timeout(8000)}); return r.status"
        web.callAsyncJavaScript(request, arguments: [:], in: nil, in: .page) { [weak web] result in
            switch result {
            case .success(let status):
                WizardTailnet.note("page request answered \(status ?? "?")")
            case .failure(let error):
                WizardTailnet.note("page request failed, loading again: \(error.localizedDescription)")
                web?.load(URLRequest(url: home))
            }
        }
    }

    /// Wi-Fi ↔ cellular: the node looks for its paths again at once.
    private func watchNetwork() {
        let monitor = NWPathMonitor()
        var last = ""
        monitor.pathUpdateHandler = { path in
            let now = "\(path.status) " + path.availableInterfaces.map(\.name).joined(separator: ",")
            if !last.isEmpty && now != last { WizardTailnet.note("network changed: \(now)"); WizardTailnet.rebind() }
            last = now
        }
        monitor.start(queue: DispatchQueue(label: "ai.wizards.network"))
        network = monitor
    }

    #if DEBUG
    /// Simulator tests: press "Sign in" when it shows (nothing outside the app can tap it there).
    private func autoTap(_ web: WKWebView) {
        Timer.scheduledTimer(withTimeInterval: 4, repeats: false) { [weak web] _ in
            web?.evaluateJavaScript("(() => { const b = document.getElementById('tnMain'); if (b && b.offsetParent && /Sign in/.test(b.textContent)) b.click(); })()")
        }
    }
    #endif

    /// Capacitor's injected bridge only has the low-level `Capacitor.nativePromise`; `Capacitor.registerPlugin` and the
    /// `Capacitor.Plugins.*` proxies come from @capacitor/core, which a Capacitor app normally bundles into its own JS.
    /// The Wizard's pages are remote and don't, so inject core (`www/capacitor-core.js`, copied from node_modules by the
    /// `capacitor:copy:before` hook) into every main-frame page after the bridge, and register a proxy for each native
    /// plugin. The Wizard's pages can then call e.g. `Capacitor.Plugins.Share.share({...})`.
    private func injectPluginProxies(into web: WKWebView) {
        guard let path = Bundle.main.path(forResource: "capacitor-core", ofType: "js", inDirectory: "public"),
              let core = try? String(contentsOfFile: path, encoding: .utf8) else {
            CAPLog.print("⚡️  Wizard: public/capacitor-core.js missing; Capacitor.Plugins will be empty (run npx cap sync ios)")
            return
        }
        let register = """
        ;(function () {
          var C = window.Capacitor;
          if (!C || typeof C.registerPlugin !== 'function') return;
          (C.PluginHeaders || []).forEach(function (h) { if (!C.Plugins[h.name]) C.registerPlugin(h.name); });
        })();
        """
        web.configuration.userContentController.addUserScript(
            WKUserScript(source: core + register, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    }

    /// A Wizard that doesn't answer often doesn't fail either: with Tailscale off, or with the Wizard's computer off, the
    /// connection just hangs (Capacitor's errorPath only follows a failed load). So from launch the connect screen's
    /// full-screen loader covers the web view (`showLoadingCover`), until a Wizard page has started (the cover fades
    /// out) or the mark passes (the app restarts into the connect screen's Tailscale guide, which keeps checking and
    /// opens the Wizard by itself). The mark is short when this is a Tailscale address and Tailscale is off on this
    /// phone (it can't work), else long enough for a slow network. Android: ReachPolicy.CONNECTING_MS / GIVE_UP_MS.
    private func watchUnreachable(_ web: WKWebView) {
        guard let wizard = WizardAddress.current?.absoluteString else { return }
        showLoadingCover(over: web, host: WizardOrigin.host(wizard))
        let hopeless = WizardOrigin.needsTailscale(wizard) && !WizardTailnet.appOn && !WizardTailnet.signedIn
        let mark = Date().addingTimeInterval(hopeless ? 1.5 : 10)
        unreachableTimer = Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { [weak self, weak web] timer in
            guard let self, let web else { timer.invalidate(); return }
            // Before a Wizard page commits, the web view still shows its empty start document (about:blank).
            web.evaluateJavaScript("location.protocol") { result, _ in
                guard timer.isValid else { return }
                let scheme = (result as? String) ?? ""
                if scheme == "https:" || scheme == "capacitor:" { // the Wizard (or Capacitor's error page) is showing
                    timer.invalidate(); self.hideLoadingCover(); return
                }
                // An expired sign-in can't open anything: ask for a new one at once.
                let expired = self.throughNode && WizardTailnet.status.state == "NeedsLogin"
                guard Date() >= mark || expired, self.view.window != nil else { return }
                timer.invalidate()
                // The Tailscale app is on but doesn't reach the Wizard: try the built-in one before giving up.
                if !self.throughNode && WizardTailnet.signedIn && WizardOrigin.needsTailscale(wizard) && !WizardTailnet.directFailed {
                    WizardTailnet.directFailed = true
                    web.stopLoading()
                    WizardViewController.restart(from: self)
                    return
                }
                CAPLog.print("⚡️  Wizard: \(wizard) didn't open; showing the connect screen")
                web.stopLoading()
                WizardAddress.showConnect = true
                WizardAddress.showUnreachable = true
                WizardViewController.restart(from: self)
            }
        }
    }

    /// The bundled connect page in loader-only mode (`www/index.html#loading=<host>`): the same full-screen loader the
    /// connect screen shows while connecting. Its own small web view, laid over Capacitor's, which loads underneath.
    private func showLoadingCover(over web: WKWebView, host: String) {
        guard let page = Bundle.main.url(forResource: "index", withExtension: "html", subdirectory: "public"),
              var parts = URLComponents(url: page, resolvingAgainstBaseURL: false) else { return }
        parts.fragment = "loading=" + (host.addingPercentEncoding(withAllowedCharacters: .alphanumerics.union(CharacterSet(charactersIn: ".-:"))) ?? "")
        guard let url = parts.url else { return }
        let cover = WKWebView(frame: web.bounds, configuration: WKWebViewConfiguration())
        cover.isOpaque = false
        cover.backgroundColor = UIColor(red: 5 / 255, green: 3 / 255, blue: 12 / 255, alpha: 1)
        cover.scrollView.backgroundColor = cover.backgroundColor
        cover.scrollView.isScrollEnabled = false
        cover.translatesAutoresizingMaskIntoConstraints = false
        web.addSubview(cover)
        NSLayoutConstraint.activate([
            cover.topAnchor.constraint(equalTo: web.topAnchor), cover.bottomAnchor.constraint(equalTo: web.bottomAnchor),
            cover.leadingAnchor.constraint(equalTo: web.leadingAnchor), cover.trailingAnchor.constraint(equalTo: web.trailingAnchor),
        ])
        cover.loadFileURL(url, allowingReadAccessTo: page.deletingLastPathComponent())
        loadingCover = cover
    }

    private func hideLoadingCover() {
        guard let cover = loadingCover else { return }
        loadingCover = nil
        UIView.animate(withDuration: 0.2, animations: { cover.alpha = 0 }, completion: { _ in cover.removeFromSuperview() })
    }

    deinit {
        unreachableTimer?.invalidate()
        observers.forEach(NotificationCenter.default.removeObserver)
        network?.cancel()
    }

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    @objc private func edgeBack(_ gesture: UIScreenEdgePanGestureRecognizer) {
        guard gesture.state == .ended, let web = webView else { return }
        // Same contract as the Android app: the shell steps back; off the shell, step back in the web view.
        web.evaluateJavaScript("(window.__wosNativeBack ? String(window.__wosNativeBack()) : 'nojs')") { result, _ in
            let r = (result as? String) ?? ""
            if !r.isEmpty && r != "nojs" && r != "null" && r != "undefined" { return }
            if web.canGoBack { web.goBack() }
        }
    }

    /// Start over with the current address (after Connect / Try Again on the bundled screen).
    static func restart(from controller: UIViewController?) {
        restart(in: controller?.view.window)
    }

    static func restart(in window: UIWindow?) {
        window?.rootViewController = WizardViewController()
    }
}

/// Wraps Capacitor's WKUIDelegate: forwards everything, except that microphone/camera capture is granted only to this
/// Wizard's https pages and the app's own bundled pages. iOS still asks the user once (Info.plist usage strings).
final class MediaGate: NSObject, WKUIDelegate {
    private weak var inner: WKUIDelegate?

    init(inner: WKUIDelegate) { self.inner = inner }

    override func responds(to aSelector: Selector!) -> Bool {
        super.responds(to: aSelector) || (inner?.responds(to: aSelector) ?? false)
    }

    override func forwardingTarget(for aSelector: Selector!) -> Any? {
        if let inner, inner.responds(to: aSelector) { return inner }
        return super.forwardingTarget(for: aSelector)
    }

    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin,
                 initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
                 decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        let bundled = origin.protocol == "capacitor" && origin.host == "localhost"
        let wizard = WizardAddress.isWizard(host: origin.host, port: origin.port, scheme: origin.protocol)
        decisionHandler(bundled || wizard ? .grant : .deny)
    }
}

/// `WizardShell` for the bundled connect screen (`www/index.html`): read, scan, check, change and retry the Wizard address.
/// `changeWizard` is also open to the Wizard's own pages (e.g. a Settings button), through `Capacitor.Plugins.WizardShell`.
@objc(WizardShellPlugin)
public class WizardShellPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "WizardShellPlugin"
    public let jsName = "WizardShell"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "info", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "scan", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "parse", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "connect", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "retry", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "changeWizard", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cancelChange", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openSettings", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "tailscale", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "check", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openTailscale", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "tailnet", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "tailnetSignIn", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "tailnetSignOut", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "shareLog", returnType: CAPPluginReturnPromise),
    ]

    private var connectMode: Bool { (bridge?.viewController as? WizardViewController)?.connectMode ?? false }
    private var unreachableMode: Bool { (bridge?.viewController as? WizardViewController)?.unreachableMode ?? false }

    @objc func info(_ call: CAPPluginCall) {
        let pending = WizardAddress.pendingPair
        call.resolve([
            "address": WizardAddress.current.map { WizardOrigin.host($0.absoluteString) } ?? "",
            "home": WizardAddress.home?.absoluteString ?? "",
            // The bundled screen opened on purpose (Change Wizard or a pairing link), not because the Wizard failed.
            "changing": connectMode && WizardAddress.current != nil && !unreachableMode,
            "pending": pending ?? "",
            "pendingHost": pending.map(WizardOrigin.host) ?? "",
            "pendingError": WizardAddress.pendingError ?? "",
            "camera": AVCaptureDevice.authorizationStatus(for: .video) == .denied ? "denied" : "ok",
            "version": Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "",
            "build": Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "",
        ])
        WizardAddress.pendingError = nil
    }

    /// Opens the camera and resolves `{ text }` with the first QR code it sees. Rejects with code `cancelled`,
    /// `denied` (camera access off for Wizard) or `unavailable` (no camera, e.g. the Simulator).
    @objc func scan(_ call: CAPPluginCall) {
        let present = { [weak self] in
            DispatchQueue.main.async {
                guard let host = self?.bridge?.viewController else { call.reject("No screen to scan from.", "unavailable"); return }
                let scanner = QRScannerViewController()
                scanner.modalPresentationStyle = .fullScreen
                scanner.onFinish = { outcome in
                    switch outcome {
                    case .text(let text): call.resolve(["text": text])
                    case .cancelled: call.reject("Scanning cancelled.", "cancelled")
                    case .unavailable: call.reject("This iPhone's camera isn't available. Paste the address instead.", "unavailable")
                    }
                }
                host.present(scanner, animated: true)
            }
        }
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized: present()
        case .notDetermined:
            AVCaptureDevice.requestAccess(for: .video) { granted in
                if granted { present() } else { call.reject("Camera access is off for Wizard.", "denied") }
            }
        default: call.reject("Camera access is off for Wizard.", "denied")
        }
    }

    /// `{ text, typed }` → `{ origin, host }`. Scanned and linked text is strict (`WizardOrigin.parse`); typed text may
    /// be a bare host.
    @objc func parse(_ call: CAPPluginCall) {
        let text = call.getString("text") ?? ""
        let origin = call.getBool("typed") == true ? WizardOrigin.typed(text) : WizardOrigin.parse(text)
        guard let origin else {
            call.reject(call.getBool("typed") == true ? "That isn't an https Wizard address." : "This QR code isn't a Wizard address.", "invalid")
            return
        }
        call.resolve(["origin": origin, "host": WizardOrigin.host(origin)])
    }

    /// `{ address }` (typed or scanned): check that it opens a Wizard, then save it and open it. Rejects with a message
    /// for the owner; the saved Wizard is untouched on any failure.
    @objc func connect(_ call: CAPPluginCall) {
        guard let raw = call.getString("address"), let origin = WizardOrigin.typed(raw) else {
            call.reject("That isn't an https Wizard address.", "invalid")
            return
        }
        WizardTailnet.check(origin) { [weak self] problem in
            if let problem { call.reject(problem, WizardProbe.noAnswer(problem) ? "offline" : "unreachable"); return }
            WizardAddress.save(origin: origin)
            WizardAddress.pendingPair = nil
            call.resolve(["origin": origin])
            WizardViewController.restart(from: self?.bridge?.viewController)
        }
    }

    @objc func retry(_ call: CAPPluginCall) {
        call.resolve()
        DispatchQueue.main.async { [weak self] in WizardViewController.restart(from: self?.bridge?.viewController) }
    }

    /// Show the connect screen to pick another Wizard. The current one stays saved until a new one passes the check.
    @objc func changeWizard(_ call: CAPPluginCall) {
        call.resolve()
        DispatchQueue.main.async { [weak self] in
            WizardAddress.showConnect = true
            WizardViewController.restart(from: self?.bridge?.viewController)
        }
    }

    /// Leave Change Wizard (or a pairing link) and go back to the current Wizard.
    @objc func cancelChange(_ call: CAPPluginCall) {
        WizardAddress.pendingPair = nil
        call.resolve()
        DispatchQueue.main.async { [weak self] in WizardViewController.restart(from: self?.bridge?.viewController) }
    }

    /// `{ on }`: whether Tailscale's VPN is running on this iPhone (TailscaleNet). The guide's first line only.
    @objc func tailscale(_ call: CAPPluginCall) {
        call.resolve(["on": TailscaleNet.isOn()])
    }

    /// `{ address }` → `{ ok, problem }`: the same check as `connect`, without saving or opening anything. The guide asks
    /// this every few seconds and on return to the app, then connects once the Wizard answers.
    @objc func check(_ call: CAPPluginCall) {
        guard let raw = call.getString("address"), let origin = WizardOrigin.typed(raw) else {
            call.reject("That isn't an https Wizard address.", "invalid")
            return
        }
        WizardTailnet.check(origin) { problem in
            call.resolve(["ok": problem == nil, "offline": problem.map(WizardProbe.noAnswer) ?? false,
                          "missing": problem.map(WizardProbe.notFound) ?? false, "problem": problem ?? ""])
        }
    }

    /// Tailscale's App Store page: Get, or Open when it is already installed (iOS has no supported way to open
    /// another app directly).
    @objc func openTailscale(_ call: CAPPluginCall) {
        call.resolve()
        DispatchQueue.main.async {
            if let url = URL(string: "https://apps.apple.com/app/tailscale/id1470499037") { UIApplication.shared.open(url) }
        }
    }

    /// `{ address }` → the built-in Tailscale's state for that Wizard. Starts the node when this iPhone is signed in, and
    /// waits a few seconds for it to settle.
    @objc func tailnet(_ call: CAPPluginCall) {
        let origin = call.getString("address").flatMap(WizardOrigin.typed)
        DispatchQueue.global(qos: .userInitiated).async {
            let signedIn = WizardTailnet.signedIn
            var status = WizardTailnet.status
            if signedIn, let origin, WizardTailnet.start(for: origin) {
                let until = Date().addingTimeInterval(8)
                repeat {
                    Thread.sleep(forTimeInterval: 0.3)
                    status = WizardTailnet.status
                } while Date() < until && (["off", "starting", "NoState", "Starting"].contains(status.state)
                    || (status.state == "Running" && !status.hasBox && Date() < until.addingTimeInterval(-4)))
            }
            call.resolve(["appOn": WizardTailnet.appOn, "signedIn": signedIn, "state": status.state,
                          "login": status.login, "lastLogin": WizardTailnet.lastLogin ?? "", "hasBox": status.hasBox])
        }
    }

    /// `{ address, fresh }` → `{ result: ok | cancelled | approve | failed }`.
    @objc func tailnetSignIn(_ call: CAPPluginCall) {
        guard let origin = call.getString("address").flatMap(WizardOrigin.typed) else {
            call.reject("That isn't an https Wizard address.", "invalid")
            return
        }
        let fresh = call.getBool("fresh") == true
        DispatchQueue.main.async { [weak self] in
            guard let window = self?.bridge?.viewController?.view.window, WizardTailnet.start(for: origin) else {
                call.reject("Couldn't start sign-in. Try again.", "unavailable")
                return
            }
            WizardSignIn.run(window: window, fresh: fresh) { result in
                if result == .failed { call.reject("Couldn't reach Tailscale. Check your connection and try again.", "failed") }
                else { call.resolve(["result": result.rawValue]) }
            }
        }
    }

    @objc func tailnetSignOut(_ call: CAPPluginCall) {
        DispatchQueue.global(qos: .userInitiated).async {
            WizardTailnet.signOut()
            call.resolve()
        }
    }

    @objc func shareLog(_ call: CAPPluginCall) {
        call.resolve()
        DispatchQueue.main.async { [weak self] in
            guard let host = self?.bridge?.viewController else { return }
            let sheet = UIActivityViewController(activityItems: [WizardTailnet.logFile], applicationActivities: nil)
            sheet.popoverPresentationController?.sourceView = host.view
            host.present(sheet, animated: true)
        }
    }

    @objc func openSettings(_ call: CAPPluginCall) {
        call.resolve()
        DispatchQueue.main.async {
            if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
        }
    }
}
