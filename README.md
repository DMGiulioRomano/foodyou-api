# Food You API

**Versione personale e non ufficiale** di [Food You](https://github.com/maksimowiczm/FoodYou), l'app Android open source per il diario alimentare di Mateusz Maksimowicz. Non è collegata all'autore originale né approvata da lui: per l'app ufficiale, le segnalazioni e il sostegno al progetto vai al [repository originale](https://github.com/maksimowiczm/FoodYou).

L'obiettivo è leggere e aggiornare il proprio diario parlando con Claude dal telefono.

> Lavori in corso. Cosa funziona davvero, e cosa non è ancora stato provato, è scritto in [STATO.md](STATO.md).

## Com'è fatto

```
Claude (telefono) → connettore MCP → Cloudflare Worker + D1 ← HTTPS avviato dall'app ← Food You API
```

- `app/` – l'app Android, basata su Food You 3.4.9 e inserita con `git subtree`, cronologia compresa.
- `server/` – il connettore, in TypeScript su Cloudflare Workers (in arrivo).
- `strumenti/` – script per preparare la macchina, eseguire le prove e controllare che non escano segreti.

Le scelte tecniche sono in [DECISIONI.md](DECISIONI.md), l'incarico originale in [INCARICO.md](INCARICO.md).

## Dati

Nel repository ci sono solo dati inventati. I dati del diario, le chiavi e l'indirizzo del server personale non vanno mai inseriti qui.

## Licenza e crediti

[GPL-3.0](LICENSE), come l'originale. Food You è opera di [Mateusz Maksimowicz](https://github.com/maksimowiczm) e dei suoi collaboratori; le modifiche rispetto alla versione 3.4.9 si vedono nella cronologia di questo repository.
