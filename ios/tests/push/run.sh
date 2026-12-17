#!/bin/bash
# Compile ios/native/App/App/WizardPushSeal.swift (Foundation only) with the checks and run them against a payload the
# box made (box-payload.json). On a Mac it also builds WizardPushCrypto.swift (CryptoKit, Keychain) and opens that
# payload for real. Elsewhere (the swift Docker image, GitHub's ubuntu runners) the Apple-only files are syntax-checked.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
app="$here/../../native/App/App"
ext="$here/../../native/App/NotificationService"
out="$(mktemp -d "${TMPDIR:-/tmp}/wizard-push.XXXX")"; trap 'rm -rf "$out"' EXIT
if command -v xcrun >/dev/null 2>&1; then
  xcrun swiftc -swift-version 5 -module-cache-path "$out/mc" -D WIZARD_CRYPTOKIT \
    "$app/WizardPushSeal.swift" "$app/WizardPushCrypto.swift" "$here/main.swift" -o "$out/checks"
else
  swiftc -swift-version 5 -module-cache-path "$out/mc" "$app/WizardPushSeal.swift" "$here/main.swift" -o "$out/checks"
  swiftc -parse "$app/WizardPushCrypto.swift" "$app/WizardPushPairing.swift" "$ext/NotificationService.swift"
  echo "crypto, pairing and extension syntax ok"
fi
"$out/checks" "$here/box-payload.json"
