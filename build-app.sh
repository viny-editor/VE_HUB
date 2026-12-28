#!/bin/bash
# Compila a janela separada (helper/vehub-app.swift) em "bin/Viny Edits Hub.app", para Apple Silicon e Intel.
set -euo pipefail
cd "$(dirname "$0")"
APP="bin/Viny Edits Hub.app"; T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
swiftc -O -target arm64-apple-macos12.0 helper/vehub-app.swift -o "$T/arm" 2>"$T/e1" & A=$!
swiftc -O -target x86_64-apple-macos13.0 helper/vehub-app.swift -o "$T/x86" 2>"$T/e2" & B=$!
wait $A || { cat "$T/e1"; exit 1; }; wait $B || { cat "$T/e2"; exit 1; }
rm -f "$APP/Contents/MacOS/vehub-app"
lipo -create "$T/arm" "$T/x86" -output "$APP/Contents/MacOS/vehub-app"
V=$(sed -n 's/.*ExtensionBundleVersion="\([^"]*\)".*/\1/p' CSXS/manifest.xml)
cat > "$APP/Contents/Info.plist" <<P
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>com.vinyedits.vehub.app</string>
<key>CFBundleName</key><string>Viny Edits Hub</string>
<key>CFBundleExecutable</key><string>vehub-app</string>
<key>CFBundleIconFile</key><string>icon</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>$V</string>
<key>CFBundleVersion</key><string>$V</string>
<key>LSMinimumSystemVersion</key><string>12.0</string>
<key>NSHighResolutionCapable</key><true/>
</dict></plist>
P
codesign -s - -f "$APP" 2>/dev/null
echo "OK: $APP $V ($(lipo -archs "$APP/Contents/MacOS/vehub-app"))"
