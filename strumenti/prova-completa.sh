#!/usr/bin/env bash
# Prova completa nell'emulatore già acceso: installa l'APK release, ci mette i dati inventati e
# fa parlare Claude (client MCP), server locale e app. Risultati in prove/ (esclusa da git).
#   strumenti/prova-completa.sh [file.apk]
set -euo pipefail
cd "$(dirname "$0")/.."

apk="${1:-app/app/build/outputs/apk/release/app-release.apk}"
aapt2="$(ls -d "${ANDROID_HOME:?}"/build-tools/*/aapt2 | sort -V | tail -1)"
PACCHETTO="$("$aapt2" dump packagename "$apk")"; export PACCHETTO
schermo() { python3 strumenti/schermo.py "$@"; }
rm -rf prove && mkdir -p prove
{
  echo "apk: $(basename "$apk") ($(du -h "$apk" | cut -f1)), pacchetto: $PACCHETTO"
  echo "android: $(adb shell getprop ro.build.version.release | tr -d '\r') (API $(adb shell getprop ro.build.version.sdk | tr -d '\r'))"
} | tee prove/riepilogo.txt

# Anche quando la prova fallisce, il log e l'ultima schermata servono a capire perché.
raccogli() {
  adb logcat -d -v time > prove/logcat-completo.txt 2>/dev/null || true
  grep -iE "$PACCHETTO|AndroidRuntime|FATAL|WM-|Claude" prove/logcat-completo.txt > prove/logcat-app.txt || true
  schermo scatta prove/ultima-schermata.png || true
}
trap raccogli EXIT

# "Avviato" non vuol dire pronto: i servizi di sistema possono ancora ripartire, e adb root stacca il collegamento.
pronto() { [ "$(adb shell 'getprop sys.boot_completed; id -u; settings put global hide_error_dialogs 1 && pm path android >/dev/null && echo si' 2>/dev/null | tr -d '\r' | tr '\n' ' ')" = "1 0 si " ]; }
sleep 5; adb root >/dev/null || true; adb wait-for-device
volte=0
for _ in $(seq 60); do
  if pronto; then volte=$((volte + 1)); else volte=0; adb root >/dev/null 2>&1 || true; fi
  [ "$volte" -ge 3 ] && break
  sleep 2
done
[ "$volte" -ge 3 ] || { echo "ERRORE: l'emulatore non è pronto" | tee -a prove/riepilogo.txt; exit 1; }
adb logcat -G 16M || true
adb logcat -c || true
# Gli avvisi di blocco delle app di sistema coprirebbero la nostra. Quelli della nostra app non
# sfuggono: si cercano nel log alla fine.
adb shell settings put global hide_error_dialogs 1

# Primo avvio: configurazione iniziale e creazione del database.
adb install -r -g "$apk"
attivita="$(adb shell cmd package resolve-activity --brief -c android.intent.category.LAUNCHER "$PACCHETTO" | tail -1 | tr -d '\r')"
adb shell am start -W -n "$attivita" >/dev/null
schermo tocca '^Agree & Continue$' 90
schermo tocca '^Skip$'
schermo aspetta "^What's new$" 60
adb shell input keyevent KEYCODE_BACK
schermo aspetta '^Breakfast$' 60
adb shell am force-stop "$PACCHETTO"

# Schema del database creato dall'app, poi dati inventati al suo posto.
db="$(mktemp -d)"
cartella="/data/data/$PACCHETTO/databases"
for f in $(adb shell ls "$cartella" | tr -d '\r' | grep '^open_source_database\.db'); do
  adb exec-out cat "$cartella/$f" > "$db/$f"
done
strumenti/verifica-schema.sh "$db/open_source_database.db" | tee -a prove/riepilogo.txt
strumenti/genera-dati-finti.py "$db/finti.db" | tee -a prove/riepilogo.txt
proprietario="$(adb shell stat -c %u:%g "$cartella" | tr -d '\r')"
adb push "$db/finti.db" /data/local/tmp/finti.db >/dev/null
adb shell "rm -f $cartella/open_source_database.db*; cp /data/local/tmp/finti.db $cartella/open_source_database.db; chown $proprietario $cartella/open_source_database.db; chmod 660 $cartella/open_source_database.db; restorecon -R $cartella; rm /data/local/tmp/finti.db"

esito=0
timeout --signal=INT --kill-after=30 35m node server/e2e/prova.ts || esito=$?

# Dopo tutte le scritture lo schema deve essere ancora quello accettato dalla 4.0.
adb shell am force-stop "$PACCHETTO"
rm -f "$db"/open_source_database.db*
for f in $(adb shell ls "$cartella" | tr -d '\r' | grep '^open_source_database\.db'); do
  case "$f" in *.bak) continue ;; esac
  adb exec-out cat "$cartella/$f" > "$db/$f"
done
strumenti/verifica-schema.sh "$db/open_source_database.db" | tee -a prove/riepilogo.txt
echo "integrità del database: $(sqlite3 "$db/open_source_database.db" 'PRAGMA integrity_check')" | tee -a prove/riepilogo.txt
exit "$esito"
