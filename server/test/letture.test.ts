// Il piano gratuito conta le righe lette e scritte: 5 milioni e 100.000 al giorno.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { rilasciaToken } from "../src/accesso.ts";
import type { Env } from "../src/comuni.ts";
import { rispondiMcp } from "../src/mcp.ts";
import { STRUMENTI } from "../src/strumenti.ts";
import { rispondiTelefono } from "../src/telefono.ts";
import { avviaServer, CODICE, collegaClaude, DOCUMENTI, impronta, oggi, telefonoFinto } from "./aiuti.ts";

/** Il database vero (D1 in locale), che somma le righe lette da ogni domanda. */
function contatore(db: D1Database) {
  let lette = 0;
  const conta = (r: D1Result<any>) => { lette += r.meta.rows_read; return r; };
  const avvolgi = (vera: D1PreparedStatement): any => ({
    vera,
    bind: (...v: unknown[]) => avvolgi(vera.bind(...v)),
    all: async () => conta(await vera.all()),
    run: async () => conta(await vera.run()),
    first: async () => conta(await vera.all()).results[0] ?? null,
  });
  const DB = {
    prepare: (sql: string) => avvolgi(db.prepare(sql)),
    batch: async (elenco: { vera: D1PreparedStatement }[]) => (await db.batch(elenco.map((i) => i.vera))).map(conta),
  } as unknown as D1Database;
  return { env: { DB, CODICE_ACCESSO: CODICE } as Env, azzera: () => { const n = lette; lette = 0; return n; } };
}

const ARGOMENTI: Record<string, Record<string, unknown>> = {
  leggi_giorno: {}, leggi_obiettivi: {}, cerca_cibo: { testo: "latte" }, leggi_ricetta: { ricetta: "ricetta:3" }, esporta_csv: {}, stato_comandi: {},
  aggiungi_al_diario: { voci: [{ pasto: "Pranzo", cibo: "prodotto:13", quantita: 100, unita: "ml" }] },
  modifica_voce: { voce: "voce:33", nome: "Pollo brasato ai porri", quantita: 2, unita: "porzione" },
  elimina_voce: { voce: "manuale:7", nome: "Cornetto" },
  crea_prodotto: { nome: "Pane", nutrienti: { energia_kcal: 250, proteine_g: 8, carboidrati_g: 50, grassi_g: 1 } },
  modifica_prodotto: { prodotto: "prodotto:13", nota: "x" },
  importa_csv: { csv: "Name,Energy (kcal)\nRiso,350" },
  crea_ricetta: { nome: "Riso e latte", porzioni: 2, ingredienti: [{ cibo: "prodotto:13", quantita: 100, unita: "ml" }] },
  modifica_ricetta: { ricetta: "ricetta:3", porzioni: 5 },
  imposta_obiettivi: { energia_kcal: 1900 },
};

