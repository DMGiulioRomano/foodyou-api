import { chiaveRicevuta, scollegaTelefono } from "./accesso.ts";
import { adesso, casuale, corpoLimitato, type Env, epocaAccesso, limiteGiornaliero, rispostaJson, sha256, testoJson, uguali } from "./comuni.ts";

// Il telefono manda la copia a pezzi. Il server non la interpreta: la passa intera
// al database, che la scompone lì. Così il tempo di calcolo resta minimo.
const MASSIMO_PEZZO = 512 * 1024;
const MASSIMO_ESITI = 1024 * 1024;
const COMANDI_PER_VOLTA = 20;
const CARATTERI_PER_VOLTA = 600_000;
const RIGHE_MANIFESTO = 1000;
const GIORNI_CONSERVAZIONE = 90;

export async function rispondiTelefono(richiesta: Request, env: Env, url: URL): Promise<Response> {
  const operazione = `${richiesta.method} ${url.pathname}`;
  if (operazione === "POST /app/collega") return collega(richiesta, env);

  const chiave = chiaveRicevuta(richiesta);
  const telefono = await env.DB.prepare(
    `SELECT impronta, epoca, (SELECT valore FROM stato WHERE chiave = 'copia_token') AS copia FROM telefono`,
  ).first<{ impronta: string; epoca: string; copia: string | null }>();
  if (
    !chiave || !telefono || telefono.epoca !== (await epocaAccesso(env)) ||
    !(await uguali(await sha256(chiave), telefono.impronta))
  ) {
    return rispostaJson({ errore: "non_autorizzato" }, 401, { "WWW-Authenticate": "Bearer" });
  }
  switch (operazione) {
    case "GET /app/comandi":
      return comandiInCoda(env, telefono.copia);
    case "GET /app/manifesto":
      return manifesto(env, url);
    case "POST /app/copia":
      if (url.searchParams.get("copia") !== telefono.copia) return rispostaJson({ errore: "copia_cambiata" }, 409);
      return riceviCopia(richiesta, env);
    case "POST /app/conferma":
      return conferma(richiesta, env);
    case "POST /app/scollega":
      await scollegaTelefono(env, true);
      return rispostaJson({ ok: true });
    default:
      return rispostaJson({ errore: "non_trovato" }, 404);
  }
}

/**
 * Il telefono inventa la sua chiave e ne manda solo l'impronta. Ripetere la stessa
 * richiesta (per esempio se la risposta si perde) dà lo stesso risultato.
 */
