#!/usr/bin/env bash
# Cerca segreti e dati personali in ciò che sta per diventare pubblico.
#   strumenti/controlla-segreti.sh             controlla tutti i commit non ancora su GitHub
#   strumenti/controlla-segreti.sh <commit>    controlla ciò che quel commit aggiunge a GitHub
#   strumenti/controlla-segreti.sh <da> <a>    controlla i commit di un intervallo
# I commit originali di Food You (già pubblici) sono esclusi.
# Le parole personali da vietare stanno in .git/info/parole-vietate (una per riga),
# un file che non finisce mai nel repository.
# In caso di errore stampa file e tipo di problema, mai il valore trovato.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

originale="$(git log -1 --grep='^git-subtree-dir: app$' --format='%(trailers:key=git-subtree-split,valueonly)' HEAD | tr -d '[:space:]')"
esclusi=(); [ -z "$originale" ] || esclusi=("^$originale")

if [ $# -eq 2 ]; then intervallo=("$2" "^$1"); else intervallo=("${1:-HEAD}" --not --remotes=origin); fi
mapfile -t commit < <(git rev-list "${esclusi[@]}" "${intervallo[@]}")
[ ${#commit[@]} -gt 0 ] || { echo "Controllo segreti: niente di nuovo da controllare."; exit 0; }

# nome del problema <TAB> espressione regolare (grep -P)
regole="$(cat <<'R'
chiave privata	-----BEGIN [A-Z ]*PRIVATE KEY-----
token GitHub	\b(gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})
chiave Anthropic	\bsk-ant-[A-Za-z0-9_-]{20,}
chiave AWS	\bAKIA[0-9A-Z]{16}\b
chiave Google	\bAIza[0-9A-Za-z_-]{35}\b
token JWT	\beyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\.
indirizzo workers.dev	\b(?!esempio\.|example\.)[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev\b
account Cloudflare	(?i)account[_-]?id["']?\s*[:=]\s*["']?[0-9a-f]{32}\b
token Cloudflare	(?i)(CLOUDFLARE|CF)_API_(TOKEN|KEY)["']?\s*[:=]\s*["']?[A-Za-z0-9_-]{30,}
database D1 reale	(?i)database_id["']?\s*[:=]\s*["'](?!0{8}-)[0-9a-f]{8}-[0-9a-f]{4}-
indirizzo email	\b[A-Za-z0-9._%+-]+@(?!users\.noreply\.github\.com|anthropic\.com|example\.(com|org)|esempio\.it)[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.(com|it|net|org|eu|io|dev|me)\b
R
)"

trovati=0 ultimo="" uguale=no
segnala() { printf 'BLOCCATO  %s  commit %s  %s\n' "$1" "${2:0:9}" "$3" >&2; trovati=1; }

vietate="$(git rev-parse --git-path info/parole-vietate)"
tmp="$(mktemp)"; trap 'rm -f "$tmp"' EXIT

for c in "${commit[@]}"; do
  for quale in ae ce; do
    git show -s --format="%$quale" "$c" | grep -qE '@users\.noreply\.github\.com$|^noreply@' \
      || segnala "email di autore non anonima" "$c" "(dati del commit)"
  done
  # Righe aggiunte, precedute dal nome del file. Di un'unione conta solo ciò che non viene da nessuno
  # dei due rami: il resto è già controllato, oppure è originale di Food You.
  { git show -s --format='messaggio del commit%x09%B' "$c" | sed '2,$s/^/messaggio del commit\t/'
    if [ "$(git show -s --format=%P "$c" | wc -w)" -lt 2 ]; then
      git show --format= --no-ext-diff --unified=0 --text "$c" \
        | awk '/^\+\+\+ /{f=substr($0,7);next} /^\+/{print f "\t" substr($0,2)}'
      git show --format= --name-only --diff-filter=AR "$c" \
        | { grep -iE '(^|/)(\.env(\..*)?|\.dev\.vars.*|.*\.(keystore|jks|p12|pem|key|db|sqlite))$' || true; } \
        | { grep -vE '\.(env|vars)\.esempio$' || true; } | sed 's/$/\tFILE_VIETATO/'
    else
      git show --format= --no-ext-diff --cc --unified=0 --text "$c" \
        | awk '/^\+\+\+ /{f=substr($0,7);next} /^\+\+/{print f "\t" substr($0,3)}' \
        | while IFS=$'\t' read -r f riga; do
            # git subtree sposta i file originali sotto app/: se il contenuto è identico, è già pubblico.
            [ "$f" = "$ultimo" ] || { ultimo="$f"; uguale=no
              [ -z "$originale" ] || [ "$(git rev-parse -q --verify "$c:$f" || true)" != "$(git rev-parse -q --verify "$originale:${f#app/}" || echo -)" ] || uguale=si; }
            [ "$uguale" = si ] || printf '%s\t%s\n' "$f" "$riga"
          done
    fi; } > "$tmp"
  while IFS= read -r f; do segnala "tipo di file che non deve stare qui" "$c" "$f"; done \
    < <(awk -F'\t' '$2=="FILE_VIETATO"{print $1}' "$tmp")
  while IFS=$'\t' read -r nome regola; do
    while IFS= read -r f; do segnala "$nome" "$c" "$f"; done \
      < <(awk -F'\t' '{print $1}' <(grep -aP -- "$regola" "$tmp" || true) | sort -u)
  done <<< "$regole"
  if [ -s "$vietate" ]; then
    while IFS= read -r f; do segnala "parola personale vietata" "$c" "$f"; done \
      < <(grep -aiFf <(grep -v '^$' "$vietate") "$tmp" | cut -f1 | sort -u || true)
  fi
done

[ $trovati -eq 0 ] || { echo "Controllo segreti: push fermato." >&2; exit 1; }
echo "Controllo segreti: ${#commit[@]} commit controllati, nessun problema."
