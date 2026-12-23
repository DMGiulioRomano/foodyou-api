// Limite giornaliero di D1 esaurito: niente si perde e Claude lo dice chiaramente.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { avviaServer, chiama as chiamaSu, collegaClaude, DOCUMENTI, gestione, type Server, telefonoFinto } from "./aiuti.ts";
import { STRUMENTI } from "../src/strumenti.ts";

let s: Server;
let client: Client;
let memoria: any;
let t: Awaited<ReturnType<typeof telefonoFinto>>;
const chiama = (nome: string, a: Record<string, unknown> = {}) => chiamaSu(client, nome, a);
const finite = async (cosa: "read" | "write" | "") => { await fetch(`${s.url}/prova/limite?cosa=${cosa}`); };
const quanti = async () => (await s.db.prepare("SELECT count(*) AS n FROM comandi").first<{ n: number }>())!.n;
const voce = (nome: string) => ({ voci: [{ pasto: "Cena", manuale: { nome, nutrienti: { energia_kcal: 1 } } }] });

before(async () => {
  s = await avviaServer(undefined, "e2e/ingresso.ts");
  ({ client, memoria } = await collegaClaude(s.url));
  t = await telefonoFinto(s.url);
  assert.equal((await t.copia(DOCUMENTI() as any)).status, 200);
  await t.conferma();
});
after(() => s.chiudi());

test("letture finite: Claude riceve un messaggio chiaro da ogni strumento, mai un «fatto»", async () => {
  const { dati } = await chiama("aggiungi_al_diario", voce("Prima del limite"));
  const prima = await quanti();
  await finite("read");
  try {
    for (const { name, annotations } of STRUMENTI) {
      const argomenti = name === "aggiungi_al_diario" ? voce("Durante il limite") : name === "importa_csv" ? { csv: "Name\nx" } : null;
      // Con argomenti sbagliati la spiegazione resta quella del limite: non si può nemmeno controllare la chiave.
      const r = await chiama(name, argomenti ?? {});
      assert.equal(r.errore, true, name);
      assert.match(r.testo, annotations.readOnlyHint ? /^NON RIUSCITO: / : /^NON FATTO: .*non è stata registrata.*Non dire all'utente che è fatta/, name);
      assert.match(r.testo, /gratuite di oggi.*l'una di notte in Italia/, name);
      assert.doesNotMatch(r.testo, /in_coda|D1|upgrade|paid/i, name);
    }
    // Anche una conversazione nuova arriva fino al messaggio: saluto ed elenco non usano il database.
    assert.equal((await client.listTools()).tools.length, STRUMENTI.length);
    // Chi non ha una chiave di questo server resta fuori come sempre.
    assert.equal((await fetch(`${s.url}/mcp`, { method: "POST", headers: { Authorization: "Bearer inventata" }, body: "{}" })).status, 401);
  } finally {
    await finite("");
  }
  assert.equal(await quanti(), prima, "un comando rifiutato non deve finire in coda");
  assert.deepEqual((await t.comandi()).comandi.map((c) => c.id), [dati.id], "il comando già in coda c'è ancora");
});

test("letture finite: il telefono e Claude non risultano scollegati", async () => {
  await finite("read");
  try {
    for (const [metodo, percorso, corpo] of [["GET", "/app/comandi"], ["GET", "/app/manifesto"], ["POST", "/app/conferma", { epoca: "e1", esiti: [] }]] as const) {
      const r = await t.richiesta(metodo, percorso, corpo);
      assert.equal(r.status, 503, percorso);
      assert.ok(Number(r.headers.get("Retry-After")) > 0 && Number(r.headers.get("Retry-After")) <= 86400);
      assert.equal(((await r.json()) as any).errore, "limite_giornaliero");
    }
    const rinnovo = await fetch(`${s.url}/token`, {
      method: "POST", body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: memoria.token.refresh_token, client_id: memoria.cliente.client_id }),
    });
    assert.equal(rinnovo.status, 503);
    assert.equal(((await rinnovo.json()) as any).error, "temporarily_unavailable");
    const pagina = await gestione(s.url, "collega");
    assert.equal(pagina.stato, 503);
    assert.match(pagina.html, /finito le letture o le scritture gratuite di oggi/);
  } finally {
    await finite("");
  }
  assert.equal((await t.richiesta("GET", "/app/comandi")).status, 200);
  assert.equal((await chiama("leggi_giorno")).errore, false);
});

test("scritture finite: si legge ancora, e un comando applicato resta in coda finché la conferma non arriva", async () => {
  await t.conferma((await t.comandi()).comandi.map((c) => ({ id: c.id, stato: "applicato", esito: {} })));
  const { dati } = await chiama("aggiungi_al_diario", voce("Applicata ma non confermata"));
  const prima = await quanti();
  await finite("write");
  try {
    assert.equal((await chiama("leggi_giorno")).errore, false);
    const r = await chiama("aggiungi_al_diario", voce("Rifiutata"));
    assert.equal(r.errore, true);
    assert.match(r.testo, /^NON FATTO: /);
    assert.deepEqual((await t.comandi()).comandi.map((c) => c.id), [dati.id]);
    assert.equal((await t.copia(DOCUMENTI() as any)).status, 503);
    const esiti = [{ id: dati.id, stato: "applicato", esito: "{}" }];
    assert.equal((await t.richiesta("POST", "/app/conferma", { epoca: "e1", esiti })).status, 503);
    assert.equal((await chiama("stato_comandi", { id: dati.id })).dati.comandi[0].stato, "in_coda");
  } finally {
    await finite("");
  }
  assert.equal(await quanti(), prima);
  await t.conferma([{ id: dati.id, stato: "applicato", esito: {} }]);
  assert.equal((await chiama("stato_comandi", { id: dati.id })).dati.comandi[0].stato, "applicato");
});
