import UIKit
import WebKit
import Network
import Security
import AuthenticationServices

/// Tailscale built into the app (`ios/tailscale`): a node of its own inside Wizard, with no VPN, so nothing else on the
/// iPhone goes through it and the Tailscale app isn't needed. It carries requests to the saved Wizard only, through an
/// authenticated proxy on 127.0.0.1. A Tailscale app that is on and reaches the Wizard is used instead.
enum WizardTailnet {
    struct Status: Decodable {
        var state = "off"
        var authURL = ""
        var login = ""
        var hasBox = false
        var port = 0
        var password = ""
    }

    private static let loginKey = "wizardTailnetLogin"
    /// The Tailscale app was on but didn't reach the Wizard: use the built-in node for this run.
    static var directFailed = false

    /// The account this iPhone last signed in with; nil before the first sign-in and after signing out.
    static var lastLogin: String? { UserDefaults.standard.string(forKey: loginKey) }
    static var signedIn: Bool { configured && lastLogin != nil && TSHasState() == 1 }

    /// The Tailscale app's VPN is up on this iPhone.
    static var appOn: Bool {
        #if DEBUG
        if ProcessInfo.processInfo.environment["WIZARD_TEST_NOVPN"] != nil { return false }
        #endif
        return TailscaleNet.isOn()
    }

    /// True when requests to `origin` go through the built-in node.
    static func carries(_ origin: String) -> Bool {
        WizardOrigin.needsTailscale(origin) && signedIn && (!appOn || directFailed)
    }

    /// A test's fake coordination server (Debug builds only); "" means Tailscale.
    static var testControl: String {
        #if DEBUG
        return ProcessInfo.processInfo.environment["WIZARD_TAILNET_CONTROL"] ?? ""
        #else
        return ""
        #endif
    }

    // MARK: node

    private static var folder: URL {
        FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("tailnet", isDirectory: true)
    }

    static var logFile: URL { folder.appendingPathComponent("connection.log") }

    private static let configured: Bool = {
        var dir = folder
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        var values = URLResourceValues()
        values.isExcludedFromBackup = true // the node's keys belong to this iPhone
        try? dir.setResourceValues(values)
        if let size = try? logFile.resourceValues(forKeys: [.fileSizeKey]).fileSize, size > 200_000 {
            try? FileManager.default.removeItem(at: logFile)
        }
        guard let key = stateKey() else { return false }
        return cStrings([dir.path, key, "wizard-iphone", logFile.path, testControl]) {
            TSConfigure($0[0], $0[1], $0[2], $0[3], $0[4]) == 1
        }
    }()

    private static func cStrings<T>(_ values: [String], _ body: ([UnsafeMutablePointer<CChar>]) -> T) -> T {
        let pointers = values.map { strdup($0)! }
        defer { pointers.forEach { free($0) } }
        return body(pointers)
    }

    private static func take(_ p: UnsafeMutablePointer<CChar>?) -> String {
        guard let p else { return "" }
        defer { TSFree(p) }
        return String(cString: p)
    }

