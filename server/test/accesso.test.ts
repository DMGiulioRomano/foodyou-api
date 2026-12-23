import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createHash } from "node:crypto";
import { Response as RispostaFinta } from "miniflare";
import { avviaServer, chiama, CODICE, codiceTelefono, collegaClaude, consenti, gestione, impronta, RITORNO, type Server, telefonoFinto } from "./aiuti.ts";

let s: Server;
before(async () => { s = await avviaServer(); });
after(() => s.chiudi());

const VERIFICA = "v".repeat(50);
const SFIDA = createHash("sha256").update(VERIFICA).digest("base64url");
const mcp = (corpo: unknown, intestazioni: Record<string, string> = {}) => fetch(`${s.url}/mcp`, {
  method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...intestazioni },
  body: typeof corpo === "string" ? corpo : JSON.stringify(corpo),
});
const ELENCO = { jsonrpc: "2.0", id: 1, method: "tools/list" };

async function registra(ritorni: unknown = [RITORNO]) {
  return fetch(`${s.url}/register`, { method: "POST", body: JSON.stringify({ client_name: "Prova", redirect_uris: ritorni }) });
}
const cliente = async () => ((await (await registra()).json()) as any).client_id as string;
function indirizzo(p: Record<string, string>) {
  return `${s.url}/authorize?${new URLSearchParams({
    response_type: "code", redirect_uri: RITORNO, code_challenge: SFIDA, code_challenge_method: "S256", state: "s1", resource: `${s.url}/mcp`, ...p,
  })}`;
}
const token = (p: Record<string, string>) => fetch(`${s.url}/token`, { method: "POST", body: new URLSearchParams(p) });
async function autorizzato() {
  const client_id = await cliente();
  const r = await consenti(indirizzo({ client_id }));
  const code = new URL(r.headers.get("Location")!).searchParams.get("code")!;
  return { client_id, code };
}
const scambia = (client_id: string, code: string, p: Record<string, string> = {}) =>
  token({ grant_type: "authorization_code", client_id, code, redirect_uri: RITORNO, code_verifier: VERIFICA, ...p });

test("senza codice di accesso robusto il server resta chiuso", async () => {
  for (const codice of [null, "corto"]) {
    const chiuso = await avviaServer(codice);
    for (const p of ["/", "/mcp", "/authorize", "/.well-known/oauth-authorization-server", "/app/comandi"]) {
      assert.equal((await fetch(chiuso.url + p)).status, 503, p);
    }
    await chiuso.chiudi();
  }
});

test("le richieste senza autorizzazione, con chiave falsa o malformate sono rifiutate", async () => {
  const senza = await mcp(ELENCO);
  assert.equal(senza.status, 401);
  assert.match(senza.headers.get("WWW-Authenticate")!, /resource_metadata="http.*\/\.well-known\/oauth-protected-resource\/mcp"/);
  for (const a of ["Bearer sbagliata", `Bearer ${"a".repeat(43)}`, "Basic abc", "Bearer", `Bearer ${CODICE}`, "Bearer ' OR 1=1 --"]) {
    assert.equal((await mcp(ELENCO, { Authorization: a })).status, 401, a);
  }
  assert.equal((await mcp(ELENCO, { Origin: "https://malintenzionato.example" })).status, 403);
  assert.equal((await fetch(`${s.url}/mcp?access_token=${CODICE}`)).status, 401, "mai chiavi nell'indirizzo");
  for (const p of ["/app/comandi", "/app/manifesto"]) assert.equal((await fetch(s.url + p)).status, 401);
  for (const p of ["/app/copia", "/app/conferma", "/app/scollega"]) {
    assert.equal((await fetch(s.url + p, { method: "POST", body: "{}", headers: { Authorization: `Bearer ${"b".repeat(43)}` } })).status, 401, p);
  }
  assert.equal((await fetch(`${s.url}/app/collega`, { method: "POST", body: "{non json" })).status, 400);
  assert.equal((await fetch(`${s.url}/app/collega`, { method: "POST", body: JSON.stringify({ codice: "inventato", impronta: "a".repeat(64) }) })).status, 403);
  assert.equal((await fetch(`${s.url}/inesistente`)).status, 404);
});

