package com.maksimowiczm.foodyou.claude

import com.maksimowiczm.foodyou.common.domain.food.NutrientValue
import com.maksimowiczm.foodyou.common.domain.food.NutrientValue.Companion.toNutrientValue
import com.maksimowiczm.foodyou.common.domain.food.NutritionFacts
import com.maksimowiczm.foodyou.common.domain.food.NutritionFactsField as Campo
import com.maksimowiczm.foodyou.importexport.domain.entity.ProductField
import kotlin.math.pow
import kotlin.math.round

private const val MILLI = 1_000.0
private const val MICRO = 1_000_000.0

/**
 * Nomi e unità dei nutrienti nei messaggi con il server (server/src/nutrienti.ts). L'app li tiene
 * tutti in grammi, l'energia in kcal.
 */
internal enum class Nutriente(
    val chiave: String,
    val campo: Campo,
    val csv: ProductField,
    val fattore: Double,
    val leggi: (NutritionFacts) -> NutrientValue,
) {
    Energia("energia_kcal", Campo.Energy, ProductField.Energy, 1.0, { it.energy }),
    Proteine("proteine_g", Campo.Proteins, ProductField.Proteins, 1.0, { it.proteins }),
    Carboidrati("carboidrati_g", Campo.Carbohydrates, ProductField.Carbohydrates, 1.0, { it.carbohydrates }),
    Grassi("grassi_g", Campo.Fats, ProductField.Fats, 1.0, { it.fats }),
    GrassiSaturi("grassi_saturi_g", Campo.SaturatedFats, ProductField.SaturatedFats, 1.0, { it.saturatedFats }),
    GrassiTrans("grassi_trans_g", Campo.TransFats, ProductField.TransFats, 1.0, { it.transFats }),
    GrassiMono("grassi_monoinsaturi_g", Campo.MonounsaturatedFats, ProductField.MonounsaturatedFats, 1.0, { it.monounsaturatedFats }),
    GrassiPoli("grassi_polinsaturi_g", Campo.PolyunsaturatedFats, ProductField.PolyunsaturatedFats, 1.0, { it.polyunsaturatedFats }),
    Omega3("omega3_g", Campo.Omega3, ProductField.Omega3, 1.0, { it.omega3 }),
    Omega6("omega6_g", Campo.Omega6, ProductField.Omega6, 1.0, { it.omega6 }),
    Zuccheri("zuccheri_g", Campo.Sugars, ProductField.Sugars, 1.0, { it.sugars }),
    ZuccheriAggiunti("zuccheri_aggiunti_g", Campo.AddedSugars, ProductField.AddedSugars, 1.0, { it.addedSugars }),
    Fibre("fibre_g", Campo.DietaryFiber, ProductField.DietaryFiber, 1.0, { it.dietaryFiber }),
    FibreSolubili("fibre_solubili_g", Campo.SolubleFiber, ProductField.SolubleFiber, 1.0, { it.solubleFiber }),
    FibreInsolubili("fibre_insolubili_g", Campo.InsolubleFiber, ProductField.InsolubleFiber, 1.0, { it.insolubleFiber }),
    Sale("sale_g", Campo.Salt, ProductField.Salt, 1.0, { it.salt }),
    Colesterolo("colesterolo_mg", Campo.Cholesterol, ProductField.Cholesterol, MILLI, { it.cholesterol }),
    Caffeina("caffeina_mg", Campo.Caffeine, ProductField.Caffeine, MILLI, { it.caffeine }),
    VitaminaA("vitamina_a_ug", Campo.VitaminA, ProductField.VitaminA, MICRO, { it.vitaminA }),
    VitaminaB1("vitamina_b1_mg", Campo.VitaminB1, ProductField.VitaminB1, MILLI, { it.vitaminB1 }),
    VitaminaB2("vitamina_b2_mg", Campo.VitaminB2, ProductField.VitaminB2, MILLI, { it.vitaminB2 }),
    VitaminaB3("vitamina_b3_mg", Campo.VitaminB3, ProductField.VitaminB3, MILLI, { it.vitaminB3 }),
    VitaminaB5("vitamina_b5_mg", Campo.VitaminB5, ProductField.VitaminB5, MILLI, { it.vitaminB5 }),
    VitaminaB6("vitamina_b6_mg", Campo.VitaminB6, ProductField.VitaminB6, MILLI, { it.vitaminB6 }),
    VitaminaB7("vitamina_b7_ug", Campo.VitaminB7, ProductField.VitaminB7, MICRO, { it.vitaminB7 }),
    VitaminaB9("vitamina_b9_ug", Campo.VitaminB9, ProductField.VitaminB9, MICRO, { it.vitaminB9 }),
    VitaminaB12("vitamina_b12_ug", Campo.VitaminB12, ProductField.VitaminB12, MICRO, { it.vitaminB12 }),
    VitaminaC("vitamina_c_mg", Campo.VitaminC, ProductField.VitaminC, MILLI, { it.vitaminC }),
    VitaminaD("vitamina_d_ug", Campo.VitaminD, ProductField.VitaminD, MICRO, { it.vitaminD }),
    VitaminaE("vitamina_e_mg", Campo.VitaminE, ProductField.VitaminE, MILLI, { it.vitaminE }),
    VitaminaK("vitamina_k_ug", Campo.VitaminK, ProductField.VitaminK, MICRO, { it.vitaminK }),
    Manganese("manganese_mg", Campo.Manganese, ProductField.Manganese, MILLI, { it.manganese }),
    Magnesio("magnesio_mg", Campo.Magnesium, ProductField.Magnesium, MILLI, { it.magnesium }),
    Potassio("potassio_mg", Campo.Potassium, ProductField.Potassium, MILLI, { it.potassium }),
    Calcio("calcio_mg", Campo.Calcium, ProductField.Calcium, MILLI, { it.calcium }),
    Rame("rame_mg", Campo.Copper, ProductField.Copper, MILLI, { it.copper }),
    Zinco("zinco_mg", Campo.Zinc, ProductField.Zinc, MILLI, { it.zinc }),
    Sodio("sodio_mg", Campo.Sodium, ProductField.Sodium, MILLI, { it.sodium }),
    Ferro("ferro_mg", Campo.Iron, ProductField.Iron, MILLI, { it.iron }),
    Fosforo("fosforo_mg", Campo.Phosphorus, ProductField.Phosphorus, MILLI, { it.phosphorus }),
    Selenio("selenio_ug", Campo.Selenium, ProductField.Selenium, MICRO, { it.selenium }),
    Iodio("iodio_ug", Campo.Iodine, ProductField.Iodine, MICRO, { it.iodine }),
    Cromo("cromo_ug", Campo.Chromium, ProductField.Chromium, MICRO, { it.chromium });

    companion object {
        val macro = listOf(Energia, Proteine, Carboidrati, Grassi)
        val perChiave = entries.associateBy { it.chiave }
        val perCampo = entries.associateBy { it.campo }
    }
}

