import {
  adesso,
  apri,
  casuale,
  corpoLimitato,
  type Env,
  epocaAccesso,
  firma,
  pagina,
  rispostaJson,
  sha256,
  sha256base64url,
  sigilla,
  testoHtml,
  uguali,
} from "./comuni.ts";

const DURATA_CODICE = 5 * 60;
const DURATA_CODICE_TELEFONO = 10 * 60;
const DURATA_ACCESSO = 60 * 60;
const DURATA_RINNOVO = 180 * 24 * 3600;
/** Tempo in cui un rinnovo già sostituito resta valido, per le richieste partite insieme. */
const TOLLERANZA_RINNOVO = 2 * 60;
const DURATA_SESSIONE = 15 * 60;
const MASSIMO_MODULO = 16 * 1024;
const CSP_DESTINAZIONI = "https://claude.ai https://claude.com http://localhost:* http://127.0.0.1:*";

export const risorsa = (origine: string): string => `${origine}/mcp`;

export function metadatiRisorsa(origine: string): Response {
  return rispostaJson({
    resource: risorsa(origine),
    authorization_servers: [origine],
    scopes_supported: ["diario", "offline_access"],
    bearer_methods_supported: ["header"],
    resource_name: "Food You API",
  });
}

export function metadatiServer(origine: string): Response {
  return rispostaJson({
    issuer: origine,
    authorization_endpoint: `${origine}/authorize`,
    token_endpoint: `${origine}/token`,
    registration_endpoint: `${origine}/register`,
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    token_endpoint_auth_methods_supported: ["none"],
    code_challenge_methods_supported: ["S256"],
    scopes_supported: ["diario", "offline_access"],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
  });
}

/** Dove può tornare l'autorizzazione: solo Claude o un programma sullo stesso computer. */
export function ritornoAmmesso(indirizzo: string): boolean {
  let url: URL;
  try {
    url = new URL(indirizzo);
  } catch {
    return false;
  }
  if (url.hash || url.username || url.password) return false;
  if (url.protocol === "https:") {
    return ["claude.ai", "claude.com"].includes(url.host) && url.pathname === "/api/mcp/auth_callback" && !url.search;
  }
  return url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
}

/** Per gli indirizzi locali la porta può cambiare a ogni collegamento (RFC 8252). */
function stessoRitorno(registrato: string, richiesto: string): boolean {
  if (registrato === richiesto) return true;
  if (!ritornoAmmesso(registrato) || !ritornoAmmesso(richiesto)) return false;
  const [a, b] = [new URL(registrato), new URL(richiesto)];
  return a.protocol === "http:" && b.protocol === "http:" && a.hostname === b.hostname && a.pathname === b.pathname;
}

interface Cliente {
  nome: string;
  ritorni: string[];
}

/** Registrazione dinamica (DCR). I dati stanno nel client_id firmato: nessuna scrittura. */
export async function registra(richiesta: Request, env: Env): Promise<Response> {
  const testo = await corpoLimitato(richiesta, MASSIMO_MODULO);
  let dati: Record<string, unknown>;
  try {
    dati = JSON.parse(testo ?? "") as Record<string, unknown>;
  } catch {
    return erroreOauth("invalid_client_metadata", "Corpo non valido");
  }
  const ritorni = dati?.redirect_uris;
  if (
    !Array.isArray(ritorni) || ritorni.length === 0 || ritorni.length > 5 ||
    !ritorni.every((r) => typeof r === "string" && r.length <= 300 && ritornoAmmesso(r))
  ) {
    return erroreOauth("invalid_redirect_uri", "Indirizzo di ritorno non ammesso");
  }
  const nome = typeof dati.client_name === "string" ? dati.client_name.slice(0, 80) : "Programma senza nome";
  const cliente: Cliente = { nome, ritorni };
  return rispostaJson(
    {
      client_id: `dcr.${await sigilla(env, "cliente", cliente)}`,
      client_id_issued_at: adesso(),
      client_name: nome,
      redirect_uris: ritorni,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    },
    201,
  );
}

