#!/usr/bin/env bash
# Crea la chiave con cui si firma l'app (Parte B, una volta sola). Usa solo openssl, già presente sui Mac.
# Android accetta un aggiornamento solo se è firmato con la stessa chiave: va conservata.
#   strumenti/crea-chiave-firma.sh [cartella]
set -euo pipefail
cartella="${1:-$HOME/foodyou-api-firma}"
if [ -e "$cartella/firma.p12" ]; then
  echo "Esiste già una chiave in $cartella: non la tocco."
  exit 1
fi
mkdir -p "$cartella"
chmod 700 "$cartella"
umask 077
FIRMA_PASSWORD="$(openssl rand -hex 24)"
export FIRMA_PASSWORD
lavoro="$(mktemp -d)"
trap 'rm -rf "$lavoro"' EXIT
openssl req -x509 -newkey rsa:3072 -nodes -sha256 -days 10950 -subj "/CN=Food You API" \
  -keyout "$lavoro/chiave.txt" -out "$lavoro/certificato.txt" 2>/dev/null
openssl pkcs12 -export -name foodyouapi -inkey "$lavoro/chiave.txt" -in "$lavoro/certificato.txt" \
  -passout env:FIRMA_PASSWORD -out "$cartella/firma.p12"
printf '%s' "$FIRMA_PASSWORD" > "$cartella/FIRMA_PASSWORD.txt"
openssl base64 -A -in "$cartella/firma.p12" > "$cartella/FIRMA_BASE64.txt"
echo "Creati in $cartella:"
echo "  firma.p12            la chiave: fanne una copia in un posto sicuro"
echo "  FIRMA_PASSWORD.txt   da incollare su GitHub nel segreto FIRMA_PASSWORD"
echo "  FIRMA_BASE64.txt     da incollare su GitHub nel segreto FIRMA_BASE64"
echo "Impronta del certificato:"
openssl x509 -in "$lavoro/certificato.txt" -noout -fingerprint -sha256 | sed 's/.*=//; s/://g' | tr 'A-F' 'a-f'
