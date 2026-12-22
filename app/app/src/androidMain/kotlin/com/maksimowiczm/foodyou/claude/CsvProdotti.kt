package com.maksimowiczm.foodyou.claude

import com.maksimowiczm.foodyou.food.domain.entity.Product
import com.maksimowiczm.foodyou.importexport.domain.entity.ProductField
import com.maksimowiczm.foodyou.importexport.domain.entity.csvHeader

internal data class ProdottoCsv(
    val nome: String,
    val marca: String?,
    val codice: String?,
    val nota: String?,
    val liquido: Boolean,
    val pesoConfezione: Double?,
    val pesoPorzione: Double?,
    val indirizzo: String?,
    val nutrienti: Map<Nutriente, Double>,
)

/** Una riga letta: il prodotto oppure il motivo per cui non va bene. */
internal data class RigaCsv(val numero: Int, val nome: String, val prodotto: ProdottoCsv?, val errore: String?)

internal class CsvNonValido(message: String) : Exception(message)

/**
 * CSV secondo RFC 4180. Non usa l'esportazione originale perché quella non raddoppia le virgolette
 * dentro i testi, né l'importazione originale perché una riga sbagliata fa fallire tutto.
 */
internal object CsvProdotti {
    private val nutrientiPerCampo = Nutriente.entries.associateBy { it.csv }

    /** Nomi di colonna accettati: quelli dell'esportazione e quelli degli strumenti. */
    private val colonne: Map<String, Colonna> = buildMap {
        ProductField.entries.forEach {
            put(normalizza(it.csvHeader().substringBefore(" (")), Colonna(it, 1.0))
            put(normalizza(it.csvHeader()), Colonna(it, 1.0))
        }
        Nutriente.entries.forEach { put(normalizza(it.chiave), Colonna(it.csv, it.fattore)) }
        put("nome", Colonna(ProductField.Name, 1.0))
        put("marca", Colonna(ProductField.Brand, 1.0))
        put("codice a barre", Colonna(ProductField.Barcode, 1.0))
        put("nota", Colonna(ProductField.Note, 1.0))
        put("liquido", Colonna(ProductField.IsLiquid, 1.0))
        put("peso confezione", Colonna(ProductField.PackageWeight, 1.0))
        put("peso porzione", Colonna(ProductField.ServingWeight, 1.0))
    }

    private data class Colonna(val campo: ProductField, val fattore: Double)

    fun riga(p: Product): String {
        val valori = p.nutritionFacts.valori()
        return ProductField.entries.joinToString(",") { campo ->
            when (campo) {
                ProductField.Name -> testo(p.name)
                ProductField.Brand -> testo(p.brand)
                ProductField.Barcode -> testo(p.barcode)
                ProductField.Note -> testo(p.note)
                ProductField.IsLiquid -> if (p.isLiquid) "1" else "0"
                ProductField.PackageWeight -> p.packageWeight?.toString().orEmpty()
                ProductField.ServingWeight -> p.servingWeight?.toString().orEmpty()
                ProductField.SourceUrl -> testo(p.source.url)
                else -> valori[nutrientiPerCampo.getValue(campo)]?.toString().orEmpty()
            }
        }
    }

