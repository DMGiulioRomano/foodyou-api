# Food You API

**Versione personale e non ufficiale** di [Food You](https://github.com/maksimowiczm/FoodYou), l'app Android open source per il diario alimentare di Mateusz Maksimowicz. Non è collegata all'autore originale né approvata da lui: per l'app ufficiale, le segnalazioni e il sostegno al progetto vai al [repository originale](https://github.com/maksimowiczm/FoodYou).

L'obiettivo è leggere e aggiornare il proprio diario parlando con Claude dal telefono.

> Lavori in corso. Cosa funziona davvero, e cosa non è ancora stato provato, è scritto in [STATO.md](STATO.md).

## Com'è fatto

```
Claude (telefono) → connettore MCP → Cloudflare Worker + D1 ← HTTPS avviato dall'app ← Food You API
```

- `app/` – l'app Android, basata su Food You 3.4.9 e inserita con `git subtree`, cronologia compresa.
- `server/` – il connettore MCP, in TypeScript su Cloudflare Workers con database D1.
- `strumenti/` – script per preparare la macchina, eseguire le prove e controllare che non escano segreti.

I comandi di Claude finiscono in una coda sul server. L'app li scarica quando si apre o in background, li applica una sola volta con le stesse funzioni usate dalla sua interfaccia e invia la copia aggiornata dei dati, che Claude legge. Il telefono resta l'unico originale, e si può continuare a usare l'app a mano.

Per usarlo serve un proprio account Cloudflare gratuito: i passaggi sono in [GUIDA_PARTE_B.md](GUIDA_PARTE_B.md). Le scelte tecniche sono in [DECISIONI.md](DECISIONI.md), l'incarico originale in [INCARICO.md](INCARICO.md).

## Privacy

- L'app non invia nulla finché non la si collega a un server, che appartiene a chi la usa. Da quel momento copia lì diario, prodotti, ricette e obiettivi.
- I dati copiati li legge solo chi ha il codice di accesso o un accesso concesso con quel codice. Le chiavi si revocano dalla pagina del server, che permette anche di cancellare la copia.
- Quando Claude usa il connettore, ciò che legge passa da Anthropic secondo le impostazioni del proprio account Claude.
- Né l'app né il server scrivono dati del diario nei log, e non ci sono statistiche o pubblicità.
- Le ricerche nei cataloghi esterni (Open Food Facts, USDA) funzionano come nell'app originale: il testo cercato va a quei servizi.

Nel repository ci sono solo dati inventati. I dati del diario, le chiavi e l'indirizzo del server personale non vanno mai inseriti qui.

## Prove

Test del server (Node.js 22.19 o più recente):

```bash
cd server && npm ci && npm test
```

Test dell'app e APK release con una chiave di prova (JDK 21 e Android SDK, vedi `strumenti/prepara-macchina.sh`):

```bash
strumenti/compila-release.sh
```

Prova completa con un emulatore già acceso, server locale e client MCP:

```bash
strumenti/prova-completa.sh
```

## Licenza e crediti

[GPL-3.0](LICENSE), come l'originale. Food You è opera di [Mateusz Maksimowicz](https://github.com/maksimowiczm) e dei suoi collaboratori; le modifiche rispetto alla versione 3.4.9 si vedono nella cronologia di questo repository.
