#!/bin/sh
# Compila e testa o rastreador; a cópia usada pela aba TRACK vai para VE_HUB/bin.
set -e
cd "$(dirname "$0")"
mkdir -p build
clang++ -arch arm64 -std=c++17 -O3 -Wall -Wextra -DVE_TRACK_TEST_MAIN test.cpp -o build/test
./build/test
clang++ -arch arm64 -std=c++17 -O3 -Wall -Wextra track.cpp -o build/ve-track
codesign --force -s - build/ve-track
cp build/ve-track ../../bin/ve-track
node math_test.js
