import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { rispondiMcp } from "../src/mcp.ts";
import { riscalda } from "../src/riscaldamento.ts";
import { rispondiTelefono } from "../src/telefono.ts";

const migrazioni = new URL("../migrations/", import.meta.url);

test("nessuna domanda rilegge tutti i comandi: il piano gratuito conta le righe lette", async () => {
  // Il riscaldamento usa ogni strumento e l'invio dal telefono: qui se ne raccolgono le domande.
  const domande = new Set<string>();
  await riscalda(async (richiesta, env) => {
    const DB = { ...env.DB, prepare: (sql: string) => { domande.add(sql); return env.DB.prepare(sql); } } as D1Database;
    const url = new URL(richiesta.url);
    if (url.pathname === "/mcp") return rispondiMcp(richiesta, { ...env, DB }, url.origin);
    if (url.pathname.startsWith("/app/")) return rispondiTelefono(richiesta, { ...env, DB }, url);
    return new Response();
  });
  const suiComandi = [...domande].filter((sql) => /\bcomandi\b/.test(sql));
  for (const pezzo of ["stato = 'rifiutato' AND concluso", "INSERT INTO comandi", "DELETE FROM comandi", "UPDATE comandi"]) {
    assert.ok(suiComandi.some((sql) => sql.includes(pezzo)), `la prova non vede più la domanda «${pezzo}»`);
  }

  const db = new DatabaseSync(":memory:");
  for (const file of readdirSync(migrazioni).sort()) db.exec(readFileSync(new URL(file, migrazioni), "utf8"));
  for (const sql of suiComandi) {
    if (/ORDER BY seq DESC LIMIT \?1\s*$/.test(sql)) continue; // stato_comandi: legge solo gli ultimi, quanti ne chiede
    const piano = (db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as { detail: string }[]).map((r) => r.detail);
    const tutta = piano.filter((p) => /^SCAN (comandi|k)\b/.test(p) && !p.includes("comandi_in_coda"));
    assert.deepEqual(tutta, [], `rilegge tutta la tabella: ${sql}`);
  }
});
