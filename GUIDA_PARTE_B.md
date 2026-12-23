# Guida: i passaggi che devi fare tu

Serve circa un'ora, quasi tutta di attesa. Ti servono il Mac, il telefono, l'account Cloudflare gratuito e quello GitHub.

Regola unica per la sicurezza: **codice di accesso, password e chiavi non vanno mai incollati in una chat**, nemmeno con Claude, e non vanno mostrati negli screenshot. Se qualcosa non torna, mandami il messaggio d'errore senza quei valori.

Non aggiornare Food You alla versione 4.0 finché non hai finito.

## 1. Metti il server su Cloudflare (Mac, 15 minuti)

1. Apri [nodejs.org](https://nodejs.org), scarica la versione **LTS** per macOS e installala.
2. Apri la [pagina del tuo repository](https://github.com/DMGiulioRomano/foodyou-api), premi il pulsante verde **Code**, poi **Download ZIP**. Apri il file scaricato: si crea la cartella `foodyou-api-main` in Download.
3. Apri l'app **Terminale** (la trovi con Spotlight, tasti Cmd e Spazio). Incolla questa riga e premi Invio:

```bash
cd ~/Downloads/foodyou-api-main
```

4. Incolla questa e premi Invio:

```bash
bash strumenti/pubblica-server.sh
```

5. Si apre il browser sulla pagina di Cloudflare: entra e premi **Allow** (o **Authorize**). Torna al Terminale.
6. Se ti chiede di registrare un indirizzo `workers.dev`, rispondi `y` e scegli un nome. L'indirizzo è pubblico: **non usare nome, cognome o email**.
7. Alla fine compaiono due cose:
   - l'**indirizzo del server**, che finisce con `workers.dev`: copialo in una nota;
   - il **codice di accesso**: salvalo subito nelle password del Mac (**Impostazioni di Sistema**, **Password**; da macOS 15 è l'app **Password**) o nel tuo gestore di password. Non viene mostrato di nuovo.
8. Apri l'indirizzo del server nel browser, incolla il codice e premi **Entra**. Se vedi «Nessun telefono collegato», il server funziona.

Se perdi il codice, ripeti il punto 3 e poi incolla la riga seguente. Ne crea uno nuovo e scollega sia Claude sia il telefono, che vanno ricollegati.

```bash
bash strumenti/pubblica-server.sh --nuovo-codice
```

## 2. Crea l'app firmata (Mac e GitHub, 15 minuti)

La firma dimostra al telefono che gli aggiornamenti futuri vengono da te. Se la perdi, per aggiornare dovrai disinstallare l'app.

1. Nel Terminale, nella stessa cartella di prima:

```bash
bash strumenti/crea-chiave-firma.sh
```

2. Nella tua cartella personale compare `foodyou-api-firma`, con tre file. **Fanne subito una copia** su una chiavetta o in un altro posto sicuro. Non metterla nel repository.
3. Apri su GitHub [la pagina dei segreti](https://github.com/DMGiulioRomano/foodyou-api/settings/secrets/actions) e premi **New repository secret**.
4. In **Name** scrivi `FIRMA_PASSWORD`. Per copiare il valore, incolla questa riga nel Terminale; poi incolla in **Secret** e premi **Add secret**:

```bash
pbcopy < ~/foodyou-api-firma/FIRMA_PASSWORD.txt
```

5. Premi ancora **New repository secret**. In **Name** scrivi `FIRMA_BASE64`, copia il valore con questa riga, incollalo in **Secret** e premi **Add secret**:

```bash
pbcopy < ~/foodyou-api-firma/FIRMA_BASE64.txt
```

6. Apri [APK firmato](https://github.com/DMGiulioRomano/foodyou-api/actions/workflows/apk-firmato.yml), premi **Run workflow**, lascia **main** e premi il pulsante verde **Run workflow**.
7. Dopo circa 15 minuti l'esecuzione ha un segno verde. Aprila, scorri fino ad **Artifacts** e premi **food-you-api**: si scarica uno ZIP che contiene `food-you-api.apk`. Resta disponibile per 3 giorni.

L'app non contiene chiavi, indirizzi o dati tuoi: chi la scaricasse non potrebbe leggere nulla.

## 3. Installa l'app sul telefono (10 minuti)

La nuova app si affianca all'originale: non la sostituisce e non la tocca.

1. Passa `food-you-api.apk` al telefono, per esempio con Google Drive o con il cavo.
2. Aprilo da **Gestione file**. Il telefono avvisa che l'origine è sconosciuta: premi **Impostazioni**, attiva **Consenti da questa origine**, torna indietro e premi **Installa**.
3. Apri **Food You API**. L'icona è arancione. Premi **Accetta & Continua**, poi **Salta** nelle schermate seguenti.
4. Permetti all'app di lavorare quando è chiusa. I nomi possono cambiare un po':
   - Impostazioni del telefono, **Gestione app**, **Elenco app**, **Food You API**, **Consumo batteria** (o **Utilizzo batteria**): attiva **Consenti attività in background** e **Consenti avvio automatico**;
   - Impostazioni del telefono, **Batteria**, **Altre impostazioni batteria**, **Ottimizza consumo batteria**: per Food You API scegli **Non ottimizzare**.

## 4. Porta i tuoi dati nella nuova app (5 minuti)

1. Apri la **Food You originale**: rotellina delle impostazioni, **Database**, **Backup del database**, **Salva database**. Salva il file in Download: si chiama `foodyou-database-…db`.
2. Apri **Food You API**: impostazioni, **Database**, **Backup del database**, **Sostituisci il database**. Aspetta che il pulsante si attivi, premi **Sostituisci** e scegli quel file. Alla fine l'app si chiude.
3. Riaprila: devi vedere pasti, prodotti, ricette e diario.
4. Gli **obiettivi giornalieri** non stanno in quel file. Rimettili a mano, oppure chiedilo a Claude dopo il passaggio 6.

Quel file contiene il tuo diario: non metterlo nel repository e non mandarlo in chat. Tieni l'app originale installata, senza usarla, per una o due settimane: è la tua copia di riserva.

## 5. Collega il telefono al server (5 minuti)

1. Sul Mac apri l'indirizzo del server, inserisci il codice di accesso e premi **Collega il telefono**. Compare un codice QR che vale 10 minuti e una sola volta.
2. In Food You API: impostazioni, **Claude**, **Inquadra il codice**. Consenti la fotocamera e inquadra il QR.
3. Deve comparire **Collegato**. La prima copia dei dati può richiedere qualche minuto: aspetta che compaia l'ora di «Ultima sincronizzazione».

Se la fotocamera non funziona, apri l'indirizzo del server dal telefono, copia il testo sotto il QR e nell'app premi **Incolla**.

## 6. Collega Claude (5 minuti)

Il connettore si aggiunge dal computer e poi funziona anche nell'app sul telefono.

1. Sul Mac apri [claude.ai, pagina dei connettori](https://claude.ai/customize/connectors), premi **+** e poi **Add custom connector**.
2. Nome: `Food You`. Indirizzo: quello del server seguito da `/mcp`, per esempio `https://foodyou-api.NOME.workers.dev/mcp`. Premi **Continue** o **Add**, poi **Connect**.
3. Si apre la pagina del tuo server: inserisci il codice di accesso e premi **Consenti**. Prima di premere controlla che l'indirizzo in alto sia il tuo.
4. Apri Claude sul telefono, inizia una nuova chat e scrivi: «Cosa ho mangiato ieri?». Se serve, attiva **Food You** dal pulsante **+** della chat, **Connectors**.

Claude può chiedere conferma prima di usare uno strumento. Ti consiglio di lasciare la conferma per ciò che modifica il diario e di toglierla solo per la lettura.

## 7. Ultima prova insieme

Fai queste prove e dimmi com'è andata:

1. «Aggiungi 80 g di riso a pranzo di oggi». Apri l'app: la voce compare in pochi secondi.
2. Modifica quella voce a mano nell'app, poi chiedi a Claude cosa hai mangiato oggi: deve vedere la modifica.
3. Chiudi l'app, chiedi a Claude di aggiungere una voce e **non aprirla** per un'ora. Poi chiedi «il comando è stato applicato?». Questa è la prova che dipende di più dal tuo telefono.
4. «Elimina la voce di prova».

Con l'app chiusa Android concede un controllo ogni 15 minuti circa, a volte più raro. Se vuoi l'effetto subito, apri l'app.

## Se qualcosa va storto

| Cosa vedi | Cosa fare |
| --- | --- |
| Claude dice che il comando è in coda | Apri Food You API: si applica subito |
| L'app dice **Da ricollegare** | Ripeti il passaggio 5 |
| Una modifica di Claude è sbagliata | Chiedi a Claude di correggerla. In alternativa, nell'app: impostazioni, **Claude**, **Backup**, **Ripristina**. L'app si chiude: riaprila tu. Torna tutto a prima di quel gruppo di comandi, quindi perdi anche ciò che hai scritto dopo |
| Hai perso il telefono | Apri la pagina del server, inserisci il codice e premi **Scollega il telefono** |
| Vuoi togliere l'accesso a Claude | Stessa pagina, **Scollega Claude** |
| Vuoi cancellare la copia online | Stessa pagina, **Scollega il telefono e cancella la copia** |

## Costi e scadenze

- Cloudflare e GitHub restano gratuiti: non inserire carte e non attivare prove a pagamento. Se superi un limite giornaliero, il server si ferma fino a mezzanotte (ora UTC) e poi riparte da solo.
- Nel 2027 Google estenderà a tutto il mondo la [verifica degli sviluppatori](https://developer.android.com/developer-verification/guides) per le app installate a mano. Sono previsti un account gratuito per pochi dispositivi e una procedura per installare lo stesso. Quando arriverà, vediamo insieme quale conviene.
