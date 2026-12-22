package com.maksimowiczm.foodyou.claude

import com.maksimowiczm.foodyou.common.domain.measurement.Measurement
import com.maksimowiczm.foodyou.common.domain.measurement.MeasurementType
import com.maksimowiczm.foodyou.common.domain.measurement.from
import com.maksimowiczm.foodyou.common.domain.measurement.rawValue
import com.maksimowiczm.foodyou.common.domain.measurement.type
import java.io.File
import java.security.MessageDigest
import java.text.Normalizer
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

internal val formato = Json { ignoreUnknownKeys = true }

internal fun impronta(testo: String): String =
    MessageDigest.getInstance("SHA-256").digest(testo.toByteArray()).joinToString("") { "%02x".format(it) }

private val segni = Regex("\\p{M}+")
private val separatori = Regex("[^\\p{L}\\p{N}]+")

/** Testo per le ricerche: uguale a quello del server (comuni.ts). */
internal fun normalizza(testo: String): String =
    Normalizer.normalize(testo, Normalizer.Form.NFD)
        .replace(segni, "")
        .lowercase()
        .replace(separatori, " ")
        .trim()

private val unita =
    mapOf(
        "g" to MeasurementType.Gram,
        "ml" to MeasurementType.Milliliter,
        "porzione" to MeasurementType.Serving,
        "confezione" to MeasurementType.Package,
        "oz" to MeasurementType.Ounce,
        "fl_oz" to MeasurementType.FluidOunce,
    )
private val nomiUnita = unita.entries.associate { (nome, tipo) -> tipo to nome }

internal val Measurement.unita: String
    get() = nomiUnita.getValue(type)

internal val Measurement.quantita: Double
    get() = rawValue

internal fun misura(quantita: Double, nome: String): Measurement? =
    unita[nome]?.let { Measurement.from(it, quantita) }

/** Numero senza decimali inutili: 1 invece di 1.0. */
internal fun numero(valore: Double, cifre: Int = 3): JsonElement {
    if (!valore.isFinite()) return JsonNull
    val tondo = valore.arrotonda(cifre)
    return if (tondo % 1.0 == 0.0 && tondo < 1e15) JsonPrimitive(tondo.toLong()) else JsonPrimitive(tondo)
}

internal fun JsonObject.testo(chiave: String): String? =
    (this[chiave] as? JsonPrimitive)?.takeIf { it.isString }?.content

internal fun JsonObject.numero(chiave: String): Double? =
    (this[chiave] as? JsonPrimitive)?.takeUnless { it.isString || it is JsonNull }?.content?.toDoubleOrNull()

internal fun JsonObject.siNo(chiave: String): Boolean? =
    (this[chiave] as? JsonPrimitive)?.takeUnless { it.isString }?.content?.toBooleanStrictOrNull()

/** Scrive tutto o niente: se il processo muore a metà resta il file di prima. */
internal fun File.scriviIntero(testo: String) {
    parentFile?.mkdirs()
    val provvisorio = File(parentFile, "$name.nuovo")
    provvisorio.outputStream().use {
        it.write(testo.toByteArray())
        it.fd.sync()
    }
    check(provvisorio.renameTo(this)) { "Impossibile sostituire $name" }
}

internal fun File.leggiSeEsiste(): String? = runCatching { if (exists()) readText() else null }.getOrNull()
