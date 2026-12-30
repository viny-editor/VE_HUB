#!/bin/sh
# Testa o modo nativo fora do Premiere, com uma pasta de dados temporária.
cd "$(dirname "$0")/.." && mkdir -p build
T=$(mktemp -d)/ve_native_test; mkdir -p "$T/Library/Application Support/VE_HUB"; trap 'rm -rf "$T"' EXIT
clang++ -arch arm64 -std=c++17 -Wall -fobjc-arc -framework Cocoa test/native_test.mm src/overlay.mm -o build/native_test && CFFIXED_USER_HOME="$T" ./build/native_test
