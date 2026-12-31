#!/bin/sh
# Builds the Tailscale library the app links (iPhone and Apple-silicon Simulator) into build/. Needs Go and Xcode.
# Run it before building the app: sh ios/tailscale/build.sh
set -eu
cd "$(dirname "$0")"
GO=${GO:-go}
rm -rf build && mkdir -p build/include
for sdk in iphoneos iphonesimulator; do
  path=$(xcrun --sdk "$sdk" --show-sdk-path)
  target=arm64-apple-ios17.0
  [ "$sdk" = iphonesimulator ] && target=arm64-apple-ios17.0-simulator
  GOOS=ios GOARCH=arm64 CGO_ENABLED=1 CC="$(xcrun --sdk "$sdk" -f clang) -isysroot $path -target $target" \
    "$GO" build -trimpath -ldflags="-s -w" -buildmode=c-archive -o "build/$sdk/libwizardtailnet.a" ./bridge
done
cp build/iphoneos/libwizardtailnet.h build/include/wizardtailnet.h
echo "built build/iphoneos and build/iphonesimulator"
