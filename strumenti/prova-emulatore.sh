#!/usr/bin/env bash
# Installa l'app nell'emulatore già acceso, la apre e scatta uno screenshot.
# Risultati in prove/ (cartella esclusa da git).
set -euo pipefail
cd "$(dirname "$0")/.."

apk="${APK:-$(ls app/app/build/outputs/apk/debug/*.apk | head -1)}"
aapt2="$(ls -d "${ANDROID_HOME:?}"/build-tools/*/aapt2 | sort -V | tail -1)"
pacchetto="$("$aapt2" dump packagename "$apk")"
rm -rf prove && mkdir -p prove

{
  echo "apk: $(basename "$apk") ($(du -h "$apk" | cut -f1))"
  echo "pacchetto: $pacchetto"
  echo "android: $(adb shell getprop ro.build.version.release | tr -d '\r') (API $(adb shell getprop ro.build.version.sdk | tr -d '\r'))"
} | tee prove/riepilogo.txt

adb logcat -c || true
# Gli avvisi di blocco delle app di sistema coprirebbero la nostra. Quelli della
# nostra app non sfuggono: si cercano nel log qui sotto.
adb shell settings put global hide_error_dialogs 1
# Anche quando la prova fallisce, il log dell'app e l'ultima schermata servono a capire perché.
raccogli() {
  adb logcat -d -v time > prove/logcat-completo.txt 2>/dev/null || true
  grep -iE "$pacchetto|AndroidRuntime|FATAL" prove/logcat-completo.txt > prove/logcat-app.txt || true
  adb exec-out screencap -p > prove/ultima-schermata.png 2>/dev/null || true
}
trap raccogli EXIT

adb install -r -g "$apk"
attivita="$(adb shell cmd package resolve-activity --brief -c android.intent.category.LAUNCHER "$pacchetto" | tail -1 | tr -d '\r')"
adb shell am start -W -n "$attivita" | tee -a prove/riepilogo.txt

# Aspetta che l'interfaccia abbia davvero disegnato del testo, non solo che il processo esista.
for _ in $(seq 1 30); do
  adb exec-out uiautomator dump /dev/tty 2>/dev/null > prove/schermata.xml || true
  if grep -q "package=\"$pacchetto\"" prove/schermata.xml && grep -qE 'text="[^"]+"' prove/schermata.xml; then pronta=1; break; fi
  sleep 2
done
adb exec-out screencap -p > prove/avvio.png
[ "${pronta:-0}" = 1 ] || { echo "ERRORE: l'app non ha mostrato nulla entro il tempo previsto"; exit 1; }
adb shell pidof "$pacchetto" >/dev/null || { echo "ERRORE: l'app si è chiusa"; exit 1; }
if adb logcat -d | grep -q 'FATAL EXCEPTION'; then echo "ERRORE: chiusura anomala nel log"; exit 1; fi
if adb logcat -d | grep -q "ANR in $pacchetto"; then echo "ERRORE: l'app si è bloccata"; exit 1; fi

# Il database creato dall'app in esecuzione: è la prova più diretta dello schema.
# Si copiano anche i file -wal e -shm, dove possono trovarsi le ultime scritture.
db="$(mktemp -d)"
for f in open_source_database.db open_source_database.db-wal open_source_database.db-shm; do
  adb exec-out run-as "$pacchetto" cat "databases/$f" > "$db/$f" 2>/dev/null || true
done
./strumenti/verifica-schema.sh "$db/open_source_database.db" | tee -a prove/riepilogo.txt

echo "Testi visibili:" | tee -a prove/riepilogo.txt
grep -oE 'text="[^"]+"' prove/schermata.xml | sort -u | head -40 | tee -a prove/riepilogo.txt
echo "PROVA RIUSCITA: l'app è aperta e visibile" | tee -a prove/riepilogo.txt