test("i metadati corrispondono a quello che chiede Claude", async () => {
  const r = (await (await fetch(`${s.url}/.well-known/oauth-protected-resource/mcp`)).json()) as any;
  assert.equal(r.resource, `${s.url}/mcp`);
  assert.deepEqual(r.authorization_servers, [s.url]);
  const a = (await (await fetch(`${s.url}/.well-known/oauth-authorization-server`)).json()) as any;
  assert.equal(a.issuer, s.url);
  assert.deepEqual(a.code_challenge_methods_supported, ["S256"]);
  assert.equal(a.client_id_metadata_document_supported, true);
  assert.deepEqual(a.token_endpoint_auth_methods_supported, ["none"]);
  assert.ok(a.scopes_supported.includes("offline_access"));
});

test("la registrazione accetta solo Claude e programmi locali", async () => {
  assert.equal((await registra()).status, 201);
  assert.equal((await registra(["https://claude.ai/api/mcp/auth_callback"])).status, 201);
  for (const r of [
    ["https://malintenzionato.example/cb"], ["https://claude.ai.example.com/api/mcp/auth_callback"], ["https://claude.ai/altro"],
    ["http://claude.ai/api/mcp/auth_callback"], ["javascript:alert(1)"], ["https://claude.ai/api/mcp/auth_callback?x=1"],
    ["http://localhost@malintenzionato.example/"], [], "testo", [RITORNO, "https://x.example"],
  ]) assert.equal((await registra(r)).status, 400, JSON.stringify(r));
});

test("la pagina di consenso chiede il codice e non rimanda a indirizzi non verificati", async () => {
  const client_id = await cliente();
  const pagina = await fetch(indirizzo({ client_id }));
  assert.equal(pagina.status, 200);
  assert.match(pagina.headers.get("Content-Security-Policy")!, /frame-ancestors 'none'/);
  assert.equal(pagina.headers.get("X-Frame-Options"), "DENY");
  const sbagliato = await consenti(indirizzo({ client_id }), "codice-sbagliato");
  assert.equal(sbagliato.status, 403);
  assert.equal(sbagliato.headers.get("Location"), null);
  const rifiuto = await consenti(indirizzo({ client_id }), "", "rifiuta");
  assert.equal(new URL(rifiuto.headers.get("Location")!).searchParams.get("error"), "access_denied");
  for (const p of [
    { client_id: "inventato" }, { client_id: `${client_id}x` }, { client_id, redirect_uri: "https://malintenzionato.example/cb" },
    { client_id, redirect_uri: "http://localhost:9/altro" }, { client_id: "https://malintenzionato.example/client.json" },
  ] as Record<string, string>[]) {
    const r = await fetch(indirizzo(p), { redirect: "manual" });
    assert.equal(r.status, 400, JSON.stringify(p));
    assert.equal(r.headers.get("Location"), null);
  }
  for (const [p, errore] of [
    [{ code_challenge_method: "plain" }, "invalid_request"], [{ code_challenge: "" }, "invalid_request"],
    [{ response_type: "token" }, "unsupported_response_type"], [{ resource: "https://altro.example/mcp" }, "invalid_target"],
  ] as const) {
    const r = await fetch(indirizzo({ client_id, ...p }), { redirect: "manual" });
    assert.equal(new URL(r.headers.get("Location")!).searchParams.get("error"), errore);
  }
  const conHtml = ((await (await fetch(`${s.url}/register`, {
    method: "POST", body: JSON.stringify({ client_name: "<script>alert(1)</script>", redirect_uris: [RITORNO] }),
  })).json()) as any).client_id;
  assert.ok(!(await (await fetch(indirizzo({ client_id: conHtml }))).text()).includes("<script>alert"));
  assert.equal((await fetch(indirizzo({ client_id, redirect_uri: "http://localhost:55555/callback" }))).status, 200, "la porta locale può cambiare");
});

