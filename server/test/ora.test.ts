import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizza } from "../src/comuni.ts";
import { fusoValido, oraLocale } from "../src/ora.ts";

const FUSI = ["Europe/Rome", "Europe/London", "Europe/Dublin", "Europe/Lisbon", "Europe/Athens", "Europe/Helsinki", "Europe/Paris", "Europe/Tirane", "Europe/Belgrade", "Europe/Warsaw", "Europe/Sofia"];

test("l'ora calcolata a mano coincide con Intl, cambi dell'ora compresi", () => {
  for (const fuso of FUSI) {
    const vero = new Intl.DateTimeFormat("sv-SE", { timeZone: fuso, dateStyle: "short", timeStyle: "short" });
    const controlla = (s: number) => assert.equal(oraLocale(s, fuso), vero.format(new Date(s * 1000)), `${fuso} ${new Date(s * 1000).toISOString()}`);
    for (let anno = 2024; anno <= 2037; anno++) {
      // Ogni mezz'ora nelle settimane in cui cambia l'ora, poi un punto al giorno.
      for (const mese of [2, 9]) for (let s = Date.UTC(anno, mese, 24) / 1000; s < Date.UTC(anno, mese + 1, 2) / 1000; s += 1799) controlla(s);
      for (let s = Date.UTC(anno, 0, 1) / 1000; s < Date.UTC(anno + 1, 0, 1) / 1000; s += 86_399) controlla(s);
    }
  }
});

test("gli altri fusi passano da Intl, quelli inventati diventano Roma", () => {
  const s = Date.UTC(2026, 11, 23, 12) / 1000;
  assert.equal(oraLocale(s, fusoValido("Asia/Tokyo")), "2026-12-23 21:00");
  assert.equal(oraLocale(s, fusoValido("America/New_York")), "2026-12-23 07:00");
  assert.equal(fusoValido("Luna/Mare"), "Europe/Rome");
  assert.equal(fusoValido(undefined), "Europe/Rome");
});

test("normalizza dà lo stesso risultato con e senza la strada veloce", () => {
  const lunga = (t: string) => t.normalize("NFD").replace(/\p{M}+/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  for (const t of ["", "  ", "Pranzo", "RISO, bianco (1kg)", "a_b-c/d\n\te", "~|{}@`^", "Merenda · spuntino", "Pàté «È»", "crème brûlée 2×", "İstanbul", "ß"]) assert.equal(normalizza(t), lunga(t), JSON.stringify(t));
  for (let c = 0; c < 128; c++) assert.equal(normalizza(`a${String.fromCharCode(c)}Z`), lunga(`a${String.fromCharCode(c)}Z`), String(c));
});
