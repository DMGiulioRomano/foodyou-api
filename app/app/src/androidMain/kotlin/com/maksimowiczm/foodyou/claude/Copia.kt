package com.maksimowiczm.foodyou.claude

import com.maksimowiczm.foodyou.app.BuildConfig
import com.maksimowiczm.foodyou.common.domain.food.NutritionFacts
import com.maksimowiczm.foodyou.common.domain.food.NutritionFactsField
import com.maksimowiczm.foodyou.common.domain.food.sum
import com.maksimowiczm.foodyou.common.domain.measurement.Measurement
import com.maksimowiczm.foodyou.common.domain.measurement.from
import com.maksimowiczm.foodyou.food.domain.entity.Food
import com.maksimowiczm.foodyou.food.domain.entity.FoodId
import com.maksimowiczm.foodyou.food.domain.entity.Product
import com.maksimowiczm.foodyou.food.domain.entity.Recipe
import com.maksimowiczm.foodyou.food.domain.entity.RecipeIngredient
import com.maksimowiczm.foodyou.food.infrastructure.repository.toModel
import com.maksimowiczm.foodyou.fooddiary.domain.entity.DiaryFood
import com.maksimowiczm.foodyou.fooddiary.domain.entity.DiaryFoodRecipe
import com.maksimowiczm.foodyou.fooddiary.domain.entity.DiaryFoodRecipeIngredient
import com.maksimowiczm.foodyou.fooddiary.infrastructure.repository.toModel
import com.maksimowiczm.foodyou.goals.domain.entity.DailyGoal
import com.maksimowiczm.foodyou.goals.domain.entity.MacronutrientGoal
import com.maksimowiczm.foodyou.goals.domain.entity.WeeklyGoals
import com.maksimowiczm.foodyou.goals.domain.repository.GoalsRepository
import kotlinx.coroutines.flow.first
import kotlinx.datetime.LocalDate
import kotlinx.datetime.TimeZone
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonObjectBuilder
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** Un pezzo della copia sul server: un prodotto, una ricetta, un giorno di diario… */
@Serializable
internal data class Documento(
    val tipo: String,
    val chiave: String,
    val impronta: String,
    val nome: String,
    val cerca: String,
    val csv: String?,
    val json: String,
)

/**
 * La fotografia dei dati. [giorni] contiene solo i giorni ricalcolati; [impronteGiorni] tutti i
 * giorni con voci, per sapere al prossimo giro quali sono cambiati.
 */
internal class Fotografia(
    val cibi: List<Documento>,
    val giorni: List<Documento>,
    val tuttiIGiorni: Set<String>,
    val impronteGiorni: Map<String, String>,
)

internal class Copia(private val dao: ClaudeDao, private val obiettivi: GoalsRepository) {

    /** [noti]: impronte dei giorni all'ultima copia riuscita. Quei giorni non si ricalcolano. */
    suspend fun fotografa(noti: Map<String, String>, adesso: Long): Fotografia {
        val prodotti = dao.prodotti().map { it.toModel() }
        val documenti = buildList {
            add(documento("info", "info", info()))
            add(documento("pasti", "pasti", pasti()))
            add(documento("obiettivi", "obiettivi", obiettivi(obiettivi.observeWeeklyGoals().first())))
            prodotti.forEach { add(prodotto(it)) }
            ricette(prodotti.associateBy { it.id.id }).forEach { add(ricetta(it)) }
        }
        val grezzi = dao.giorni()
        val impronte = grezzi.associate { data(it.giorno) to impronta("$VERSIONE ${it.contenuto}").take(32) }
        val cambiati =
            grezzi.filter { impronte.getValue(data(it.giorno)) != noti[data(it.giorno)] }.map { it.giorno }
        val recenti = grezzi.filter { it.ultimo >= adesso - MARGINE_SECONDI }.map { data(it.giorno) }.toSet()
        return Fotografia(
            cibi = documenti,
            giorni = cambiati.chunked(GIORNI_PER_VOLTA).flatMap { giorni(it) },
            tuttiIGiorni = impronte.keys,
            // L'ora di modifica è in secondi: un giorno appena toccato si ricalcola anche la volta dopo.
            impronteGiorni = impronte.filterKeys { it !in recenti },
        )
    }