    private fun testo(valore: String?): String =
        valore?.let { "\"${it.replace("\"", "\"\"")}\"" }.orEmpty()

    fun leggi(csv: String): List<RigaCsv> {
        val righe = scomponi(csv.removePrefix("\uFEFF"))
        val prima = righe.firstOrNull() ?: throw CsvNonValido("Il testo CSV è vuoto.")
        val sconosciute = prima.filter { it.isNotBlank() && normalizza(it) !in colonne }
        val intestazione: List<Colonna?>
        val dati: List<IndexedValue<List<String>>>
        if (prima.any { normalizza(it) in setOf("name", "nome") }) {
            if (sconosciute.isNotEmpty()) {
                throw CsvNonValido("Colonne sconosciute: ${sconosciute.joinToString(", ")}. Usa i nomi di esporta_csv.")
            }
            intestazione = prima.map { colonne[normalizza(it)] }
            val doppie = intestazione.filterNotNull().groupBy { it.campo }.filterValues { it.size > 1 }.keys
            if (doppie.isNotEmpty()) throw CsvNonValido("Colonne ripetute: ${doppie.joinToString(", ") { it.csvHeader() }}.")
            dati = righe.withIndex().drop(1)
        } else if (prima.size == ProductField.entries.size) {
            // Pagine successive di esporta_csv: stesso ordine, senza intestazione.
            intestazione = ProductField.entries.map { Colonna(it, 1.0) }
            dati = righe.withIndex().toList()
        } else {
            throw CsvNonValido("Manca l'intestazione: la prima riga deve contenere almeno la colonna Name.")
        }
        return dati.filter { (_, campi) -> campi.any(String::isNotBlank) }.map { (i, campi) -> converti(i + 1, campi, intestazione) }
    }

    private fun converti(numero: Int, campi: List<String>, intestazione: List<Colonna?>): RigaCsv {
        val valori = intestazione.zip(campi).mapNotNull { (c, v) -> c?.takeIf { v.isNotBlank() }?.let { it to v } }
        fun testo(campo: ProductField) = valori.firstOrNull { it.first.campo == campo }?.second
        val nome = testo(ProductField.Name).orEmpty()
        try {
            if (campi.drop(intestazione.size).any(String::isNotBlank)) errore("ci sono più campi che colonne")
            if (nome.isBlank()) errore("manca il nome")
            fun cifra(campo: ProductField, positivo: Boolean = false): Double? {
                val (colonna, scritto) = valori.firstOrNull { it.first.campo == campo } ?: return null
                val n = scritto.trim().let { if ('.' in it) it else it.replace(',', '.') }.toDoubleOrNull()
                if (n == null || !n.isFinite()) errore("${campo.csvHeader()}: \"$scritto\" non è un numero")
                if (n < 0 || (positivo && n == 0.0)) errore("${campo.csvHeader()}: valore non ammesso")
                return n / colonna.fattore
            }
            val prodotto =
                ProdottoCsv(
                    nome = nome,
                    marca = testo(ProductField.Brand),
                    codice = testo(ProductField.Barcode),
                    nota = testo(ProductField.Note),
                    liquido =
                        when (val v = testo(ProductField.IsLiquid)?.trim()?.lowercase()) {
                            null, "0", "false", "no" -> false
                            "1", "true", "si", "sì" -> true
                            else -> errore("Is Liquid: \"$v\" deve essere 0 o 1")
                        },
                    pesoConfezione = cifra(ProductField.PackageWeight, positivo = true),
                    pesoPorzione = cifra(ProductField.ServingWeight, positivo = true),
                    indirizzo = testo(ProductField.SourceUrl),
                    nutrienti = Nutriente.entries.mapNotNull { n -> cifra(n.csv)?.let { n to it } }.toMap(),
                )
            return RigaCsv(numero, nome, prodotto, null)
        } catch (e: CsvNonValido) {
            return RigaCsv(numero, nome, null, e.message)
        }
    }

    private fun errore(messaggio: String): Nothing = throw CsvNonValido(messaggio)

    private fun scomponi(csv: String): List<List<String>> {
        val righe = mutableListOf<List<String>>()
        var riga = mutableListOf<String>()
        val campo = StringBuilder()
        var traVirgolette = false
        var i = 0
        fun chiudiCampo() {
            riga.add(campo.toString())
            campo.clear()
        }
        fun chiudiRiga() {
            chiudiCampo()
            righe.add(riga)
            riga = mutableListOf()
        }
        while (i < csv.length) {
            val c = csv[i]
            when {
                traVirgolette && c == '"' && csv.getOrNull(i + 1) == '"' -> {
                    campo.append('"')
                    i++
                }
                traVirgolette && c == '"' -> traVirgolette = false
                traVirgolette -> campo.append(c)
                c == '"' && campo.isEmpty() -> traVirgolette = true
                c == ',' -> chiudiCampo()
                c == '\r' && csv.getOrNull(i + 1) == '\n' -> {}
                c == '\n' || c == '\r' -> chiudiRiga()
                else -> campo.append(c)
            }
            i++
        }
        if (traVirgolette) throw CsvNonValido("Una virgoletta aperta non è mai chiusa: il testo CSV è incompleto.")
        if (campo.isNotEmpty() || riga.isNotEmpty()) chiudiRiga()
        return righe
    }
}