test("CIMD: accetta il documento di Claude e verifica il ritorno", async () => {
  const client_id = "https://claude.ai/oauth/documento-di-prova.json";
  const redirect_uri = "https://claude.ai/api/mcp/auth_callback";
  s.cimd.risposta = () => RispostaFinta.json({ client_id, client_name: "Claude di prova", redirect_uris: [redirect_uri] });
  assert.match(await (await fetch(indirizzo({ client_id, redirect_uri }))).text(), /Claude di prova/);
  s.cimd.risposta = () => RispostaFinta.json({ client_id: "https://claude.ai/altro", redirect_uris: [redirect_uri] });
  assert.equal((await fetch(indirizzo({ client_id, redirect_uri }))).status, 400);
  s.cimd.risposta = () => RispostaFinta.json({ client_id, redirect_uris: ["https://claude.com/api/mcp/auth_callback"] });
  assert.equal((await fetch(indirizzo({ client_id, redirect_uri }))).status, 400);
  s.cimd.risposta = () => new RispostaFinta("giù", { status: 503 });
  assert.equal((await fetch(indirizzo({ client_id, redirect_uri }))).status, 200, "documento irraggiungibile: valgono gli indirizzi ufficiali");
  const prima = s.cimd.chiamate.length;
  assert.equal((await fetch(indirizzo({ client_id: "https://malintenzionato.example/x", redirect_uri }))).status, 400);
  assert.equal(s.cimd.chiamate.length, prima, "nessuna richiesta verso altri siti");
});

test("PKCE, codice monouso e legato al cliente", async () => {
  const a = await autorizzato();
  assert.equal((await scambia(a.client_id, a.code, { code_verifier: "w".repeat(50) })).status, 400);
  assert.equal((await scambia(a.client_id, a.code)).status, 400, "il codice è bruciato al primo tentativo");
  const b = await autorizzato();
  assert.equal((await scambia(await cliente() + "x", b.code)).status, 400);
  const c = await autorizzato();
  assert.equal((await scambia(c.client_id, c.code, { redirect_uri: "http://localhost:1/callback" })).status, 400);
  const d = await autorizzato();
  const buono = (await (await scambia(d.client_id, d.code)).json()) as any;
  assert.equal((await mcp(ELENCO, { Authorization: `Bearer ${buono.access_token}` })).status, 200);
  assert.equal((await scambia(d.client_id, d.code)).status, 400);
  assert.equal((await mcp(ELENCO, { Authorization: `Bearer ${buono.access_token}` })).status, 401, "il riuso del codice revoca tutto");
  const e = await autorizzato();
  await s.db.prepare("UPDATE codici SET scade = 1").run();
  assert.equal((await scambia(e.client_id, e.code)).status, 400, "codice scaduto");
  assert.equal((await token({ grant_type: "password" })).status, 400);
});