    /// The key that seals the node's state file, kept in this iPhone's Keychain.
    private static func stateKey() -> String? {
        let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword,
                                    kSecAttrService as String: "ai.wizards.tailnet", kSecAttrAccount as String: "state"]
        var item: CFTypeRef?
        var read = query
        read[kSecReturnData as String] = true
        let found = SecItemCopyMatching(read as CFDictionary, &item)
        if found == errSecSuccess, let data = item as? Data { return String(decoding: data, as: UTF8.self) }
        guard found == errSecItemNotFound else { return nil } // locked: don't replace a key we can't read yet
        var bytes = [UInt8](repeating: 0, count: 32)
        guard SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) == errSecSuccess else { return nil }
        let key = bytes.map { String(format: "%02x", $0) }.joined()
        var add = query
        add[kSecValueData as String] = Data(key.utf8)
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        return SecItemAdd(add as CFDictionary, nil) == errSecSuccess ? key : nil
    }

    static func note(_ line: String) {
        let text = "\(ISO8601DateFormatter().string(from: Date())) app: \(line)\n"
        NSLog("Wizard tailnet: %@", line)
        guard let handle = try? FileHandle(forWritingTo: logFile) else { return }
        defer { try? handle.close() }
        _ = try? handle.seekToEnd()
        try? handle.write(contentsOf: Data(text.utf8))
    }

    /// Starts the node and its proxy for the Wizard at `origin` (safe to repeat). False when it can't start.
    @discardableResult
    static func start(for origin: String) -> Bool {
        guard configured, let host = URLComponents(string: origin)?.host else { return false }
        cStrings([host]) { TSSetBox($0[0]) }
        return TSStart() == 1
    }

    static var status: Status {
        guard configured else { return Status() }
        let status = (try? JSONDecoder().decode(Status.self, from: Data(take(TSStatus()).utf8))) ?? Status()
        if status.state == "Running", !status.login.isEmpty, status.login != lastLogin {
            UserDefaults.standard.set(status.login, forKey: loginKey)
        }
        return status
    }

    /// Takes this iPhone out of the owner's Tailscale and forgets the sign-in.
    static func signOut() {
        UserDefaults.standard.removeObject(forKey: loginKey)
        directFailed = false
        if configured { TSLogout() }
    }

    // MARK: routes

    private static func proxy(for origin: String) -> ProxyConfiguration? {
        guard let host = URLComponents(string: origin)?.host else { return nil }
        let s = status
        guard s.port > 0, let port = NWEndpoint.Port(rawValue: UInt16(s.port)) else { return nil }
        var proxy = ProxyConfiguration(httpCONNECTProxy: .hostPort(host: "127.0.0.1", port: port))
        proxy.applyCredential(username: "app", password: s.password)
        proxy.allowFailover = false
        proxy.matchDomains = [host] // everything else the page loads goes out as usual
        return proxy
    }

    private static func proxies(for origin: String) -> [ProxyConfiguration] {
        guard carries(origin), start(for: origin), let proxy = proxy(for: origin) else { return [] }
        return [proxy]
    }

    /// Points the web view's requests to the Wizard at the right route. Call on the main thread before loading it.
    static func routeWeb(to origin: String) {
        WKWebsiteDataStore.default().proxyConfigurations = proxies(for: origin)
    }

    static func route(_ config: URLSessionConfiguration, to origin: String) {
        config.proxyConfigurations = proxies(for: origin)
    }

    /// A local address for one media URL, for the player, which takes no proxy. nil when it plays directly.
    static func mediaURL(_ url: URL, cookies: [HTTPCookie]) -> URL? {
        guard carries(url.absoluteString) else { return nil }
        let cookie = HTTPCookie.requestHeaderFields(with: cookies)["Cookie"] ?? ""
        let local = cStrings([url.absoluteString, cookie]) { take(TSMediaURL($0[0], $0[1])) }
        return local.isEmpty ? nil : URL(string: local)
    }

    /// `WizardProbe.check` by whichever route reaches the Wizard: the Tailscale app when it's on, else the built-in node.
    static func check(_ origin: String, completion: @escaping (String?) -> Void) {
        let available = WizardOrigin.needsTailscale(origin) && signedIn
        let throughNode = {
            start(for: origin)
            WizardProbe.check(origin, configure: { config in
                if let proxy = proxy(for: origin) { config.proxyConfigurations = [proxy] }
            }, completion: { problem in
                if appOn { directFailed = problem == nil }
                completion(problem)
            })
        }
        if available && (!appOn || directFailed) { throughNode(); return }
        WizardProbe.check(origin) { problem in
            guard let problem, available, WizardProbe.noAnswer(problem) else { completion(problem); return }
            throughNode()
        }
    }

    // MARK: back from the background

    /// iOS may have closed the proxy's listener, and the node has to find its paths again. `ready` runs on the main
    /// thread once the Wizard answers, or after giving up.
    static func resume(port: Int, ready: @escaping () -> Void) {
        let alive = TSRelisten() == 1 // first: nothing may load before the listener is back
        note("back from the background (listener was \(alive ? "alive" : "closed"))")
        DispatchQueue.global(qos: .userInitiated).async {
            let started = Date()
            TSRebind()
            var ms: Int32 = -1
            for _ in 1...3 where ms < 0 { ms = TSProbe(Int32(port)) }
            if ms < 0 && status.state != "NeedsLogin" {
                note("rebuilding the node")
                TSRebuild()
                for _ in 1...10 where ms < 0 {
                    ms = TSProbe(Int32(port))
                    if ms < 0 { Thread.sleep(forTimeInterval: 1) }
                }
            }
            note("\(ms >= 0 ? "Wizard answers" : "Wizard does not answer") after \(Int(Date().timeIntervalSince(started) * 1000)) ms")
            DispatchQueue.main.async(execute: ready)
        }
    }

    static func relisten() {
        guard configured else { return }
        _ = TSRelisten()
        rebind()
    }

    static func rebind() {
        guard configured else { return }
        DispatchQueue.global(qos: .utility).async { TSRebind() }
    }
}

