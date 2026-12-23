/** La parte di JSON Schema che serve agli strumenti: la stessa definizione si pubblica e si applica. */
export interface Schema {
  type?: string | string[];
  description?: string;
  properties?: Record<string, Schema>;
  required?: string[];
  additionalProperties?: boolean;
  items?: Schema;
  enum?: string[];
  pattern?: string;
  minLength?: number;
  maxLength?: number;
  minItems?: number;
  maxItems?: number;
  minimum?: number;
  exclusiveMinimum?: number;
  maximum?: number;
}

const NOMI: Record<string, string> = {
  string: "un testo", number: "un numero", integer: "un numero intero",
  boolean: "vero o falso", object: "un oggetto", array: "un elenco", null: "null",
};

/** Prepararne una costa molto più che usarla, e una giornata intera ne controlla decine. */
const espressioni = new Map<string, RegExp>();

function espressione(modello: string): RegExp {
  let pronta = espressioni.get(modello);
  if (!pronta) espressioni.set(modello, pronta = new RegExp(modello));
  return pronta;
}

function tipoDi(v: unknown): string {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  return typeof v;
}

/** Restituisce il primo problema trovato, in italiano, oppure null. */
export function controlla(valore: unknown, schema: Schema, dove = ""): string | null {
  const qui = dove || "gli argomenti";
  if (schema.type) {
    const ammessi = Array.isArray(schema.type) ? schema.type : [schema.type];
    const tipo = tipoDi(valore);
    const giusto = ammessi.some((t) => t === tipo || (t === "integer" && Number.isInteger(valore)));
    if (!giusto || (tipo === "number" && !Number.isFinite(valore))) {
      return `${qui}: serve ${ammessi.map((t) => NOMI[t]).join(" o ")}.`;
    }
  }
  if (typeof valore === "string") {
    if (schema.enum && !schema.enum.includes(valore)) return `${qui}: valori ammessi ${schema.enum.join(", ")}.`;
    if (schema.minLength !== undefined && valore.trim().length < schema.minLength) return `${qui}: non può essere vuoto.`;
    if (schema.maxLength !== undefined && valore.length > schema.maxLength) {
      return `${qui}: massimo ${schema.maxLength} caratteri.`;
    }
    if (schema.pattern && !espressione(schema.pattern).test(valore)) return `${qui}: formato non valido. ${schema.description ?? ""}`;
  }
  if (typeof valore === "number") {
    if (schema.minimum !== undefined && valore < schema.minimum) return `${qui}: minimo ${schema.minimum}.`;
    if (schema.exclusiveMinimum !== undefined && valore <= schema.exclusiveMinimum) {
      return `${qui}: deve essere maggiore di ${schema.exclusiveMinimum}.`;
    }
    if (schema.maximum !== undefined && valore > schema.maximum) return `${qui}: massimo ${schema.maximum}.`;
  }
  if (Array.isArray(valore)) {
    if (schema.minItems !== undefined && valore.length < schema.minItems) return `${qui}: servono almeno ${schema.minItems} elementi.`;
    if (schema.maxItems !== undefined && valore.length > schema.maxItems) return `${qui}: massimo ${schema.maxItems} elementi.`;
    for (const [i, elemento] of valore.entries()) {
      const problema = schema.items && controlla(elemento, schema.items, `${dove}[${i + 1}]`);
      if (problema) return problema;
    }
  } else if (typeof valore === "object" && valore !== null && schema.properties) {
    const oggetto = valore as Record<string, unknown>;
    for (const nome of schema.required ?? []) {
      if (oggetto[nome] === undefined) return `${qui}: manca "${nome}".`;
    }
    for (const [nome, v] of Object.entries(oggetto)) {
      if (v === undefined) continue;
      const sotto = Object.hasOwn(schema.properties, nome) ? schema.properties[nome] : undefined;
      if (!sotto) {
        if (schema.additionalProperties === false) return `${qui}: "${nome}" non esiste. Ammessi: ${Object.keys(schema.properties).join(", ")}.`;
        continue;
      }
      const problema = controlla(v, sotto, dove ? `${dove}.${nome}` : nome);
      if (problema) return problema;
    }
  }
  return null;
}