test("rinnovo: tollera una risposta persa, scopre un riuso", async () => {
  const a = await autorizzato();
  const uno = (await (await scambia(a.client_id, a.code)).json()) as any;
  const rinnova = (t: string, client_id = a.client_id) => token({ grant_type: "refresh_token", refresh_token: t, client_id });
  assert.equal((await rinnova(uno.refresh_token, "altro")).status, 400);
  assert.equal((await rinnova(uno.access_token)).status, 400, "un accesso non vale come rinnovo");
  assert.equal((await mcp(ELENCO, { Authorization: `Bearer ${uno.refresh_token}` })).status, 401, "un rinnovo non vale come accesso");
  assert.equal((await rinnova(uno.refresh_token)).status, 200, "questa risposta va persa");
  await s.db.prepare("UPDATE token SET chiuso = chiuso - 99999 WHERE chiuso IS NOT NULL").run();
  const due = (await (await rinnova(uno.refresh_token)).json()) as any;
  assert.equal((await mcp(ELENCO, { Authorization: `Bearer ${due.access_token}` })).status, 200, "il vecchio valeva ancora");
  assert.equal((await rinnova(uno.refresh_token)).status, 200, "richieste partite insieme");
  await s.db.prepare("UPDATE token SET chiuso = chiuso - 99999 WHERE chiuso IS NOT NULL").run();
  assert.equal((await rinnova(uno.refresh_token)).status, 400, "riuso dopo la chiusura");
  assert.equal((await mcp(ELENCO, { Authorization: `Bearer ${due.access_token}` })).status, 401, "tutta la famiglia è revocata");
  const b = await autorizzato();
  const tre = (await (await scambia(b.client_id, b.code)).json()) as any;
  await s.db.prepare("UPDATE token SET scade = 1").run();
  assert.equal((await mcp(ELENCO, { Authorization: `Bearer ${tre.access_token}` })).status, 401, "accesso scaduto");
});

test("il giro completo riesce con il client ufficiale e si può revocare", async () => {
  const { client } = await collegaClaude(s.url);
  assert.equal((await client.listTools()).tools.length, 15);
  assert.equal((await gestione(s.url, "scollega_claude")).stato, 200);
  await assert.rejects(client.listTools());
});

test("nel database restano solo impronte", async () => {
  const { memoria } = await collegaClaude(s.url);
  const t = await telefonoFinto(s.url);
  const tutto = JSON.stringify([
    (await s.db.prepare("SELECT * FROM token").all()).results, (await s.db.prepare("SELECT * FROM codici").all()).results,
    (await s.db.prepare("SELECT * FROM telefono").all()).results, (await s.db.prepare("SELECT * FROM stato").all()).results,
  ]);
  for (const segreto of [memoria.token.access_token, memoria.token.refresh_token, t.chiave, t.codice, CODICE]) assert.ok(!tutto.includes(segreto));
});

test("telefono: codice monouso, ripetibile solo dallo stesso telefono, chiave revocabile", async () => {
  const t = await telefonoFinto(s.url);
  assert.equal((await t.collega()).status, 200, "la stessa richiesta ripetuta riesce");
  assert.equal((await t.collega("altra-chiave")).status, 403, "un altro telefono non può usare lo stesso codice");
  assert.equal((await t.richiesta("GET", "/app/comandi")).status, 200);
  const nuovo = await telefonoFinto(s.url);
  assert.equal((await t.richiesta("GET", "/app/comandi")).status, 401, "vale un solo telefono");
  assert.equal((await nuovo.richiesta("GET", "/app/comandi")).status, 200);
  assert.equal((await gestione(s.url, "scollega_telefono")).stato, 200);
  assert.equal((await nuovo.richiesta("GET", "/app/comandi")).status, 401, "chiave revocata");
  const testo = await codiceTelefono(s.url);
  await s.db.prepare("UPDATE codici SET scade = 1 WHERE tipo = 'telefono'").run();
  const scaduto = await fetch(`${s.url}/app/collega`, {
    method: "POST", body: JSON.stringify({ codice: /1:([^@]+)@/.exec(testo)![1], impronta: impronta("x") }),
  });
  assert.equal(scaduto.status, 403);
});

test("la pagina di gestione è chiusa senza codice", async () => {
  assert.ok(!(await (await fetch(s.url)).text()).includes("Telefono"));
  const r = await gestione(s.url, "cancella", "sbagliato");
  assert.equal(r.stato, 403);
  const falsa = await fetch(s.url, { method: "POST", body: new URLSearchParams({ sessione: "eyJzY2FkZSI6OTk5OTk5OTk5OX0.AAAA", azione: "collega" }) });
  assert.equal(falsa.status, 403);
  assert.ok(!(await falsa.text()).includes("data-testo"));
});

