import type { Schema } from "./schema.ts";

export const MACRO = ["energia_kcal", "proteine_g", "carboidrati_g", "grassi_g"] as const;

/** Nutrienti mostrati sempre nel confronto con gli obiettivi; gli altri solo su richiesta. */
export const PRINCIPALI = [...MACRO, "grassi_saturi_g", "zuccheri_g", "fibre_g", "sale_g"];

/** Stesso ordine e stesse unità dell'app (Nutrienti.kt). */
export const ALTRI = [
  "grassi_saturi_g", "grassi_trans_g", "grassi_monoinsaturi_g", "grassi_polinsaturi_g", "omega3_g", "omega6_g",
  "zuccheri_g", "zuccheri_aggiunti_g", "fibre_g", "fibre_solubili_g", "fibre_insolubili_g", "sale_g",
  "colesterolo_mg", "caffeina_mg", "vitamina_a_ug", "vitamina_b1_mg", "vitamina_b2_mg", "vitamina_b3_mg",
  "vitamina_b5_mg", "vitamina_b6_mg", "vitamina_b7_ug", "vitamina_b9_ug", "vitamina_b12_ug", "vitamina_c_mg",
  "vitamina_d_ug", "vitamina_e_mg", "vitamina_k_ug", "manganese_mg", "magnesio_mg", "potassio_mg", "calcio_mg",
  "rame_mg", "zinco_mg", "sodio_mg", "ferro_mg", "fosforo_mg", "selenio_ug", "iodio_ug", "cromo_ug",
];

export function schemaNutrienti(description: string, annullabile: boolean, soloAltri = false): Schema {
  const type = annullabile ? ["number", "null"] : "number";
  const nomi = soloAltri ? ALTRI : [...MACRO, ...ALTRI];
  return {
    type: "object",
    description,
    properties: Object.fromEntries(nomi.map((n) => [n, { type, minimum: 0, maximum: 1_000_000 }])),
    additionalProperties: false,
  };
}

// Intestazione uguale a quella dell'esportazione dell'app: i file sono intercambiabili.
export const INTESTAZIONE_CSV = [
  "Name", "Brand", "Barcode", "Note", "Is Liquid", "Package Weight (g)", "Serving Weight (g)", "Source URL",
  "Proteins (g)", "Carbohydrates (g)", "Energy (kcal)", "Fats (g)", "Saturated Fats (g)", "Trans Fats (g)",
  "Monounsaturated Fats (g)", "Polyunsaturated Fats (g)", "Omega-3 (g)", "Omega-6 (g)", "Sugars (g)",
  "Added Sugars (g)", "Dietary Fiber (g)", "Soluble Fiber (g)", "Insoluble Fiber (g)", "Salt (g)",
  "Cholesterol (g)", "Caffeine (g)", "Vitamin A (g)", "Vitamin B1 (g)", "Vitamin B2 (g)", "Vitamin B3 (g)",
  "Vitamin B5 (g)", "Vitamin B6 (g)", "Vitamin B7 (g)", "Vitamin B9 (g)", "Vitamin B12 (g)", "Vitamin C (g)",
  "Vitamin D (g)", "Vitamin E (g)", "Vitamin K (g)", "Manganese (g)", "Magnesium (g)", "Potassium (g)",
  "Calcium (g)", "Copper (g)", "Zinc (g)", "Sodium (g)", "Iron (g)", "Phosphorus (g)", "Selenium (g)",
  "Iodine (g)", "Chromium (g)",
].map((c) => `"${c}"`).join(",");
