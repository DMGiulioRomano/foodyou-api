// Solo per le prove, mai pubblicato: il server vero, con un database che a comando risponde come D1
// quando sono finite le letture o le scritture gratuite del giorno.
import type { Env } from "../src/comuni.ts";
import server from "../src/index.ts";

let finite = "";

const errore = (cosa: string) => new Error(
  `D1_ERROR: Your account has exceeded D1's free tier daily row ${cosa} limit. Upgrade to a paid plan or wait until tomorrow (midnight UTC) to continue. See https://developers.cloudflare.com/d1/platform/limits/ for more details.`,
);

function esaurito(db: D1Database, cosa: string): D1Database {
  const rifiuta = () => Promise.reject(errore(cosa));
  const ferma = { bind: () => ferma, first: rifiuta, all: rifiuta, run: rifiuta, raw: rifiuta } as unknown as D1PreparedStatement;
  return {
    prepare: (sql: string) => (cosa === "read" || !/^\s*(SELECT|WITH)\b/i.test(sql) ? ferma : db.prepare(sql)),
    batch: (elenco: D1PreparedStatement[]) => (elenco.includes(ferma) ? rifiuta() : db.batch(elenco)),
  } as unknown as D1Database;
}

export default {
  async fetch(richiesta: Request, env: Env): Promise<Response> {
    const url = new URL(richiesta.url);
    if (url.pathname === "/prova/limite") {
      finite = url.searchParams.get("cosa") ?? "";
      return new Response("ok");
    }
    return server.fetch(richiesta, finite ? { ...env, DB: esaurito(env.DB, finite) } : env);
  },
};
