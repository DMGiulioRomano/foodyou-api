# Stato

Aggiornato il 2026-12-26, Parte B: tutti i 10 passi completati. Istruzioni di ripristino e istruzioni del progetto Claude stanno fuori dal repository. Fino all'inizio di gennaio 2027 l'app originale resta installata come riserva.

## Fatto e provato

La prova completa gira su GitHub Actions con un solo comando (`strumenti/prova-completa.sh`): server locale, app release nell'emulatore Android 11 e client MCP ufficiale al posto di Claude, con dati inventati. Ripetuta [5 volte di fila](https://github.com/DMGiulioRomano/foodyou-api/actions/runs/51339356280) sulla versione attuale, è riuscita ogni volta in tutti i 20 scenari.

Per sapere se la prova si accorge degli errori, l'app è stata [rotta apposta in 7 modi](https://github.com/DMGiulioRomano/foodyou-api/actions/runs/51339362927): comando perso, doppio o applicato a metà, obiettivo sbagliato a schermo, pulsante «Ripristina» che non fa niente, ripristino che non riporta i dati, app che non si chiude. Li ha trovati tutti e 7.

I fallimenti precedenti venivano quasi tutti dalla prova (tempi, tocchi sotto la barra di Android, codice scritto a metà, una lettura senza limite di tempo). Uno era un difetto dell'app: dopo un ripristino a volte non si riapriva, 2 volte su 60. Ora si chiude e va riaperta a mano: 60 ripristini su 60 riusciti, con i dati giusti. Gli screenshot sono stati guardati solo nella [prova della Parte A](https://github.com/DMGiulioRomano/foodyou-api/actions/runs/51111679456).

| Cosa | Come è provato |
| --- | --- |
| Server: accesso OAuth, coda, copia, 15 strumenti | 47 test con D1 locale |
| App: comandi, sincronizzazione, backup, CSV | 66 test senza emulatore, 26 dei quali sul collegamento con Claude, compreso il limite di 60 secondi per comando; il database Room è vero |
| APK release firmato e installabile | Compilato, firmato con una chiave di prova, verificato con `apksigner` e installato nell'emulatore |
| Schema Room invariato (`ca27fee35bbdfeaaa21e6d7770b95444`, versione 32) | Controllato nello schema, nel codice generato e nel database dell'app, prima e dopo tutte le modifiche |
| Tutti i 15 strumenti, dal client MCP fino al database dell'app e ritorno | Prova completa |
| Un comando ha effetto una sola volta | App uccisa in 11 modi: prima e dopo la conferma, e durante l'applicazione. Nessun doppione, nessuna perdita, nessuna modifica a metà |
| Richieste senza chiave, con chiave falsa, revocata o malformate | Rifiutate (401, 403, 400) |
| Voce inesistente | Errore chiaro, i comandi seguenti vengono applicati |
| CSV esportato e reimportato | Nessun doppione; virgolette, accenti e righe multiple intatti |
| Modifica fatta a mano nell'app | Arriva a Claude da sola |
| Limite giornaliero di D1 esaurito | Limite simulato. L'app funziona e, riaperta dopo la fine del limite, recupera tutto; Claude risponde «NON FATTO»; nessun comando perso o doppio. Non provato: il recupero ad app chiusa dopo questo limite (con il server spento funziona, riga sotto) |
| Server spento, app chiusa | L'app funziona; il comando viene applicato in background senza aprirla |
| Backup e ripristino, revoca e nuovo collegamento | Prova completa; ripristino ripetuto 60 volte |
| Nessun dato del diario nei log | Cercato nel log di Android e del server |
| Segreti nella cronologia | `strumenti/controlla-segreti.sh` su tutti i commit aggiunti: nessuno |

Un subagente che non ha scritto il codice lo ha confrontato con l'incarico. Ha segnalato dieci problemi: nove corretti, uno (l'origine nel confronto «già presente») risolto in modo diverso e spiegato in [DECISIONI.md](DECISIONI.md).

## Provato su Cloudflare, piano gratuito, con dati finti

