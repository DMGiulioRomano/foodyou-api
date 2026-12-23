/**
 * Ora locale senza Intl. Creare il primo Intl.DateTimeFormat con un fuso carica l'intero archivio dei
 * fusi: a ogni avvio del server costa da solo quasi tutti i 10 ms di CPU concessi a una richiesta.
 */
const secondiPerOra = 3600;

const centrale = "Rome San_Marino Vatican Paris Berlin Madrid Vienna Zurich Vaduz Brussels Amsterdam Luxembourg Monaco Malta " +
  "Copenhagen Oslo Stockholm Prague Bratislava Warsaw Budapest Ljubljana Zagreb Belgrade Sarajevo Skopje Podgorica Tirane Andorra";
const occidentale = "London Dublin Lisbon";
const orientale = "Athens Helsinki Bucharest Sofia Riga Tallinn Vilnius";

/** Ore di differenza da UTC, d'inverno, dei fusi che seguono le date europee dell'ora legale. */
const EUROPEI = new Map<string, number>(
  ([[occidentale, 0], [centrale, 1], [orientale, 2]] as const)
    .flatMap(([citta, ore]) => citta.split(" ").map((c) => [`Europe/${c}`, ore] as const)),
);

const ultimaDomenica = (anno: number, mese: number): number => {
  const fine = new Date(Date.UTC(anno, mese + 1, 0, 1)); // ultimo giorno del mese, all'una UTC
  return fine.getTime() / 1000 - fine.getUTCDay() * 24 * secondiPerOra;
};

/** Dall'ultima domenica di marzo all'ultima di ottobre, sempre all'una UTC (direttiva 2000/84/CE). */
function legale(secondi: number): boolean {
  const anno = new Date(secondi * 1000).getUTCFullYear();
  return secondi >= ultimaDomenica(anno, 2) && secondi < ultimaDomenica(anno, 9);
}

/** Per gli altri fusi del mondo resta Intl: più lento, ma giusto ovunque. */
const formati = new Map<string, Intl.DateTimeFormat>();

function conIntl(secondi: number, fuso: string): string {
  let formato = formati.get(fuso);
  if (!formato) {
    formato = new Intl.DateTimeFormat("sv-SE", { timeZone: fuso, dateStyle: "short", timeStyle: "short" });
    formati.clear();
    formati.set(fuso, formato);
  }
  return formato.format(new Date(secondi * 1000));
}

/** "2026-12-22 14:05" nel fuso orario del telefono. */
export function oraLocale(secondi: number, fuso: string): string {
  const ore = EUROPEI.get(fuso);
  if (ore === undefined) return conIntl(secondi, fuso);
  const locali = secondi + (ore + (legale(secondi) ? 1 : 0)) * secondiPerOra;
  return new Date(locali * 1000).toISOString().slice(0, 16).replace("T", " ");
}

export function fusoValido(fuso: string | undefined): string {
  if (fuso === undefined) return "Europe/Rome";
  if (EUROPEI.has(fuso)) return fuso;
  try {
    conIntl(0, fuso);
    return fuso;
  } catch {
    return "Europe/Rome";
  }
}