/** Valori in grammi (kcal per l'energia), solo quelli conosciuti. */
internal fun NutritionFacts.valori(): Map<Nutriente, Double> =
    Nutriente.entries
        .mapNotNull { n -> n.leggi(this).value?.takeIf(Double::isFinite)?.let { n to it } }
        .toMap()

internal fun nutrizione(v: Map<Nutriente, Double>): NutritionFacts {
    fun di(n: Nutriente) = v[n].toNutrientValue()
    return NutritionFacts(
        proteins = di(Nutriente.Proteine),
        carbohydrates = di(Nutriente.Carboidrati),
        energy = di(Nutriente.Energia),
        fats = di(Nutriente.Grassi),
        saturatedFats = di(Nutriente.GrassiSaturi),
        transFats = di(Nutriente.GrassiTrans),
        monounsaturatedFats = di(Nutriente.GrassiMono),
        polyunsaturatedFats = di(Nutriente.GrassiPoli),
        omega3 = di(Nutriente.Omega3),
        omega6 = di(Nutriente.Omega6),
        sugars = di(Nutriente.Zuccheri),
        addedSugars = di(Nutriente.ZuccheriAggiunti),
        dietaryFiber = di(Nutriente.Fibre),
        solubleFiber = di(Nutriente.FibreSolubili),
        insolubleFiber = di(Nutriente.FibreInsolubili),
        salt = di(Nutriente.Sale),
        cholesterol = di(Nutriente.Colesterolo),
        caffeine = di(Nutriente.Caffeina),
        vitaminA = di(Nutriente.VitaminaA),
        vitaminB1 = di(Nutriente.VitaminaB1),
        vitaminB2 = di(Nutriente.VitaminaB2),
        vitaminB3 = di(Nutriente.VitaminaB3),
        vitaminB5 = di(Nutriente.VitaminaB5),
        vitaminB6 = di(Nutriente.VitaminaB6),
        vitaminB7 = di(Nutriente.VitaminaB7),
        vitaminB9 = di(Nutriente.VitaminaB9),
        vitaminB12 = di(Nutriente.VitaminaB12),
        vitaminC = di(Nutriente.VitaminaC),
        vitaminD = di(Nutriente.VitaminaD),
        vitaminE = di(Nutriente.VitaminaE),
        vitaminK = di(Nutriente.VitaminaK),
        manganese = di(Nutriente.Manganese),
        magnesium = di(Nutriente.Magnesio),
        potassium = di(Nutriente.Potassio),
        calcium = di(Nutriente.Calcio),
        copper = di(Nutriente.Rame),
        zinc = di(Nutriente.Zinco),
        sodium = di(Nutriente.Sodio),
        iron = di(Nutriente.Ferro),
        phosphorus = di(Nutriente.Fosforo),
        selenium = di(Nutriente.Selenio),
        iodine = di(Nutriente.Iodio),
        chromium = di(Nutriente.Cromo),
    )
}

internal fun Double.arrotonda(cifre: Int): Double {
    val fattore = 10.0.pow(cifre)
    return round(this * fattore) / fattore
}
