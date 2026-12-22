#!/usr/bin/env bash
# Verifica che lo schema Room sia quello accettato dall'import della futura 4.0.
#   strumenti/verifica-schema.sh                  controlla schema esportato e codice generato
#   strumenti/verifica-schema.sh <file.db>        controlla anche un database vero
set -euo pipefail
cd "$(dirname "$0")/.."
atteso_hash=ca27fee35bbdfeaaa21e6d7770b95444
atteso_versione=32
errori=0
esito() { if [ "$2" = "$3" ]; then echo "OK      $1: $2"; else echo "ERRORE  $1: trovato '$2', atteso '$3'"; errori=1; fi; }

schemi="app/app/schemas/com.maksimowiczm.foodyou.app.infrastructure.room.FoodYouDatabase"
ultimo="$(ls "$schemi" | sed 's/\.json$//' | sort -n | tail -1)"
esito "ultima versione esportata" "$ultimo" "$atteso_versione"
esito "identityHash esportato" "$(sed -n 's/.*"identityHash": "\([0-9a-f]*\)".*/\1/p' "$schemi/$ultimo.json" | head -1)" "$atteso_hash"
esito "schemi modificati dalla compilazione" "$(git status --porcelain -- "$schemi" | wc -l | tr -d ' ')" 0

generato="$(find app/app/build/generated/ksp -name 'FoodYouDatabase_Impl.kt' 2>/dev/null | head -1)"
if [ -n "$generato" ]; then
  esito "RoomOpenDelegate nel codice generato" \
    "$(tr -d '\n ' < "$generato" | grep -oE 'RoomOpenDelegate\([0-9]+,"[0-9a-f]{32}"' | head -1)" \
    "RoomOpenDelegate($atteso_versione,\"$atteso_hash\""
else
  echo "ERRORE  codice generato non trovato: compilare prima l'app"; errori=1
fi

if [ $# -ge 1 ]; then
  esito "versione nel database" "$(sqlite3 "$1" 'PRAGMA user_version')" "$atteso_versione"
  esito "identityHash nel database" "$(sqlite3 "$1" 'SELECT identity_hash FROM room_master_table WHERE id = 42')" "$atteso_hash"
fi
exit $errori
