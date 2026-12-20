#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../../.."
mkdir -p build/mac
swiftc -swift-version 5 native/mac/Core/*.swift native/mac/tests/main.swift -o build/mac/core-tests
build/mac/core-tests
