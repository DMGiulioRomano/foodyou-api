#!/usr/bin/env bash
# Prova dell'app: test, build release e controllo dello schema.
#   strumenti/compila-release.sh           test + APK firmato con una chiave di prova usa e getta
#   strumenti/compila-release.sh --solo-apk
# Con FIRMA_FILE, FIRMA_PASSWORD e FIRMA_ALIAS già impostate usa quella chiave.
set -euo pipefail
cd "$(dirname "$0")/.."
if [ -z "${FIRMA_FILE:-}" ]; then
  tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
  FIRMA_PASSWORD="$(head -c 24 /dev/urandom | base64 | tr -dc 'a-zA-Z0-9')"
  export FIRMA_PASSWORD FIRMA_FILE="$tmp/prova.jks" FIRMA_ALIAS=prova
  keytool -genkeypair -keystore "$FIRMA_FILE" -storetype PKCS12 -storepass:env FIRMA_PASSWORD -alias "$FIRMA_ALIAS" \
    -keyalg RSA -keysize 3072 -validity 30 -dname "CN=Chiave di prova usa e getta" 2>/dev/null
  echo "Firma: chiave di prova usa e getta"
fi
attivita=(:app:assembleRelease)
[ "${1:-}" = "--solo-apk" ] || attivita=(:app:testDebugUnitTest "${attivita[@]}")
(cd app && ./gradlew "${attivita[@]}" --console=plain)
apk=app/app/build/outputs/apk/release/app-release.apk
strumenti="$(ls -d "${ANDROID_HOME:-$HOME/android-sdk}"/build-tools/* | sort -V | tail -1)"
"$strumenti/apksigner" verify --print-certs "$apk" | grep -E "Signer|DN|SHA-256" | head -3
"$strumenti/aapt2" dump badging "$apk" | grep -E "^package|^application-label:|^sdkVersion|^targetSdk"
strumenti/verifica-schema.sh
ls -l "$apk"
