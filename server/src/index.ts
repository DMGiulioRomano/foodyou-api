import { env as ambiente } from "cloudflare:workers";
import { autorizza, metadatiRisorsa, metadatiServer, paginaGestione, registra, rilasciaToken } from "./accesso.ts";
import { adesso, type Env, limiteGiornaliero, LUNGHEZZA_MINIMA_CODICE, pagina, QUANDO_RIPRENDE, rispostaJson } from "./comuni.ts";
import { rispondiMcp } from "./mcp.ts";
import { riscalda } from "./riscaldamento.ts";
import { rispondiTelefono } from "./telefono.ts";

export default {
  async fetch(richiesta: Request, env: Env): Promise<Response> {
    try {
      return await smista(richiesta, env);
    } catch (e) {
      if (limiteGiornaliero(e)) return limiteEsaurito(new URL(richiesta.url).pathname);
      // Nessun dettaglio, né nella risposta né nei log: potrebbe contenere dati del diario.
      return rispostaJson({ errore: "errore_interno" }, 500);
    }
  },
};

async function smista(richiesta: Request, env: Env): Promise<Response> {
  // Senza un codice di accesso robusto il server resta chiuso.
  if ((env.CODICE_ACCESSO ?? "").length < LUNGHEZZA_MINIMA_CODICE) {
    return rispostaJson({ errore: "codice_di_accesso_non_configurato" }, 503);
  }
  const url = new URL(richiesta.url);
  // Codice e chiavi non devono mai viaggiare in chiaro. Le prove sullo stesso computer usano http.
  if (url.protocol === "http:" && !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
    if (richiesta.method !== "GET") return rispostaJson({ errore: "serve_https" }, 403);
    url.protocol = "https:";
    return new Response(null, { status: 308, headers: { Location: url.href, "Cache-Control": "no-store" } });
  }
  const percorso = url.pathname;
  if (percorso === "/mcp") return rispondiMcp(richiesta, env, url.origin);
  if (percorso.startsWith("/app/")) return rispondiTelefono(richiesta, env, url);
  if (percorso.startsWith("/.well-known/")) {
    if (richiesta.method !== "GET") return metodoErrato("GET");
    if (/^\/\.well-known\/oauth-protected-resource(\/mcp)?$/.test(percorso)) return metadatiRisorsa(url.origin);
    if (percorso === "/.well-known/oauth-authorization-server") return metadatiServer(url.origin);
    return rispostaJson({ errore: "non_trovato" }, 404);
  }
  switch (percorso) {
    case "/authorize":
      return ["GET", "POST"].includes(richiesta.method) ? autorizza(richiesta, env, url) : metodoErrato("GET, POST");
    case "/token":
      return richiesta.method === "POST" ? rilasciaToken(richiesta, env, url.origin) : metodoErrato("POST");
    case "/register":
      return richiesta.method === "POST" ? registra(richiesta, env) : metodoErrato("POST");
    case "/":
      return ["GET", "POST"].includes(richiesta.method) ? paginaGestione(richiesta, env, url) : metodoErrato("GET, POST");
    default:
      return rispostaJson({ errore: "non_trovato" }, 404);
  }
}

/** Sempre 503, mai 401 o 400: né il telefono né Claude devono credere di essere stati scollegati. */
function limiteEsaurito(percorso: string): Response {
  const spiegazione = `Il server ha finito le letture o le scritture gratuite di oggi. Riprende da solo ${QUANDO_RIPRENDE}.`;
  if (percorso === "/" || percorso === "/authorize") {
    return pagina("Riprova più tardi", `<p class="errore" role="alert">${spiegazione}</p>
<p>Non è un guasto e non costa nulla. I dati sul telefono sono al sicuro e l'app continua a funzionare.</p>`, 503);
  }
  const attesa = { "Retry-After": String(86400 - (adesso() % 86400)) };
  return percorso === "/token" || percorso === "/register"
    ? rispostaJson({ error: "temporarily_unavailable", error_description: spiegazione }, 503, attesa)
    : rispostaJson({ errore: "limite_giornaliero", messaggio: spiegazione }, 503, attesa);
}

function metodoErrato(ammessi: string): Response {
  return rispostaJson({ errore: "metodo_non_ammesso" }, 405, { Allow: ammessi });
}

await riscalda(smista, (ambiente as Env).DB);
