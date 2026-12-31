import Foundation

/// Pairs this phone with its Wizard for sealed push previews (wizard-ux issue 3063): once per Wizard, at start, the
/// app asks the box's Notifications app for keys (`POST /notifications/api/phone/pair`, accepted only from the owner's
/// own device through Tailscale) and keeps them in the Keychain for NotificationService. A Wizard without that
/// Notifications version, or one out of reach, just means another try at the next start; nothing else waits on it.
enum WizardPushPairing {
    private static var running = false

    static func ensure() {
        guard !running, let origin = WizardAddress.current,
              WizardPushSeal.needsPairing(WizardPushKeychain.load(), origin: origin.absoluteString),
              let url = WizardPushSeal.pairURL(origin: origin) else { return }
        running = true
        var req = URLRequest(url: url, timeoutInterval: 20)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = Data(#"{"name": "iPhone"}"#.utf8)
        let config = URLSessionConfiguration.default
        WizardTailnet.route(config, to: url.absoluteString)
        URLSession(configuration: config).dataTask(with: req) { data, response, _ in
            defer {
                DispatchQueue.main.async {
                    running = false
                    // Another Wizard was saved while this one was asked: pair with that one now, not at the next start.
                    if WizardAddress.current != origin { ensure() }
                }
            }
            guard (response as? HTTPURLResponse)?.statusCode == 200, let data = data,
                  let keys = WizardPushSeal.keys(fromPairAnswer: data, origin: origin.absoluteString) else { return }
            WizardPushKeychain.save(keys)
        }.resume()
    }
}
