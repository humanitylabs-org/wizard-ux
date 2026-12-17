import Foundation
import CryptoKit
import Security

/// The Apple half of sealed push previews (wizard-ux issue 3063; the rules are in WizardPushSeal.swift): AES-256-GCM
/// through CryptoKit, and the pairing keys in the Keychain, in an access group the app and its Notification Service
/// Extension share (`WizardKeychainGroup` in both Info.plists = `$(AppIdentifierPrefix)ai.wizards.os.push`). Kept
/// readable after the first unlock, so a push that arrives while the phone is locked still opens.
enum WizardPushCrypto {
    static func open(key: Data, nonce: Data, ciphertext: Data, tag: Data, aad: Data) throws -> Data {
        let box = try AES.GCM.SealedBox(nonce: AES.GCM.Nonce(data: nonce), ciphertext: ciphertext, tag: tag)
        return try AES.GCM.open(box, using: SymmetricKey(data: key), authenticating: aad)
    }
}

enum WizardPushKeychain {
    private static let service = "ai.wizards.os.push"
    private static let account = "pairing"

    private static func query() -> [String: Any] {
        var q: [String: Any] = [kSecClass as String: kSecClassGenericPassword,
                                kSecAttrService as String: service,
                                kSecAttrAccount as String: account]
        if let group = Bundle.main.object(forInfoDictionaryKey: "WizardKeychainGroup") as? String, !group.isEmpty {
            q[kSecAttrAccessGroup as String] = group
        }
        return q
    }

    static func load() -> WizardPushKeys? {
        var q = query()
        q[kSecReturnData as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let data = out as? Data else { return nil }
        return try? JSONDecoder().decode(WizardPushKeys.self, from: data)
    }

    @discardableResult
    static func save(_ keys: WizardPushKeys) -> Bool {
        guard let data = try? JSONEncoder().encode(keys) else { return false }
        SecItemDelete(query() as CFDictionary)
        var q = query()
        q[kSecValueData as String] = data
        q[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        return SecItemAdd(q as CFDictionary, nil) == errSecSuccess
    }
}
