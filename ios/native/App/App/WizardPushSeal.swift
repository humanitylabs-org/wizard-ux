import Foundation

/// Sealed push previews (wizard-ux issue 3063). Anything that reaches this phone through Apple's push service is built
/// on the box by the Notifications app (`outside_push_payload`, humanitylabs-org/notifications PHONE.md, wire format
/// `wizard-push/1`): Apple carries a generic alert ("New message") plus a sealed blob it can't read. The phone opens the
/// blob with the keys it got when it paired with the box, before the notification is shown (NotificationService, the
/// Notification Service Extension). Anything missing or wrong leaves the generic alert: never a guess, never plain text
/// from Apple. Foundation only, so the rules run anywhere (ios/tests/push); the AES-GCM call and the Keychain are in
/// WizardPushCrypto.swift.

/// What the box gave this phone at pairing (`POST /notifications/api/phone/pair`), kept in the Keychain.
struct WizardPushKeys: Codable, Equatable {
    let install: String
    let installKey: Data
    let previewKey: Data
    /// The Wizard that paired (`https://host/`): a phone moved to another Wizard pairs again.
    let origin: String
}

enum WizardPushSeal {
    static let wire = "wizard-push/1"
    static let pairPath = "notifications/api/phone/pair"

    struct Preview: Equatable {
        let title: String
        let body: String
        let app: String
    }

    /// AES-256-GCM open: key, 12-byte nonce, ciphertext, 16-byte tag, associated data -> the plain bytes, or throws.
    typealias Opener = (_ key: Data, _ nonce: Data, _ ciphertext: Data, _ tag: Data, _ aad: Data) throws -> Data

    /// `https://host/notifications/api/phone/pair` for the Wizard at `origin` (`https://host/`).
    static func pairURL(origin: URL) -> URL? {
        URL(string: pairPath, relativeTo: origin)?.absoluteURL
    }

    /// The pairing answer, or nil when it isn't one (an older Notifications app answers 404 with an error).
    static func keys(fromPairAnswer data: Data, origin: String) -> WizardPushKeys? {
        guard let o = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              o["pair"] as? Int == 1, o["seal"] as? String == "aes-256-gcm/1",
              let install = o["install"] as? String, !install.isEmpty,
              let ik = (o["install_key"] as? String).flatMap({ Data(base64Encoded: $0) }), ik.count == 32,
              let pk = (o["preview_key"] as? String).flatMap({ Data(base64Encoded: $0) }), pk.count == 32
        else { return nil }
        return WizardPushKeys(install: install, installKey: ik, previewKey: pk, origin: origin)
    }

    /// Pair when there are no keys yet, or the keys belong to another Wizard than the one the app opens.
    static func needsPairing(_ keys: WizardPushKeys?, origin: String) -> Bool {
        keys?.origin != origin
    }

    /// The preview to show for a push, or nil to leave the generic alert Apple delivered. Only a `wz` blob for this
    /// phone's install that opens under its key counts.
    static func preview(_ userInfo: [AnyHashable: Any], keys: WizardPushKeys?, open: Opener) -> Preview? {
        guard let keys = keys, let wz = userInfo["wz"] as? [String: Any],
              wz["v"] as? Int == 1, wz["i"] as? String == keys.install,
              let nonce = (wz["n"] as? String).flatMap({ Data(base64Encoded: $0) }), nonce.count == 12,
              let sealed = (wz["c"] as? String).flatMap({ Data(base64Encoded: $0) }), sealed.count >= 16,
              let aad = (wire + "|" + keys.install).data(using: .utf8),
              let plain = try? open(keys.previewKey, nonce, sealed.prefix(sealed.count - 16), sealed.suffix(16), aad),
              let o = try? JSONSerialization.jsonObject(with: plain) as? [String: Any]
        else { return nil }
        let title = (o["title"] as? String) ?? "", body = (o["body"] as? String) ?? "", app = (o["app"] as? String) ?? ""
        if title.isEmpty && body.isEmpty { return nil }
        return Preview(title: title, body: body, app: app)
    }
}
