#!/bin/sh
# Testa a marcação do monitor fora do Premiere.
cd "$(dirname "$0")/.." && mkdir -p build
clang++ -arch arm64 -std=c++17 -Wall -fobjc-arc -framework Cocoa test/monitor_test.mm -o build/monitor_test && ./build/monitor_test
