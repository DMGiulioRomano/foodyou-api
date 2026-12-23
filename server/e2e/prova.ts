// Prova completa: server vero in locale, app vera nell'emulatore, client MCP ufficiale come Claude.
// Si avvia con strumenti/prova-completa.sh. Solo dati inventati; risultati in prove/.
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { appendFileSync, createWriteStream, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as attendi } from "node:timers/promises";
import { Worker } from "node:worker_threads";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { chiama as chiamaCon, codiceTelefono, collegaClaude, gestione } from "../test/aiuti.ts";
import { GUASTI } from "./mediatore.ts";

const radice = new URL("../..", import.meta.url).pathname;
const prove = join(radice, "prove");
const PORTA = 8787; // server vero
const PORTA_TELEFONO = 8788; // in mezzo tra telefono e server, per far cadere la rete a comando
const URL_SERVER = `http://localhost:${PORTA}`;
const CODICE = randomBytes(32).toString("base64url");
const PACCHETTO = process.env.PACCHETTO!;
const DATI = `/data/data/${PACCHETTO}`;
mkdirSync(prove, { recursive: true });

const scrivi = (testo: string) => {
  console.log(testo);
  appendFileSync(join(prove, "riepilogo.txt"), testo + "\n");
};
const pretendi = (vero: unknown, messaggio: string) => {
  if (!vero) throw new Error(messaggio);
};
const uguali = (trovato: unknown, atteso: unknown, cosa: string) =>
  pretendi(JSON.stringify(trovato) === JSON.stringify(atteso), `${cosa}: trovato ${JSON.stringify(trovato)}, atteso ${JSON.stringify(atteso)}`);

// ---------------------------------------------------------------- telefono

const adb = (...a: string[]) => execFileSync("adb", a, { encoding: "utf8", maxBuffer: 256e6, timeout: 120_000 });
const shell = (comando: string) => adb("shell", comando).trim();
const provaShell = (comando: string) => {
  try {
    return shell(comando);
  } catch {
    return "";
  }
};
const schermo = (...a: string[]) => execFileSync("python3", [join(radice, "strumenti/schermo.py"), ...a], { encoding: "utf8", timeout: 180_000 }).trim();
const scatta = (nome: string) => schermo("scatta", join(prove, `${nome}.png`));
const testi = () => schermo("testi").split("\n");
const pid = () => provaShell(`pidof ${PACCHETTO}`);
const uccidi = () => {
  const p = pid();
  if (p) provaShell(`kill -9 ${p}`);
};
const attivita = shell(`cmd package resolve-activity --brief -c android.intent.category.LAUNCHER ${PACCHETTO}`).split("\n").at(-1)!.trim();
const apri = () => shell(`am start -W -n ${attivita}`);
/** Poi aspetta: se si riapre prima che Android l'abbia fermata, l'app non si accorge di essere tornata visibile. */
const riduci = () => shell("input keyevent KEYCODE_HOME; sleep 2");

/** Aspetta un testo; se non si vede, torna in cima e scorre tutta la schermata. */
function vedi(regex: string, secondi = 8): string {
  try {
    return schermo("aspetta", regex, String(secondi));
  } catch {
    for (let i = 0; i < 3; i++) shell("input swipe 540 700 540 2000 150");
  }
  for (let i = 0; ; i++) {
    try {
      return schermo("aspetta", regex, "3");
    } catch (e) {
      if (i === 8) throw e;
      shell("input swipe 540 1700 540 900 400");
    }
  }
}
const tocca = (regex: string) => {
  vedi(regex);
  return schermo("tocca", regex, "10");
};

/** Legge il database vero dell'app, compreso ciò che è ancora nel file -wal. */
function database<T>(leggi: (db: DatabaseSync) => T): T {
  for (let i = 0; ; i++) {
    const cartella = mkdtempSync(join(tmpdir(), "db-"));
    try {
      for (const f of ["", "-wal", "-shm"]) {
        const contenuto = execFileSync("adb", ["exec-out", `cat ${DATI}/databases/open_source_database.db${f} 2>/dev/null`], { maxBuffer: 256e6, timeout: 30_000, killSignal: "SIGKILL" });
        if (contenuto.length) writeFileSync(join(cartella, `d.db${f}`), contenuto);
      }
      const db = new DatabaseSync(join(cartella, "d.db"));
      try {
        return leggi(db);
      } finally {
        db.close();
      }
    } catch (e) {
      if (i >= 4) throw e; // copiato mentre l'app scriveva, o adb non ha più risposto
    }
  }
}
const conta = (sql: string, ...v: (string | number)[]) => database((db) => Number(Object.values(db.prepare(sql).get(...v)!)[0]));

// ---------------------------------------------------------------- rete tra telefono e server

