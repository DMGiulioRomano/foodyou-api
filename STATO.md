# Stato

Aggiornato il 2026-12-22, fine della Fase 0.

## Fatto e provato

- Food You 3.4.9 (00637df9) inserita in `app/` con `git subtree`, cronologia compresa.
- Compilata senza modifiche nella sessione cloud e su GitHub Actions.
- identityHash `ca27fee35bbdfeaaa21e6d7770b95444`, versione 32: confermato nello schema esportato, nel codice generato e nel database vero creato dall'app nell'emulatore (`strumenti/verifica-schema.sh`).
- L'app originale si avvia nell'emulatore su GitHub Actions con Android 11 (la versione del telefono di destinazione) e Android 14, completa la configurazione iniziale e mostra la schermata principale. Screenshot guardati.
- Log e allegati delle esecuzioni si scaricano dalla sessione cloud.
- I test originali dell'app senza emulatore passano (40 su 40). I test di migrazione originali richiedono l'emulatore: non eseguiti.
- `strumenti/prepara-macchina.sh` installa gli strumenti in una macchina nuova.
- `strumenti/controlla-segreti.sh` provato con esempi finti: li blocca tutti.
- `wrangler dev` con D1 locale funziona nella sessione cloud (prova usa e getta, non ancora in `server/`).

## Durate misurate

| Prova | Prima volta | Di solito |
| --- | --- | --- |
| Compilazione completa nella sessione cloud | 7 min 28 s | – |
| Una modifica piccola: compilazione e test, sessione cloud | – | 41 s |
| Solo test senza emulatore, sessione cloud | – | 13 s |
| GitHub Actions con emulatore, app non modificata | circa 9 min | 2 min 31 s su Android 14, 2 min 48 s su Android 11 |

Su GitHub la compilazione senza cache richiede circa 5 minuti: quando cambia il codice dell'app il tempo starà fra i due valori.

## In corso

- Niente. In attesa del messaggio 2.

## Prossimo passo

- Prima fetta completa: `leggi_giorno` da Claude all'app.

## Per la Parte B

- Il telefono ha già Food You 3.4.9: lo schema è quello giusto e non serve aggiornare nulla. Non va aggiornato alla 4.0 prima del passaggio dei dati.
- L'account Cloudflare è da creare (gratuito, senza carta). Il piano Claude Pro permette i connettori personalizzati.

## Problemi aperti

- Il produttore del telefono di destinazione limita molto le app in background: andrà consentita l'attività in background a mano, e la sincronizzazione con app chiusa va provata sul telefono vero.

- Secret scanning e push protection: dalla sessione non si possono né leggere né attivare, li attiva il proprietario dal sito di GitHub.
- Dalla sessione non si può avviare un workflow a mano (403, manca il permesso `actions: write`). Le prove partono da sole con ogni push su `main` che tocca `app/` o gli script della prova. L'annullamento a mano richiede lo stesso permesso e non è stato provato; quello automatico delle esecuzioni superate è configurato ma non ancora provato.
- Android esegue i lavori in background al massimo ogni 15 minuti, e può ritardarli: con l'app chiusa un comando non sarà mai immediato.
- Google estenderà a tutto il mondo nel 2027 la [verifica degli sviluppatori](https://developer.android.com/developer-verification) per le app installate. Esiste un account gratuito senza documento per un massimo di 50 dispositivi: da valutare nella Parte B.
