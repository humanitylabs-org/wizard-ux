import Foundation

// Checks for WizardPushSeal.swift (sealed push previews, wizard-ux issue 3063). box-payload.json is a real pairing and
// payload made by the Notifications app (humanitylabs-org/notifications mcp/push_seal.py). On a Mac (-D WIZARD_CRYPTOKIT)
// it is also opened for real with CryptoKit through WizardPushCrypto.swift, the code the extension runs.

var failures = 0
func check(_ ok: Bool, _ what: String) {
    if ok { print("ok - \(what)") } else { print("FAIL - \(what)"); failures += 1 }
}

let fixture = try! JSONSerialization.jsonObject(with: Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1]))) as! [String: Any]
let pairAnswer = try! JSONSerialization.data(withJSONObject: fixture["pair"]!)
let payload = fixture["payload"] as! [String: Any]
let origin = "https://wizard.example.ts.net/"

// Pairing answer -> keys
let keys = WizardPushSeal.keys(fromPairAnswer: pairAnswer, origin: origin)
check(keys?.install == "-p4Gk17ILolGnvLQmwUmzg" && keys?.previewKey.count == 32 && keys?.installKey.count == 32, "the box's pairing answer gives the keys")
check(WizardPushSeal.keys(fromPairAnswer: Data(#"{"error": "not found"}"#.utf8), origin: origin) == nil, "an older Notifications app's 404 is not a pairing")
check(WizardPushSeal.keys(fromPairAnswer: Data(#"{"pair": 1, "seal": "aes-256-gcm/1", "install": "x", "install_key": "AA==", "preview_key": "AA=="}"#.utf8), origin: origin) == nil, "short keys are refused")
check(WizardPushSeal.needsPairing(nil, origin: origin), "no keys yet: pair")
check(!WizardPushSeal.needsPairing(keys, origin: origin), "keys for this Wizard: no new pairing")
check(WizardPushSeal.needsPairing(keys, origin: "https://other.ts.net/"), "another Wizard: pair again")
check(WizardPushSeal.pairURL(origin: URL(string: origin)!)?.absoluteString == "https://wizard.example.ts.net/notifications/api/phone/pair", "pair address on the box")

// The payload Apple carries has no readable preview
let wire = String(data: try! JSONSerialization.data(withJSONObject: payload), encoding: .utf8)!
check(!wire.contains("Carlos") && !wire.contains("Dinner") && !wire.contains("messenger"), "what Apple carries has no readable preview")

// What the opener is given
var seen: (Data, Data, Data, Data, Data)?
let plain = Data(#"{"title":"Carlos Mendes","body":"Dinner at 7","app":"messenger"}"#.utf8)
let shown = WizardPushSeal.preview(payload, keys: keys) { k, n, c, t, a in seen = (k, n, c, t, a); return plain }
check(shown == WizardPushSeal.Preview(title: "Carlos Mendes", body: "Dinner at 7", app: "messenger"), "an opened preview is shown")
check(seen?.0 == keys?.previewKey && seen?.1.count == 12 && seen?.3.count == 16, "opened with the preview key, the 12-byte nonce and the 16-byte tag")
check(seen.map { String(data: $0.4, encoding: .utf8) } == "wizard-push/1|-p4Gk17ILolGnvLQmwUmzg", "associated data ties it to this install")

// Anything missing or wrong leaves the generic alert
struct Refused: Error {}
check(WizardPushSeal.preview(payload, keys: nil) { _, _, _, _, _ in plain } == nil, "no keys: the generic alert stays")
check(WizardPushSeal.preview(payload, keys: keys) { _, _, _, _, _ in throw Refused() } == nil, "a blob that doesn't open: the generic alert stays")
check(WizardPushSeal.preview(["aps": payload["aps"]!], keys: keys) { _, _, _, _, _ in plain } == nil, "no sealed blob (box had no key): the generic alert stays")
let other = WizardPushKeys(install: "someone-else", installKey: keys!.installKey, previewKey: keys!.previewKey, origin: origin)
check(WizardPushSeal.preview(payload, keys: other) { _, _, _, _, _ in plain } == nil, "another install's blob: the generic alert stays")
check(WizardPushSeal.preview(payload, keys: keys) { _, _, _, _, _ in Data("{}".utf8) } == nil, "an empty preview: the generic alert stays")

#if WIZARD_CRYPTOKIT
let real = WizardPushSeal.preview(payload, keys: keys, open: WizardPushCrypto.open)
check(real == WizardPushSeal.Preview(title: "Carlos Mendes", body: "Dinner at Luigi\u{2019}s at 7", app: "messenger"), "CryptoKit opens the box's sealed preview")
var bent = payload
var wz = payload["wz"] as! [String: Any]
var c = Data(base64Encoded: wz["c"] as! String)!
c[c.startIndex] ^= 1
wz["c"] = c.base64EncodedString()
bent["wz"] = wz
check(WizardPushSeal.preview(bent, keys: keys, open: WizardPushCrypto.open) == nil, "CryptoKit refuses a changed byte: the generic alert stays")
#endif

if failures > 0 { print("\(failures) failed"); exit(1) }
print("push checks passed")
