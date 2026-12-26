#!/bin/sh
# Runs the plugin in the real Copilot CLI. No GitHub account, no real model, no payment.
# VET402_E2E_COPILOT=<path> uses an installed copy instead of downloading one.
set -e
cd "$(dirname "$0")/.."
npm test
python3 tests/e2e_run.py
