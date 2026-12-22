# Stato

Aggiornato il 2026-12-22, fine della Parte A.

## Fatto e provato

La prova completa gira su GitHub Actions con un solo comando (`strumenti/prova-completa.sh`): server locale, app release nell'emulatore Android 11 e client MCP ufficiale al posto di Claude, con dati inventati. L'[esecuzione 51111679456](https://github.com/DMGiulioRomano/foodyou-api/actions/runs/51111679456) è riuscita in tutti i 20 scenari. Log letti e screenshot guardati.

| Cosa | Come è provato |
| --- | --- |
| Server: accesso OAuth, coda, copia, 15 strumenti | 33 test con D1 locale |
| App: comandi, sincronizzazione, backup, CSV | 64 test senza emulatore, 24 dei quali sul collegamento con Claude; il database Room è vero |
| APK release firmato e installabile | Compilato, firmato con una chiave di prova, verificato con `apksigner` e installato nell'emulatore |
| Schema Room invariato (`ca27fee35bbdfeaaa21e6d7770b95444`, versione 32) | Controllato nello schema, nel codice generato e nel database dell'app, prima e dopo tutte le modifiche |
| Tutti i 15 strumenti, dal client MCP fino al database dell'app e ritorno | Prova completa |
| Un comando ha effetto una sola volta | App uccisa in 11 modi: prima e dopo la conferma, e durante l'applicazione. Nessun doppione, nessuna perdita, nessuna modifica a metà |
| Richieste senza chiave, con chiave falsa, revocata o malformate | Rifiutate (401, 403, 400) |
| Voce inesistente | Errore chiaro, i comandi seguenti vengono applicati |
| CSV esportato e reimportato | Nessun doppione; virgolette, accenti e righe multiple intatti |
| Modifica fatta a mano nell'app | Arriva a Claude da sola |
| Server spento, app chiusa | L'app funziona; il comando viene applicato in background senza aprirla |
| Backup e ripristino, revoca e nuovo collegamento | Prova completa |
| Nessun dato del diario nei log | Cercato nel log di Android e del server |
| Segreti nella cronologia | `strumenti/controlla-segreti.sh` su tutti i commit aggiunti: nessuno |

Un subagente che non ha scritto il codice lo ha confrontato con l'incarico. Ha segnalato dieci problemi: nove corretti, uno (l'origine nel confronto «già presente») risolto in modo diverso e spiegato in [DECISIONI.md](DECISIONI.md).

## Non provato

- **Server vero su Cloudflare**, database nell'Unione Europea compreso. `strumenti/pubblica-server.sh` è stato provato solo con un Cloudflare finto e con `wrangler deploy --dry-run`.
- **Limite di 10 ms di CPU per richiesta** del piano gratuito: si misura solo su Cloudflare. In locale una lettura normale ne usa 7-10, quindi il margine è poco.
- **Claude vero**, dal telefono e dal sito: la prova usa il client MCP ufficiale.
- **Il telefono di destinazione**: installazione, fotocamera per il codice QR (provata solo la lettura dell'immagine), sincronizzazione con app chiusa. Il produttore limita molto le app in background.
- **Passaggio dei dati dall'app originale** con «Sostituisci il database»: la parte che scambia il file è dell'app originale; la scelta del file a mano non è stata provata nell'emulatore.
- **Workflow «APK firmato»**: serve la chiave personale e si avvia solo a mano. La firma con una chiave creata allo stesso modo è stata provata in locale.
- **Limite di 60 secondi per comando nell'app**: la correzione è stata provata dal revisore su una copia del codice, ma nel repository non c'è un test che la copra. Il caso che lo faceva scattare (ricetta senza ingredienti) ha invece il suo test.
- **Nomi dei menu nella guida**: quelli di ColorOS, Cloudflare, GitHub e claude.ai vengono da documentazione e guide in rete, non da una prova. Possono essere un po' diversi.
- **Risposte lente o rifiutate da Claude** con diari di anni o risposte molto lunghe: provato solo con 60 giorni di diario.
- **Interruzione della corrente** del telefono: è stato provato solo che l'app venga uccisa.
- I test di migrazione originali di Food You richiedono l'emulatore: non eseguiti. Lo schema non è cambiato.

## In corso

- Niente.

## Prossimo passo

- Parte B, con il proprietario: [GUIDA_PARTE_B.md](GUIDA_PARTE_B.md).

## Da sapere

- Con l'app chiusa Android concede un controllo ogni 15 minuti circa, a volte più raro. Aprendo l'app i comandi si applicano subito.
- L'app mostra in rosso le voci senza energia, proteine, carboidrati o grassi. È il comportamento originale: Claude riceve l'indicazione di fornirli sempre.
- Una ricetta a cui è stato eliminato l'unico ingrediente non si può più usare da Claude: va ricreata.
- Il telefono ha Food You 3.4.9, lo schema giusto. Non va aggiornato alla 4.0 prima del passaggio dei dati.
- Dalla sessione cloud non si può avviare né annullare un workflow a mano (errore 403). Le prove partono con un push su `main` che tocca `app/`, `server/` o `strumenti/`.
- Google estenderà a tutto il mondo nel 2027 la [verifica degli sviluppatori](https://developer.android.com/developer-verification/guides) per le app installate a mano.

## Durate misurate

| Prova | Durata |
| --- | --- |
| Test del server | pochi secondi |
| Test dell'app, dopo una modifica | 20-40 s |
| Test e APK release, sessione cloud, da zero | circa 7 min 30 s |
| Prova completa su GitHub Actions | 8-13 min |