- `strumenti/pubblica-server.sh`, con e senza `--nuovo-codice`. Il database ha la giurisdizione `eu`, controllata prima di metterci dati.
- Accesso negato: i 15 strumenti senza chiave e con chiave falsa, telefono senza chiave, codice di accesso sbagliato, QR inventato, origine estranea, codice monouso riusato, connessione non cifrata.
- Dopo il cambio del codice non valgono più né il codice vecchio, né l'accesso di Claude, né la chiave del telefono. Poi i dati finti sono stati eliminati: tabelle vuote.
- Tempo di CPU, limite 10 ms. Copia di circa 500 KB: 60 prodotti, 40 ricette, 60 giorni da 10 voci. Nessuna risposta sbagliata e nessun errore per limite di CPU. Valori dalle statistiche di Cloudflare, che sono a campione. «A caldo» sono 60 chiamate per riga; «a freddo» 4 chiamate subito dopo una ripubblicazione.

| Strumento | Tipico a caldo (ms) | Massimo a caldo (ms) | Massimo a freddo (ms) |
| --- | --- | --- | --- |
| leggi_giorno, un giorno | 1,1 | 2,5 | 2,3 |
| leggi_giorno, tutti i nutrienti | 1,3 | 3,9 | 5,2 |
| leggi_giorno, 60 giorni | 1,5 | 6,4 | 4,5 |
| leggi_obiettivi | 1,0 | 1,9 | 2,9 |
| cerca_cibo, una parola | 0,9 | 3,0 | 1,7 |
| cerca_cibo, 20 risultati con dettagli | 1,4 | 2,6 | 4,2 |
| leggi_ricetta | 0,9 | 1,7 | 1,9 |
| esporta_csv | 1,0 | 2,0 | 1,7 |
| stato_comandi, ultimi 10 | 1,0 | 1,5 | 3,6 |
| stato_comandi, ultimi 50 | 1,9 | 2,8 | 4,3 |
| aggiungi_al_diario, una voce | 1,5 | 2,7 | 3,6 |
| aggiungi_al_diario, 10 voci | 1,6 | 3,2 | 3,0 |
| modifica_voce | 1,3 | 3,0 | 4,5 |
| elimina_voce | 1,2 | 3,8 | 3,2 |
| crea_prodotto | 1,0 | 3,6 | 5,8 |
| modifica_prodotto | 1,2 | 3,9 | 2,4 |
| importa_csv, 50 prodotti | 1,2 | 4,4 | 2,8 |
| crea_ricetta | 1,7 | 3,6 | 3,7 |
| modifica_ricetta | 1,4 | 4,1 | 3,1 |
| imposta_obiettivi | 1,4 | 3,0 | 5,5 |

Collegamento, sincronizzazione del telefono e pagina di gestione: massimo 5,7 ms a caldo (45 chiamate per riga) e 5,3 a freddo.

Le misure di velocità con dati finti hanno superato il limite gratuito di D1: 15,7 milioni di righe lette in un giorno contro 5. Fino alla mezzanotte UTC il server ha risposto «errore_interno» a tutto ciò che usa il database.

