#!/usr/bin/env bash
# Sostituisce la firma di prova dell'APK con quella personale. La chiave arriva da FIRMA_BASE64 e
# FIRMA_PASSWORD (segreti di GitHub) e resta su disco solo per il tempo della firma.
#   strumenti/firma-apk.sh <file.apk>
set -euo pipefail
cd "$(dirname "$0")/.."
[ -n "${FIRMA_BASE64:-}" ] && [ -n "${FIRMA_PASSWORD:-}" ] \
  || { echo "Mancano i segreti FIRMA_BASE64 e FIRMA_PASSWORD: vedi GUIDA_PARTE_B.md"; exit 1; }
apksigner="$(ls -d "${ANDROID_HOME:?}"/build-tools/*/apksigner | sort -V | tail -1)"
lavoro="$(mktemp -d)"
trap 'rm -rf "$lavoro"' EXIT
(umask 077; printf '%s' "$FIRMA_BASE64" | tr -d '[:space:]' | base64 -d > "$lavoro/firma.p12")
mkdir -p prove
"$apksigner" sign --ks "$lavoro/firma.p12" --ks-type PKCS12 --ks-key-alias foodyouapi --ks-pass env:FIRMA_PASSWORD \
  --out prove/food-you-api.apk "${1:?Indica il file APK da firmare}"
rm -f prove/food-you-api.apk.idsig
"$apksigner" verify --print-certs prove/food-you-api.apk | grep -E "certificate (DN|SHA-256)"
