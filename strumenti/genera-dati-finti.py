#!/usr/bin/env python3
"""Crea un database di Food You con dati inventati, a partire dallo schema 32 esportato da Room.

  genera-dati-finti.py <file.db>

60 prodotti solidi e liquidi, 40 ricette con note di 1.200 caratteri (alcune con sottoricette) e 60
giorni di diario fino a oggi. Sempre uguali a parità di giorno. Nessun dato viene da persone vere.
"""
import json
import pathlib
import random
import sqlite3
import sys
import time

radice = pathlib.Path(__file__).resolve().parent.parent
schema = json.loads((radice / "app/app/schemas/com.maksimowiczm.foodyou.app.infrastructure.room.FoodYouDatabase/32.json").read_text())["database"]
G, CONFEZIONE, PORZIONE, ML = 0, 1, 2, 3  # MeasurementTypeSQLConstants
caso = random.Random(32)

BASI = ["Riso", "Farro", "Orzo", "Lenticchie", "Ceci", "Fagioli", "Pollo", "Tacchino", "Merluzzo", "Salmone", "Patate",
        "Porri", "Zucchine", "Carote", "Pomodori", "Melanzane", "Mele", "Pere", "Fragole", "Noci", "Mandorle", "Ricotta",
        "Mozzarella", "Pane", "Pasta", "Farina", "Zucchero", "Burro", "Uova", "Cioccolato"]
LIQUIDI = ["Latte", "Olio d'oliva", "Brodo", "Succo d'arancia", "Tè", "Caffè", "Yogurt da bere", "Passata", "Aceto", "Panna"]
AGGETTIVI = ["integrale", "«della nonna»", '"extra"', "· bio", "più leggero", "così com'è", "à la crème"]
MARCHE = [None, "Prova Àncora", 'Cascina "Finta"', "L'Inventata", "Zuppè & Figli"]


def nota(titolo):
    righe = [f"Preparazione di {titolo}.", 'Mescola piano: "non bollire" · fuoco basso.', "",
             "Perché così? È più buono, purché tu usi l'olio giusto.", "Riga con, virgole; e punti e virgola"]
    testo = "\n".join(righe)
    n = 1
    while len(testo) < 1200:
        testo += f"\nPasso {n}: aggiungi «l'ingrediente» n° {n}, aspetta {n + 2} minuti e assaggia."
        n += 1
    return testo[:1200]


def crea(percorso):
    db = sqlite3.connect(percorso)
    db.execute("PRAGMA foreign_keys = ON")
    for e in schema["entities"]:
        nome = e["tableName"]
        db.execute(e["createSql"].replace("${TABLE_NAME}", nome))
        for i in e.get("indices", []):
            db.execute(i["createSql"].replace("${TABLE_NAME}", nome))
        for t in e.get("contentSyncTriggers", []):
            db.execute(t)
    for v in schema["views"]:
        db.execute(v["createSql"].replace("${VIEW_NAME}", v["viewName"]))
    for q in schema["setupQueries"]:
        db.execute(q)
    db.execute(f"PRAGMA user_version = {schema['version']}")
    riempi(db)
    db.commit()
    assert not db.execute("PRAGMA foreign_key_check").fetchall()
    db.close()


def inserisci(db, tabella, **valori):
    colonne = ", ".join(valori)
    segni = ", ".join("?" * len(valori))
    return db.execute(f"INSERT INTO {tabella} ({colonne}) VALUES ({segni})", list(valori.values())).lastrowid


def nutrienti(liquido):
    p, c, f = (round(caso.uniform(0, m), 1) for m in ((4, 12, 5) if liquido else (30, 60, 25)))
    valori = dict(energy=round(4 * p + 4 * c + 9 * f, 1), proteins=p, carbohydrates=c, fats=f)
    # Non tutti i prodotti hanno tutti i valori, come nella realtà.
    for nome, massimo in (("sugars", 20), ("dietaryFiber", 10), ("salt", 2), ("vitaminCMilli", 60), ("calciumMilli", 200), ("vitaminDMicro", 5)):
        if caso.random() < 0.6:
            valori[nome] = round(caso.uniform(0, massimo), 2)
    return valori


