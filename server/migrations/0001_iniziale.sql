-- Comandi scritti da Claude e applicati dal telefono, in ordine di arrivo.
CREATE TABLE comandi (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  strumento TEXT NOT NULL,
  argomenti TEXT NOT NULL,
  riassunto TEXT NOT NULL,
  impronta TEXT NOT NULL,
  epoca TEXT,
  stato TEXT NOT NULL DEFAULT 'in_coda' CHECK (stato IN ('in_coda', 'applicato', 'rifiutato')),
  esito TEXT,
  creato INTEGER NOT NULL,
  concluso INTEGER
);
CREATE INDEX comandi_in_coda ON comandi (seq) WHERE stato = 'in_coda';

-- Copia dei dati del telefono: un documento per giorno, prodotto, ricetta…
CREATE TABLE copia (
  tipo TEXT NOT NULL CHECK (tipo IN ('giorno', 'prodotto', 'ricetta', 'pasti', 'obiettivi', 'info')),
  chiave TEXT NOT NULL,
  impronta TEXT NOT NULL,
  nome TEXT NOT NULL DEFAULT '',
  cerca TEXT NOT NULL DEFAULT '',
  csv TEXT,
  json TEXT NOT NULL CHECK (json_valid(json)),
  PRIMARY KEY (tipo, chiave)
) WITHOUT ROWID;

-- Valori singoli: contrassegno della copia, ora dell'ultima sincronizzazione.
CREATE TABLE stato (chiave TEXT PRIMARY KEY, valore TEXT NOT NULL) WITHOUT ROWID;

-- Codici monouso (accesso di Claude, collegamento del telefono). Solo impronte.
CREATE TABLE codici (
  impronta TEXT PRIMARY KEY,
  tipo TEXT NOT NULL CHECK (tipo IN ('oauth', 'telefono')),
  dati TEXT NOT NULL,
  scade INTEGER NOT NULL,
  usato INTEGER
) WITHOUT ROWID;

-- Autorizzazioni di Claude. Solo impronte.
CREATE TABLE token (
  impronta TEXT PRIMARY KEY,
  tipo TEXT NOT NULL CHECK (tipo IN ('accesso', 'rinnovo')),
  famiglia TEXT NOT NULL,
  cliente TEXT NOT NULL,
  epoca TEXT NOT NULL,
  scade INTEGER NOT NULL,
  sostituisce TEXT,
  chiuso INTEGER
) WITHOUT ROWID;

-- L'unico telefono collegato. Solo l'impronta della sua chiave.
CREATE TABLE telefono (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  impronta TEXT NOT NULL,
  epoca TEXT NOT NULL,
  nome TEXT NOT NULL,
  collegato INTEGER NOT NULL
);
