#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
app=SpeakMoreHelper.app
contents="build/$app/Contents"
mkdir -p build/mac "$contents/MacOS"
cp native/mac/Info.plist "$contents/Info.plist"
sdk=$(xcrun --sdk macosx --show-sdk-path)
for arch in arm64 x86_64; do
  xcrun --sdk macosx swiftc -swift-version 5 -O -sdk "$sdk" -target "$arch-apple-macosx14.0" \
    native/mac/Core/*.swift native/mac/*.swift -o "build/mac/key-helper-$arch"
done
xcrun lipo -create build/mac/key-helper-{arm64,x86_64} -output "$contents/MacOS/key-helper"
ln -sfn "$app/Contents/MacOS/key-helper" build/key-helper
xcrun lipo build/key-helper -verify_arch arm64 x86_64
