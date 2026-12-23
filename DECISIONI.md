# Decisioni

Una riga per scelta, con il motivo. Le più recenti in fondo.

| Data | Scelta | Motivo |
| --- | --- | --- |
| 2026-12-22 | Food You 3.4.9 in `app/` con `git subtree`, senza `--squash` | Conserva cronologia, autori e licenza, e permette di unire gli aggiornamenti futuri |
| 2026-12-22 | Il collegamento git all'originale è solo in lettura (indirizzo di push non valido) e il controllo prima del push accetta solo il mio repository | Nulla può finire per sbaglio all'autore |
| 2026-12-22 | Si lavora su un ramo e si allinea `main` subito dopo ogni pezzo funzionante | GitHub avvia a mano solo i workflow presenti su `main` |
| 2026-12-22 | JDK 21, Android SDK 36, build-tools 35 e 36 installati da `strumenti/prepara-macchina.sh` | Sono le versioni richieste da 3.4.9; lo script ricrea tutto in una macchina nuova |
| 2026-12-22 | Emulatore Android 11 (API 30) `default` x86_64 su `ubuntu-latest`, con `reactivecircus/android-emulator-runner` | È la versione di Android del telefono di destinazione; accelerato con KVM; l'immagine senza app Google è più leggera (con `google_apis` il launcher si bloccava e copriva l'app) |
| 2026-12-22 | Le azioni di terze parti sono fissate al commit, il token dei workflow è di sola lettura | Un'etichetta può essere spostata su codice diverso, un commit no |
| 2026-12-22 | `strumenti/controlla-segreti.sh` gira prima di ogni push; le parole personali vietate stanno in `.git/info/parole-vietate`, fuori dal repository | Un elenco pubblico delle parole da nascondere le rivelerebbe |
| 2026-12-22 | Le prove partono con un push su `main` che tocca l'app o gli script | Dalla sessione cloud non si possono avviare workflow a mano, e così non girano quando cambia solo la documentazione |
| 2026-12-22 | Nella cache di GitHub librerie e risultati di compilazione sono separati e salvati prima della prova | Restano utili anche se la prova fallisce; la compilazione scende da 5 minuti a 30 secondi |
| 2026-12-22 | I commit usano il nome utente GitHub e l'indirizzo noreply | Non aggiunge altri dati personali alla cronologia pubblica |
| 2026-12-22 | (scelta del proprietario) Food You API sostituisce l'originale nell'uso quotidiano: un solo diario, modificabile sia a mano nell'app sia da Claude | Le due strade devono vedere sempre gli stessi dati; quelli esistenti si importano una volta nella Parte B |
| 2026-12-22 | (scelta del proprietario) Su Cloudflare si copia tutto il diario, in un database D1 con giurisdizione `eu` | Claude può rispondere anche sui mesi passati; la giurisdizione si sceglie solo alla creazione |
| 2026-12-22 | (scelta del proprietario) La cronologia git non si riscrive per il nome nei primi commit | Era già nel commit iniziale; da ora si usa solo il nome utente |
| 2026-12-22 | Server senza librerie in esecuzione: OAuth, MCP e validazione sono scritti nel repository e provati con i client MCP ufficiali | Meno codice di altri accanto al diario e poco tempo di CPU (limite 10 ms per richiesta) |
| 2026-12-22 | Il server parla sia il protocollo MCP classico sia quello del 2026-07-28 | Claude può usare l'uno o l'altro durante il passaggio |
| 2026-12-22 | Registrazione del client con CIMD, con ripiego su DCR; il documento CIMD si scarica solo in HTTPS e con limiti di tempo e dimensione | È la strada preferita da Claude; il ripiego serve se cambia |
| 2026-12-22 | Un token di rinnovo riusato chiude tutto quell'accesso | Se qualcuno lo copia, il furto si scopre al primo uso |
| 2026-12-22 | Cambiare il codice di accesso revoca Claude e telefono | Il codice è l'unica cosa da cambiare in caso di dubbio |
| 2026-12-22 | Aggiunte e import CSV ripetuti entro 10 minuti non vengono accodati due volte, salvo `ripeti: true`. Per gli altri comandi vale solo se l'identico è l'ultimo in coda | Se la risposta si perde, Claude ritenta: senza questo si avrebbero doppioni |
| 2026-12-22 | «Una sola volta»: la tabella `ClaudeComando` sta nel database dell'app ma fuori da Room, e si scrive nella stessa transazione della modifica | O restano entrambe o nessuna, in qualunque punto si interrompa l'app; l'identityHash e `user_version` non cambiano |
| 2026-12-22 | Gli obiettivi stanno in DataStore: l'identificativo del comando si scrive insieme agli obiettivi | Stessa garanzia dove la transazione del database non arriva |
| 2026-12-22 | La copia sul server è fatta di documenti (un giorno, un prodotto, una ricetta) con impronta; si inviano solo quelli cambiati | Poche scritture al giorno e letture già pronte per Claude |
| 2026-12-22 | Prima di ogni gruppo di comandi l'app salva il database con `VACUUM INTO` e tiene gli ultimi 5 backup; il ripristino avviene all'avvio, prima di aprire il database | La copia è coerente anche con dati ancora nel file `-wal`, e non si sostituisce un database in uso |
| 2026-12-22 | CSV scritto e letto da codice proprio secondo RFC 4180, con le stesse colonne dell'app | L'esportazione originale non raddoppia le virgolette e perde i dati al ritorno |
| 2026-12-22 | La schermata Claude dell'app è solo in italiano | È una versione per una persona; il resto dell'app conserva le sue lingue |
| 2026-12-22 | L'app ha identificativo `io.github.dmgiulioromano.foodyouapi`, nome «Food You API» e icona propria | Convive con l'originale durante il passaggio e non si confonde con essa |
| 2026-12-22 | Traffico in chiaro permesso solo verso `localhost` | Serve alle prove; verso il server vero solo HTTPS |
| 2026-12-22 | La build che esegue codice di terzi non vede la chiave di firma: l'APK si firma in un lavoro separato, su un altro computer | Un plugin compromesso non può rubarla |
| 2026-12-22 | Le prove del server usano `node:test` e Miniflare, non il plugin di Vitest | Meno dipendenze; lo stesso motore di Cloudflare |
| 2026-12-22 | «Già presente» confronta nome, marca e codice con i prodotti visibili da Claude, non l'origine esatta | Il CSV non contiene l'origine: con quel confronto, reimportare un prodotto scaricato creerebbe un doppione |
| 2026-12-22 | Con i macronutrienti in grammi l'energia è la loro somma; cambiare solo l'energia li riproporziona | È così anche nella schermata degli obiettivi dell'app |
| 2026-12-23 | L'ora locale dei fusi europei si calcola a mano, senza `Intl` | Il primo `Intl.DateTimeFormat` con un fuso usa da solo quasi tutti i 10 ms di CPU; un test lo confronta con `Intl` fino al 2037 |
| 2026-12-23 | All'avvio il server fa un giro a vuoto di ogni strumento con dati inventati e un database finto (`riscaldamento.ts`) | Con poche richieste al giorno riparte quasi sempre da zero; il tempo di avvio ha un limite a parte (1 secondo) |
| 2026-12-23 | Le chiavi di accesso di Claude portano la firma del server; validità, contesto e letture partono in un solo viaggio al database | Ogni viaggio costa circa 0,8 ms di CPU; la firma respinge le chiavi inventate prima di leggere qualsiasi cosa. Scadenza e revoca si controllano sempre |
| 2026-12-23 | L'app invia la copia a blocchi da 60 KB invece di 400 | 400 KB usavano 24 ms di CPU su Cloudflare, 60 KB meno di 6 |
| 2026-12-23 | Il server rimanda da `http` a `https` e rifiuta gli invii non cifrati | `workers.dev` risponde anche in chiaro: il codice di accesso non deve mai viaggiare così |
| 2026-12-23 | Niente spazio KV per OAuth | Codici e autorizzazioni stanno già nel database, che ha la giurisdizione `eu` |
| 2026-12-23 | Dopo «Ripristina» l'app si chiude e va riaperta a mano, come dopo «Sostituisci il database» | Riaprendosi da sola, ogni tanto restava chiusa: Android affidava la nuova schermata al processo che stava per finire. Un processo separato che la riaprisse non ha funzionato nell'emulatore |
| 2026-12-23 | Indici su comandi e autorizzazioni (migrazione 0002); la voce da modificare si cerca dal giorno più recente | D1 gratuito conta le righe lette, 5 milioni al giorno. Ogni domanda di Claude e ogni sincronizzazione rileggevano tutti i comandi degli ultimi 90 giorni. Con 3.000 elementi vecchi ora ogni operazione ne legge meno di 100; `letture.test.ts` fallisce se tornano a crescere |
| 2026-12-23 | A limite giornaliero esaurito il server risponde 503 al telefono e «NON FATTO», con l'ora di ripresa, a Claude. Saluto ed elenco degli strumenti rispondono lo stesso, a chi ha una chiave firmata dal server | Un errore qualsiasi non si capisce, un 401 farebbe ricollegare tutto. Saluto ed elenco sono pubblici, e senza di essi Claude non arriverebbe al messaggio |
| 2026-12-23 | Prove sul server vero: al massimo 250.000 righe lette e 5.000 scritte al giorno. Le prove di carico solo in locale | Quelle del 23 dicembre hanno letto 15,7 milioni di righe e fermato il server fino a mezzanotte UTC |

