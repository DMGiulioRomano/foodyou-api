package com.maksimowiczm.foodyou.claude

import com.maksimowiczm.foodyou.app.ui.food.diary.add.toDiaryFood
import com.maksimowiczm.foodyou.common.domain.database.TransactionProvider
import com.maksimowiczm.foodyou.common.domain.date.DateProvider
import com.maksimowiczm.foodyou.common.domain.event.EventBus
import com.maksimowiczm.foodyou.common.domain.food.FoodSource
import com.maksimowiczm.foodyou.common.domain.measurement.Measurement
import com.maksimowiczm.foodyou.common.domain.measurement.MeasurementType
import com.maksimowiczm.foodyou.common.result.Result
import com.maksimowiczm.foodyou.food.domain.entity.Food
import com.maksimowiczm.foodyou.food.domain.entity.FoodHistory
import com.maksimowiczm.foodyou.food.domain.entity.FoodId
import com.maksimowiczm.foodyou.food.domain.entity.Recipe
import com.maksimowiczm.foodyou.food.domain.repository.ProductRepository
import com.maksimowiczm.foodyou.food.domain.repository.RecipeRepository
import com.maksimowiczm.foodyou.food.domain.usecase.CreateProductUseCase
import com.maksimowiczm.foodyou.food.domain.usecase.CreateRecipeUseCase
import com.maksimowiczm.foodyou.food.domain.usecase.UpdateProductUseCase
import com.maksimowiczm.foodyou.food.domain.usecase.UpdateRecipeUseCase
import com.maksimowiczm.foodyou.fooddiary.domain.entity.FoodDiaryEntryId
import com.maksimowiczm.foodyou.fooddiary.domain.entity.ManualDiaryEntryId
import com.maksimowiczm.foodyou.fooddiary.domain.event.FoodDiaryEntryCreatedEvent
import com.maksimowiczm.foodyou.fooddiary.domain.repository.FoodDiaryEntryRepository
import com.maksimowiczm.foodyou.fooddiary.domain.repository.ManualDiaryEntryRepository
import com.maksimowiczm.foodyou.fooddiary.domain.repository.MealRepository
import com.maksimowiczm.foodyou.fooddiary.domain.usecase.CreateFoodDiaryEntryUseCase
import com.maksimowiczm.foodyou.fooddiary.domain.usecase.UpdateFoodDiaryEntryUseCase
import com.maksimowiczm.foodyou.goals.domain.entity.DailyGoal
import com.maksimowiczm.foodyou.goals.domain.entity.MacronutrientGoal
import com.maksimowiczm.foodyou.goals.domain.repository.GoalsRepository
import kotlin.coroutines.cancellation.CancellationException
import kotlin.time.Duration
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withTimeout
import kotlinx.datetime.LocalDate
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put

@Serializable
internal data class Comando(
    val id: String,
    val strumento: String,
    val argomenti: JsonObject,
    val epoca: String? = null,
)

/** Il comando non si può eseguire: torna a Claude con la spiegazione e nessuna modifica. */
internal class ComandoRifiutato(messaggio: String, val codice: String) : Exception(messaggio)

private fun rifiuta(messaggio: String, codice: String = "non_valido"): Nothing =
    throw ComandoRifiutato(messaggio, codice)