async function trovaCliente(env: Env, id: string): Promise<Cliente | null> {
  if (id.startsWith("dcr.")) return apri<Cliente>(env, "cliente", id.slice(4));
  // CIMD: il client_id è l'indirizzo di un documento pubblico di Claude.
  let url: URL;
  try {
    url = new URL(id);
  } catch {
    return null;
  }
  if (
    url.protocol !== "https:" || !["claude.ai", "claude.com"].includes(url.host) ||
    url.pathname === "/" || url.hash || url.username || url.password
  ) {
    return null;
  }
  const predefinito: Cliente = {
    nome: "Claude",
    ritorni: ["https://claude.ai/api/mcp/auth_callback", "https://claude.com/api/mcp/auth_callback"],
  };
  try {
    const risposta = await fetch(url.href, {
      headers: { Accept: "application/json" },
      redirect: "manual",
      signal: AbortSignal.timeout(5000),
    });
    // Se il documento non è raggiungibile valgono solo gli indirizzi ufficiali, già fissati qui.
    if (risposta.status !== 200) return predefinito;
    const testo = await risposta.text();
    if (testo.length > MASSIMO_MODULO) return null;
    const documento = JSON.parse(testo) as Record<string, unknown>;
    if (documento.client_id !== id || !Array.isArray(documento.redirect_uris)) return null;
    return {
      nome: typeof documento.client_name === "string" ? documento.client_name.slice(0, 80) : "Claude",
      ritorni: documento.redirect_uris.filter((r): r is string => typeof r === "string"),
    };
  } catch {
    return predefinito;
  }
}

const PARAMETRI = [
  "response_type", "client_id", "redirect_uri", "code_challenge",
  "code_challenge_method", "state", "scope", "resource",
] as const;

