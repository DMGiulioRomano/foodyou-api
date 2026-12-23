import { chiaveFirmata, controllaClaude, rifiutaClaude } from "./accesso.ts";
import { corpoLimitato, type Env, limiteGiornaliero, QUANDO_RIPRENDE, rispostaJson } from "./comuni.ts";
import { componiContesto, ErroreUso, istruzioniContesto, ISTRUZIONI, LETTURE_CONTESTO, STRUMENTI, verifica } from "./strumenti.ts";

// Il protocollo serve in due forme: quella con "initialize" (fino al 2025-11-25) e
// quella senza sessione (dal 2026-07-28). Claude può usare l'una o l'altra.
const MODERNO = "2026-07-28";
const CLASSICI = ["2025-11-25", "2025-06-18", "2025-03-26"];
const VERSIONI = [MODERNO, ...CLASSICI];
const MASSIMO_RICHIESTA = 512 * 1024;
const SERVER = { name: "foodyou-api", title: "Food You API", version: "1.0.0" };
const CAPACITA = { tools: {} };
const META = "io.modelcontextprotocol/";

type Id = string | number | null;

function errore(id: Id, code: number, message: string, stato = 200, data?: unknown): Response {
  return rispostaJson({ jsonrpc: "2.0", id, error: { code, message, ...(data ? { data } : {}) } }, stato);
}

