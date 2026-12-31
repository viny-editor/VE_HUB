#!/bin/sh
# Compila VECurvas_37.bundle (arm64, assinatura local) e roda o teste fora do Premiere.
set -e
cd "$(dirname "$0")"
B=build/VECurvas_37.bundle/Contents
mkdir -p "$B/MacOS"
cat > "$B/Info.plist" <<'EOF'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleExecutable</key><string>VECurvas</string>
  <key>CFBundleIdentifier</key><string>com.vinyedits.vecurvas</string>
  <key>CFBundlePackageType</key><string>BNDL</string>
  <key>CFBundleVersion</key><string>0.1</string>
</dict></plist>
EOF
clang++ -arch arm64 -std=c++17 -O1 -Wall -Wextra -fvisibility=hidden -bundle -fobjc-arc -framework Cocoa -DVEGraphView=VE37GraphView -DVEPanel=VE37Panel -DVEMonitorView=VE37MonitorView -DVEMonitorPanel=VE37MonitorPanel -DVEButtonView=VE37ButtonView -DVEButtonPanel=VE37ButtonPanel -DVEMenuTarget=VE37MenuTarget src/vecurvas.cpp src/overlay.mm src/monitor.mm src/native.mm -o "$B/MacOS/VECurvas"
codesign --force -s - build/VECurvas_37.bundle
clang++ -arch arm64 -std=c++17 -Wall -Wl,-export_dynamic test/harness.cpp -o build/harness
./build/harness "$B/MacOS/VECurvas"
# cópia que a aba CURVAS do VE_HUB carrega (o nome muda a cada versão: o Premiere não recarrega o mesmo arquivo)
mkdir -p ../../bin && rm -rf ../../bin/VECurvas_*.bundle && cp -R build/VECurvas_37.bundle ../../bin/