type Guasto = (typeof GUASTI)[number];
const comandi = new Int32Array(new SharedArrayBuffer(12)); // guasto, ritardo, richieste viste
const rete = {
  get guasto(): Guasto {
    return GUASTI[Atomics.load(comandi, 0)]!;
  },
  set guasto(g: Guasto) {
    Atomics.store(comandi, 0, GUASTI.indexOf(g));
  },
  set ritardo(ms: number) {
    Atomics.store(comandi, 1, ms);
  },
  get richieste() {
    return Atomics.load(comandi, 2);
  },
};
const mediatore = new Worker(new URL("./mediatore.ts", import.meta.url), { workerData: { comandi, da: PORTA_TELEFONO, a: PORTA, pacchetto: PACCHETTO } });
// L'attesa va preparata subito: il segnale arriva prima che il server sia acceso.
const mediatorePronto = new Promise((ok, no) => mediatore.once("message", ok).once("error", no));

// ---------------------------------------------------------------- server

const memoria = mkdtempSync(join(tmpdir(), "d1-"));
const segreto = join(memoria, "segreto.env");
writeFileSync(segreto, `CODICE_ACCESSO=${CODICE}\n`, { mode: 0o600 });
const ambiente = { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false", NO_COLOR: "1" };
const wrangler = join(radice, "server/node_modules/.bin/wrangler");
execFileSync(wrangler, ["d1", "migrations", "apply", "DB", "--local", "--persist-to", memoria], { cwd: join(radice, "server"), env: ambiente, stdio: "ignore" });
const serverVero = spawn(wrangler, ["dev", "e2e/ingresso.ts", "--port", String(PORTA), "--local", "--persist-to", memoria, "--env-file", segreto, "--show-interactive-dev-session=false"], {
  cwd: join(radice, "server"), env: ambiente, stdio: ["ignore", "pipe", "pipe"], detached: true,
});
const registroServer = createWriteStream(join(prove, "server.txt"));
serverVero.stdout.pipe(registroServer);
serverVero.stderr.pipe(registroServer);
for (let i = 0; ; i++) {
  try {
    if ((await fetch(URL_SERVER)).status === 200) break;
  } catch { /* non ancora pronto */ }
  if (i > 60) throw new Error("wrangler dev non parte");
  await attendi(1000);
}
await mediatorePronto;

// ---------------------------------------------------------------- Claude

let client: Client;
const chiama = (nome: string, a: Record<string, unknown> = {}) => chiamaCon(client, nome, a);
const provati = new Set<string>();
async function leggi(nome: string, a: Record<string, unknown> = {}) {
  const r = await chiama(nome, a);
  pretendi(!r.errore, `${nome}: ${r.testo}`);
  provati.add(nome);
  return r;
}
async function manda(nome: string, a: Record<string, unknown>) {
  const r = await chiama(nome, a);
  pretendi(!r.errore, `${nome}: ${r.testo}`);
  uguali(r.dati.stato, "in_coda", `${nome} risponde`);
  return r.dati as { id: string; riferimento?: string };
}
const stato = async (id: string) => (await chiama("stato_comandi", { id })).dati.comandi[0] as { stato: string; esito?: any };

/** Riapre l'app (che sincronizza all'apertura) e aspetta l'esito dei comandi. */
async function applica(ids: string[], comeRiaprire = () => { riduci(); apri(); }) {
  comeRiaprire();
  const esiti = [];
  for (const id of ids) esiti.push(await attesa(id));
  return esiti;
}
async function attesa(id: string, secondi = 60) {
  for (let i = 0; i < secondi; i++) {
    const s = await stato(id);
    if (s.stato !== "in_coda") return s;
    await attendi(1000);
  }
  throw new Error(`il comando ${id} è ancora in coda dopo ${secondi} s; schermata: ${testi().join(" | ").slice(0, 600)}`);
}
/** Manda un comando di scrittura, lo fa applicare e controlla che sia riuscito. */
async function esegui(nome: string, a: Record<string, unknown>) {
  const { id } = await manda(nome, a);
  const [s] = await applica([id]);
  uguali(s!.stato, "applicato", `${nome} (${JSON.stringify(s!.esito)})`);
  provati.add(nome);
  return s!.esito;
}
const giorno = async (data = "oggi") => (await leggi("leggi_giorno", { data })).dati;
const tutteLeVoci = (g: any): any[] => g.pasti.flatMap((p: any) => p.voci.map((v: any) => ({ ...v, pasto: p.pasto ?? p.nome })));

// ---------------------------------------------------------------- scenari

let falliti = 0;
async function prova(nome: string, fai: () => Promise<string | void>) {
  const inizio = Date.now();
  try {
    const nota = await fai();
    scrivi(`OK      ${nome}${nota ? ` — ${nota}` : ""} (${((Date.now() - inizio) / 1000).toFixed(1)} s)`);
  } catch (e) {
    falliti++;
    rete.guasto = "niente";
    scrivi(`ERRORE  ${nome}: ${(e as Error).message.slice(0, 1500)}`);
    try {
      scatta(`errore-${falliti}`);
    } catch { /* lo screenshot è solo un aiuto */ }
  }
}

async function collegaTelefono() {
  const testo = await codiceTelefono(URL_SERVER, CODICE);
  // Se l'emulatore è lento Android scarta parte dei tasti: si preme Collega solo con il testo intero.
  for (let i = 0; ; i++) {
    tocca("^Incolla$");
    tocca("^Testo sotto il codice QR$");
    await attendi(1500);
    for (const pezzo of testo.match(/.{1,12}/g)!) shell(`input text '${pezzo}'`);
    let intero = false;
    for (let s = 0; s < 5 && !intero; s++) intero = testi().includes(testo);
    if (intero) break;
    pretendi(i < 3, "l'emulatore non riesce a scrivere il codice per intero");
    scrivi(`        (codice scritto solo in parte dall'emulatore, tentativo ${i + 1})`);
    tocca("^Annulla$");
  }
  tocca("^Collega$");
  schermo("aspetta", "^Collegato$", "60");
}

try {
  await prova("il telefono si collega con il testo del codice QR e invia tutti i dati", async () => {
    adb("reverse", `tcp:${PORTA}`, `tcp:${PORTA_TELEFONO}`);
    apri();
    schermo("aspetta", "^Colazione$", "90");
    scatta("01-dati-inventati");
    tocca("^Go to settings$");
    tocca("^Claude$");
    schermo("aspetta", "^Non collegato$");
    scatta("02-non-collegato");
    await collegaTelefono();
    client = (await collegaClaude(URL_SERVER, CODICE)).client as Client;
    for (let i = 0; ; i++) {
      const r = await chiama("cerca_cibo", { tipo: "ricetta" });
      if (!r.errore && r.dati.trovati === 40) break;
      pretendi(i < 60, `le ricette non arrivano: ${r.testo.slice(0, 300)}`);
      await attendi(1000);
    }
    schermo("aspetta", "^Ultima sincronizzazione: (?!mai)", "60");
    scatta("03-collegato");
    return `${rete.richieste} richieste dal telefono`;
  });
  pretendi(falliti === 0, "senza collegamento il resto non si può provare");

  await prova("leggi_giorno mostra le voci normali e quelle a mano, come nel database del telefono", async () => {
    const giorni = database((db) => db.prepare(`SELECT epochDay AS g, sum(n) AS n FROM (SELECT epochDay, 1 AS n FROM Measurement UNION ALL SELECT dateEpochDay, 1 FROM ManualDiaryEntry) GROUP BY 1`).all()) as { g: number; n: number }[];
    uguali(giorni.length, 60, "giorni di diario");
    for (const { g, n } of giorni.slice(-6)) {
      const data = new Date(g * 86400_000).toISOString().slice(0, 10);
      uguali(tutteLeVoci(await giorno(data)).length, n, `voci del ${data}`);
    }
    const conManuale = giorni.find((x) => x.g % 3 === 0)!.g;
    const g = await giorno(new Date(conManuale * 86400_000).toISOString().slice(0, 10));
    pretendi(tutteLeVoci(g).some((v) => v.nome === 'Cena fuori "da Zoë"'), "manca la voce inserita a mano");
    pretendi(g.obiettivi && g.copia, "mancano obiettivi o ora della copia");
    // Un giorno di soli prodotti si può ricalcolare con una somma.
    const atteso = database((db) => db.prepare(`SELECT m.epochDay AS g, sum(p.energy * m.quantity / 100) AS kcal FROM Measurement m LEFT JOIN DiaryProduct p ON p.id = m.productId
      WHERE m.epochDay NOT IN (SELECT dateEpochDay FROM ManualDiaryEntry) GROUP BY 1 HAVING count(m.recipeId) = 0 LIMIT 1`).get()) as { g: number; kcal: number };
    const letto = await giorno(new Date(atteso.g * 86400_000).toISOString().slice(0, 10));
    const kcal = letto.totali.energia_kcal as number;
    pretendi(Math.abs(kcal - atteso.kcal) < 0.2, `energia ${kcal}, dal database ${atteso.kcal}`);
    return `totale ricalcolato: ${kcal} kcal`;
  });

  await prova("leggi_obiettivi, cerca_cibo, leggi_ricetta e stato_comandi", async () => {
    const o = (await leggi("leggi_obiettivi")).dati;
    uguali(o.obiettivi.giorni.lunedi.valori.energia_kcal, 2000, "obiettivo");
    uguali((await leggi("cerca_cibo", { tipo: "prodotto" })).dati.trovati, 60, "prodotti");
    const caffe = (await leggi("cerca_cibo", { testo: "caffe" })).dati;
    pretendi(caffe.trovati >= 1 && caffe.risultati[0].nome.startsWith("Caffè"), "ricerca senza accenti");
    const r = (await leggi("leggi_ricetta", { ricetta: "Pollo brasato ai porri" })).dati.ricetta;
    uguali(r.nota.length, 1200, "lunghezza della nota");
    pretendi(r.nota.includes("\n") && r.nota.includes('"non bollire" ·'), "nota su più righe");
    uguali(r.ingredienti.length, conta("SELECT count(*) FROM RecipeIngredient WHERE recipeId = 1"), "ingredienti");
    pretendi(Array.isArray((await leggi("stato_comandi")).dati.comandi), "stato_comandi");
  });

  await prova("aggiungi_al_diario: più voci insieme, si vedono nell'app", async () => {
    const suggerimenti = conta("SELECT count(*) FROM MeasurementSuggestion");
    const prodotto = (await leggi("cerca_cibo", { testo: "riso" })).dati.risultati[0];
    const { id } = await manda("aggiungi_al_diario", {
      voci: [
        { pasto: "Pranzo", cibo: "ricetta:1", quantita: 1, unita: "porzione" },
        { pasto: "Pranzo", cibo: prodotto.riferimento, quantita: 80, unita: "g" },
        { pasto: "Cena", manuale: { nome: 'Gelato "artigianale" · così', nutrienti: { energia_kcal: 210, proteine_g: 4 } } },
      ],
    });
    const prima = await giorno();
    pretendi(prima.comandi_in_attesa.some((c: any) => c.id === id), "la lettura non elenca il comando in attesa");
    pretendi(!tutteLeVoci(prima).some((v) => v.nome === "Pollo brasato ai porri"), "risulta già nel diario prima di essere applicato");
    const [s] = await applica([id]);
    uguali(s!.stato, "applicato", JSON.stringify(s!.esito));
    provati.add("aggiungi_al_diario");
    const voci = tutteLeVoci(await giorno());
    for (const nome of ["Pollo brasato ai porri", 'Gelato "artigianale" · così']) pretendi(voci.some((v) => v.nome === nome), `manca ${nome}`);
    await attendi(2000);
    uguali(conta("SELECT count(*) FROM MeasurementSuggestion"), suggerimenti + 2, "suggerimenti di quantità");
    shell("input keyevent KEYCODE_BACK");
    shell("input keyevent KEYCODE_BACK");
    vedi("^Pollo brasato ai porri$");
    scatta("04-pranzo-registrato-da-claude");
  });

  await prova("modifica_voce ed elimina_voce", async () => {
    let v = tutteLeVoci(await giorno()).find((x) => x.nome === "Pollo brasato ai porri");
    await esegui("modifica_voce", { voce: v.riferimento, nome: v.nome, quantita: 2, unita: "porzione", pasto: "Cena" });
    v = tutteLeVoci(await giorno()).find((x) => x.nome === "Pollo brasato ai porri");
    uguali([v.quantita, v.unita, v.pasto], [2, "porzione", "Cena"], "voce modificata");
    const g = tutteLeVoci(await giorno()).find((x) => x.nome.startsWith("Gelato"));
    await esegui("modifica_voce", { voce: g.riferimento, nome: g.nome, manuale: { nome: "Gelato piccolo", nutrienti: { energia_kcal: 120 } } });
    vedi("^Gelato piccolo$");
    scatta("05-voci-modificate");
    await esegui("elimina_voce", { voce: g.riferimento, nome: "Gelato piccolo" });
    pretendi(!tutteLeVoci(await giorno()).some((x) => x.nome.startsWith("Gelato")), "la voce c'è ancora");
    uguali(conta("SELECT count(*) FROM ManualDiaryEntry WHERE name LIKE 'Gelato%'"), 0, "voci nel database");
  });

  await prova("crea_prodotto, crea_ricetta con prodotti in coda e registrazione nello stesso lotto", async () => {
    const p = await manda("crea_prodotto", { nome: 'Farina "00" · bio', marca: "Molino d'Oro", peso_porzione: 50, nutrienti: { energia_kcal: 340, proteine_g: 11, vitamina_c_mg: 1.5 } });
    const l = await manda("crea_prodotto", { nome: "Acqua frizzante", liquido: true, nutrienti: { energia_kcal: 0 } });
    const r = await manda("crea_ricetta", {
      nome: "Focaccia · perché sì", porzioni: 4, nota: "Prima riga\nSeconda «riga»",
      ingredienti: [{ cibo: p.riferimento, quantita: 500, unita: "g" }, { cibo: l.riferimento, quantita: 300, unita: "ml" }, { cibo: "ricetta:2", quantita: 1, unita: "porzione" }],
    });
    const v = await manda("aggiungi_al_diario", { voci: [{ pasto: "Merenda · spuntino", cibo: r.riferimento, quantita: 1, unita: "porzione" }] });
    for (const s of await applica([p.id, l.id, r.id, v.id])) uguali(s.stato, "applicato", JSON.stringify(s.esito));
    provati.add("crea_prodotto").add("crea_ricetta");
    const letta = (await leggi("leggi_ricetta", { ricetta: "Focaccia · perché sì" })).dati.ricetta;
    uguali([letta.porzioni, letta.nota, letta.ingredienti.length], [4, "Prima riga\nSeconda «riga»", 3], "ricetta");
    vedi("^Focaccia · perché sì$");
    scatta("06-ricetta-creata-da-claude");
  });

  await prova("modifica_prodotto e modifica_ricetta non cambiano i giorni già registrati", async () => {
    const prima = (await giorno()).totali.energia_kcal;
    const p = (await leggi("cerca_cibo", { testo: "farina 00" })).dati.risultati[0];
    await esegui("modifica_prodotto", { prodotto: p.riferimento, marca: null, nutrienti: { energia_kcal: 360, vitamina_c_mg: null } });
    const dopo = (await leggi("cerca_cibo", { testo: "farina 00", dettagli: true })).dati.risultati[0];
    uguali([dopo.marca ?? null, dopo.per_100.energia_kcal, dopo.per_100.proteine_g, "vitamina_c_mg" in dopo], [null, 360, 11, false], "prodotto");
    const focaccia = (await leggi("leggi_ricetta", { ricetta: "Focaccia · perché sì" })).dati.ricetta.riferimento;
    await esegui("modifica_ricetta", { ricetta: focaccia, porzioni: 8 });
    uguali((await leggi("leggi_ricetta", { ricetta: "Focaccia · perché sì" })).dati.ricetta.porzioni, 8, "porzioni");
    uguali((await giorno()).totali.energia_kcal, prima, "totale di oggi");
  });

  await prova("imposta_obiettivi", async () => {
    await esegui("imposta_obiettivi", { energia_kcal: 1850, altri: { fibre_g: 33 } });
    const v = (await leggi("leggi_obiettivi")).dati.obiettivi.giorni.domenica.valori;
    uguali([v.energia_kcal, v.fibre_g], [1850, 33], "obiettivi");
    uguali((await giorno()).obiettivi.energia_kcal?.obiettivo ?? null, 1850, "obiettivo nel giorno");
    vedi("/ 1.?850 kcal");
    scatta("07-obiettivi-nella-schermata-principale");
  });

  await prova("una voce inesistente dà errore e non blocca i comandi successivi", async () => {
    const a = await manda("modifica_voce", { voce: "voce:999999", nome: "Fantasma", quantita: 1, unita: "g" });
    const b = await manda("elimina_voce", { voce: "manuale:999999", nome: "Fantasma" });
    const c = await manda("aggiungi_al_diario", { voci: [{ pasto: "Colazione", manuale: { nome: "Dopo l'errore", nutrienti: { energia_kcal: 10 } } }] });
    const [x, y, z] = await applica([a.id, b.id, c.id]);
    uguali([x!.stato, x!.esito.codice, y!.stato, y!.esito.codice, z!.stato], ["rifiutato", "voce_inesistente", "rifiutato", "voce_inesistente", "applicato"], "esiti");
    pretendi(pid(), "l'app si è chiusa");
    vedi("^Dopo l'errore$");
    return x!.esito.messaggio;
  });

  await prova("se una voce non è valida, il lotto non aggiunge niente", async () => {
    const quante = () => conta("SELECT (SELECT count(*) FROM Measurement) + (SELECT count(*) FROM ManualDiaryEntry)");
    const prima = quante();
    const doppione = await manda("crea_prodotto", { nome: "Acqua frizzante", liquido: true, nutrienti: { energia_kcal: 1 } });
    const lotto = await manda("aggiungi_al_diario", {
      voci: [{ pasto: "Cena", cibo: "ricetta:1", quantita: 1, unita: "porzione" }, { pasto: "Cena", cibo: doppione.riferimento, quantita: 200, unita: "ml" }],
    });
    const [d, l] = await applica([doppione.id, lotto.id]);
    uguali([d!.stato, l!.stato], ["rifiutato", "rifiutato"], "esiti");
    uguali(quante(), prima, "voci nel diario");
    return l!.esito.messaggio;
  });

  await prova("esporta_csv e importa_csv: nessun doppione, virgolette e accenti intatti", async () => {
    const esporta = async () => {
      let testo = "";
      let da: number | undefined;
      do {
        const r = await leggi("esporta_csv", da === undefined ? {} : { continua_da: da });
        testo += (testo && !testo.endsWith("\n") ? "\n" : "") + r.altri.join("");
        da = r.dati.continua_da;
      } while (da !== undefined);
      return testo;
    };
    const prodotti = conta("SELECT count(*) FROM Product");
    const csv = await esporta();
    pretendi(csv.includes('"Farina ""00"" · bio"') && csv.includes('"Cascina ""Finta"""') && csv.includes("Caffè"), "virgolette o accenti persi nell'esportazione");
    writeFileSync(join(prove, "esportazione.csv"), csv);
    let e = await esegui("importa_csv", { csv });
    uguali([e.aggiunti, e.saltati, e.errori], [0, prodotti, 0], "reimportazione");
    uguali(conta("SELECT count(*) FROM Product"), prodotti, "prodotti dopo la reimportazione");
    uguali(await esporta(), csv, "seconda esportazione");
    e = await esegui("importa_csv", { csv: 'Name,Brand,Note,Energy (kcal)\n"Pâté ""speciale"", ricco",L\'Àncora,"riga 1\nriga 2 «è»",310\nAcqua frizzante,,,0\n,Senza nome,,1\n' });
    uguali(e.righe.map((r: any) => r.esito), ["aggiunto", "saltato", "errore"], "esito riga per riga");
    const p = database((db) => db.prepare("SELECT name, brand, note, energy FROM Product ORDER BY id DESC LIMIT 1").get()) as any;
    uguali({ ...p }, { name: 'Pâté "speciale", ricco', brand: "L'Àncora", note: "riga 1\nriga 2 «è»", energy: 310 }, "prodotto importato");
    return `${prodotti} prodotti esportati e reimportati`;
  });

  await prova("app interrotta tra scrittura e conferma: niente doppioni né perdite", async () => {
    const note: string[] = [];
    const casi: [Guasto, number][] = [["uccidi prima della conferma", 0], ["uccidi dopo la conferma", 0], ...[0, 300, 500, 700, 900, 1100, 1300, 1600, 2000].map((ms): [Guasto, number] => ["uccidi mentre applica", ms])];
    for (const [i, [tipo, ms]] of casi.entries()) {
      const nome = `Interruzione ${i}`;
      // L'app sincronizza da sola 3 secondi dopo ogni modifica: con la rete accesa potrebbe ritirare
      // i comandi appena accodati prima che il guasto sia pronto.
      rete.guasto = "spenta";
      const righe = Array.from({ length: 150 }, (_, n) => `Lotto ${i} riga ${n},${n}`).join("\n");
      const grande = await manda("importa_csv", { csv: `Name,Energy (kcal)\n${righe}` });
      const voci = await manda("aggiungi_al_diario", { voci: [1, 2, 3].map((n) => ({ pasto: "Cena", manuale: { nome: `${nome}.${n}`, nutrienti: { energia_kcal: n } } })) });
      riduci();
      rete.ritardo = ms;
      rete.guasto = tipo;
      const processo = pid();
      apri();
      for (let s = 0; rete.guasto !== "spenta"; s++) {
        pretendi(s < 60, `il guasto "${tipo}" non è scattato`);
        await attendi(500);
      }
      await attendi(1000);
      pretendi(!pid().split(" ").includes(processo), `il processo è sopravvissuto a "${tipo}"`);
      const scritte = [conta("SELECT count(*) FROM Product WHERE name LIKE ?", `Lotto ${i} riga %`), conta("SELECT count(*) FROM ManualDiaryEntry WHERE name LIKE ?", `${nome}.%`)];
      pretendi([0, 150].includes(scritte[0]!) && [0, 3].includes(scritte[1]!), `modifica a metà: ${scritte.join(" e ")}`);
      if (tipo !== "uccidi mentre applica") {
        uguali(scritte, [150, 3], "scritto prima dell'interruzione");
        uguali((await stato(voci.id)).stato, tipo === "uccidi dopo la conferma" ? "applicato" : "in_coda", "stato sul server dopo l'interruzione");
      }
      shell(`am force-stop ${PACCHETTO}`);
      rete.guasto = "niente";
      for (const s of await applica([grande.id, voci.id], apri)) uguali(s.stato, "applicato", JSON.stringify(s.esito));
      uguali(
        [conta("SELECT count(*) FROM Product WHERE name LIKE ?", `Lotto ${i} riga %`), conta("SELECT count(*) FROM ManualDiaryEntry WHERE name LIKE ?", `${nome}.%`)],
        [150, 3], `dopo la riapertura (${tipo})`,
      );
      uguali(tutteLeVoci(await giorno()).filter((v) => v.nome.startsWith(`${nome}.`)).length, 3, "voci lette da Claude");
      note.push(`${tipo}${ms || tipo === "uccidi mentre applica" ? ` +${ms} ms` : ""}: alla chiusura ${scritte.join("+")}`);
    }
    pretendi(note.some((n) => /mentre applica.*(150|0)\+(3|0)$/.test(n)) && new Set(note.map((n) => n.split("chiusura ")[1])).size > 1, "nessuna interruzione ha colpito la scrittura");
    return note.join("; ");
  });

  await prova("una modifica fatta a mano nell'app arriva a Claude da sola", async () => {
    vedi("^Dopo l'errore$");
    tocca("^Dopo l'errore$");
    tocca("^Delete entry$");
    scatta("08-elimino-a-mano");
    tocca("^Delete$");
    for (let i = 0; tutteLeVoci(await giorno()).some((v) => v.nome === "Dopo l'errore"); i++) {
      pretendi(i < 40, "la voce eliminata a mano è ancora nella copia");
      await attendi(1000);
    }
  });

  await prova("senza server l'app funziona e poi recupera in background, da chiusa", async () => {
    rete.guasto = "spenta";
    const { id } = await manda("aggiungi_al_diario", { voci: [{ pasto: "Colazione", manuale: { nome: "Arrivata da sola", nutrienti: { energia_kcal: 77 } } }] });
    riduci();
    apri();
    schermo("aspetta", "^Colazione$", "30");
    await attendi(5000);
    uguali((await stato(id)).stato, "in_coda", "comando con la rete spenta");
    pretendi(pid(), "l'app si è chiusa");
    riduci();
    await attendi(3000);
    uccidi();
    rete.guasto = "niente";
    const inizio = Date.now();
    uguali((await attesa(id, 300)).stato, "applicato", "comando applicato da WorkManager");
    pretendi(!shell("dumpsys activity activities").split("\n").some((r) => /mResumedActivity|ResumedActivity:/.test(r) && r.includes(PACCHETTO)), "l'app era aperta");
    return `applicato ${Math.round((Date.now() - inizio) / 1000)} s dopo, senza aprire l'app`;
  });

  await prova("limite giornaliero del server esaurito: l'app funziona, nessun comando si perde, Claude non dice «fatto»", async () => {
    const finite = async (cosa: "read" | "write" | "") => uguali((await fetch(`${URL_SERVER}/prova/limite?cosa=${cosa}`)).status, 200, "interruttore del limite");
    const voce = (n: number) => ({ voci: [{ pasto: "Colazione", manuale: { nome: `Limite ${n}`, nutrienti: { energia_kcal: 11 } } }] });
    const quante = (n: number) => conta("SELECT count(*) FROM ManualDiaryEntry WHERE name = ?", `Limite ${n}`);
    const nonFatto = async (nome: string, a: Record<string, unknown> = {}) => {
      const r = await chiama(nome, a);
      pretendi(r.errore && /^NON (FATTO|RIUSCITO): .*l'una di notte/.test(r.testo), `${nome} a limite esaurito risponde: ${r.testo.slice(0, 300)}`);
    };
    const inCopia = async (n: number) => tutteLeVoci(await giorno()).filter((v) => v.nome === `Limite ${n}`).length;
    await esegui("aggiungi_al_diario", voce(1));
    try {
      // Letture finite: il server non può consegnare il comando già in coda.
      rete.guasto = "spenta";
      const primo = await manda("aggiungi_al_diario", voce(2));
      await finite("read");
      rete.guasto = "niente";
      const viste = rete.richieste;
      riduci();
      apri();
      vedi("^Limite 1$");
      tocca("^Limite 1$");
      tocca("^Delete entry$");
      tocca("^Delete$");
      await attendi(6000);
      pretendi(rete.richieste > viste, "l'app non ha provato a sincronizzare");
      uguali([quante(1), quante(2)], [0, 0], "eliminata a mano, e comando non ancora arrivato");
      await nonFatto("aggiungi_al_diario", voce(3));
      await nonFatto("leggi_giorno");
      await nonFatto("stato_comandi", { id: primo.id });
      tocca("^Go to settings$");
      tocca("^Claude$");
      vedi("^Collegato$");
      vedi("errore \\(503\\)");
      scatta("13-limite-esaurito");
      await finite("");
      uccidi();
      uguali((await applica([primo.id], apri))[0]!.stato, "applicato", "comando rimasto in coda durante il limite");
      for (let i = 0; await inCopia(1); i++) {
        pretendi(i < 40, "la modifica fatta a mano durante il limite non arriva a Claude");
        await attendi(1000);
      }

      // Scritture finite: il telefono riceve e applica il comando, ma non può confermarlo.
      rete.guasto = "spenta";
      const secondo = await manda("aggiungi_al_diario", voce(4));
      await finite("write");
      rete.guasto = "niente";
      for (let giro = 0; giro < 2; giro++) {
        riduci();
        apri();
        for (let i = 0; quante(4) === 0; i++) {
          pretendi(i < 40, "il telefono non applica il comando");
          await attendi(500);
        }
        await attendi(4000);
        uguali(quante(4), 1, "voci sul telefono senza conferma");
        uguali((await stato(secondo.id)).stato, "in_coda", "comando non confermato");
      }
      await nonFatto("aggiungi_al_diario", voce(3));
      await finite("");
      uguali((await applica([secondo.id]))[0]!.stato, "applicato", "comando confermato dopo il limite");
      uguali([quante(2), quante(3), quante(4)], [1, 0, 1], "voci sul telefono alla fine");
      uguali([await inCopia(2), await inCopia(3), await inCopia(4)], [1, 0, 1], "voci lette da Claude alla fine");
    } finally {
      rete.guasto = "niente";
      await finite("");
    }
  });

  await prova("schermata Claude: ultimi comandi, Sincronizza ora, backup e ripristino", async () => {
    apri();
    vedi("^Arrivata da sola$");
    tocca("^Go to settings$");
    tocca("^Claude$");
    const { id } = await manda("aggiungi_al_diario", { voci: [{ pasto: "Colazione", manuale: { nome: "Prima del ripristino", nutrienti: { energia_kcal: 1 } } }] });
    tocca("^Sincronizza ora$");
    uguali((await attesa(id)).stato, "applicato", "comando");
    vedi("^Aggiunta 1 voce al diario.$");
    scatta("09-ultimi-comandi");
    const righe = conta("SELECT count(*) FROM ManualDiaryEntry");
    uguali(shell(`ls ${DATI}/no_backup/claude/backup`).split("\n").filter((f) => f.trim().endsWith(".db")).length, 5, "backup conservati");
    // I backup stanno in fondo: ci si va fino in fondo, così il pulsante non resta sotto la barra di Android.
    for (let i = 0; i < 8; i++) shell("input swipe 540 1700 540 500 200");
    schermo("tocca", "^Ripristina$", "10");
    scatta("10-conferma-ripristino");
    schermo("aspetta", "^Ripristinare questo backup", "10");
    const prima = pid();
    schermo("tocca", "^Ripristina$", "10");
    // Si chiude da sola e la si riapre a mano: il ripristino si completa all'apertura.
    for (let i = 0; pid() === prima; i++) {
      pretendi(i < 40, "dopo Ripristina l'app non si chiude");
      await attendi(250);
    }
    apri();
    schermo("aspetta", "^Colazione$", "60");
    uguali(conta("SELECT count(*) FROM ManualDiaryEntry"), righe - 1, "voci dopo il ripristino");
    for (let i = 0; tutteLeVoci(await giorno()).some((v) => v.nome === "Prima del ripristino"); i++) {
      pretendi(i < 40, "la copia sul server non segue il ripristino");
      await attendi(1000);
    }
    uguali((await leggi("leggi_obiettivi")).dati.obiettivi.giorni.lunedi.valori.energia_kcal, 1850, "obiettivi dopo il ripristino");
    scatta("11-dopo-il-ripristino");
  });

  await prova("richieste senza autorizzazione, con chiave falsa o malformate vengono rifiutate", async () => {
    const esiti: string[] = [];
    const chiedi = async (nome: string, percorso: string, atteso: number, opzioni: RequestInit = {}) => {
      const r = await fetch(URL_SERVER + percorso, { redirect: "manual", ...opzioni });
      const testo = await r.text();
      uguali(r.status, atteso, nome);
      pretendi(!/brasato|Zoë/.test(testo), `${nome}: la risposta contiene dati`);
      esiti.push(`${nome} ${r.status}`);
    };
    const mcp = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "leggi_giorno", arguments: {} } });
    const finta = { Authorization: `Bearer ${randomBytes(32).toString("base64url")}` };
    await chiedi("MCP senza chiave", "/mcp", 401, { method: "POST", body: mcp });
    await chiedi("MCP con chiave falsa", "/mcp", 401, { method: "POST", body: mcp, headers: finta });
    await chiedi("app senza chiave", "/app/comandi", 401);
    await chiedi("app con chiave falsa", "/app/comandi", 401, { headers: finta });
    await chiedi("collegamento con codice falso", "/app/collega", 403, { method: "POST", body: JSON.stringify({ codice: "x".repeat(43), impronta: "0".repeat(64), nome: "x" }) });
    await chiedi("collegamento malformato", "/app/collega", 400, { method: "POST", body: "{non è json" });
    await chiedi("pagina di gestione con codice falso", "/", 403, { method: "POST", body: new URLSearchParams({ codice: "y".repeat(40), azione: "collega" }) });
    const sbagliato = await chiama("aggiungi_al_diario", { voci: [{ pasto: "Pranzo", cibo: "ricetta:1", quantita: -1, unita: "g" }] });
    pretendi(sbagliato.errore, "argomenti non validi accettati");
    return esiti.join(", ");
  });

  await prova("chiave del telefono revocata: l'app chiede di ricollegarsi e continua a funzionare", async () => {
    uguali((await gestione(URL_SERVER, "scollega_telefono", CODICE)).stato, 200, "revoca");
    pretendi((await chiama("leggi_giorno")).testo.includes("collega"), "senza telefono la lettura deve dirlo");
    riduci();
    apri();
    tocca("^Go to settings$");
    tocca("^Claude$");
    schermo("aspetta", "^Da ricollegare$", "60");
    scatta("12-da-ricollegare");
    await collegaTelefono();
    for (let i = 0; ; i++) {
      const r = await chiama("cerca_cibo", { tipo: "ricetta" });
      if (!r.errore && r.dati.trovati === 41) break;
      pretendi(i < 60, "dopo il nuovo collegamento i dati non tornano");
      await attendi(1000);
    }
  });

  await prova("Claude scollegato dalla pagina di gestione non legge più nulla", async () => {
    uguali((await gestione(URL_SERVER, "scollega_claude", CODICE)).stato, 200, "revoca");
    let risposta = "";
    try {
      risposta = (await chiama("leggi_giorno")).testo;
    } catch (e) {
      return `rifiutato: ${(e as Error).name}`;
    }
    throw new Error(`ha risposto: ${risposta.slice(0, 200)}`);
  });

  await prova("tutti i 15 strumenti sono stati provati", async () => {
    const attesi = ["leggi_giorno", "leggi_obiettivi", "cerca_cibo", "leggi_ricetta", "esporta_csv", "stato_comandi", "aggiungi_al_diario", "modifica_voce", "elimina_voce",
      "crea_prodotto", "modifica_prodotto", "importa_csv", "crea_ricetta", "modifica_ricetta", "imposta_obiettivi"];
    uguali(attesi.filter((n) => !provati.has(n)), [], "strumenti non provati");
    return [...provati].join(", ");
  });

  await prova("nessun dato del diario nei log, nessuna chiusura anomala", async () => {
    const log = adb("logcat", "-d");
    const spie = /brasato|Zoë|Gelato|Focaccia|Interruzione \d|Fantasma|Farina|Lotto \d|Limite \d/;
    const nostri = log.split("\n").filter((r) => spie.test(r));
    pretendi(nostri.length === 0, `nel log del telefono: ${nostri.slice(0, 3).join(" / ").slice(0, 500)}`);
    const righeServer = readFileSync(join(prove, "server.txt"), "utf8");
    pretendi(!spie.test(righeServer) && !righeServer.includes(CODICE), "dati nel log del server");
    pretendi(!log.includes("FATAL EXCEPTION"), "chiusura anomala");
    pretendi(!log.includes(`ANR in ${PACCHETTO}`), "app bloccata");
    return `${log.split("\n").length} righe controllate`;
  });
} catch (e) {
  falliti++;
  scrivi(`ERRORE  ${(e as Error).message}`);
} finally {
  await mediatore.terminate();
  process.kill(-serverVero.pid!);
}
scrivi(falliti ? `PROVA FALLITA: ${falliti} errori` : "PROVA COMPLETA RIUSCITA");
process.exit(falliti ? 1 : 0);