export async function autorizza(richiesta: Request, env: Env, url: URL): Promise<Response> {
  const parametri = richiesta.method === "GET" ? url.searchParams : await leggiModulo(richiesta);
  if (!parametri) return paginaErrore("La richiesta non è valida.");
  const p = Object.fromEntries(PARAMETRI.map((n) => [n, parametri.get(n) ?? ""])) as Record<
    (typeof PARAMETRI)[number],
    string
  >;

  // Finché cliente e indirizzo di ritorno non sono verificati, mai rimandare altrove.
  const cliente = p.client_id.length <= 2000 ? await trovaCliente(env, p.client_id) : null;
  if (!cliente) return paginaErrore("Il programma che chiede l'accesso non è riconosciuto.");
  if (!ritornoAmmesso(p.redirect_uri) || !cliente.ritorni.some((r) => stessoRitorno(r, p.redirect_uri))) {
    return paginaErrore("L'indirizzo di ritorno non è ammesso.");
  }
  const torna = (dati: Record<string, string>): Response => {
    const destinazione = new URL(p.redirect_uri);
    for (const [k, v] of Object.entries(dati)) destinazione.searchParams.set(k, v);
    if (p.state) destinazione.searchParams.set("state", p.state);
    destinazione.searchParams.set("iss", url.origin);
    return new Response(null, {
      status: 302,
      headers: { Location: destinazione.href, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
    });
  };
  if (p.response_type !== "code") return torna({ error: "unsupported_response_type" });
  if (p.code_challenge_method !== "S256" || !/^[A-Za-z0-9_-]{43}$/.test(p.code_challenge)) {
    return torna({ error: "invalid_request", error_description: "PKCE S256 obbligatorio" });
  }
  if (p.resource && !risorsaGiusta(p.resource, url.origin)) return torna({ error: "invalid_target" });
  if (p.state.length > 2000) return torna({ error: "invalid_request" });

  if (richiesta.method === "GET") return paginaConsenso(cliente, p);
  if (parametri.get("azione") === "rifiuta") return torna({ error: "access_denied" });
  if (!(await uguali(parametri.get("codice")?.trim() ?? "", env.CODICE_ACCESSO!))) {
    return paginaConsenso(cliente, p, "Codice di accesso sbagliato.");
  }
  const codice = casuale();
  await env.DB.prepare("INSERT INTO codici (impronta, tipo, dati, scade) VALUES (?1, 'oauth', ?2, ?3)")
    .bind(
      await sha256(codice),
      JSON.stringify({
        cliente: p.client_id,
        ritorno: p.redirect_uri,
        sfida: p.code_challenge,
        famiglia: casuale(16),
        epoca: await epocaAccesso(env),
      }),
      adesso() + DURATA_CODICE,
    )
    .run();
  return torna({ code: codice });
}

function risorsaGiusta(richiesta: string, origine: string): boolean {
  return [origine, `${origine}/`, `${origine}/mcp`, `${origine}/mcp/`].includes(richiesta);
}

function paginaConsenso(cliente: Cliente, p: Record<string, string>, errore = ""): Response {
  const nascosti = PARAMETRI.map((n) => `<input type="hidden" name="${n}" value="${testoHtml(p[n] ?? "")}">`).join("");
  const destinazione = new URL(p.redirect_uri!).host;
  return pagina(
    "Collega Claude al diario",
    `<p><strong>${testoHtml(cliente.nome)}</strong> chiede di leggere e modificare il tuo diario alimentare.</p>
<p>L'autorizzazione tornerà a <strong>${testoHtml(destinazione)}</strong>.</p>
<p>Continua solo se hai appena premuto tu il pulsante per collegare Food You API in Claude.</p>
${errore ? `<p class="errore" role="alert">${testoHtml(errore)}</p>` : ""}
<form method="post" action="/authorize">${nascosti}
<label>Codice di accesso<input type="password" name="codice" autocomplete="current-password" autofocus></label>
<div class="pulsanti"><button name="azione" value="consenti">Consenti</button>
<button name="azione" value="rifiuta" class="secondario">Rifiuta</button></div></form>`,
    errore ? 403 : 200,
    CSP_DESTINAZIONI,
  );
}

function paginaErrore(messaggio: string): Response {
  return pagina("Collegamento non riuscito", `<p class="errore" role="alert">${testoHtml(messaggio)}</p>`, 400);
}

async function leggiModulo(richiesta: Request): Promise<URLSearchParams | null> {
  if (!(richiesta.headers.get("Content-Type") ?? "").startsWith("application/x-www-form-urlencoded")) return null;
  const testo = await corpoLimitato(richiesta, MASSIMO_MODULO);
  return testo === null ? null : new URLSearchParams(testo);
}

function erroreOauth(codice: string, descrizione: string, stato = 400): Response {
  return rispostaJson({ error: codice, error_description: descrizione }, stato);
}

export async function rilasciaToken(richiesta: Request, env: Env, origine: string): Promise<Response> {
  const modulo = await leggiModulo(richiesta);
  if (!modulo) return erroreOauth("invalid_request", "Corpo non valido");
  const risorsaRichiesta = modulo.get("resource");
  if (risorsaRichiesta && !risorsaGiusta(risorsaRichiesta, origine)) {
    return erroreOauth("invalid_target", "Risorsa non valida");
  }
  switch (modulo.get("grant_type")) {
    case "authorization_code":
      return scambiaCodice(modulo, env);
    case "refresh_token":
      return rinnova(modulo, env);
    default:
      return erroreOauth("unsupported_grant_type", "Tipo di richiesta non ammesso");
  }
}

async function scambiaCodice(modulo: URLSearchParams, env: Env): Promise<Response> {
  const impronta = await sha256(modulo.get("code") ?? "");
  const ora = adesso();
  // La stessa istruzione controlla e brucia il codice: due richieste insieme non passano entrambe.
  const riga = await env.DB.prepare(
    `UPDATE codici SET usato = ?2 WHERE impronta = ?1 AND tipo = 'oauth' AND usato IS NULL AND scade > ?2
     RETURNING dati`,
  ).bind(impronta, ora).first<{ dati: string }>();
  if (!riga) {
    // Codice già usato: qualcuno lo ha copiato, quindi si revoca ciò che ne è nato.
    await env.DB.prepare(
      `DELETE FROM token WHERE famiglia =
         (SELECT json_extract(dati, '$.famiglia') FROM codici WHERE impronta = ?1 AND tipo = 'oauth')`,
    ).bind(impronta).run();
    return erroreOauth("invalid_grant", "Codice non valido o scaduto");
  }
  const dati = JSON.parse(riga.dati) as Record<"cliente" | "ritorno" | "sfida" | "famiglia" | "epoca", string>;
  const verifica = modulo.get("code_verifier") ?? "";
  if (
    dati.epoca !== (await epocaAccesso(env)) ||
    modulo.get("client_id") !== dati.cliente ||
    modulo.get("redirect_uri") !== dati.ritorno ||
    !/^[A-Za-z0-9._~-]{43,128}$/.test(verifica) ||
    !(await uguali(await sha256base64url(verifica), dati.sfida))
  ) {
    return erroreOauth("invalid_grant", "Verifica non riuscita");
  }
  return nuovaCoppia(env, dati.famiglia, dati.cliente, null);
}

interface RigaToken {
  famiglia: string;
  cliente: string;
  epoca: string;
  scade: number;
  sostituisce: string | null;
  chiuso: number | null;
}

const CERCA_TOKEN = "SELECT famiglia, cliente, epoca, scade, sostituisce, chiuso FROM token WHERE impronta = ?1 AND tipo = ?2";

async function cercaToken(env: Env, testo: string, tipo: "accesso" | "rinnovo"): Promise<RigaToken | null> {
  const riga = await env.DB.prepare(
    CERCA_TOKEN,
  ).bind(await sha256(testo), tipo).first<RigaToken>();
  return tokenValido(env, riga);
}

async function tokenValido(env: Env, riga: RigaToken | null | undefined): Promise<RigaToken | null> {
  return riga && riga.scade > adesso() && riga.epoca === (await epocaAccesso(env)) ? riga : null;
}

/**
 * Il rinnovo precedente si chiude solo quando il nuovo viene usato davvero: se la
 * risposta si perde per strada, quello vecchio funziona ancora.
 */
async function chiudiPrecedente(env: Env, riga: RigaToken): Promise<void> {
  if (!riga.sostituisce) return;
  await env.DB.batch([
    env.DB.prepare("UPDATE token SET chiuso = ?2 WHERE impronta = ?1 AND chiuso IS NULL")
      .bind(riga.sostituisce, adesso()),
    env.DB.prepare("UPDATE token SET sostituisce = NULL WHERE famiglia = ?1 AND sostituisce = ?2")
      .bind(riga.famiglia, riga.sostituisce),
  ]);
}

async function rinnova(modulo: URLSearchParams, env: Env): Promise<Response> {
  const testo = modulo.get("refresh_token") ?? "";
  const riga = await cercaToken(env, testo, "rinnovo");
  if (!riga || modulo.get("client_id") !== riga.cliente) {
    return erroreOauth("invalid_grant", "Autorizzazione scaduta o revocata");
  }
  if (riga.chiuso !== null && adesso() - riga.chiuso > TOLLERANZA_RINNOVO) {
    await env.DB.prepare("DELETE FROM token WHERE famiglia = ?1").bind(riga.famiglia).run();
    return erroreOauth("invalid_grant", "Autorizzazione già usata: collegamento revocato");
  }
  await chiudiPrecedente(env, riga);
  return nuovaCoppia(env, riga.famiglia, riga.cliente, await sha256(testo));
}

async function nuovaCoppia(env: Env, famiglia: string, cliente: string, sostituisce: string | null): Promise<Response> {
  const [accesso, rinnovo, epoca, ora] = [await firmaChiave(env, casuale(24)), casuale(), await epocaAccesso(env), adesso()];
  const inserisci = env.DB.prepare(
    `INSERT INTO token (impronta, tipo, famiglia, cliente, epoca, scade, sostituisce)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`,
  );
  await env.DB.batch([
    inserisci.bind(await sha256(accesso), "accesso", famiglia, cliente, epoca, ora + DURATA_ACCESSO, sostituisce),
    inserisci.bind(await sha256(rinnovo), "rinnovo", famiglia, cliente, epoca, ora + DURATA_RINNOVO, sostituisce),
    env.DB.prepare("DELETE FROM token WHERE scade < ?1").bind(ora),
    env.DB.prepare("DELETE FROM codici WHERE scade < ?1").bind(ora - 3600),
  ]);
  return rispostaJson({
    access_token: accesso,
    token_type: "Bearer",
    expires_in: DURATA_ACCESSO,
    refresh_token: rinnovo,
    scope: "diario offline_access",
  });
}

export function chiaveRicevuta(richiesta: Request): string | null {
  return /^Bearer ([A-Za-z0-9_-]{20,200})$/i.exec(richiesta.headers.get("Authorization") ?? "")?.[1] ?? null;
}

const LUNGHEZZA_SEME = 32;

/** La chiave porta con sé la firma del server: si riconosce una chiave inventata senza cercarla nel database. */
export async function firmaChiave(env: Env, seme: string): Promise<string> {
  return seme + (await firma(env, "accesso", seme));
}

/** La chiave ricevuta, solo se l'ha creata questo server. Può essere scaduta o revocata: lo dice [controllaClaude]. */
export async function chiaveFirmata(richiesta: Request, env: Env): Promise<string | null> {
  const chiave = chiaveRicevuta(richiesta);
  if (!chiave || chiave.length <= LUNGHEZZA_SEME) return null;
  return (await uguali(chiave, await firmaChiave(env, chiave.slice(0, LUNGHEZZA_SEME)))) ? chiave : null;
}

/**
 * Controlla che la chiave sia valida ora e, nello stesso viaggio verso il database, esegue le [letture]
 * indicate: ogni viaggio costa CPU. Se la chiave non vale restituisce null e ciò che è stato letto si butta.
 */
export async function controllaClaude(
  chiave: string, env: Env, letture: D1PreparedStatement[],
): Promise<D1Result<Record<string, string | number | null>>[] | null> {
  const [trovato, ...letti] = await env.DB.batch<Record<string, string | number | null>>([
    env.DB.prepare(CERCA_TOKEN).bind(await sha256(chiave), "accesso"), ...letture,
  ]);
  const riga = await tokenValido(env, trovato!.results[0] as unknown as RigaToken | undefined);
  if (!riga) return null;
  await chiudiPrecedente(env, riga);
  return letti;
}

export function rifiutaClaude(richiesta: Request, origine: string): Response {
  const errore = richiesta.headers.has("Authorization") ? 'error="invalid_token", ' : "";
  return rispostaJson({ error: "invalid_token", error_description: "Autorizzazione mancante o scaduta" }, 401, {
    "WWW-Authenticate":
      `Bearer ${errore}resource_metadata="${origine}/.well-known/oauth-protected-resource/mcp", scope="diario"`,
  });
}

export async function paginaGestione(richiesta: Request, env: Env, url: URL): Promise<Response> {
  if (richiesta.method === "GET") return paginaCodice();
  const modulo = await leggiModulo(richiesta);
  if (!modulo) return paginaErrore("La richiesta non è valida.");
  const sessione = await apri<{ scade: number }>(env, "gestione", modulo.get("sessione") ?? "");
  const riconosciuto = sessione
    ? sessione.scade > adesso()
    : await uguali(modulo.get("codice")?.trim() ?? "", env.CODICE_ACCESSO!);
  if (!riconosciuto) return paginaCodice(sessione ? "Sessione scaduta: inserisci di nuovo il codice." : "Codice sbagliato.");

  let avviso = "";
  let collegamento = "";
  switch (modulo.get("azione")) {
    case "collega": {
      const codice = casuale(24);
      await env.DB.batch([
        env.DB.prepare("DELETE FROM codici WHERE tipo = 'telefono'"),
        env.DB.prepare("INSERT INTO codici (impronta, tipo, dati, scade) VALUES (?1, 'telefono', '', ?2)")
          .bind(await sha256(codice), adesso() + DURATA_CODICE_TELEFONO),
      ]);
      const testo = testoHtml(`foodyou-api:1:${codice}@${url.origin}`);
      collegamento = `<section><h2>Inquadra questo codice</h2>
<p>Nell'app Food You API: Impostazioni, Claude, <strong>Inquadra il codice</strong>. Vale 10 minuti e una volta sola.</p>
<div id="qr" data-testo="${testo}"></div>
<p>Se stai già usando il telefono, copia questo testo e premi <strong>Incolla</strong> nell'app:</p>
<textarea id="testo" readonly rows="3">${testo}</textarea>
<script src="/qrcode.js"></script><script src="/gestione.js"></script></section>`;
      break;
    }
    case "scollega_telefono":
      await scollegaTelefono(env, false);
      avviso = "Telefono scollegato: la sua chiave non vale più.";
      break;
    case "scollega_claude":
      await env.DB.batch([
        env.DB.prepare("DELETE FROM token"),
        env.DB.prepare("DELETE FROM codici WHERE tipo = 'oauth'"),
      ]);
      avviso = "Claude scollegato: per usarlo di nuovo dovrai ricollegarlo.";
      break;
    case "cancella":
      await scollegaTelefono(env, true);
      avviso = "Telefono scollegato e copia dei dati cancellata dal server. I dati sul telefono non cambiano.";
      break;
  }
  const [telefono, stato, claude] = await env.DB.batch<Record<string, string | number>>([
    env.DB.prepare("SELECT nome, collegato FROM telefono"),
    env.DB.prepare("SELECT valore FROM stato WHERE chiave = 'copia_ora'"),
    env.DB.prepare("SELECT count(DISTINCT famiglia) AS n FROM token WHERE tipo = 'rinnovo' AND scade > ?1 AND epoca = ?2")
      .bind(adesso(), await epocaAccesso(env)),
  ]);
  const t = telefono?.results[0];
  const ultima = stato?.results[0]?.valore;
  const n = Number(claude?.results[0]?.n ?? 0);
  const nuovaSessione = await sigilla(env, "gestione", { scade: adesso() + DURATA_SESSIONE });
  const pulsante = (azione: string, testo: string, classe = "secondario") =>
    `<form method="post" action="/"><input type="hidden" name="sessione" value="${nuovaSessione}">
<button name="azione" value="${azione}" class="${classe}">${testo}</button></form>`;
  return pagina(
    "Food You API",
    `${avviso ? `<p class="avviso" role="status">${avviso}</p>` : ""}${collegamento}
<section><h2>Telefono</h2><p>${
      t ? `Collegato: ${testoHtml(String(t.nome))}. Ultima sincronizzazione: ${ultima ? dataBreve(Number(ultima)) : "mai"}.` : "Nessun telefono collegato."
    }</p>${pulsante("collega", t ? "Collega un altro telefono" : "Collega il telefono", "")}
${t ? pulsante("scollega_telefono", "Scollega il telefono") : ""}</section>
<section><h2>Claude</h2><p>${n === 0 ? "Non collegato." : n === 1 ? "Collegato." : `Collegato (${n} accessi).`}</p>
${n > 0 ? pulsante("scollega_claude", "Scollega Claude") : ""}</section>
<section><h2>Dati sul server</h2><p>Cancella la copia del diario e i comandi. Il telefono conserva tutto.</p>
${pulsante("cancella", "Scollega il telefono e cancella la copia", "pericolo")}</section>`,
  );
}

function dataBreve(secondi: number): string {
  return `${new Date(secondi * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

function paginaCodice(errore = ""): Response {
  return pagina(
    "Food You API",
    `<p>Pagina riservata al proprietario del diario.</p>
${errore ? `<p class="errore" role="alert">${testoHtml(errore)}</p>` : ""}
<form method="post" action="/"><label>Codice di accesso
<input type="password" name="codice" autocomplete="current-password" autofocus></label>
<div class="pulsanti"><button>Entra</button></div></form>`,
    errore ? 403 : 200,
  );
}

/** Revoca la chiave del telefono; se richiesto cancella anche la copia e la coda. */
export async function scollegaTelefono(env: Env, cancella: boolean): Promise<void> {
  const istruzioni = [
    env.DB.prepare("DELETE FROM telefono"),
    env.DB.prepare("DELETE FROM codici WHERE tipo = 'telefono'"),
  ];
  if (cancella) {
    for (const tabella of ["copia", "comandi", "stato"]) istruzioni.push(env.DB.prepare(`DELETE FROM ${tabella}`));
  }
  await env.DB.batch(istruzioni);
}
