import { autorizza, metadatiRisorsa, metadatiServer, paginaGestione, registra, rilasciaToken } from "./accesso.ts";
import { type Env, LUNGHEZZA_MINIMA_CODICE, rispostaJson } from "./comuni.ts";
import { rispondiMcp } from "./mcp.ts";
import { rispondiTelefono } from "./telefono.ts";

export default {
  async fetch(richiesta: Request, env: Env): Promise<Response> {
    try {
      return await smista(richiesta, env);
    } catch {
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

function metodoErrato(ammessi: string): Response {
  return rispostaJson({ errore: "metodo_non_ammesso" }, 405, { Allow: ammessi });
}
