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