test("cambiare il codice di accesso scollega tutto", async () => {
  const { memoria } = await collegaClaude(s.url);
  const t = await telefonoFinto(s.url);
  await s.db.prepare("UPDATE token SET epoca = 'vecchia'").run();
  await s.db.prepare("UPDATE telefono SET epoca = 'vecchia'").run();
  assert.equal((await mcp(ELENCO, { Authorization: `Bearer ${memoria.token.access_token}` })).status, 401);
  assert.equal((await t.richiesta("GET", "/app/comandi")).status, 401);
});

test("una chiave inventata o ritoccata viene respinta, anche se ha la forma giusta", async () => {
  const { memoria } = await collegaClaude(s.url);
  const vera: string = memoria.token.access_token;
  assert.equal((await mcp(ELENCO, { Authorization: `Bearer ${vera}` })).status, 200);
  const cambiata = (i: number) => vera.slice(0, i) + (vera[i] === "A" ? "B" : "A") + vera.slice(i + 1);
  for (const falsa of [cambiata(0), cambiata(31), cambiata(32), cambiata(vera.length - 2), vera.slice(0, 32), vera.slice(0, -1), "A".repeat(vera.length), memoria.token.refresh_token]) {
    assert.equal((await mcp(ELENCO, { Authorization: `Bearer ${falsa}` })).status, 401);
  }
  // Firmata davvero, ma revocata: la firma da sola non basta.
  await s.db.prepare("DELETE FROM token").run();
  assert.equal((await mcp(ELENCO, { Authorization: `Bearer ${vera}` })).status, 401);
});

test("senza cifratura il server non accetta niente", async () => {
  const pagina = await s.manda("http://diario.esempio.test/?x=1");
  assert.equal(pagina.status, 308);
  assert.equal(pagina.headers.get("Location"), "https://diario.esempio.test/?x=1");
  for (const percorso of ["/", "/authorize", "/token", "/mcp", "/app/comandi"]) {
    const r = await s.manda(`http://diario.esempio.test${percorso}`, { method: "POST", body: "codice=x" });
    assert.equal(r.status, 403, percorso);
  }
  const sicura = await s.manda("https://diario.esempio.test/");
  assert.equal(sicura.status, 200);
  assert.match(sicura.headers.get("Strict-Transport-Security") ?? "", /max-age/);
});

test("il codice QR si legge e contiene il testo giusto", async () => {
  const { default: qrcode } = await import("qrcode-generator");
  const { default: jsQR } = await import("jsqr") as any;
  const testo = await codiceTelefono(s.url);
  assert.equal(testo.endsWith(`@${s.url}`), true);
  const q = qrcode(0, "M");
  q.addData(testo);
  q.make();
  const [n, scala, bordo] = [q.getModuleCount(), 6, 4];
  const lato = (n + bordo * 2) * scala;
  const punti = new Uint8ClampedArray(lato * lato * 4).fill(255);
  for (let y = 0; y < lato; y++) for (let x = 0; x < lato; x++) {
    const [r, c] = [Math.floor(y / scala) - bordo, Math.floor(x / scala) - bordo];
    if (r >= 0 && c >= 0 && r < n && c < n && q.isDark(r, c)) punti.fill(0, (y * lato + x) * 4, (y * lato + x) * 4 + 3);
  }
  assert.equal((jsQR.default ?? jsQR)(punti, lato, lato).data, testo);
});

test("stato_comandi risponde anche senza telefono", async () => {
  await gestione(s.url, "cancella");
  const { client } = await collegaClaude(s.url);
  const r = await chiama(client, "stato_comandi");
  assert.match(r.dati.copia.avviso, /Nessun telefono/);
  const w = await chiama(client, "crea_prodotto", { nome: "X", nutrienti: { energia_kcal: 1 } });
  assert.equal(w.errore, true);
});
