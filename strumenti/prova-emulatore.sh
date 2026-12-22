#!/usr/bin/env bash
# Installa l'app nell'emulatore già acceso, completa la configurazione iniziale,
# scatta gli screenshot e verifica lo schema del database creato dall'app.
# Risultati in prove/ (cartella esclusa da git).
set -euo pipefail
cd "$(dirname "$0")/.."

apk="${APK:-$(ls app/app/build/outputs/apk/debug/*.apk | head -1)}"
aapt2="$(ls -d "${ANDROID_HOME:?}"/build-tools/*/aapt2 | sort -V | tail -1)"
pacchetto="$("$aapt2" dump packagename "$apk")"
schermo() { python3 strumenti/schermo.py "$@"; }
rm -rf prove && mkdir -p prove
exec > >(tee prove/riepilogo.txt) 2>&1

echo "apk: $(basename "$apk") ($(du -h "$apk" | cut -f1)), pacchetto: $pacchetto"
echo "android: $(adb shell getprop ro.build.version.release | tr -d '\r') (API $(adb shell getprop ro.build.version.sdk | tr -d '\r'))"

adb logcat -c || true
# Gli avvisi di blocco delle app di sistema coprirebbero la nostra. Quelli della
# nostra app non sfuggono: si cercano nel log qui sotto.
adb shell settings put global hide_error_dialogs 1

# Anche quando la prova fallisce, il log e l'ultima schermata servono a capire perché.
raccogli() {
  adb logcat -d -v time > prove/logcat-completo.txt 2>/dev/null || true
  grep -iE "$pacchetto|AndroidRuntime|FATAL" prove/logcat-completo.txt > prove/logcat-app.txt || true
  schermo scatta prove/ultima-schermata.png || true
}
trap raccogli EXIT

adb install -r -g "$apk"
attivita="$(adb shell cmd package resolve-activity --brief -c android.intent.category.LAUNCHER "$pacchetto" | tail -1 | tr -d '\r')"
adb shell am start -W -n "$attivita"

schermo aspetta '^Agree & Continue$' 60
schermo scatta prove/1-avvio.png
schermo tocca '^Agree & Continue$'
schermo tocca '^Skip$'
# Al primo avvio la schermata principale è coperta dal foglio delle novità.
schermo aspetta "^What's new$" 60
adb shell input keyevent KEYCODE_BACK
schermo aspetta '^Breakfast$' 60
schermo scatta prove/2-principale.png
echo "Testi visibili nella schermata principale:"; schermo testi | sort -u | head -40

adb shell pidof "$pacchetto" >/dev/null || { echo "ERRORE: l'app si è chiusa"; exit 1; }
adb logcat -d > prove/logcat-completo.txt
if grep -q 'FATAL EXCEPTION' prove/logcat-completo.txt; then echo "ERRORE: chiusura anomala nel log"; exit 1; fi
if grep -q "ANR in $pacchetto" prove/logcat-completo.txt; then echo "ERRORE: l'app si è bloccata"; exit 1; fi

# Il database creato dall'app in esecuzione è la prova più diretta dello schema.
# Ad app ferma si copiano anche -wal e -shm, dove possono trovarsi le ultime scritture.
adb shell am force-stop "$pacchetto"
db="$(mktemp -d)"
for f in $(adb shell run-as "$pacchetto" ls databases | tr -d '\r' | grep '^open_source_database\.db'); do
  adb exec-out run-as "$pacchetto" cat "databases/$f" > "$db/$f"
done
./strumenti/verifica-schema.sh "$db/open_source_database.db"
echo "PROVA RIUSCITA"