    private fun info() = buildJsonObject {
        put("fuso", TimeZone.currentSystemDefault().id)
        put("versione_app", BuildConfig.VERSION_NAME)
    }

    private suspend fun pasti() = buildJsonArray {
        dao.pasti().forEach {
            add(
                buildJsonObject {
                    put("id", it.id)
                    put("nome", it.name)
                    put("dalle", "%02d:%02d".format(it.fromHour, it.fromMinute))
                    put("alle", "%02d:%02d".format(it.toHour, it.toMinute))
                }
            )
        }
    }

    private fun obiettivi(settimana: WeeklyGoals) = buildJsonObject {
        put("separati", settimana.useSeparateGoals)
        put(
            "giorni",
            buildJsonObject { Giorno.entries.forEach { put(it.name, obiettivoDelGiorno(it.leggi(settimana))) } },
        )
    }

    private fun obiettivoDelGiorno(giorno: DailyGoal) = buildJsonObject {
        val macro = giorno.macronutrientGoal
        put("tipo", if (macro is MacronutrientGoal.Distribution) "percentuali" else "grammi")
        if (macro is MacronutrientGoal.Distribution) {
            put(
                "percentuali",
                buildJsonObject {
                    put("proteine", numero(macro.proteinsPercentage * 100, 1))
                    put("carboidrati", numero(macro.carbohydratesPercentage * 100, 1))
                    put("grassi", numero(macro.fatsPercentage * 100, 1))
                },
            )
        }
        put(
            "valori",
            buildJsonObject {
                put(Nutriente.Energia.chiave, numero(macro.energyKcal, 1))
                put(Nutriente.Proteine.chiave, numero(macro.proteinsGrams, 1))
                put(Nutriente.Carboidrati.chiave, numero(macro.carbohydratesGrams, 1))
                put(Nutriente.Grassi.chiave, numero(macro.fatsGrams, 1))
                NutritionFactsField.entries.forEach { campo ->
                    val nutriente = Nutriente.perCampo[campo] ?: return@forEach
                    if (nutriente in Nutriente.macro) return@forEach
                    giorno.map[campo]?.let { put(nutriente.chiave, numero(it * nutriente.fattore)) }
                }
            },
        )
    }

    private fun prodotto(p: Product): Documento {
        val json = buildJsonObject {
            put("riferimento", "prodotto:${p.id.id}")
            put("nome", p.name)
            put("marca", p.brand)
            put("codice_a_barre", p.barcode)
            put("nota", p.note)
            put("liquido", p.isLiquid)
            put("peso_porzione", p.servingWeight?.let { numero(it) } ?: JsonNull)
            put("peso_confezione", p.packageWeight?.let { numero(it) } ?: JsonNull)
            put("origine", p.source.type.name)
            put("indirizzo", p.source.url)
            nutrienti(p.nutritionFacts)
        }
        return documento(
            tipo = "prodotto",
            chiave = p.id.id.toString(),
            json = json,
            nome = p.name,
            cerca = normalizza(listOfNotNull(p.name, p.brand, p.barcode).joinToString(" ")),
            csv = CsvProdotti.riga(p),
        )
    }

    private suspend fun ricette(prodotti: Map<Long, Product>): List<Recipe> {
        val entita = dao.ricette().associateBy { it.id }
        val ingredienti = dao.ingredienti().groupBy { it.recipeId }
        val pronte = mutableMapOf<Long, Recipe?>()
        fun costruisci(id: Long): Recipe? {
            if (id in pronte) return pronte[id]
            pronte[id] = null // in lavorazione: se un ingrediente rimanda qui, lo ignora
            val r = entita[id] ?: return null
            val pronta =
                Recipe(
                    id = FoodId.Recipe(r.id),
                    name = r.name,
                    servings = r.servings,
                    note = r.note,
                    isLiquid = r.isLiquid,
                    ingredients =
                        ingredienti[id].orEmpty().mapNotNull { i ->
                            val cibo: Food? =
                                i.ingredientProductId?.let(prodotti::get)
                                    ?: i.ingredientRecipeId?.let(::costruisci)
                            cibo?.let { RecipeIngredient(it, Measurement.from(i.measurement, i.quantity)) }
                        },
                )
            pronte[id] = pronta
            return pronta
        }
        return entita.keys.mapNotNull(::costruisci)
    }

