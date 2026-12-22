#!/usr/bin/env bash
# Pubblica il server sul proprio account Cloudflare (Parte B). Si può ripetere: aggiorna ciò che c'è già.
#   strumenti/pubblica-server.sh                 prima pubblicazione o aggiornamento
#   strumenti/pubblica-server.sh --nuovo-codice  cambia anche il codice di accesso
# Funziona con il bash 3.2 dei Mac. Niente di ciò che crea finisce nel repository.
set -euo pipefail
cd "$(dirname "$0")/../server"
export WRANGLER_SEND_METRICS=false
config=wrangler.personale.jsonc # esclusa da git: contiene l'identificativo del database

node -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 19) ? 0 : 1)' 2>/dev/null \
  || { echo "Serve Node.js 22.19 o più recente: scaricalo da https://nodejs.org (versione LTS) e riprova."; exit 1; }
[ "${1:-}" = "" ] || [ "${1:-}" = "--nuovo-codice" ] || { echo "Opzione sconosciuta: $1"; exit 1; }

echo "1/5 Installo gli strumenti…"
npm ci --no-audit --no-fund --loglevel=error
w() { node_modules/.bin/wrangler "$@"; }

echo "2/5 Accesso a Cloudflare (se si apre il browser, premi Allow)…"
chi="$(w whoami 2>/dev/null || true)"
case "$chi" in *"You are logged in"*) ;; *) w login ;; esac

echo "3/5 Database, nell'Unione Europea…"
database() {
  w d1 list --json 2>/dev/null | node -e '
    let t = ""; process.stdin.on("data", (p) => (t += p)).on("end", () => {
      const d = JSON.parse(t.slice(t.indexOf("["))).find((x) => x.name === "foodyou-api");
      if (d) console.log(d.uuid);
    });'
}
id="$(database)"
if [ -z "$id" ]; then
  w d1 create foodyou-api --jurisdiction eu --update-config=false >/dev/null
  id="$(database)"
fi
case "$id" in
  ????????-????-????-????-????????????) ;;
  *) echo "Non trovo il database appena creato. Non ho pubblicato nulla."; exit 1 ;;
esac
sed "s/00000000-0000-0000-0000-000000000000/$id/" wrangler.jsonc > "$config"
CI=1 w d1 migrations apply DB --remote -c "$config"

echo "4/5 Pubblicazione…"
segreti=""
nuovo=si
if [ "${1:-}" != "--nuovo-codice" ]; then
  if presenti="$(w secret list -c "$config" 2>&1)"; then
    case "$presenti" in *CODICE_ACCESSO*) nuovo=no ;; esac
  else
    # Al primo giro il server non esiste ancora. Per ogni altro errore meglio fermarsi: un codice
    # nuovo scollegherebbe telefono e Claude.
    case "$presenti" in
      *"not found"*|*"does not exist"*|*"doesn't exist"*|*10007*|*10090*) ;;
      *) echo "Non riesco a leggere lo stato del server: riprova tra poco."
         echo "Se è la prima pubblicazione e l'errore si ripete, usa: bash strumenti/pubblica-server.sh --nuovo-codice"
         exit 1 ;;
    esac
  fi
fi
if [ "$nuovo" = si ]; then
  segreti="$(mktemp)"
  trap 'rm -f "$segreti"' EXIT
  codice="$(node -e 'console.log(require("node:crypto").randomBytes(32).toString("base64url"))')"
  echo "CODICE_ACCESSO=$codice" > "$segreti"
  w deploy -c "$config" --secrets-file "$segreti"
else
  w deploy -c "$config"
fi

echo "5/5 Fatto."
echo "L'indirizzo del tuo server è quello qui sopra che finisce con workers.dev."
if [ -n "$segreti" ]; then
  echo
  echo "Il tuo CODICE DI ACCESSO è:"
  echo
  echo "    $codice"
  echo
  echo "Salvalo ora in un gestore di password: non viene mostrato di nuovo e apre il tuo diario."
  echo "Non incollarlo in nessuna chat, nemmeno con Claude."
fi