/** Esegue i comandi di Claude con gli stessi casi d'uso delle schermate dell'app. */
internal class Esecutore(
    private val dao: ClaudeDao,
    private val registro: Registro,
    private val transazioni: TransactionProvider,
    private val prodotti: ProductRepository,
    private val ricette: RecipeRepository,
    private val pasti: MealRepository,
    private val diario: FoodDiaryEntryRepository,
    private val manuali: ManualDiaryEntryRepository,
    private val obiettivi: GoalsRepository,
    private val creaProdotto: CreateProductUseCase,
    private val aggiornaProdotto: UpdateProductUseCase,
    private val creaRicetta: CreateRecipeUseCase,
    private val aggiornaRicetta: UpdateRecipeUseCase,
    private val creaVoce: CreateFoodDiaryEntryUseCase,
    private val aggiornaVoce: UpdateFoodDiaryEntryUseCase,
    private val orologio: DateProvider,
    private val eventi: EventBus,
) {
    /** Quanto può durare un comando prima di essere annullato. Solo le prove lo accorciano. */
    internal var tempoMassimo: Duration = 60.seconds

    /**
     * Ripetere la chiamata con lo stesso comando restituisce l'esito già registrato senza rifare
     * nulla. Un comando sbagliato viene registrato come rifiutato e non ferma i successivi.
     */
    suspend fun esegui(comando: Comando, epoca: String): Esito {
        registro.trova(comando.id)?.let {
            return it
        }
        val daPubblicare = mutableListOf<FoodDiaryEntryCreatedEvent>()
        try {
            controllaEpoca(comando, epoca)
            if (comando.strumento != "imposta_obiettivi") {
                transazioni.withTransaction {
                    // Il limite sta dentro: Room non trasmette alla transazione un annullamento esterno.
                    withTimeout(tempoMassimo) { registra(comando, applica(comando, daPubblicare)) }
                }
            }
        } catch (e: ComandoRifiutato) {
            registra(comando, Esito.rifiutato(e.message.orEmpty(), e.codice))
        } catch (_: TimeoutCancellationException) {
            registra(comando, Esito.rifiutato("Il telefono ci ha messo troppo: non è stato cambiato niente.", "tempo_scaduto"))
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            // Se nemmeno il rifiuto si riesce a scrivere (memoria piena), l'eccezione esce e si riprova dopo.
            registra(
                comando,
                Esito.rifiutato("Errore imprevisto nell'app (${e::class.simpleName}): non è stato cambiato niente.", "errore_app"),
            )
        }
        // Gli obiettivi non stanno nel database: li protegge updateWeeklyGoalsOnce. Se poi il registro
        // non si riesce a scrivere l'eccezione esce, e la ripetizione non li cambia una seconda volta.
        if (comando.strumento == "imposta_obiettivi" && registro.trova(comando.id) == null) {
            registra(
                comando,
                try {
                    impostaObiettivi(comando)
                } catch (e: ComandoRifiutato) {
                    Esito.rifiutato(e.message.orEmpty(), e.codice)
                } catch (e: IllegalArgumentException) {
                    Esito.rifiutato("Obiettivi non validi (${e::class.simpleName}): non è stato cambiato niente.", "errore_app")
                },
            )
        }
        val esito = checkNotNull(registro.trova(comando.id)) { "Esito non registrato" }
        if (esito.applicato) daPubblicare.forEach(eventi::publish)
        return esito
    }

    private suspend fun registra(comando: Comando, esito: Esito) =
        registro.scrivi(comando.id, comando.strumento, esito, orologio.nowInstant().epochSeconds)

    /**
     * Dopo il ripristino o la sostituzione del database gli stessi numeri possono indicare cose
     * diverse: i comandi preparati guardando i dati di prima non sono più affidabili.
     */
    private fun controllaEpoca(comando: Comando, epoca: String) {
        if (comando.epoca.isNullOrEmpty() || comando.epoca == epoca) return
        val soloCoseNuove =
            when (comando.strumento) {
                "crea_prodotto", "importa_csv", "imposta_obiettivi" -> true
                "crea_ricetta" ->
                    comando.argomenti["ingredienti"]?.jsonArray?.all {
                        it.jsonObject.testo("cibo").orEmpty().startsWith(NUOVO)
                    } == true
                else -> false
            }
        if (!soloCoseNuove) {
            rifiuta(
                "Nel frattempo i dati del telefono sono stati ripristinati o sostituiti: rileggi i dati e ripeti la richiesta.",
                "dati_sostituiti",
            )
        }
    }

    private suspend fun applica(comando: Comando, eventi: MutableList<FoodDiaryEntryCreatedEvent>): Esito =
        with(comando.argomenti) {
            when (comando.strumento) {
                "aggiungi_al_diario" -> aggiungiAlDiario(this, eventi)
                "modifica_voce" -> modificaVoce(this)
                "elimina_voce" -> eliminaVoce(this)
                "crea_prodotto" -> creaProdotto(this)
                "modifica_prodotto" -> modificaProdotto(this)
                "importa_csv" -> importaCsv(this)
                "crea_ricetta" -> creaRicetta(this)
                "modifica_ricetta" -> modificaRicetta(this)
                else -> rifiuta("Questa versione dell'app non conosce \"${comando.strumento}\": va aggiornata.", "sconosciuto")
            }
        }

    // ------------------------------------------------------------ diario

    private suspend fun aggiungiAlDiario(a: JsonObject, eventi: MutableList<FoodDiaryEntryCreatedEvent>): Esito {
        val voci = a["voci"]?.jsonArray?.map { it.jsonObject } ?: rifiuta("Mancano le voci.")
        if (voci.isEmpty()) rifiuta("Mancano le voci.")
        val create = voci.mapIndexed { i, v ->
            val dove = if (voci.size == 1) "" else "Voce ${i + 1}: "
            val data = data(v)
            val pasto = pasto(v)
            val manuale = v["manuale"] as? JsonObject
            if (manuale != null) {
                val nome = manuale.testo("nome")?.takeIf(String::isNotBlank) ?: rifiuta("${dove}manca il nome.")
                val id =
                    manuali.insert(
                        name = nome,
                        mealId = pasto,
                        date = data,
                        nutritionFacts = nutrizione(nutrienti(manuale["nutrienti"], emptyMap())),
                        createdAt = orologio.now(),
                    )
                "manuale:${id.value}"
            } else {
                val cibo = cibo(v.testo("cibo") ?: rifiuta("${dove}manca il cibo."))
                val misura = misura(v, dove)
                controllaMisura(cibo.isLiquid, cibo.weight(misura), misura, "$dove${cibo.headline}")
                val id = creaVoce.createDiaryEntry(misura, pasto, data, cibo.toDiaryFood()).oRifiuta(dove)
                eventi += FoodDiaryEntryCreatedEvent(cibo.id, orologio.nowInstant(), misura)
                "voce:${id.value}"
            }
        }
        return fatto(if (create.size == 1) "Aggiunta 1 voce al diario." else "Aggiunte ${create.size} voci al diario.") {
            put("voci", buildJsonArray { create.forEach { add(it) } })
        }
    }

    private suspend fun modificaVoce(a: JsonObject): Esito {
        val riferimento = a.testo("voce") ?: rifiuta("Manca la voce.")
        val manuale = a["manuale"] as? JsonObject
        val id = numeroDopo(riferimento, "voce:")
        if (id != null) {
            if (manuale != null) rifiuta("$riferimento non è una voce inserita a mano: si possono cambiare quantità, pasto e data.")
            // Va controllato prima: observe() aspetta per sempre una voce che non esiste.
            dao.voce(id) ?: voceInesistente(riferimento)
            val voce = diario.observe(FoodDiaryEntryId(id)).first() ?: voceInesistente(riferimento)
            controllaNome(a, voce.name, riferimento)
            val misura = if ("quantita" in a || "unita" in a) misura(a, "") else voce.measurement
            val peso = runCatching { voce.food.weight(misura) }.getOrNull()
            controllaMisura(voce.food.isLiquid, peso, misura, voce.name)
            aggiornaVoce
                .update(
                    id = voce.id,
                    measurement = misura,
                    mealId = if ("pasto" in a) pasto(a) else voce.mealId,
                    date = if ("data" in a) data(a) else voce.date,
                )
                .oRifiuta("")
        } else {
            val idManuale = numeroDopo(riferimento, "manuale:") ?: voceInesistente(riferimento)
            val voce = manuali.observe(ManualDiaryEntryId(idManuale)).first() ?: voceInesistente(riferimento)
            controllaNome(a, voce.name, riferimento)
            if ("quantita" in a || "unita" in a) rifiuta("Le voci inserite a mano non hanno una quantità: cambia i nutrienti.")
            val nome = manuale?.testo("nome") ?: voce.name
            if (nome.isBlank()) rifiuta("Il nome non può essere vuoto.")
            manuali.update(
                voce.copy(
                    mealId = if ("pasto" in a) pasto(a) else voce.mealId,
                    date = if ("data" in a) data(a) else voce.date,
                    name = nome,
                    nutritionFacts = nutrizione(nutrienti(manuale?.get("nutrienti"), voce.nutritionFacts.valori())),
                    updatedAt = orologio.now(),
                )
            )
        }
        return fatto("Voce modificata.") { put("voci", buildJsonArray { add(riferimento) }) }
    }

    private suspend fun eliminaVoce(a: JsonObject): Esito {
        val riferimento = a.testo("voce") ?: rifiuta("Manca la voce.")
        val id = numeroDopo(riferimento, "voce:")
        val nome: String
        if (id != null) {
            dao.voce(id) ?: voceInesistente(riferimento)
            val voce = diario.observe(FoodDiaryEntryId(id)).first() ?: voceInesistente(riferimento)
            nome = voce.name
            controllaNome(a, nome, riferimento)
            diario.delete(voce.id)
        } else {
            val idManuale = numeroDopo(riferimento, "manuale:") ?: voceInesistente(riferimento)
            val voce = manuali.observe(ManualDiaryEntryId(idManuale)).first() ?: voceInesistente(riferimento)
            nome = voce.name
            controllaNome(a, nome, riferimento)
            manuali.delete(voce.id)
        }
        return fatto("Eliminata la voce \"$nome\".")
    }

    private fun voceInesistente(riferimento: String): Nothing =
        rifiuta("La voce $riferimento non esiste nel diario: forse è già stata eliminata. Rileggi il giorno.", "voce_inesistente")

    /** Chi chiede la modifica dice anche il nome che si aspetta: evita di toccare la voce sbagliata. */
    private fun controllaNome(a: JsonObject, vero: String, riferimento: String) {
        val atteso = a.testo("nome") ?: rifiuta("Manca il nome della voce.")
        if (atteso != vero) rifiuta("$riferimento è \"$vero\", non \"$atteso\": non è stato cambiato niente.", "voce_diversa")
    }

    // ------------------------------------------------------------ prodotti

    private suspend fun creaProdotto(a: JsonObject): Esito {
        val nome = nome(a)
        val marca = a.testo("marca")?.ifBlank { null }
        val codice = a.testo("codice_a_barre")?.ifBlank { null }
        dao.prodottoUguale(nome, marca, codice)?.let {
            rifiuta("Esiste già un prodotto con lo stesso nome, marca e codice a barre: prodotto:$it. Usalo o modificalo.", "gia_presente")
        }
        val id =
            creaProdotto
                .create(
                    name = nome,
                    brand = marca,
                    barcode = codice,
                    note = a.testo("nota"),
                    isLiquid = a.siNo("liquido") ?: false,
                    packageWeight = peso(a, "peso_confezione"),
                    servingWeight = peso(a, "peso_porzione"),
                    source = FoodSource(FoodSource.Type.User),
                    nutritionFacts = nutrizione(nutrienti(a["nutrienti"], emptyMap())),
                    history = FoodHistory.Created(orologio.nowInstant()),
                )
                .oRifiuta("")
        return creato("Creato il prodotto \"$nome\".", id)
    }

    private suspend fun modificaProdotto(a: JsonObject): Esito {
        val riferimento = a.testo("prodotto") ?: rifiuta("Manca il prodotto.")
        val id = idCibo(riferimento) as? FoodId.Product ?: rifiuta("$riferimento non è un prodotto.")
        val prima = prodotti.observeProduct(id).first() ?: ciboInesistente(riferimento)
        val nome = if ("nome" in a) nome(a) else prima.name
        val marca = if ("marca" in a) a.testo("marca")?.ifBlank { null } else prima.brand
        val codice = if ("codice_a_barre" in a) a.testo("codice_a_barre")?.ifBlank { null } else prima.barcode
        for ((chiave, misura) in listOf("peso_porzione" to MeasurementType.Serving, "peso_confezione" to MeasurementType.Package)) {
            if (chiave in a && peso(a, chiave) == null) {
                dao.ricettaCheMisura(id.id, misura)?.let {
                    rifiuta("La ricetta \"$it\" usa questo prodotto a ${if (chiave == "peso_porzione") "porzioni" else "confezioni"}: il peso serve. Cambia prima la ricetta.")
                }
            }
        }
        if (Triple(nome, marca, codice) != Triple(prima.name, prima.brand, prima.barcode)) {
            dao.prodottoUguale(nome, marca, codice)?.takeIf { it != id.id }?.let {
                rifiuta("Esiste già un altro prodotto con lo stesso nome, marca e codice a barre: prodotto:$it.", "gia_presente")
            }
        }
        aggiornaProdotto
            .update(
                id = id,
                name = nome,
                brand = marca,
                barcode = codice,
                note = if ("nota" in a) a.testo("nota") else prima.note,
                isLiquid = a.siNo("liquido") ?: prima.isLiquid,
                packageWeight = if ("peso_confezione" in a) peso(a, "peso_confezione") else prima.packageWeight,
                servingWeight = if ("peso_porzione" in a) peso(a, "peso_porzione") else prima.servingWeight,
                source = prima.source,
                nutritionFacts = nutrizione(nutrienti(a["nutrienti"], prima.nutritionFacts.valori())),
            )
            .oRifiuta("")
        return creato("Modificato il prodotto \"$nome\". I giorni già registrati non cambiano.", id)
    }

    private suspend fun importaCsv(a: JsonObject): Esito {
        val righe =
            try {
                CsvProdotti.leggi(a.testo("csv").orEmpty())
            } catch (e: CsvNonValido) {
                rifiuta(e.message.orEmpty(), "csv_non_valido")
            }
        if (righe.isEmpty()) rifiuta("Nel CSV non ci sono prodotti.", "csv_non_valido")
        if (righe.size > MASSIMO_RIGHE) rifiuta("Troppe righe (${righe.size}): importane al massimo $MASSIMO_RIGHE per volta.", "csv_non_valido")
        val adesso = orologio.nowInstant()
        val conti = mutableMapOf("aggiunto" to 0, "saltato" to 0, "errore" to 0)
        val esiti = buildJsonArray {
            righe.forEach { riga ->
                val p = riga.prodotto
                val uguale = p?.let { dao.prodottoUguale(it.nome, it.marca, it.codice) }
                val (esito, motivo) =
                    when {
                        p == null -> "errore" to riga.errore.orEmpty()
                        uguale != null -> "saltato" to "già presente: prodotto:$uguale"
                        else -> {
                            val id =
                                creaProdotto
                                    .create(
                                        name = p.nome,
                                        brand = p.marca,
                                        barcode = p.codice,
                                        note = p.nota,
                                        isLiquid = p.liquido,
                                        packageWeight = p.pesoConfezione,
                                        servingWeight = p.pesoPorzione,
                                        source = FoodSource(FoodSource.Type.User, p.indirizzo),
                                        nutritionFacts = nutrizione(p.nutrienti),
                                        history = FoodHistory.Imported(adesso),
                                    )
                                    .oRifiuta("Riga ${riga.numero}: ")
                            "aggiunto" to "prodotto:${id.id}"
                        }
                    }
                conti[esito] = conti.getValue(esito) + 1
                add(
                    buildJsonObject {
                        put("riga", riga.numero)
                        put("nome", riga.nome.take(80))
                        put("esito", esito)
                        put("motivo", motivo.take(200))
                    }
                )
            }
        }
        return fatto("Aggiunti ${conti["aggiunto"]}, saltati ${conti["saltato"]}, errori ${conti["errore"]}.") {
            put("aggiunti", conti["aggiunto"])
            put("saltati", conti["saltato"])
            put("errori", conti["errore"])
            put("righe", esiti)
        }
    }

    // ------------------------------------------------------------ ricette

    private suspend fun creaRicetta(a: JsonObject): Esito {
        val nome = nome(a)
        dao.ricettaUguale(nome)?.let {
            rifiuta("Esiste già una ricetta con questo nome: ricetta:$it. Modificala oppure scegli un altro nome.", "gia_presente")
        }
        val id =
            creaRicetta
                .create(
                    name = nome,
                    servings = porzioni(a),
                    note = a.testo("nota"),
                    isLiquid = a.siNo("liquido") ?: false,
                    ingredients = ingredienti(a),
                    history = FoodHistory.Created(orologio.nowInstant()),
                )
                .oRifiuta("")
        return creato("Creata la ricetta \"$nome\".", id)
    }

    private suspend fun modificaRicetta(a: JsonObject): Esito {
        val riferimento = a.testo("ricetta") ?: rifiuta("Manca la ricetta.")
        val id = idCibo(riferimento) as? FoodId.Recipe ?: rifiuta("$riferimento non è una ricetta.")
        val prima = ricetta(id) ?: ciboInesistente(riferimento)
        val nome = if ("nome" in a) nome(a) else prima.name
        if (nome != prima.name) {
            dao.ricettaUguale(nome)?.takeIf { it != id.id }?.let {
                rifiuta("Esiste già un'altra ricetta con questo nome: ricetta:$it.", "gia_presente")
            }
        }
        val ingredienti =
            if ("ingredienti" in a) ingredienti(a, dentro = id) else prima.ingredients.map { it.food.id to it.measurement }
        aggiornaRicetta
            .update(
                id = id,
                name = nome,
                servings = if ("porzioni" in a) porzioni(a) else prima.servings,
                note = if ("nota" in a) a.testo("nota")?.ifBlank { null } else prima.note,
                isLiquid = a.siNo("liquido") ?: prima.isLiquid,
                ingredients = ingredienti,
            )
            .oRifiuta("")
        return creato("Modificata la ricetta \"$nome\". I giorni già registrati non cambiano.", id)
    }

    /** [dentro]: la ricetta che si sta modificando, che non può contenere se stessa. */
    private suspend fun ingredienti(a: JsonObject, dentro: FoodId.Recipe? = null): List<Pair<FoodId, Measurement>> {
        val elenco = a["ingredienti"]?.jsonArray?.map { it.jsonObject }.orEmpty()
        if (elenco.isEmpty()) rifiuta("Serve almeno un ingrediente.")
        return elenco.mapIndexed { i, voce ->
            val dove = "Ingrediente ${i + 1}: "
            val cibo = cibo(voce.testo("cibo") ?: rifiuta("${dove}manca il cibo."))
            if (dentro != null && (cibo.id == dentro || (cibo as? Recipe)?.flatIngredients().orEmpty().any { it.id == dentro })) {
                rifiuta("$dove${cibo.headline} contiene già questa ricetta: non può farne parte.", "ricetta_circolare")
            }
            val misura = misura(voce, dove)
            controllaMisura(cibo.isLiquid, cibo.weight(misura), misura, "$dove${cibo.headline}")
            cibo.id to misura
        }
    }

    // ------------------------------------------------------------ obiettivi

    private suspend fun impostaObiettivi(comando: Comando): Esito {
        val a = comando.argomenti
        val giorni =
            (a["giorni"] as? JsonArray)?.map { g ->
                Giorno.entries.find { it.name == (g as? JsonPrimitive)?.content } ?: rifiuta("Giorno non valido.")
            }
        val energia = a.numero("energia_kcal")
        if (energia != null && (!energia.isFinite() || energia <= 0)) rifiuta("L'energia deve essere maggiore di zero.")
        val grammi = (a["grammi"] as? JsonObject)?.let { terna(it, "proteine_g", "carboidrati_g", "grassi_g") }
        val percentuali = (a["percentuali"] as? JsonObject)?.let { terna(it, "proteine", "carboidrati", "grassi") }
        if (grammi != null && percentuali != null) rifiuta("Usa grammi oppure percentuali, non entrambi.")
        if (percentuali != null && kotlin.math.abs(percentuali.toList().sum() - 100) > 0.01) rifiuta("Le percentuali devono fare 100.")
        val altri = nutrienti(a["altri"], emptyMap())
        if (altri.keys.any { it in Nutriente.macro }) rifiuta("Energia e macronutrienti si indicano a parte.")
        if (energia == null && grammi == null && percentuali == null && altri.isEmpty()) rifiuta("Nessun obiettivo indicato.")

        // Come nella schermata dell'app: con i macronutrienti in grammi l'energia è la loro somma.
        val daiGrammi = grammi?.let { (p, c, f) -> energia(p, c, f) }
        if (energia != null && daiGrammi != null && kotlin.math.abs(energia - daiGrammi) > 5) {
            rifiuta("Quei grammi danno ${daiGrammi.arrotonda(0)} kcal, non ${energia.arrotonda(0)}: indica solo i grammi, oppure energia e percentuali.")
        }
        var riproporzionati = false

        fun nuovo(prima: DailyGoal): DailyGoal {
            val macro = prima.macronutrientGoal
            val kcal = daiGrammi ?: energia ?: macro.energyKcal
            val dopo =
                when {
                    grammi != null -> MacronutrientGoal.Manual(kcal, grammi.first, grammi.third, grammi.second)
                    percentuali != null ->
                        MacronutrientGoal.Distribution(
                            energyKcal = kcal,
                            proteinsPercentage = percentuali.first / 100,
                            fatsPercentage = percentuali.third / 100,
                            carbohydratesPercentage = percentuali.second / 100,
                        )
                    macro is MacronutrientGoal.Distribution -> macro.copy(energyKcal = kcal)
                    macro is MacronutrientGoal.Manual && energia != null -> {
                        val attuale = energia(macro.proteinsGrams, macro.carbohydratesGrams, macro.fatsGrams)
                        if (attuale <= 0) rifiuta("Gli obiettivi attuali sono in grammi e tutti a zero: indica anche le percentuali.")
                        riproporzionati = true
                        val quanto = kcal / attuale
                        MacronutrientGoal.Manual(kcal, macro.proteinsGrams * quanto, macro.fatsGrams * quanto, macro.carbohydratesGrams * quanto)
                    }
                    else -> macro
                }
            return DailyGoal(dopo, prima.map + altri.mapKeys { it.key.campo })
        }
        obiettivi.updateWeeklyGoalsOnce(comando.id) { settimana ->
            val base = if (giorni == null) settimana else settimana.copy(useSeparateGoals = true)
            (giorni ?: Giorno.entries).fold(base) { s, g -> g.scrivi(s, nuovo(g.leggi(settimana))) }
        }
        val quali = if (giorni == null) "." else " per ${giorni.joinToString(", ") { it.name }}."
        return fatto(
            "Obiettivi aggiornati$quali" +
                (daiGrammi?.let { " Energia calcolata dai grammi: ${it.arrotonda(0)} kcal." } ?: "") +
                if (riproporzionati) " I macronutrienti in grammi sono stati riproporzionati alla nuova energia." else ""
        )
    }

    private fun energia(proteine: Double, carboidrati: Double, grassi: Double) = 4 * proteine + 4 * carboidrati + 9 * grassi

    private fun terna(o: JsonObject, prima: String, seconda: String, terza: String): Triple<Double, Double, Double> {
        fun valore(chiave: String) =
            o.numero(chiave)?.takeIf { it.isFinite() && it >= 0 } ?: rifiuta("$chiave: valore mancante o non valido.")
        return Triple(valore(prima), valore(seconda), valore(terza))
    }

    // ------------------------------------------------------------ parti comuni

    private suspend fun cibo(riferimento: String): Food =
        when (val id = idCibo(riferimento)) {
            is FoodId.Product -> prodotti.observeProduct(id).first()
            is FoodId.Recipe -> ricetta(id)
        } ?: ciboInesistente(riferimento)

    /** Senza ingredienti (il prodotto è stato eliminato) observeRecipe non risponde mai. */
    private suspend fun ricetta(id: FoodId.Recipe): Recipe? {
        dao.ricettaSenzaIngredienti(id.id)?.let {
            rifiuta("La ricetta \"$it\" non ha più ingredienti, perché sono stati eliminati: creane una nuova con un altro nome.", "ricetta_vuota")
        }
        return ricette.observeRecipe(id).first()
    }

    private suspend fun idCibo(riferimento: String): FoodId {
        val vero =
            if (riferimento.startsWith(NUOVO)) {
                val creatore = registro.trova(riferimento.removePrefix(NUOVO)) ?: ciboInesistente(riferimento)
                if (!creatore.applicato) {
                    rifiuta("$riferimento non è stato creato: ${creatore.messaggio}", "creazione_rifiutata")
                }
                creatore.riferimento
                    ?: rifiuta("$riferimento non indica un cibo di questi dati: cercalo di nuovo e usa il suo riferimento.", "cibo_inesistente")
            } else {
                riferimento
            }
        return numeroDopo(vero, "prodotto:")?.let(FoodId::Product)
            ?: numeroDopo(vero, "ricetta:")?.let(FoodId::Recipe)
            ?: ciboInesistente(riferimento)
    }

    private fun ciboInesistente(riferimento: String): Nothing =
        rifiuta("$riferimento non esiste sul telefono: forse è stato eliminato. Cercalo di nuovo.", "cibo_inesistente")

    private fun numeroDopo(testo: String, prefisso: String): Long? =
        if (testo.startsWith(prefisso)) testo.removePrefix(prefisso).toLongOrNull() else null

    private fun nome(a: JsonObject): String =
        a.testo("nome")?.trim()?.takeIf(String::isNotEmpty) ?: rifiuta("Il nome non può essere vuoto.")

    private fun data(a: JsonObject): LocalDate =
        runCatching { LocalDate.parse(a.testo("data").orEmpty()) }.getOrElse { rifiuta("La data non è valida.") }

    private suspend fun pasto(a: JsonObject): Long {
        val id = a.numero("pasto")?.toLong() ?: rifiuta("Manca il pasto.")
        pasti.observeMeal(id).first() ?: rifiuta("Il pasto scelto non esiste più: rileggi il giorno per vedere i pasti.", "pasto_inesistente")
        return id
    }

    private fun porzioni(a: JsonObject): Int =
        a.numero("porzioni")?.takeIf { it >= 1 && it % 1.0 == 0.0 && it <= 10_000 }?.toInt()
            ?: rifiuta("Le porzioni devono essere un numero intero maggiore di zero.")

    private fun peso(a: JsonObject, chiave: String): Double? {
        if (a[chiave] == null || a[chiave] is JsonNull) return null
        return a.numero(chiave)?.takeIf { it.isFinite() && it > 0 } ?: rifiuta("$chiave deve essere maggiore di zero.")
    }

    private fun misura(a: JsonObject, dove: String): Measurement {
        val quantita =
            a.numero("quantita")?.takeIf { it.isFinite() && it > 0 } ?: rifiuta("${dove}la quantità deve essere maggiore di zero.")
        return misura(quantita, a.testo("unita").orEmpty()) ?: rifiuta("${dove}unità non valida.")
    }

    private fun controllaMisura(liquido: Boolean, peso: Double?, misura: Measurement, chi: String) {
        when (misura) {
            is Measurement.Gram,
            is Measurement.Ounce -> if (liquido) rifiuta("$chi è un liquido: usa ml o fl_oz, non ${misura.unita}.", "unita_sbagliata")
            is Measurement.Milliliter,
            is Measurement.FluidOunce -> if (!liquido) rifiuta("$chi è un solido: usa g o oz, non ${misura.unita}.", "unita_sbagliata")
            is Measurement.Serving,
            is Measurement.Package ->
                if (peso == null || !peso.isFinite()) {
                    rifiuta("$chi non ha il peso della ${misura.unita}: usa ${if (liquido) "ml" else "g"}.", "unita_sbagliata")
                }
        }
    }

    /** Valori in grammi: parte da [prima], cambia quelli indicati, toglie quelli messi a null. */
    private fun nutrienti(nuovi: kotlinx.serialization.json.JsonElement?, prima: Map<Nutriente, Double>): Map<Nutriente, Double> {
        val indicati = nuovi as? JsonObject ?: return prima
        val risultato = prima.toMutableMap()
        indicati.forEach { (chiave, valore) ->
            val nutriente = Nutriente.perChiave[chiave] ?: rifiuta("Nutriente sconosciuto: $chiave.")
            if (valore is JsonNull) {
                risultato.keys.remove(nutriente)
            } else {
                val n = indicati.numero(chiave)?.takeIf { it.isFinite() && it >= 0 } ?: rifiuta("$chiave: valore non valido.")
                risultato[nutriente] = n / nutriente.fattore
            }
        }
        return risultato
    }

    private fun <R> Result<R, *>.oRifiuta(dove: String): R =
        when (this) {
            is Result.Success -> data
            is Result.Error -> rifiuta("${dove}l'app non ha accettato la richiesta (${error?.let { it::class.simpleName }}).")
        }

    private fun fatto(messaggio: String, altro: kotlinx.serialization.json.JsonObjectBuilder.() -> Unit = {}) =
        Esito(
            applicato = true,
            dati =
                buildJsonObject {
                    put("messaggio", messaggio)
                    altro()
                },
        )

    private fun creato(messaggio: String, id: FoodId): Esito {
        val riferimento = Copia.riferimento(id)
        return fatto(messaggio) { put("riferimento", riferimento) }.copy(riferimento = riferimento)
    }

    private companion object {
        const val NUOVO = "nuovo:"
        const val MASSIMO_RIGHE = 2000
    }
}