    private fun ricetta(r: Recipe): Documento {
        val json = buildJsonObject {
            put("riferimento", "ricetta:${r.id.id}")
            put("nome", r.name)
            put("liquido", r.isLiquid)
            put("porzioni", r.servings)
            put("nota", r.note)
            put("peso_porzione", numero(r.servingWeight))
            put("peso_confezione", numero(r.totalWeight))
            nutrienti(r.nutritionFacts)
            put("per_porzione", valori(r.nutritionFacts * (r.servingWeight / 100), Nutriente.macro))
            parziali(r.nutritionFacts)
            put(
                "ingredienti",
                buildJsonArray {
                    r.ingredients.forEach { (cibo, misura) ->
                        add(
                            buildJsonObject {
                                put("cibo", riferimento(cibo.id))
                                put("nome", cibo.headline)
                                put("quantita", numero(misura.quantita))
                                put("unita", misura.unita)
                                put(if (cibo.isLiquid) "millilitri" else "grammi", cibo.weight(misura)?.let { numero(it) } ?: JsonNull)
                            }
                        )
                    }
                },
            )
        }
        return documento("ricetta", r.id.id.toString(), json, nome = r.name, cerca = normalizza(r.name))
    }

    private suspend fun giorni(giorni: List<Long>): List<Documento> {
        val voci = dao.voci(giorni)
        val manuali = dao.vociManuali(giorni).map { it.toModel() }
        val cibi = cibiDelDiario(voci.mapNotNull { it.recipeId }, voci.mapNotNull { it.productId })
        return giorni.map { giorno ->
            val righe = mutableListOf<JsonElement>()
            val valori = mutableListOf<NutritionFacts>()
            voci.filter { it.epochDay == giorno }.forEach { v ->
                val cibo = v.productId?.let(cibi.prodotti::get) ?: v.recipeId?.let(cibi.ricette::get)
                val misura = Measurement.from(v.measurement, v.quantity)
                val peso = cibo?.let { runCatching { it.weight(misura) }.getOrNull() }?.takeIf(Double::isFinite)
                val nutrienti = if (cibo != null && peso != null) cibo.nutritionFacts * (peso / 100) else NutritionFacts.Empty
                valori += nutrienti
                righe += buildJsonObject {
                    put("riferimento", "voce:${v.id}")
                    put("pasto", v.mealId)
                    put("nome", cibo?.name ?: "?")
                    put("quantita", numero(v.quantity))
                    put("unita", misura.unita)
                    put(if (cibo?.isLiquid == true) "millilitri" else "grammi", peso?.let { numero(it, 1) } ?: JsonNull)
                    put("valori", valori(nutrienti, Nutriente.macro))
                }
            }
            manuali.filter { it.date.toEpochDays() == giorno }.forEach { v ->
                valori += v.nutritionFacts
                righe += buildJsonObject {
                    put("riferimento", "manuale:${v.id.value}")
                    put("pasto", v.mealId)
                    put("nome", v.name)
                    put("valori", valori(v.nutritionFacts, Nutriente.entries))
                }
            }
            val totale = valori.sum()
            val json = buildJsonObject {
                put("voci", JsonArray(righe))
                put("totali", valori(totale, Nutriente.entries))
                parziali(totale)
            }
            documento("giorno", data(giorno), json)
        }
    }

    private class CibiDelDiario(val prodotti: Map<Long, DiaryFood>, val ricette: Map<Long, DiaryFood>)

