import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { Client as ClientModerno, StreamableHTTPClientTransport as TrasportoModerno } from "@modelcontextprotocol/client";
import { avviaServer, chiama as chiamaSu, collegaClaude, DOCUMENTI, oggi, type Server, telefonoFinto } from "./aiuti.ts";
import { ALTRI } from "../src/nutrienti.ts";

let s: Server;
let client: Client;
let memoria: any;
let t: Awaited<ReturnType<typeof telefonoFinto>>;
const chiama = (nome: string, a: Record<string, unknown> = {}) => chiamaSu(client, nome, a);
before(async () => {
  s = await avviaServer();
  ({ client, memoria } = await collegaClaude(s.url));
  t = await telefonoFinto(s.url);
  assert.equal((await t.copia(DOCUMENTI() as any)).status, 200);
  await t.conferma();
});
after(() => s.chiudi());
const svuota = async () => t.conferma((await t.comandi()).comandi.map((c) => ({ id: c.id, stato: "applicato", esito: { messaggio: "ok" } })));

test("elenco: quindici strumenti con annotazioni che distinguono lettura, aggiunta e modifica", async () => {
  const { tools } = await client.listTools();
  const per = (f: (a: any) => boolean) => tools.filter((x) => f(x.annotations)).map((x) => x.name).sort();
  assert.deepEqual(per((a) => a.readOnlyHint), ["cerca_cibo", "esporta_csv", "leggi_giorno", "leggi_obiettivi", "leggi_ricetta", "stato_comandi"]);
  assert.deepEqual(per((a) => !a.readOnlyHint && !a.destructiveHint), ["aggiungi_al_diario", "crea_prodotto", "crea_ricetta", "importa_csv"]);
  assert.deepEqual(per((a) => a.destructiveHint), ["elimina_voce", "imposta_obiettivi", "modifica_prodotto", "modifica_ricetta", "modifica_voce"]);
  assert.match(client.getInstructions()!, /in_coda/);
});

test("leggi_giorno: pasti, totali, obiettivi, ora della copia", async () => {
  const { dati } = await chiama("leggi_giorno");
  assert.equal(dati.data, oggi());
  assert.match(dati.copia.aggiornata_alle, /^\d{4}-\d\d-\d\d \d\d:\d\d$/);
  assert.equal(dati.copia.minuti_fa, 0);
  assert.deepEqual(dati.comandi_in_attesa, []);
  assert.deepEqual(dati.pasti.map((p: any) => [p.pasto, p.voci.length]), [["Colazione", 1], ["Pranzo", 1], ["Cena", 0]]);
  assert.equal(dati.pasti[0].voci[0].riferimento, "manuale:7");
  assert.deepEqual(dati.obiettivi.energia_kcal, { obiettivo: 2000, assunto: 705, rimanente: 1295 });
  assert.equal(dati.obiettivi.grassi_g.rimanente, 66.7);
  assert.equal(dati.obiettivi.vitamina_c_mg, undefined);
  assert.deepEqual(dati.totali_parziali, ["fibre_g"]);
  assert.equal((await chiama("leggi_giorno", { tutti_i_nutrienti: true })).dati.obiettivi.vitamina_c_mg.obiettivo, 45);
  const vuoto = (await chiama("leggi_giorno", { data: "2020-02-29" })).dati;
  assert.equal(vuoto.pasti.every((p: any) => p.voci.length === 0), true);
  assert.equal(vuoto.obiettivi.energia_kcal.rimanente, 2000);
  for (const data of ["2021-02-29", "2026-13-01", "domani l'altro"]) assert.equal((await chiama("leggi_giorno", { data })).errore, true, data);
  const periodo = (await chiama("leggi_giorno", { data: "2026-01-01", fino_a: "2026-01-31" })).dati;
  assert.equal(periodo.giorni_senza_voci, 31);
  const due = (await chiama("leggi_giorno", { data: "ieri", fino_a: "oggi" })).dati;
  assert.equal(due.giorni.length, 1);
  assert.equal(due.media_dei_giorni_con_voci.energia_kcal, 705);
  assert.equal((await chiama("leggi_giorno", { data: "2020-01-01", fino_a: "oggi" })).errore, true);
});

