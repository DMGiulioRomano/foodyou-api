import { firmaChiave } from "./accesso.ts";
import { type Env, epocaAccesso, sha256 } from "./comuni.ts";
import { STRUMENTI } from "./strumenti.ts";

/**
 * Riscaldamento. La prima volta che una funzione gira, il motore la deve tradurre: con poche richieste al
 * giorno il server riparte quasi sempre da zero e quella traduzione portava la prima richiesta a 10 ms di
 * CPU, il limite del piano gratuito. Il tempo di avvio invece ha un limite suo (1 secondo): qui si fa un
 * giro a vuoto di ogni strumento con dati inventati e un database finto. Non legge né scrive nulla di vero.
 * Misurato su Cloudflare: prima richiesta da 10 a 3-6 ms, avvio 25-45 ms.
 */
export const ESEMPI: Record<string, Record<string, unknown>> = {
  leggi_giorno: { data: "2026-01-01", tutti_i_nutrienti: true },
  leggi_obiettivi: {},
  cerca_cibo: { testo: "è buono", dettagli: true },
  leggi_ricetta: { ricetta: "Così" },
  esporta_csv: {},
  stato_comandi: { limite: 5 },
  aggiungi_al_diario: {
    voci: [
      { data: "ieri", pasto: "Pranzo", cibo: "prodotto:1", quantita: 2, unita: "g" },
      { pasto: "pasto:1", manuale: { nome: "x", nutrienti: { energia_kcal: 1, proteine_g: 1 } } },
    ],
  },
  modifica_voce: { voce: "voce:1", nome: "x", quantita: 1, unita: "porzione", pasto: "Pranzo", data: "oggi" },
  elimina_voce: { voce: "voce:1", nome: "x" },
  crea_prodotto: { nome: "x", marca: "y", nutrienti: { energia_kcal: 1, proteine_g: 1, carboidrati_g: 1, grassi_g: 1 } },
  modifica_prodotto: { prodotto: "prodotto:1", nota: null, nutrienti: { sale_g: null } },
  importa_csv: { csv: "Name\nx" },
  crea_ricetta: { nome: "x", porzioni: 1, nota: "y", ingredienti: [{ cibo: "prodotto:1", quantita: 1, unita: "g" }] },
  modifica_ricetta: { ricetta: "ricetta:1", porzioni: 1, ingredienti: [{ cibo: "prodotto:1", quantita: 1, unita: "g" }] },
  imposta_obiettivi: { energia_kcal: 1, percentuali: { proteine: 20, carboidrati: 50, grassi: 30 }, altri: { fibre_g: 1 } },
};

const ORIGINE = "https://riscaldamento.invalid";
const valori = { energia_kcal: 1, proteine_g: 1, fibre_g: 1 };
const giorni = ["lunedi", "martedi", "mercoledi", "giovedi", "venerdi", "sabato", "domenica"];
const GIORNO = JSON.stringify({ voci: [{ riferimento: "voce:1", pasto: 1, nome: "x", valori }], totali: valori, parziali: ["sale_g"] });
const OBIETTIVI = JSON.stringify({ giorni: Object.fromEntries(giorni.map((g) => [g, { valori }])) });

type Riga = Record<string, unknown>;

/** Un database che risponde sempre le stesse righe inventate, senza rete. */
function databaseFinto(comune: Riga): D1Database {
  const righe = (sql: string): Riga[] => {
    if (sql.includes("SELECT 'telefono', nome")) return [{ chiave: "telefono", valore: "x" }, { chiave: "copia_ora", valore: "1" }];
    if (sql.includes("tipo = 'info'")) return [{ tipo: "info", json: '{"fuso":"Europe/Rome"}' }, { tipo: "pasti", json: '[{"id":1,"nome":"Pranzo"}]' }];
    if (sql.includes("chiave = ?1") && sql.includes("'obiettivi'")) return [{ tipo: "giorno", json: GIORNO }, { tipo: "obiettivi", json: OBIETTIVI }];
    return [comune];
  };
  const istruzione = (sql: string): Riga => ({
    bind: () => istruzione(sql),
    first: async () => righe(sql)[0],
    all: async () => ({ results: righe(sql) }),
    run: async () => ({ results: [], meta: { changes: 1 } }),
    risultati: () => ({ results: righe(sql) }),
  });
  return {
    prepare: istruzione,
    batch: async (elenco: { risultati: () => unknown }[]) => elenco.map((i) => i.risultati()),
  } as unknown as D1Database;
}