export async function rispondiMcp(richiesta: Request, env: Env, origine: string): Promise<Response> {
  const provenienza = richiesta.headers.get("Origin");
  if (provenienza && !["https://claude.ai", "https://claude.com", origine].includes(provenienza)) {
    return rispostaJson({ errore: "origine_non_ammessa" }, 403);
  }
  const chiave = await chiaveFirmata(richiesta, env);
  if (!chiave) return rifiutaClaude(richiesta, origine);
  if (richiesta.method !== "POST") return rispostaJson({ errore: "metodo_non_ammesso" }, 405, { Allow: "POST" });

  const testo = await corpoLimitato(richiesta, MASSIMO_RICHIESTA);
  if (testo === null) return errore(null, -32600, "Richiesta troppo grande", 413);
  let messaggio: Record<string, unknown>;
  try {
    messaggio = JSON.parse(testo) as Record<string, unknown>;
  } catch {
    return errore(null, -32700, "JSON non valido", 400);
  }
  if (
    typeof messaggio !== "object" || messaggio === null || Array.isArray(messaggio) ||
    messaggio.jsonrpc !== "2.0" || typeof messaggio.method !== "string"
  ) {
    return errore(null, -32600, "Richiesta non valida", 400);
  }
  if (messaggio.id === undefined) return new Response(null, { status: 202 });
  if (typeof messaggio.id !== "string" && typeof messaggio.id !== "number") {
    return errore(null, -32600, "Identificativo non valido", 400);
  }
  const id = messaggio.id;
  const metodo = messaggio.method;
  const parametri = oggetto(messaggio.params);

  const versione = richiesta.headers.get("MCP-Protocol-Version") ?? CLASSICI.at(-1)!;
  if (metodo !== "initialize" && !VERSIONI.includes(versione)) {
    return errore(id, -32022, "Unsupported protocol version", 400, { supported: VERSIONI, requested: versione });
  }
  const moderno = metodo !== "initialize" && versione === MODERNO;
  if (moderno) {
    const nome = richiesta.headers.get("Mcp-Name");
    if (
      oggetto(parametri._meta)[`${META}protocolVersion`] !== versione ||
      richiesta.headers.get("Mcp-Method") !== metodo ||
      (metodo === "tools/call" && nome !== parametri.name)
    ) {
      return errore(id, -32020, "Header mismatch", 400);
    }
  }
  const riesce = (risultato: Record<string, unknown>): Response =>
    rispostaJson({
      jsonrpc: "2.0",
      id,
      result: moderno
        ? { resultType: "complete", ...risultato, _meta: { [`${META}serverInfo`]: SERVER } }
        : risultato,
    });
  const duraPoco = moderno ? { ttlMs: 300_000, cacheScope: "private" } : {};

  // Un viaggio solo verso il database: validità della chiave, contesto e letture dello strumento.
  const strumento = metodo === "tools/call" ? STRUMENTI.find((s) => s.name === parametri.name) : undefined;
  const argomenti = oggetto(parametri.arguments);
  let letture: D1PreparedStatement[] = [];
  let sbagliato: ErroreUso | null = null;
  if (strumento) {
    try {
      verifica(argomenti, strumento.inputSchema);
      letture = [...istruzioniContesto(env), ...strumento.letture(env, argomenti)];
    } catch (e) {
      if (!(e instanceof ErroreUso)) throw e;
      sbagliato = e;
    }
  }
  const fermo = (): Response => riesce({ content: [{ type: "text", text: testoLimite(strumento?.annotations.readOnlyHint === true) }], isError: true });
  let letti: Awaited<ReturnType<typeof controllaClaude>>;
  try {
    letti = await controllaClaude(chiave, env, letture);
  } catch (e) {
    if (!limiteGiornaliero(e)) throw e;
    if (metodo === "tools/call") return fermo();
    // La chiave è firmata da questo server, ma non si può sapere se è stata revocata. Il resto (saluto ed
    // elenco degli strumenti) è pubblico: rispondere permette a Claude di arrivare al messaggio chiaro.
    letti = [];
  }
  if (!letti) return rifiutaClaude(richiesta, origine);

  switch (metodo) {
    case "initialize": {
      const chiesta = String(parametri.protocolVersion ?? "");
      return riesce({
        protocolVersion: CLASSICI.includes(chiesta) ? chiesta : CLASSICI[0],
        capabilities: CAPACITA,
        serverInfo: SERVER,
        instructions: ISTRUZIONI,
      });
    }
    case "server/discover":
      return riesce({ supportedVersions: VERSIONI, capabilities: CAPACITA, instructions: ISTRUZIONI, ...duraPoco });
    case "ping":
      return riesce({});
    case "tools/list":
      return riesce({ tools: STRUMENTI.map(({ esegui: _e, letture: _l, ...definizione }) => definizione), ...duraPoco });
    case "tools/call": {
      if (!strumento) return errore(id, -32602, "Strumento sconosciuto");
      try {
        if (sbagliato) throw sbagliato;
        const contesto = componiContesto(letti.slice(0, LETTURE_CONTESTO));
        const testi = await strumento.esegui(env, argomenti, contesto, letti.slice(LETTURE_CONTESTO));
        return riesce({ content: testi.map((text) => ({ type: "text", text })), isError: false });
      } catch (e) {
        if (limiteGiornaliero(e)) return fermo();
        // Gli errori d'uso sono spiegati a Claude; di quelli imprevisti si dice solo che ci sono.
        const text = e instanceof ErroreUso
          ? e.message
          : "Errore interno del server: il comando potrebbe non essere stato ricevuto. Controlla con stato_comandi prima di riprovare.";
        return riesce({ content: [{ type: "text", text }], isError: true });
      }
    }
    default:
      return errore(id, -32601, "Metodo non trovato", moderno ? 404 : 200);
  }
}

function testoLimite(lettura: boolean): string {
  return (lettura
    ? "NON RIUSCITO: non posso leggere il diario adesso. "
    : "NON FATTO: questa modifica non è stata registrata e non verrà eseguita da sola. Non dire all'utente che è fatta. ") +
    `Il server ha finito le letture o le scritture gratuite di oggi e riprende da solo ${QUANDO_RIPRENDE}. ` +
    (lettura ? "Riprova allora. " : "Va inviata di nuovo allora, oppure l'utente può farla a mano nell'app. ") +
    "Il diario sul telefono è al sicuro e i comandi già in coda non si perdono.";
}

function oggetto(valore: unknown): Record<string, unknown> {
  return typeof valore === "object" && valore !== null && !Array.isArray(valore)
    ? (valore as Record<string, unknown>)
    : {};
}