test("leggi_obiettivi, cerca_cibo, leggi_ricetta", async () => {
  assert.equal((await chiama("leggi_obiettivi")).dati.obiettivi.giorni.martedi.valori.energia_kcal, 2000);
  for (const [testo, attesi] of [["pate", ["prodotto:12"]], ["PÀTÉ speciale", ["prodotto:12"]], ["latte", ["prodotto:13"]], ["porri pollo", ["ricetta:3"]],
    ["800123", ["prodotto:12"]], ["", ["prodotto:13", "ricetta:3", "prodotto:12"]], ["inesistente", []], ["%", ["prodotto:13", "ricetta:3", "prodotto:12"]]] as const) {
    assert.deepEqual((await chiama("cerca_cibo", { testo })).dati.risultati.map((r: any) => r.riferimento).sort(), [...attesi].sort(), testo);
  }
  const uno = (await chiama("cerca_cibo", { testo: "pate" })).dati.risultati[0];
  assert.equal(uno.nome, "Pàté «speciale» · 12");
  assert.equal(uno.liquido, false);
  assert.equal((await chiama("cerca_cibo", { tipo: "ricetta" })).dati.trovati, 1);
  assert.equal((await chiama("cerca_cibo", { testo: "pollo", dettagli: true })).dati.risultati[0].porzioni, 4);
  assert.equal((await chiama("leggi_ricetta", { ricetta: "ricetta:3" })).dati.ricetta.porzioni, 4);
  assert.equal((await chiama("leggi_ricetta", { ricetta: "Pollo brasato ai porri" })).dati.ricetta.riferimento, "ricetta:3");
  assert.match((await chiama("leggi_ricetta", { ricetta: "ricetta:99" })).testo, /non è nella copia/);
});

test("aggiungi_al_diario: più voci, in coda con id, visibile nelle letture, poi confermato", async () => {
  const r = await chiama("aggiungi_al_diario", {
    voci: [
      { pasto: "pranzo", cibo: "ricetta:3", quantita: 1, unita: "porzione" },
      { data: "ieri", pasto: "pasto:1", cibo: "prodotto:13", quantita: 200, unita: "ml" },
      { pasto: "Cena", manuale: { nome: "Pizza", nutrienti: { energia_kcal: 900 } } },
    ],
  });
  assert.equal(r.dati.stato, "in_coda");
  assert.match(r.dati.riassunto, /1 porzione di Pollo brasato ai porri a Pranzo/);
  const letto = (await chiama("leggi_giorno")).dati;
  assert.deepEqual(letto.comandi_in_attesa.map((c: any) => c.id), [r.dati.id]);
  const { comandi } = await t.comandi();
  assert.equal(comandi.length, 1);
  assert.equal(comandi[0].argomenti.voci[0].data, oggi(), "la data relativa diventa una data vera");
  assert.deepEqual(comandi[0].argomenti.voci.map((v: any) => v.pasto), [2, 1, 3]);
  assert.equal(comandi[0].epoca, "e1");
  assert.equal((await chiama("stato_comandi", { id: r.dati.id })).dati.comandi[0].stato, "in_coda");
  await t.conferma([{ id: r.dati.id, stato: "applicato", esito: { messaggio: "Aggiunte 3 voci", voci: ["voce:40"] } }]);
  const dopo = (await chiama("stato_comandi", { id: r.dati.id })).dati;
  assert.equal(dopo.comandi[0].stato, "applicato");
  assert.deepEqual(dopo.comandi[0].esito.voci, ["voce:40"]);
  assert.deepEqual(dopo.comandi_in_attesa, []);
  // La conferma ripetuta, o una diversa arrivata tardi, non cambia l'esito.
  await t.conferma([{ id: r.dati.id, stato: "rifiutato", esito: { messaggio: "no" } }]);
  assert.equal((await chiama("stato_comandi", { id: r.dati.id })).dati.comandi[0].stato, "applicato");
});

test("lo stesso comando inviato due volte entra una volta sola, salvo ripeti", async () => {
  const a = { voci: [{ pasto: "Cena", cibo: "prodotto:12", quantita: 30, unita: "g" }] };
  const tutti = await Promise.all([1, 2, 3, 4].map(() => chiama("aggiungi_al_diario", a)));
  assert.equal(new Set(tutti.map((r) => r.dati.id)).size, 1);
  assert.equal((await t.comandi()).comandi.length, 1);
  const r = await chiama("aggiungi_al_diario", { ...a, ripeti: true });
  assert.notEqual(r.dati.id, tutti[0]!.dati.id);
  assert.equal((await t.comandi()).comandi.length, 2);
  await t.conferma((await t.comandi()).comandi.map((c) => ({ id: c.id, stato: "rifiutato", esito: { messaggio: "prova" } })));
  assert.equal((await chiama("aggiungi_al_diario", a)).dati.stato, "in_coda", "dopo un rifiuto si può riprovare");
  await svuota();
});

