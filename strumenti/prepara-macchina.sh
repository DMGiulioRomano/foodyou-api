#!/usr/bin/env bash
# Ricrea gli strumenti di sviluppo in una macchina Linux nuova (Ubuntu/Debian).
# Si può rilanciare: salta ciò che è già installato.
#   bash strumenti/prepara-macchina.sh
set -euo pipefail

radice="$(cd "$(dirname "$0")/.." && pwd)"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/android-sdk}"

# Versioni fissate. Il checksum è quello pubblicato da Google in repository2-3.xml.
cmdline_zip="commandlinetools-linux-13114758_latest.zip"
cmdline_sha1="5fdcc763663eefb86a5b8879697aa6088b041e70"
pacchetti_sdk=("platform-tools" "platforms;android-36" "build-tools;35.0.0" "build-tools;36.0.0")

passo() { printf '\n== %s\n' "$*"; }

passo "Pacchetti di sistema"
mancanti=()
command -v unzip   >/dev/null || mancanti+=(unzip)
command -v sqlite3 >/dev/null || mancanti+=(sqlite3)
command -v curl    >/dev/null || mancanti+=(curl)
command -v javac   >/dev/null || mancanti+=(openjdk-21-jdk-headless)
if ((${#mancanti[@]})); then
  sudo=""; [ "$(id -u)" -eq 0 ] || sudo="sudo"
  $sudo apt-get update -qq
  DEBIAN_FRONTEND=noninteractive $sudo apt-get install -y -qq "${mancanti[@]}"
fi
javac -version 2>&1 | tail -1 | grep -q '^javac 21' || { echo "Serve il JDK 21"; exit 1; }

passo "Android SDK in $ANDROID_HOME"
sdkmanager="$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager"
if [ ! -x "$sdkmanager" ]; then
  tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
  curl -fsSL --retry 3 -o "$tmp/$cmdline_zip" "https://dl.google.com/android/repository/$cmdline_zip"
  echo "$cmdline_sha1  $tmp/$cmdline_zip" | sha1sum -c -
  unzip -q "$tmp/$cmdline_zip" -d "$tmp/estratto"
  mkdir -p "$ANDROID_HOME/cmdline-tools"
  mv "$tmp/estratto/cmdline-tools" "$ANDROID_HOME/cmdline-tools/latest"
fi
# "yes" termina con SIGPIPE quando sdkmanager ha finito: non è un errore.
(set +o pipefail; yes 2>/dev/null | "$sdkmanager" --licenses >/dev/null)
"$sdkmanager" --install "${pacchetti_sdk[@]}" >/dev/null
printf 'sdk.dir=%s\n' "$ANDROID_HOME" > "$radice/app/local.properties"

passo "Node.js"
node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 22 ? 0 : 1)' \
  || { echo "Serve Node.js 22 o più recente (https://nodejs.org)"; exit 1; }
if [ -f "$radice/server/package-lock.json" ]; then
  (cd "$radice/server" && npm ci --no-audit --no-fund)
fi

passo "Controllo dei segreti prima di ogni push"
if [ -d "$radice/strumenti/git-hooks" ]; then
  git -C "$radice" config core.hooksPath strumenti/git-hooks
fi

passo "Pronto"
echo "Compila l'app con:  cd app && ./gradlew :app:assembleDebug"