/// Tailscale's own sign-in page, in the system's sign-in sheet (it shares Safari's logins). The sheet closes by itself
/// once the node is connected.
final class WizardSignIn: NSObject, ASWebAuthenticationPresentationContextProviding {
    enum Result: String { case signedIn = "ok", cancelled, approve, failed }

    private static var current: WizardSignIn?
    private let window: UIWindow
    private let fresh: Bool
    private var done: ((Result) -> Void)?
    private var session: ASWebAuthenticationSession?
    private var opened = false
    private var timer: Timer?
    private var started = Date()
    private var runningSince: Date?

    private init(window: UIWindow, fresh: Bool, done: @escaping (Result) -> Void) {
        self.window = window
        self.fresh = fresh
        self.done = done
    }

    /// `fresh` (switching accounts) opens the page without Safari's logins, so it asks which account.
    static func run(window: UIWindow, fresh: Bool, done: @escaping (Result) -> Void) {
        current?.finish(.cancelled)
        let signIn = WizardSignIn(window: window, fresh: fresh, done: done)
        current = signIn
        signIn.timer = Timer.scheduledTimer(withTimeInterval: 0.5, repeats: true) { _ in signIn.tick() }
    }

    private func tick() {
        let status = WizardTailnet.status
        switch status.state {
        case "Running":
            closeSheet()
            if runningSince == nil { runningSince = Date() }
            // The Wizard's name arrives just after the connection does.
            if status.hasBox || Date().timeIntervalSince(runningSince!) > 6 { finish(.signedIn) }
        case "NeedsMachineAuth":
            finish(.approve)
        case "NeedsLogin":
            if !opened, let url = URL(string: status.authURL), url.scheme != nil { open(url) }
        default:
            break
        }
        if !opened && runningSince == nil && Date().timeIntervalSince(started) > 30 { finish(.failed) }
    }

    private func open(_ url: URL) {
        opened = true
        WizardTailnet.note("opening Tailscale sign-in")
        if !WizardTailnet.testControl.isEmpty { // tests: no sheet to tap, the fake server signs in on a plain request
            URLSession.shared.dataTask(with: url).resume()
            return
        }
        let session = ASWebAuthenticationSession(url: url, callbackURLScheme: "wizard") { [weak self] _, _ in
            // Closed by the owner. A sign-in finished a moment earlier still counts.
            DispatchQueue.main.asyncAfter(deadline: .now() + 2) {
                guard let self, self.done != nil, self.session != nil else { return }
                if WizardTailnet.status.state != "Running" { self.finish(.cancelled) }
            }
        }
        session.presentationContextProvider = self
        session.prefersEphemeralWebBrowserSession = fresh
        self.session = session
        if !session.start() { finish(.failed) }
    }

    private func closeSheet() {
        let open = session
        session = nil
        open?.cancel()
    }

    private func finish(_ result: Result) {
        guard let done else { return }
        self.done = nil
        timer?.invalidate()
        closeSheet()
        if WizardSignIn.current === self { WizardSignIn.current = nil }
        WizardTailnet.note("sign-in: \(result.rawValue)")
        done(result)
    }

    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor { window }
}