/** All'avvio non si possono creare Request vere: basta un oggetto con ciò che il server usa. */
function richiestaFinta(percorso: string, corpo: string, tipo: string, chiave: string): Request {
  const intestazioni: Record<string, string> = {
    authorization: `Bearer ${chiave}`, "content-type": tipo, "content-length": String(corpo.length), "mcp-protocol-version": "2025-11-25",
  };
  const headers = { get: (n: string) => intestazioni[n.toLowerCase()] ?? null, has: (n: string) => n.toLowerCase() in intestazioni };
  return { url: ORIGINE + percorso, method: "POST", headers, body: {}, text: async () => corpo } as unknown as Request;
}

/** Con pochi passaggi in più il motore ricorda anche la forma dei dati. */
const GIRI = 3;

/** Prepara il tratto di codice che parla col database vero. All'avvio la rete è vietata: la domanda non parte. */
function riscaldaDatabase(db: D1Database): void {
  const domanda = db.prepare("SELECT ?1 AS uno").bind(1);
  for (const prova of [() => db.batch([domanda, domanda]), () => domanda.first(), () => domanda.all(), () => domanda.run()]) {
    try { void prova().catch(() => {}); } catch { /* previsto */ }
  }
}

export async function riscalda(smista: (richiesta: Request, env: Env) => Promise<Response>, db?: D1Database): Promise<void> {
  try {
    if (db) riscaldaDatabase(db);
    const env = { CODICE_ACCESSO: "codice-finto-usato-solo-per-il-riscaldamento" } as Env;
    const chiave = await firmaChiave(env, "chiave-finta-del-riscaldamento-1");
    env.DB = databaseFinto({
      impronta: await sha256(chiave), epoca: await epocaAccesso(env), scade: Number.MAX_SAFE_INTEGER, famiglia: "x", cliente: "x",
      sostituisce: null, chiuso: null, copia: "x", json: '{"nome":"x"}', testo: "[]", csv: "x", n: 1, totale: 1, nome: "x", data: "2026-01-01",
      rif: "prodotto:1", liquido: 0, porzione: 1, confezione: 1, chiave: "1", id: "aaaaaaaaaa", strumento: "x", riassunto: "x",
      stato: "applicato", esito: '{"messaggio":"x"}', creato: 1, concluso: 1,
    });
    const giro = async (percorso: string, corpo: string, tipo = "application/json"): Promise<void> => {
      // Creare la risposta all'avvio è vietato: il giro finisce lì, quando il resto è già stato tradotto.
      try { await smista(richiestaFinta(percorso, corpo, tipo, chiave), env); } catch { /* previsto */ }
    };
    const mcp = (method: string, params: unknown) => giro("/mcp", JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }));
    for (let i = 0; i < GIRI; i++) {
      await mcp("initialize", { protocolVersion: "2025-11-25" });
      await mcp("tools/list", {});
      for (const { name } of STRUMENTI) await mcp("tools/call", { name, arguments: ESEMPI[name] });
      await giro("/token", "grant_type=refresh_token&refresh_token=x&client_id=x", "application/x-www-form-urlencoded");
      await giro("/app/copia?copia=x", '{"documenti":[],"elimina":[]}');
      await giro("/app/conferma", '{"epoca":"x","esiti":[]}');
    }
  } catch { /* Il riscaldamento è solo un anticipo: se non riesce, il server funziona lo stesso. */ }
}