    private suspend fun cibiDelDiario(ricette: List<Long>, prodotti: List<Long>): CibiDelDiario {
        val entita = ricette.distinct().chunked(MASSIMO_VARIABILI).flatMap { dao.ricetteDiario(it) }.associateBy { it.id }
        val ingredienti = entita.keys.chunked(MASSIMO_VARIABILI).flatMap { dao.ingredientiDiario(it) }.groupBy { it.recipeId }
        val servono = prodotti + ingredienti.values.flatten().mapNotNull { it.ingredientProductId }
        val pronti =
            servono.distinct().chunked(MASSIMO_VARIABILI).flatMap { dao.prodottiDiario(it) }.associate { it.id to it.toModel() }
        val fatte = mutableMapOf<Long, DiaryFood?>()
        fun costruisci(id: Long): DiaryFood? {
            if (id in fatte) return fatte[id]
            fatte[id] = null
            val r = entita[id] ?: return null
            val pronta = runCatching {
                DiaryFoodRecipe(
                    name = r.name,
                    servings = r.servings,
                    isLiquid = r.isLiquid,
                    note = r.note,
                    ingredients =
                        ingredienti[id].orEmpty().mapNotNull { i ->
                            val cibo = i.ingredientProductId?.let(pronti::get) ?: i.ingredientRecipeId?.let(::costruisci)
                            cibo?.let { DiaryFoodRecipeIngredient(it, Measurement.from(i.measurement, i.quantity)) }
                        },
                )
            }
            fatte[id] = pronta.getOrNull()
            return fatte[id]
        }
        return CibiDelDiario(pronti, entita.keys.mapNotNull { id -> costruisci(id)?.let { id to it } }.toMap())
    }

    private fun JsonObjectBuilder.nutrienti(n: NutritionFacts) {
        put("per_100", valori(n, Nutriente.macro))
        valori(n, Nutriente.entries - Nutriente.macro.toSet()).forEach { (chiave, valore) -> put(chiave, valore) }
    }

    private fun JsonObjectBuilder.parziali(n: NutritionFacts) {
        val incompleti = Nutriente.entries.filter { val v = it.leggi(n); v.isIncomplete && v.value != null }
        put("parziali", JsonArray(incompleti.map { JsonPrimitive(it.chiave) }))
    }

    private fun valori(n: NutritionFacts, quali: List<Nutriente>): JsonObject = buildJsonObject {
        quali.forEach { nutriente ->
            nutriente.leggi(n).value?.takeIf(Double::isFinite)?.let {
                put(nutriente.chiave, numero(it * nutriente.fattore, if (nutriente == Nutriente.Energia) 1 else 2))
            }
        }
    }

    private fun documento(
        tipo: String,
        chiave: String,
        json: JsonElement,
        nome: String = "",
        cerca: String = "",
        csv: String? = null,
    ): Documento {
        val testo = json.toString()
        val impronta = impronta(listOf(nome, cerca, csv.orEmpty(), testo).joinToString("\u0000")).take(32)
        return Documento(tipo, chiave, impronta, nome, cerca, csv, testo)
    }

    companion object {
        /** Da aumentare se cambia la forma dei giorni: li fa ricalcolare tutti. */
        private const val VERSIONE = 1
        private const val MARGINE_SECONDI = 120
        private const val GIORNI_PER_VOLTA = 60
        private const val MASSIMO_VARIABILI = 500

        fun data(giorno: Long): String = LocalDate.fromEpochDays(giorno).toString()

        fun riferimento(id: FoodId): String =
            when (id) {
                is FoodId.Product -> "prodotto:${id.id}"
                is FoodId.Recipe -> "ricetta:${id.id}"
            }
    }
}

@Suppress("EnumEntryName")
internal enum class Giorno(val leggi: (WeeklyGoals) -> DailyGoal, val scrivi: (WeeklyGoals, DailyGoal) -> WeeklyGoals) {
    lunedi({ it.monday }, { s, g -> s.copy(monday = g) }),
    martedi({ it.tuesday }, { s, g -> s.copy(tuesday = g) }),
    mercoledi({ it.wednesday }, { s, g -> s.copy(wednesday = g) }),
    giovedi({ it.thursday }, { s, g -> s.copy(thursday = g) }),
    venerdi({ it.friday }, { s, g -> s.copy(friday = g) }),
    sabato({ it.saturday }, { s, g -> s.copy(saturday = g) }),
    domenica({ it.sunday }, { s, g -> s.copy(sunday = g) }),
}