async function collega(richiesta: Request, env: Env): Promise<Response> {
  let dati: Record<string, unknown>;
  try {
    dati = JSON.parse((await corpoLimitato(richiesta, 4096)) ?? "") as Record<string, unknown>;
  } catch {
    return rispostaJson({ errore: "richiesta_non_valida" }, 400);
  }
  const { codice, impronta, nome } = dati ?? {};
  if (typeof codice !== "string" || typeof impronta !== "string" || !/^[0-9a-f]{64}$/.test(impronta)) {
    return rispostaJson({ errore: "richiesta_non_valida" }, 400);
  }
  const ora = adesso();
  const valido = await env.DB.prepare(
    `UPDATE codici SET usato = ?3, dati = ?2 WHERE impronta = ?1 AND tipo = 'telefono' AND scade > ?3
       AND (usato IS NULL OR dati = ?2) RETURNING 1 AS si`,
  ).bind(await sha256(codice), impronta, ora).first();
  if (!valido) return rispostaJson({ errore: "codice_non_valido" }, 403);
  const nomeTelefono = typeof nome === "string" && nome.trim() ? nome.trim().slice(0, 60) : "Telefono";
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO telefono (id, impronta, epoca, nome, collegato) VALUES (1, ?1, ?2, ?3, ?4)
       ON CONFLICT (id) DO UPDATE SET impronta = ?1, epoca = ?2, nome = ?3, collegato = ?4`,
    ).bind(impronta, await epocaAccesso(env), nomeTelefono, ora),
    // Un contrassegno nuovo obbliga il telefono a ricontrollare tutta la copia.
    env.DB.prepare("INSERT OR REPLACE INTO stato (chiave, valore) VALUES ('copia_token', ?1)").bind(casuale(16)),
  ]);
  return rispostaJson({ ok: true });
}

async function comandiInCoda(env: Env, copia: string | null): Promise<Response> {
  const riga = await env.DB.prepare(
    `SELECT json_object(
       'copia', ?1,
       'comandi', json_group_array(json_object('id', id, 'strumento', strumento,
          'argomenti', json(argomenti), 'epoca', epoca, 'creato', creato) ORDER BY seq)) AS testo
     FROM (SELECT * FROM (
        SELECT *, row_number() OVER (ORDER BY seq) AS n, sum(length(argomenti)) OVER (ORDER BY seq) AS caratteri
        FROM comandi WHERE stato = 'in_coda')
      WHERE n = 1 OR (n <= ?2 AND caratteri <= ?3))`,
  ).bind(copia, COMANDI_PER_VOLTA, CARATTERI_PER_VOLTA).first<{ testo: string }>();
  return testoJson(riga!.testo);
}

async function manifesto(env: Env, url: URL): Promise<Response> {
  const [tipo, chiave] = [url.searchParams.get("tipo") ?? "", url.searchParams.get("chiave") ?? ""];
  const riga = await env.DB.prepare(
    `SELECT json_group_array(json_array(tipo, chiave, impronta)) AS testo FROM (
       SELECT tipo, chiave, impronta FROM copia WHERE (tipo, chiave) > (?1, ?2) ORDER BY tipo, chiave LIMIT ?3)`,
  ).bind(tipo, chiave, RIGHE_MANIFESTO).first<{ testo: string }>();
  return testoJson(`{"documenti":${riga!.testo},"per_pagina":${RIGHE_MANIFESTO}}`);
}

async function riceviCopia(richiesta: Request, env: Env): Promise<Response> {
  const testo = await corpoLimitato(richiesta, MASSIMO_PEZZO);
  if (testo === null) return rispostaJson({ errore: "troppo_grande" }, 413);
  // L'app manda o documenti o eliminazioni. Passare il testo al database è ciò che costa di più: una volta sola.
  const eliminaQualcosa = !testo.endsWith('"elimina":[]}');
  try {
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO copia (tipo, chiave, impronta, nome, cerca, csv, json)
         SELECT json_extract(value, '$.tipo'), json_extract(value, '$.chiave'), json_extract(value, '$.impronta'),
                coalesce(json_extract(value, '$.nome'), ''), coalesce(json_extract(value, '$.cerca'), ''),
                json_extract(value, '$.csv'), json_extract(value, '$.json')
         FROM json_each(?1, '$.documenti') WHERE true
         ON CONFLICT (tipo, chiave) DO UPDATE SET impronta = excluded.impronta, nome = excluded.nome,
           cerca = excluded.cerca, csv = excluded.csv, json = excluded.json`,
      ).bind(testo),
      ...(eliminaQualcosa
        ? [env.DB.prepare(
          `DELETE FROM copia WHERE (tipo, chiave) IN
             (SELECT json_extract(value, '$.tipo'), json_extract(value, '$.chiave') FROM json_each(?1, '$.elimina'))`,
        ).bind(testo)]
        : []),
    ]);
  } catch (e) {
    if (limiteGiornaliero(e)) throw e;
    return rispostaJson({ errore: "copia_non_valida" }, 400);
  }
  return rispostaJson({ ok: true });
}

/** Ultimo passo: i dati aggiornati sono già arrivati, quindi gli esiti si possono mostrare. */
async function conferma(richiesta: Request, env: Env): Promise<Response> {
  const testo = await corpoLimitato(richiesta, MASSIMO_ESITI);
  if (testo === null) return rispostaJson({ errore: "troppo_grande" }, 413);
  const ora = adesso();
  try {
    const risultati = await env.DB.batch<{ n: number }>([
      env.DB.prepare(
        `UPDATE comandi SET stato = e.stato, esito = e.esito, concluso = ?2
         FROM (SELECT json_extract(value, '$.id') AS id, json_extract(value, '$.stato') AS stato,
                      json_extract(value, '$.esito') AS esito FROM json_each(?1, '$.esiti')) AS e
         WHERE comandi.id = e.id AND comandi.stato = 'in_coda'`,
      ).bind(testo, ora),
      env.DB.prepare(
        `INSERT OR REPLACE INTO stato (chiave, valore)
         SELECT 'copia_ora', ?2 UNION ALL SELECT 'epoca', coalesce(json_extract(?1, '$.epoca'), '')`,
      ).bind(testo, String(ora)),
      env.DB.prepare("DELETE FROM comandi WHERE concluso < ?1").bind(ora - GIORNI_CONSERVAZIONE * 86400),
      env.DB.prepare("SELECT count(*) AS n FROM comandi WHERE stato = 'in_coda'"),
    ]);
    return rispostaJson({ ok: true, in_coda: risultati[3]!.results[0]!.n });
  } catch (e) {
    if (limiteGiornaliero(e)) throw e;
    return rispostaJson({ errore: "conferma_non_valida" }, 400);
  }
}