## Unire un aggiornamento futuro di Food You

In una copia nuova del repository, una volta sola:

```bash
git remote add foodyou-originale https://github.com/maksimowiczm/FoodYou
```

```bash
git remote set-url --push foodyou-originale NESSUN_PUSH_VERSO_L_AUTORE
```

Per ogni aggiornamento (sostituire `3.4.10` con il tag voluto, mai `develop` né 4.0):

```bash
git fetch --no-tags foodyou-originale refs/tags/3.4.10:refs/tags/foodyou-3.4.10
```

```bash
git subtree merge --prefix=app foodyou-3.4.10
```

Prima di pubblicare il risultato va ricontrollato l'identityHash dello schema Room.

## Limiti verificati il 2026-12-22

Fonti: [Workers](https://developers.cloudflare.com/workers/platform/limits/), [D1](https://developers.cloudflare.com/d1/platform/limits/), [prezzi D1](https://developers.cloudflare.com/d1/platform/pricing/).

| Limite del piano gratuito | Valore |
| --- | --- |
| CPU per richiesta | 10 ms (l'attesa del database non conta) |
| Richieste | 100.000 al giorno |
| Righe D1 lette / scritte | 5 milioni / 100.000 al giorno; ogni indice toccato conta come una scrittura in più |
| Query D1 per richiesta | 50 |
| Parametri per query | 100 |
| Dimensione di una riga | 2 MB |
| Dimensione del database | 500 MB |
| Azzeramento dei limiti giornalieri | 00:00 UTC |

## Regole dei connettori Claude verificate il 2026-12-22

Fonte: [documentazione sull'autenticazione](https://claude.com/docs/connectors/building/authentication).

- CIMD e DCR sono supportati anche dall'app sul telefono. Claude sceglie CIMD solo se i metadati dichiarano `client_id_metadata_document_supported: true` e `none` in `token_endpoint_auth_methods_supported`.
- PKCE S256 sempre presente; indirizzo di ritorno `https://claude.ai/api/mcp/auth_callback`.
- Serve un `401` con `WWW-Authenticate: Bearer resource_metadata="…"`; il campo `resource` deve coincidere esattamente con l'indirizzo inserito.
- Registrazione e rilascio dei token devono rispondere entro 10 secondi.

## Punti del codice 3.4.9 ricontrollati il 2026-12-22

Letti nel sorgente, non ancora provati in esecuzione. Percorsi relativi a `app/app/src/`.

- Confermati: `observe(id)` con `filterNotNull` dentro la transazione di `UpdateFoodDiaryEntryUseCase`; posizione di `Food.toDiaryFood()`; `FoodDiaryEntryCreatedEvent` pubblicato solo da `AddEntryViewModel`; regole grammi/millilitri; contatore CSV che conta ogni riga; export CSV senza raddoppio delle virgolette; obiettivi in DataStore; `Measurement` e `ManualDiaryEntry` separate; `allowBackup` attivo.
- In più: anche porzione e confezione danno `InvalidMeasurement` se il cibo non ha il peso corrispondente.
- In più: l'import CSV è una sola transazione e una riga sbagliata fa fallire tutto. `importa_csv` deve quindi controllare le righe una per una prima di scrivere.
- La sostituzione del database sta in `DeveloperActivity`: chiude il database, copia il file e termina il processo.
