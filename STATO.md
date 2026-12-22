# Stato

Aggiornato il 2026-12-22, fine della Fase 0.

## Fatto e provato

- Food You 3.4.9 (00637df9) inserita in `app/` con `git subtree`, cronologia compresa.
- Compilata senza modifiche nella sessione cloud.
- identityHash `ca27fee35bbdfeaaa21e6d7770b95444`, versione 32: confermato nello schema esportato e nel codice generato (`strumenti/verifica-schema.sh`).
- I test originali dell'app senza emulatore passano (40 su 40).
- `strumenti/prepara-macchina.sh` ricrea gli strumenti in una macchina nuova.
- `strumenti/controlla-segreti.sh` provato con esempi finti: li blocca tutti.
- `wrangler dev` con D1 locale funziona nella sessione cloud (prova usa e getta, non ancora in `server/`).

## In corso

- Prova dell'app originale nell'emulatore su GitHub Actions.

## Prossimo passo

- Aspettare il messaggio 2, poi prima fetta completa: `leggi_giorno` da Claude all'app.

## Problemi aperti

- Secret scanning e push protection: dalla sessione non si possono né leggere né attivare, li deve attivare il proprietario dal sito di GitHub.
