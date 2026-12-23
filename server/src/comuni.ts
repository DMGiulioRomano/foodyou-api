export interface Env {
  DB: D1Database;
  /** Codice lungo casuale che protegge le pagine riservate. È l'unico segreto. */
  CODICE_ACCESSO?: string;
}

export const LUNGHEZZA_MINIMA_CODICE = 32;

const codifica = new TextEncoder();

export const adesso = (): number => Math.floor(Date.now() / 1000);

export function base64url(dati: Uint8Array): string {
  let testo = "";
  for (const b of dati) testo += String.fromCharCode(b);
  return btoa(testo).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

export function daBase64url(testo: string): string {
  const binario = atob(testo.replaceAll("-", "+").replaceAll("_", "/"));
  return new TextDecoder().decode(Uint8Array.from(binario, (c) => c.charCodeAt(0)));
}

export function casuale(byte = 32): string {
  return base64url(crypto.getRandomValues(new Uint8Array(byte)));
}

/** Identificativi brevi da leggere e ripetere: niente lettere che si confondono. */
export function idBreve(): string {
  const alfabeto = "abcdefghjkmnpqrstuvwxyz23456789";
  let id = "";
  while (id.length < 10) {
    for (const b of crypto.getRandomValues(new Uint8Array(16))) {
      if (b < alfabeto.length * 8 && id.length < 10) id += alfabeto[b % alfabeto.length];
    }
  }
  return id;
}

async function digest(testo: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", codifica.encode(testo)));
}

export async function sha256(testo: string): Promise<string> {
  return Array.from(await digest(testo), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function sha256base64url(testo: string): Promise<string> {
  return base64url(await digest(testo));
}

/** Confronto a tempo costante: non rivela quanti caratteri iniziali sono giusti. */
export async function uguali(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([digest(a), digest(b)]);
  let differenza = 0;
  for (let i = 0; i < x.length; i++) differenza |= x[i]! ^ y[i]!;
  return differenza === 0;
}

let ultimaChiave: { codice: string; chiave: Promise<CryptoKey> } | null = null;

export async function firma(env: Env, uso: string, testo: string): Promise<string> {
  if (ultimaChiave?.codice !== env.CODICE_ACCESSO) {
    const importa = crypto.subtle.importKey(
      "raw",
      codifica.encode(env.CODICE_ACCESSO!),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    ultimaChiave = { codice: env.CODICE_ACCESSO!, chiave: importa };
  }
  const chiave = await ultimaChiave!.chiave;
  const dati = codifica.encode(`${uso}\n${testo}`);
  return base64url(new Uint8Array(await crypto.subtle.sign("HMAC", chiave, dati)));
}

/** Testo leggibile ma non falsificabile, valido finché non cambia il codice di accesso. */
export async function sigilla(env: Env, uso: string, contenuto: unknown): Promise<string> {
  const corpo = base64url(codifica.encode(JSON.stringify(contenuto)));
  return `${corpo}.${await firma(env, uso, corpo)}`;
}

export async function apri<T>(env: Env, uso: string, sigillato: string): Promise<T | null> {
  const [corpo, firmaRicevuta, ...resto] = sigillato.split(".");
  if (!corpo || !firmaRicevuta || resto.length > 0) return null;
  if (!(await uguali(await firma(env, uso, corpo), firmaRicevuta))) return null;
  try {
    return JSON.parse(daBase64url(corpo)) as T;
  } catch {
    return null;
  }
}

/** Cambia quando cambia il codice di accesso: così cambiarlo scollega tutto. */
export async function epocaAccesso(env: Env): Promise<string> {
  // Il codice cambia solo pubblicando di nuovo: finché è lo stesso non serve rifare la firma.
  if (ultimaEpoca?.codice !== env.CODICE_ACCESSO) {
    ultimaEpoca = { codice: env.CODICE_ACCESSO, epoca: (await firma(env, "epoca", "")).slice(0, 16) };
  }
  return ultimaEpoca!.epoca;
}
let ultimaEpoca: { codice: string | undefined; epoca: string } | null = null;

/**
 * Il piano gratuito ha un numero massimo di righe lette e scritte al giorno. Finite quelle, il database
 * rifiuta ogni domanda fino a mezzanotte UTC. Nulla si perde: basta dirlo invece di dare un errore qualsiasi.
 */
export function limiteGiornaliero(e: unknown): boolean {
  return /free tier daily row (read|write) limit/i.test(String((e as Error | null)?.message ?? e));
}
export const QUANDO_RIPRENDE = "dopo la mezzanotte UTC, cioè l'una di notte in Italia (le due con l'ora legale)";

const INTESTAZIONI = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Strict-Transport-Security": "max-age=31536000",
};

export function rispostaJson(corpo: unknown, stato = 200, altre: HeadersInit = {}): Response {
  return testoJson(JSON.stringify(corpo), stato, altre);
}

export function testoJson(corpo: string, stato = 200, altre: HeadersInit = {}): Response {
  return new Response(corpo, {
    status: stato,
    headers: { ...INTESTAZIONI, "Content-Type": "application/json; charset=utf-8", ...altre },
  });
}

export function pagina(titolo: string, corpo: string, stato = 200, destinazioni = ""): Response {
  const html = `<!doctype html><html lang="it"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>${testoHtml(titolo)}</title><link rel="stylesheet" href="/stile.css"></head>
<body><main><h1>${testoHtml(titolo)}</h1>${corpo}</main></body></html>`;
  return new Response(html, {
    status: stato,
    headers: {
      ...INTESTAZIONI,
      "Content-Type": "text/html; charset=utf-8",
      "X-Frame-Options": "DENY",
      "Content-Security-Policy":
        "default-src 'none'; style-src 'self'; script-src 'self'; img-src data:; base-uri 'none'; " +
        `frame-ancestors 'none'; form-action 'self' ${destinazioni}`.trim(),
    },
  });
}

export function testoHtml(testo: string): string {
  return testo.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** Legge il corpo senza superare il limite, anche se la dimensione non è dichiarata. */
export async function corpoLimitato(richiesta: Request, massimo: number): Promise<string | null> {
  const dichiarata = richiesta.headers.get("Content-Length");
  if (Number(dichiarata ?? 0) > massimo) return null;
  if (!richiesta.body) return "";
  // Con la lunghezza dichiarata il corpo non può essere più lungo: leggerlo in un colpo costa molta meno CPU.
  if (dichiarata !== null && /^\d+$/.test(dichiarata)) return richiesta.text();
  const pezzi: Uint8Array[] = [];
  let totale = 0;
  const lettore = richiesta.body.getReader();
  for (;;) {
    const { done, value } = await lettore.read();
    if (done) break;
    totale += value.byteLength;
    if (totale > massimo) {
      await lettore.cancel();
      return null;
    }
    pezzi.push(value);
  }
  const tutto = new Uint8Array(totale);
  let posizione = 0;
  for (const p of pezzi) {
    tutto.set(p, posizione);
    posizione += p.byteLength;
  }
  return new TextDecoder().decode(tutto);
}

/** Testo per le ricerche: senza accenti, maiuscole e punteggiatura. Uguale nell'app. */
export function normalizza(testo: string): string {
  // Senza lettere accentate il risultato è lo stesso e costa molto meno.
  if (/^[\x00-\x7f]*$/.test(testo)) return testo.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return testo
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}
