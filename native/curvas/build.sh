#!/bin/sh
# Compila VECurvas_30.bundle (arm64, assinatura local) e roda o teste fora do Premiere.
set -e
cd "$(dirname "$0")"
B=build/VECurvas_30.bundle/Contents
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
clang++ -arch arm64 -std=c++17 -O1 -Wall -Wextra -fvisibility=hidden -bundle -fobjc-arc -framework Cocoa -DVEGraphView=VE30GraphView -DVEPanel=VE30Panel -DVEMonitorView=VE30MonitorView -DVEMonitorPanel=VE30MonitorPanel -DVEButtonView=VE30ButtonView -DVEButtonPanel=VE30ButtonPanel -DVEMenuTarget=VE30MenuTarget src/vecurvas.cpp src/overlay.mm src/monitor.mm src/native.mm -o "$B/MacOS/VECurvas"
codesign --force -s - build/VECurvas_30.bundle
clang++ -arch arm64 -std=c++17 -Wall -Wl,-export_dynamic test/harness.cpp -o build/harness
./build/harness "$B/MacOS/VECurvas"
# cópia que a aba CURVAS do VE_HUB carrega (o nome muda a cada versão: o Premiere não recarrega o mesmo arquivo)
mkdir -p ../../bin && rm -rf ../../bin/VECurvas_*.bundle && cp -R build/VECurvas_30.bundle ../../bin/