Corretto e pubblicato su Cloudflare il 2026-12-25: nessuna operazione rilegge più lo storico, e a limite esaurito il server lo dice chiaramente. L'app vera nell'emulatore ([esecuzione 51357993371](https://github.com/DMGiulioRomano/foodyou-api/actions/runs/51357993371), 21 scenari su 21) continua a funzionare, non perde e non raddoppia comandi. Misure dopo la pubblicazione, 24 casi da 4 chiamate con dati finti (copia di 60 giorni, 60 prodotti, 40 ricette; tutti i 15 strumenti e 4 richieste del telefono): nessun errore, CPU massima 3,2 ms, al massimo 435 righe lette per chiamata (`esporta_csv`), circa 5 scritte per una modifica. Le statistiche di Cloudflare sono a campione e per qualche caso incomplete; gli avvii a freddo non sono stati rimisurati. Consumo della giornata dopo le misure: 8.992 righe lette e 611 scritte. I dati finti sono stati eliminati. Tetto per le prove sul server vero: 250.000 righe lette e 5.000 scritte al giorno, da controllare con `wrangler d1 info`.

## Da provare al passo 5, sull'OPPO, con dati finti

- [x] **Collegamento con il codice QR**, provato il 2026-12-25 con il server vero.
- [x] **Una scrittura e una lettura**, provate il 2026-12-25 con un client MCP di prova al posto di Claude: la voce finta compare una volta sola nell'app e nella rilettura, con i valori giusti.
- [x] **Ripristina**, provato una volta il 2026-12-25: l'app avvisa e si chiude; riaperta a mano, resta la voce salvata nel backup e sparisce quella aggiunta dopo. Il comando già applicato non viene rieseguito.
- [x] **Pulsanti in basso nei pannelli**, provato il 2026-12-23 con una voce finta creata a mano da «Aggiunta rapida», app non collegata al server. Con la barra a tre pulsanti di Android «Elimina voce» si legge per intero, funziona al primo tocco e la voce sparisce. Provato solo il pannello delle voci del diario.
- [x] **Sincronizzazione ad app chiusa**, provata una volta il 2026-12-25: app tolta dalle app recenti, telefono staccato dal cavo, risparmio energetico acceso. Una voce inviata alle 14:08 è stata applicata alle 14:18, una volta sola, senza aprire l'app. Non provato: di notte, dopo ore di inattività o dopo un riavvio del telefono.

Impostazioni di Food You API su ColorOS 11.1, riferite dal proprietario:

| Impostazione | Stato |
| --- | --- |
| Gestione app → Elenco app → Food You API → Utilizzo batteria: «Consenti attività in background» | Accesa il 2026-12-23 |
| Stessa schermata: «Consenti avvio automatico» | Accesa il 2026-12-23 |
| Batteria → Altre impostazioni batteria → Ottimizza uso batteria → Food You API | «Non ottimizzare» |
| Modalità risparmio energetico, di tutto il telefono | Accesa, non cambiata: nella prova del 2026-12-25 non ha impedito la sincronizzazione |
| Ottimizzazione standby durante il sonno, di tutto il telefono | Accesa, non cambiata: può ritardarla di notte |
| Super risparmio energetico | Stato non riferito |

## Passaggio ai dati veri, 2026-12-25

- «Sostituisci il database» provato due volte sul telefono con il backup dell'app originale. Il backup esportato poi da Food You API è identico riga per riga in tutte le tabelle dei dati; in più c'è solo `ClaudeComando`, il registro dei comandi.
- Dopo la sostituzione l'app può riaprirsi da sola così in fretta che sembra non essersi chiusa. I dati sono comunque giusti.
- Obiettivi giornalieri reimpostati dal Claude vero con `imposta_obiettivi`, diversi per ogni giorno: sette comandi applicati, valori riletti e uguali a quelli chiesti.

## Prova finale, 2026-12-25

Dal telefono, con la sola rete mobile e il Claude vero: un cibo cercato, aggiunto a oggi, visto nell'app ed eliminato. Il diario è tornato vuoto e il prodotto è rimasto.

## Uso con il progetto Claude, 2026-12-26

Con il Claude vero, dal computer, e i dati veri: 2 prodotti creati, 4 ricette create e 27 modificate con `modifica_ricetta`, comprese quelle che usano prodotti ancora in coda (`nuovo:<id>`). 33 comandi applicati, nessuno rifiutato. Nomi, note, ingredienti e grammi riletti dal server coincidono con quelli chiesti; le altre ricette non sono cambiate. In una prova di sola lettura Claude ha proposto un pasto partendo da ciò che restava degli obiettivi del giorno, con i conti giusti.

## Non provato

- **Claude vero**: non ancora usati `modifica_voce`, `modifica_prodotto`, `importa_csv` ed `esporta_csv`; per `leggi_ricetta` non c'è una traccia che lo confermi. Sono provati con client MCP di prova. Con gli altri strumenti Claude ha mostrato la modifica prima di inviarla, ha detto «in coda» e ha dichiarato l'esito solo dopo il controllo.
- **Il telefono di destinazione**: la sincronizzazione ad app chiusa di notte, dopo ore di inattività o dopo un riavvio. Il produttore limita molto le app in background.
- **Workflow «APK firmato»**: serve la chiave personale e si avvia solo a mano. La firma con una chiave creata allo stesso modo è stata provata in locale.
- **Nomi dei menu nella guida**: quelli di ColorOS, Cloudflare, GitHub e claude.ai vengono da documentazione e guide in rete, non da una prova. Possono essere un po' diversi.
- **Risposte lente o rifiutate da Claude** con diari di anni o risposte molto lunghe: provato solo con 60 giorni di diario.
- **Ritorno all'app originale** con un backup di Food You API: il file ha la stessa versione, più la tabella `ClaudeComando` che l'originale non conosce.
- **Interruzione della corrente** del telefono: è stato provato solo che l'app venga uccisa.
- I test di migrazione originali di Food You richiedono l'emulatore: non eseguiti. Lo schema non è cambiato.

## In corso

- Niente.

## Prossimo passo

- Settimana di prova con l'app originale come riserva, fino all'inizio di gennaio 2027. Poi il proprietario decide se tenerla.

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