def riempi(db):
    adesso = int(time.time())
    oggi = adesso // 86400
    pasti = [inserisci(db, "Meal", name=n, fromHour=a, fromMinute=0, toHour=b, toMinute=0, rank=i)
             for i, (n, a, b) in enumerate([("Colazione", 6, 10), ("Pranzo", 12, 15), ("Merenda · spuntino", 16, 18), ("Cena", 19, 22)])]

    prodotti = {}
    for i in range(60):
        liquido = i % 6 == 5
        base = LIQUIDI[i // 6] if liquido else BASI[(i - i // 6) % len(BASI)]
        nome = f"{base} {AGGETTIVI[i % len(AGGETTIVI)]}"
        dati = dict(name=nome, brand=MARCHE[i % len(MARCHE)], barcode=f"200000000{i:04d}" if i % 3 else None,
                    packageWeight=[500.0, 1000.0, None][i % 3], servingWeight=[None, 80.0, 125.0, 30.0][i % 4],
                    note=f'Nota di "{nome}",\nsu due righe' if i % 5 == 0 else None,
                    sourceType=0, sourceUrl=None, isLiquid=int(liquido), **nutrienti(liquido))
        id_prodotto = inserisci(db, "Product", **dati)
        inserisci(db, "FoodEvent", type=0, epochSeconds=adesso - 86400 * 70, productId=id_prodotto)
        prodotti[id_prodotto] = dati

    ricette = {}
    for i in range(40):
        nome = ["Zuppa", "Torta", "Insalata", "Sformato", "Pollo brasato"][i % 5] + f" · {['ai porri', 'di così', 'perché sì', 'all’«antica»'][i % 4]} n° {i + 1}"
        if i == 0:
            nome = "Pollo brasato ai porri"
        ingredienti = []
        for p in caso.sample(sorted(prodotti), caso.randint(2, 6)):
            unita = ML if prodotti[p]["isLiquid"] else G
            ingredienti.append((p, None, unita, float(caso.randrange(20, 400, 10))))
        if i >= 10 and i % 4 == 0:  # sottoricetta
            ingredienti.append((None, caso.randint(1, 10), PORZIONE, 1.0))
        dati = dict(name=nome, servings=caso.randint(1, 8), note=nota(nome), isLiquid=0)
        id_ricetta = inserisci(db, "Recipe", **dati)
        for p, r, unita, quantita in ingredienti:
            inserisci(db, "RecipeIngredient", recipeId=id_ricetta, ingredientProductId=p, ingredientRecipeId=r, measurement=unita, quantity=quantita)
        inserisci(db, "FoodEvent", type=0, epochSeconds=adesso - 86400 * 65, recipeId=id_ricetta)
        ricette[id_ricetta] = (dati, ingredienti)

    def fotografa_prodotto(p):
        d = {k: v for k, v in prodotti[p].items() if k not in ("brand", "barcode", "name")}
        marca = prodotti[p]["brand"]
        return inserisci(db, "DiaryProduct", name=prodotti[p]["name"] + (f" ({marca})" if marca else ""), **d)

    def fotografa_ricetta(r):
        dati, ingredienti = ricette[r]
        nuova = inserisci(db, "DiaryRecipe", **dati)
        for p, s, unita, quantita in ingredienti:
            inserisci(db, "DiaryRecipeIngredient", recipeId=nuova, ingredientProductId=p and fotografa_prodotto(p),
                      ingredientRecipeId=s and fotografa_ricetta(s), measurement=unita, quantity=quantita)
        return nuova

    for giorno in range(oggi - 59, oggi + 1):
        quando = giorno * 86400 + 8 * 3600
        for pasto in pasti if giorno < oggi else pasti[:1]:
            p = caso.choice(sorted(prodotti))
            unita = ML if prodotti[p]["isLiquid"] else G
            inserisci(db, "Measurement", mealId=pasto, epochDay=giorno, productId=fotografa_prodotto(p), recipeId=None,
                      measurement=unita, quantity=float(caso.randrange(30, 300, 5)), createdAt=quando, updatedAt=quando)
            inserisci(db, "MeasurementSuggestion", productId=p, type=unita, value=100.0, epochSeconds=quando)
        if giorno % 2:
            inserisci(db, "Measurement", mealId=pasti[1], epochDay=giorno, productId=None, recipeId=fotografa_ricetta(caso.choice(sorted(ricette))),
                      measurement=PORZIONE, quantity=1.0, createdAt=quando, updatedAt=quando)
        if giorno % 3 == 0:
            inserisci(db, "ManualDiaryEntry", mealId=pasti[3], dateEpochDay=giorno, name='Cena fuori "da Zoë"', energy=650.0,
                      proteins=30.0, carbohydrates=70.0, fats=25.0, createdEpochSeconds=quando, updatedEpochSeconds=quando)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    destinazione = pathlib.Path(sys.argv[1])
    destinazione.unlink(missing_ok=True)
    crea(destinazione)
    with sqlite3.connect(destinazione) as c:
        print({t: c.execute(f"SELECT count(*) FROM {t}").fetchone()[0] for t in ("Product", "Recipe", "RecipeIngredient", "Measurement", "ManualDiaryEntry")})
