#!/bin/sh
# Testa o gráfico fora do Premiere.
cd "$(dirname "$0")/.." && mkdir -p build
clang++ -arch arm64 -std=c++17 -Wall -fobjc-arc -framework Cocoa test/overlay_test.mm -o build/overlay_test && ./build/overlay_test