test("un comando rifiutato si vede nelle letture con il motivo", async () => {
  const r = await chiama("elimina_voce", { voce: "voce:999", nome: "Fantasma" });
  assert.equal(r.dati.avvisi.length, 1);
  await t.conferma([{ id: r.dati.id, stato: "rifiutato", esito: { messaggio: "La voce voce:999 non esiste.", codice: "voce_inesistente" } }]);
  const letto = (await chiama("cerca_cibo", { testo: "latte" })).dati;
  assert.ok(letto.comandi_rifiutati_nelle_ultime_24_ore.some((c: any) => c.motivo === "La voce voce:999 non esiste."));
});

test("errori d'uso spiegati subito, senza mettere nulla in coda", async () => {
  const v = (x: object) => ({ voci: [{ pasto: "Pranzo", cibo: "prodotto:12", quantita: 1, unita: "g", ...x }] });
  for (const [nome, a, motivo] of [
    ["aggiungi_al_diario", v({ unita: "ml" }), /è un solido/], ["aggiungi_al_diario", v({ cibo: "prodotto:13" }), /è un liquido/],
    ["aggiungi_al_diario", v({ cibo: "prodotto:13", unita: "porzione" }), /peso di una porzione/], ["aggiungi_al_diario", v({ pasto: "Merenda" }), /Pasti: Colazione/],
    ["aggiungi_al_diario", v({ quantita: 0 }), /maggiore di 0/], ["aggiungi_al_diario", v({ quantita: "1" }), /un numero/], ["aggiungi_al_diario", { voci: [] }, /almeno 1/],
    ["aggiungi_al_diario", v({ cibo: "nuovo:abcdefghjk" }), /non corrisponde/], ["aggiungi_al_diario", v({ manuale: { nome: "x", nutrienti: {} } }), /non entrambi/],
    ["aggiungi_al_diario", v({ sconosciuto: 1 }), /non esiste/], ["aggiungi_al_diario", {}, /manca "voci"/], ["aggiungi_al_diario", v({ cibo: "Latte" }), /formato/],
    ["modifica_voce", { voce: "voce:33", nome: "x" }, /almeno una/], ["modifica_voce", { voce: "voce:33", nome: "x", quantita: 1 }, /insieme/],
    ["modifica_voce", { voce: "manuale:7", nome: "x", quantita: 1, unita: "g" }, /voci manuali/], ["elimina_voce", { voce: "tutte", nome: "x" }, /formato/],
    ["crea_prodotto", { nome: " ", nutrienti: {} }, /vuoto/], ["crea_prodotto", { nome: "x", nutrienti: { proteine_g: -1 } }, /minimo 0/],
    ["crea_prodotto", { nome: "x", nutrienti: { energia_kcal: 5000 } }, /per 100 g/], ["crea_prodotto", { nome: "x", nutrienti: { boh: 1 } }, /non esiste/],
    ["crea_ricetta", { nome: "x", porzioni: 1.5, ingredienti: [] }, /intero/], ["crea_ricetta", { nome: "x", porzioni: 1, ingredienti: [] }, /almeno 1/],
    ["modifica_ricetta", { ricetta: "ricetta:3", ingredienti: [{ cibo: "ricetta:3", quantita: 1, unita: "porzione" }] }, /se stessa/],
    ["modifica_prodotto", { prodotto: "prodotto:12" }, /almeno una/], ["imposta_obiettivi", {}, /almeno un/],
    ["imposta_obiettivi", { percentuali: { proteine: 30, carboidrati: 50, grassi: 10 } }, /somma è 90/], ["importa_csv", { csv: "" }, /vuoto/],
    ["stato_comandi", { id: "aaaaaaaaaa" }, /non esiste/],
  ] as const) {
    const r = await chiama(nome, a as any);
    assert.equal(r.errore, true, `${nome} ${JSON.stringify(a)}`);
    assert.match(r.testo, motivo);
  }
  assert.equal((await t.comandi()).comandi.length, 0);
});