/** Righe lette da ogni operazione, con [vecchi] comandi conclusi, autorizzazioni chiuse e giorni di diario. */
async function misura(vecchi: number): Promise<Record<string, number>> {
  const s = await avviaServer();
  try {
    const { memoria } = await collegaClaude(s.url);
    const t = await telefonoFinto(s.url);
    assert.equal((await t.copia(DOCUMENTI() as any)).status, 200);
    await t.conferma();
    const ora = Math.floor(Date.now() / 1000);
    const numeri = "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?1)";
    await s.db.batch([
      s.db.prepare(`${numeri} INSERT INTO comandi (id, strumento, argomenti, riassunto, impronta, stato, esito, creato, concluso)
        SELECT 'vecchio' || i, 'imposta_obiettivi', '{}', 'x', 'impronta' || i, iif(i % 3, 'applicato', 'rifiutato'), '{"messaggio":"x"}', ?2 - i, ?2 - i FROM n`)
        .bind(vecchi, ora - 2 * 86400),
      s.db.prepare(`${numeri} INSERT INTO token (impronta, tipo, famiglia, cliente, epoca, scade, chiuso)
        SELECT 'vecchio' || i, 'rinnovo', 'f' || i, 'x', 'x', ?2, 1 FROM n`).bind(vecchi, ora + 100 * 86400),
      s.db.prepare(`${numeri} INSERT INTO copia (tipo, chiave, impronta, json)
        SELECT 'giorno', date('2015-01-01', '+' || i || ' days'), 'x', '{"voci":[{"riferimento":"voce:' || (i + 1000) || '","nome":"x"}]}' FROM n`).bind(vecchi),
    ]);

    const { env, azzera } = contatore(s.db as unknown as D1Database);
    const lette: Record<string, number> = {};
    const segna = async (nome: string, r: Response) => {
      const testo = await r.text();
      assert.equal(r.status, 200, `${nome}: ${testo}`);
      assert.ok(!testo.includes('"isError":true'), `${nome}: ${testo}`);
      lette[nome] = azzera();
      return testo;
    };
    const telefono = (metodo: string, percorso: string, corpo?: unknown) => {
      const url = new URL(percorso, "http://localhost");
      return rispondiTelefono(new Request(url, {
        method: metodo, headers: { Authorization: `Bearer ${t.chiave}` }, ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
      }), env, url);
    };
    for (const { name } of STRUMENTI) {
      await segna(name, await rispondiMcp(new Request("http://localhost/mcp", {
        method: "POST", headers: { Authorization: `Bearer ${memoria.token.access_token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: ARGOMENTI[name] } }),
      }), env, "http://localhost"));
    }
    const { copia, comandi } = JSON.parse(await segna("telefono: comandi", await telefono("GET", "/app/comandi")));
    const giorno = { tipo: "giorno", chiave: oggi(), impronta: impronta("x"), json: '{"voci":[]}' };
    await segna("telefono: copia", await telefono("POST", `/app/copia?copia=${copia}`, { documenti: [giorno], elimina: [] }));
    await segna("telefono: conferma", await telefono("POST", "/app/conferma", {
      epoca: "e1", esiti: comandi.map((c: { id: string }) => ({ id: c.id, stato: "applicato", esito: "{}" })),
    }));
    await segna("rinnovo dell'autorizzazione", await rilasciaToken(new Request("http://localhost/token", {
      method: "POST", body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: memoria.token.refresh_token, client_id: memoria.cliente.client_id }),
    }), env, "http://localhost"));
    return lette;
  } finally {
    await s.chiudi();
  }
}

test("le righe lette non crescono con lo storico, per nessuno strumento e per la sincronizzazione", async (t) => {
  assert.deepEqual(Object.keys(ARGOMENTI).sort(), STRUMENTI.map((s) => s.name).sort());
  const [pochi, tanti] = await Promise.all([misura(60), misura(3000)]);
  for (const nome of Object.keys(tanti)) {
    t.diagnostic(`${nome}: ${tanti[nome]}`);
    assert.ok(tanti[nome]! <= pochi[nome]!, `${nome}: ${pochi[nome]} righe con 60 elementi vecchi, ${tanti[nome]} con 3000`);
    assert.ok(tanti[nome]! < 200, `${nome} legge ${tanti[nome]} righe`);
  }
});

test("la migrazione degli indici non cambia e non cancella dati", () => {
  const migrazioni = new URL("../migrations/", import.meta.url);
  const sql = (file: string) => readFileSync(new URL(file, migrazioni), "utf8");
  const [prima, indici] = readdirSync(migrazioni).sort();
  assert.equal(indici, "0002_indici.sql");
  const istruzioni = sql(indici!).replace(/^--.*$/gm, "").split(";").map((i) => i.trim()).filter(Boolean);
  for (const i of istruzioni) assert.match(i, /^CREATE INDEX \w+ ON \w+ \(\w+\)( WHERE \w+ IS NOT NULL)?$/);

  const db = new DatabaseSync(":memory:");
  db.exec(sql(prima!));
  db.exec(`INSERT INTO comandi (id, strumento, argomenti, riassunto, impronta, creato) VALUES ('a', 'x', '{}', 'è "x"', 'i', 1), ('b', 'x', '{}', 'x', 'i', 2);
    UPDATE comandi SET stato = 'applicato', concluso = 3 WHERE id = 'b';
    INSERT INTO copia (tipo, chiave, impronta, json) VALUES ('giorno', '2026-01-01', 'x', '{}');
    INSERT INTO stato VALUES ('epoca', 'x'); INSERT INTO codici (impronta, tipo, dati, scade) VALUES ('c', 'oauth', '', 1);
    INSERT INTO token (impronta, tipo, famiglia, cliente, epoca, scade) VALUES ('t', 'rinnovo', 'f', 'c', 'e', 1), ('u', 'rinnovo', 'f', 'c', 'e', 1);
    INSERT INTO telefono VALUES (1, 'x', 'x', 'x', 1);`);
  const tabelle = (db.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string; sql: string }[]);
  const foto = () => JSON.stringify(tabelle.map(({ name }) => [name, db.prepare(`SELECT * FROM ${name}`).all()]));
  const dati = foto();
  db.exec(sql(indici!));
  assert.equal(foto(), dati);
  assert.deepEqual(db.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table' ORDER BY name").all(), tabelle);
});
