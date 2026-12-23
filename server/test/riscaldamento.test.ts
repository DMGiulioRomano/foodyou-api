import { test } from "node:test";
import assert from "node:assert/strict";
import { ESEMPI, riscalda } from "../src/riscaldamento.ts";
import { controlla } from "../src/schema.ts";
import { STRUMENTI } from "../src/strumenti.ts";

test("il riscaldamento ha un esempio valido per ogni strumento", () => {
  assert.deepEqual(Object.keys(ESEMPI).sort(), STRUMENTI.map((s) => s.name).sort());
  for (const s of STRUMENTI) assert.equal(controlla(ESEMPI[s.name], s.inputSchema), null, s.name);
});

test("ogni giro a vuoto attraversa davvero lo strumento, fino alla risposta", async () => {
  const { rispondiMcp } = await import("../src/mcp.ts");
  const risposte: { isError?: boolean; tools?: unknown[]; protocolVersion?: string }[] = [];
  // Qui, a differenza dell'avvio su Cloudflare, la risposta si può creare: se ne controlla il contenuto.
  await riscalda(async (richiesta, env) => {
    if (!richiesta.url.endsWith("/mcp")) return new Response();
    const r = await rispondiMcp(richiesta, env, "https://riscaldamento.invalid");
    risposte.push(((await r.clone().json()) as { result: object }).result);
    return r;
  });
  assert.equal(risposte.length % (STRUMENTI.length + 2), 0);
  for (const [i, r] of risposte.slice(2, STRUMENTI.length + 2).entries()) assert.equal(r.isError, false, `${STRUMENTI[i]!.name}: ${JSON.stringify(r)}`);
});

test("se il riscaldamento fallisce il server parte lo stesso", async () => {
  await riscalda(async () => { throw new Error("prova"); });
});