test("tutte le scritture arrivano al telefono nell'ordine giusto, con riferimenti ai cibi ancora in coda", async () => {
  const p = (await chiama("crea_prodotto", { nome: 'Farina "00" · bio', marca: "Molino d'Oro", nutrienti: { energia_kcal: 340, proteine_g: 11, sale_g: 0 }, peso_porzione: 50 })).dati;
  assert.equal(p.riferimento, `nuovo:${p.id}`);
  const q = (await chiama("crea_prodotto", { nome: "Brodo", liquido: true, nutrienti: { energia_kcal: 5 } })).dati;
  assert.equal((await chiama("crea_ricetta", { nome: "x", porzioni: 1, ingredienti: [{ cibo: q.riferimento, quantita: 1, unita: "g" }] })).errore, true, "anche i cibi in coda hanno unità controllate");
  const r = (await chiama("crea_ricetta", { nome: "Torta", porzioni: 8, nota: "Riga 1\nRiga 2 «è»", ingredienti: [{ cibo: p.riferimento, quantita: 300, unita: "g" }, { cibo: q.riferimento, quantita: 50, unita: "ml" }] })).dati;
  assert.match(r.riassunto, /300 g di Farina "00" · bio/);
  await chiama("aggiungi_al_diario", { voci: [{ pasto: "Cena", cibo: r.riferimento, quantita: 2, unita: "porzione" }] });
  await chiama("modifica_voce", { voce: "voce:33", nome: "Pollo brasato ai porri", quantita: 2, unita: "porzione", pasto: "Cena", data: "ieri" });
  await chiama("modifica_voce", { voce: "manuale:7", nome: "Cornetto", manuale: { nutrienti: { energia_kcal: 300 } } });
  await chiama("elimina_voce", { voce: "voce:33", nome: "Pollo brasato ai porri" });
  await chiama("modifica_prodotto", { prodotto: "prodotto:12", marca: null, nutrienti: { sale_g: null } });
  await chiama("importa_csv", { csv: 'Name,Note\n"Ràpa ""x""","a\nb"' });
  await chiama("modifica_ricetta", { ricetta: "ricetta:3", porzioni: 6 });
  await chiama("imposta_obiettivi", { giorni: ["lunedi"], energia_kcal: 2100, percentuali: { proteine: 25, carboidrati: 45, grassi: 30 } });
  const { comandi } = await t.comandi();
  assert.deepEqual(comandi.map((c) => c.strumento), ["crea_prodotto", "crea_prodotto", "crea_ricetta", "aggiungi_al_diario", "modifica_voce", "modifica_voce",
    "elimina_voce", "modifica_prodotto", "importa_csv", "modifica_ricetta", "imposta_obiettivi"]);
  assert.equal(comandi[8].argomenti.csv, 'Name,Note\n"Ràpa ""x""","a\nb"');
  assert.equal(comandi[7].argomenti.marca, null);
  assert.equal(comandi[2].argomenti.nota, "Riga 1\nRiga 2 «è»");
  await svuota();
});

test("esporta_csv: testo intatto e pagine complete", async () => {
  const r = await chiama("esporta_csv");
  assert.equal(r.dati.completo, true);
  assert.match(r.altri[0], /^"Name","Brand","Barcode"/);
  assert.ok(r.altri[0].includes('"Marca ""X"""') && r.altri[0].includes("riga 1\nriga 2"));
  const molti = Array.from({ length: 400 }, (_, i) => ({
    tipo: "prodotto", chiave: String(1000 + i), nome: `P${i}`, cerca: `p${i}`, csv: `"P${i}",${"x".repeat(i === 7 ? 70_000 : 500)}`, json: { riferimento: `prodotto:${1000 + i}` },
  }));
  for (let i = 0; i < molti.length; i += 100) assert.equal((await t.copia(molti.slice(i, i + 100))).status, 200);
  const righe: string[] = [];
  let da: number | undefined;
  let pagine = 0;
  do {
    const x = await chiama("esporta_csv", da === undefined ? {} : { continua_da: da });
    righe.push(...x.altri[0].split("\n").filter((l: string) => /^"P\d/.test(l)));
    da = x.dati.continua_da;
    pagine++;
  } while (da !== undefined);
  assert.equal(righe.length, 400);
  assert.ok(pagine > 3);
  const p2 = (await chiama("cerca_cibo", { testo: "p", tipo: "prodotto", pagina: 2 })).dati;
  assert.equal(p2.risultati.length, 20);
  assert.equal(p2.pagina_successiva, 3);
  assert.equal((await t.copia([], molti.map((d) => ({ tipo: d.tipo, chiave: d.chiave })))).status, 200);
  assert.equal((await chiama("cerca_cibo", { tipo: "prodotto" })).dati.trovati, 2);
});

test("copia: contrassegno, manifesto, pezzi malformati o troppo grandi", async () => {
  const { copia } = await t.comandi();
  assert.equal((await t.richiesta("POST", "/app/copia?copia=vecchia", { documenti: [] })).status, 409);
  for (const corpo of ["{non json", { documenti: [{ tipo: "altro", chiave: "1", impronta: "x", json: "{}" }] }, { documenti: [{ tipo: "giorno", chiave: "1", impronta: "x", json: "{rotto" }] }, { documenti: [{ tipo: "giorno" }] }]) {
    assert.equal((await t.richiesta("POST", `/app/copia?copia=${copia}`, corpo)).status, 400);
  }
  assert.equal((await t.richiesta("POST", `/app/copia?copia=${copia}`, "x".repeat(600_000))).status, 413);
  assert.equal((await t.richiesta("POST", "/app/conferma", "{rotto")).status, 400);
  const m = (await (await t.richiesta("GET", "/app/manifesto")).json()) as any;
  assert.equal(m.documenti.length, 7);
  const dopo = (await (await t.richiesta("GET", `/app/manifesto?tipo=${m.documenti[3][0]}&chiave=${m.documenti[3][1]}`)).json()) as any;
  assert.deepEqual(dopo.documenti, m.documenti.slice(4));
});

test("coda grande: consegnata a pezzi, senza perdere nulla", async () => {
  for (let i = 0; i < 5; i++) assert.equal((await chiama("importa_csv", { csv: `Name\n${i}${"y".repeat(250_000)}` })).errore, false);
  const visti: string[] = [];
  for (let giro = 0; giro < 6; giro++) {
    const { comandi } = await t.comandi();
    if (comandi.length === 0) break;
    assert.ok(comandi.length <= 2);
    visti.push(...comandi.map((c) => c.argomenti.csv[5]));
    await t.conferma(comandi.map((c) => ({ id: c.id, stato: "applicato", esito: {} })));
  }
  assert.deepEqual(visti, ["0", "1", "2", "3", "4"]);
});

test("protocollo: richieste malformate e versioni", async () => {
  const manda = (corpo: unknown, h: Record<string, string> = {}) => fetch(`${s.url}/mcp`, {
    method: "POST", body: typeof corpo === "string" ? corpo : JSON.stringify(corpo), headers: { Authorization: `Bearer ${memoria.token.access_token}`, "Content-Type": "application/json", ...h },
  });
  for (const c of ["{", "[]", "null", "1", { id: 1 }, { jsonrpc: "2.0", id: {}, method: "ping" }]) assert.equal((await manda(c)).status, 400, JSON.stringify(c));
  assert.equal((await manda("x".repeat(600_000))).status, 413);
  assert.equal((await manda({ jsonrpc: "2.0", method: "notifications/initialized" })).status, 202);
  assert.equal(((await (await manda({ jsonrpc: "2.0", id: 1, method: "boh" })).json()) as any).error.code, -32601);
  assert.equal(((await (await manda({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "sql", arguments: {} } })).json()) as any).error.code, -32602);
  const vecchia = await manda({ jsonrpc: "2.0", id: 1, method: "tools/list" }, { "MCP-Protocol-Version": "1999-01-01" });
  assert.equal(vecchia.status, 400);
  assert.equal(((await vecchia.json()) as any).error.code, -32022);
  assert.equal((await fetch(`${s.url}/mcp`, { headers: { Authorization: `Bearer ${memoria.token.access_token}` } })).status, 405);
  const incoerente = await manda({ jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28" } } }, { "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": "altro" });
  assert.equal(((await incoerente.json()) as any).error.code, -32020);
});

test("funziona anche con il client ufficiale di nuova generazione", async () => {
  for (const scelta of [{ mode: { pin: "2026-07-28" } }, { mode: "auto" }, undefined]) {
    const nuovo = new ClientModerno({ name: "prova", version: "2" }, scelta ? { versionNegotiation: scelta as any } : {});
    await nuovo.connect(new TrasportoModerno(new URL("/mcp", s.url), { requestInit: { headers: { Authorization: `Bearer ${memoria.token.access_token}` } } }));
    assert.equal((await nuovo.listTools()).tools.length, 15);
    const r = (await nuovo.callTool({ name: "cerca_cibo", arguments: { testo: "latte" } })) as any;
    assert.equal(JSON.parse(r.content[0].text).trovati, 1);
    await nuovo.close();
  }
});

test("riportare un valore com'era prima è un comando nuovo, non un doppione", async () => {
  const voce = (quantita: number) => chiama("modifica_voce", { voce: "voce:33", nome: "Pollo brasato ai porri", quantita, unita: "porzione" });
  const [a, b, c] = [await voce(1), await voce(2), await voce(1)];
  assert.equal(new Set([a, b, c].map((x) => x!.dati.id)).size, 3);
  assert.equal((await voce(1)).dati.id, c!.dati.id, "ritentato subito: è lo stesso");
  const { comandi } = await t.comandi();
  assert.deepEqual(comandi.map((x) => x.argomenti.quantita), [1, 2, 1]);
  await svuota();
  assert.notEqual((await voce(1)).dati.id, c!.dati.id, "già applicato: nel frattempo può essere cambiato a mano");
  assert.match((await chiama("imposta_obiettivi", { energia_kcal: 2000, grammi: { proteine_g: 100, carboidrati_g: 150, grassi_g: 50 } })).testo, /1450 kcal/);
  await svuota();
});

test("avvisa quando mancano i valori che l'app mostra sempre", async () => {
  const con = async (nutrienti: object) => (await chiama("aggiungi_al_diario", { voci: [{ pasto: "Cena", manuale: { nome: "Gelato", nutrienti } }] })).dati.avvisi;
  assert.match((await con({ energia_kcal: 200, grassi_g: 0 }))[0], /mancano proteine_g, carboidrati_g/);
  assert.equal(await con({ energia_kcal: 200, grassi_g: 0, proteine_g: 3, carboidrati_g: 30 }), undefined);
  await svuota();
});

test("stato_comandi accorcia l'esito di un CSV molto lungo, errori per primi", async () => {
  const { dati } = await chiama("importa_csv", { csv: "Name\nLungo" });
  const righe = Array.from({ length: 2000 }, (_, i) => ({ riga: i + 2, nome: `P${i}`, esito: i === 1999 ? "errore" : "aggiunto", motivo: "" }));
  await t.conferma([{ id: dati.id, stato: "applicato", esito: { messaggio: "fatto", righe } }]);
  const { esito } = (await chiama("stato_comandi", { id: dati.id })).dati.comandi[0];
  assert.deepEqual([esito.righe.length, esito.righe[0].esito, esito.righe_non_mostrate], [500, "errore", 1500]);
});

test("la copia toglie ciò che il telefono elimina, da solo o insieme a nuovi dati", async () => {
  const presenti = async () => (await s.db.prepare("SELECT chiave FROM copia WHERE tipo = 'prodotto' AND chiave LIKE '90%' ORDER BY chiave").all<{ chiave: string }>()).results.map((r) => r.chiave);
  const prodotto = (chiave: string) => ({ tipo: "prodotto", chiave, nome: "Prova", cerca: "prova", json: { riferimento: `prodotto:${chiave}`, nome: "Prova" } });
  assert.equal((await t.copia([prodotto("901"), prodotto("902")])).status, 200);
  assert.deepEqual(await presenti(), ["901", "902"]);
  assert.equal((await t.copia([], [{ tipo: "prodotto", chiave: "901" }])).status, 200);
  assert.deepEqual(await presenti(), ["902"]);
  assert.equal((await t.copia([prodotto("903")], [{ tipo: "prodotto", chiave: "902" }])).status, 200);
  assert.deepEqual(await presenti(), ["903"]);
});

test("scollegare dall'app cancella la copia dal server", async () => {
  assert.equal((await t.richiesta("POST", "/app/scollega", {})).status, 200);
  assert.equal((await s.db.prepare("SELECT (SELECT count(*) FROM copia) + (SELECT count(*) FROM comandi) + (SELECT count(*) FROM telefono) AS n").first() as any).n, 0);
  assert.equal((await t.richiesta("GET", "/app/comandi")).status, 401);
  assert.equal((await chiama("elimina_voce", { voce: "voce:33", nome: "x" })).errore, true);
});

test("l'elenco dei nutrienti non ha ripetizioni", () => assert.equal(new Set(ALTRI).size, 39));
