package com.maksimowiczm.foodyou.claude

import androidx.room.RoomDatabase
import androidx.room.useWriterConnection
import androidx.sqlite.SQLiteStatement
import java.io.File
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** Come è finito un comando. [riferimento] indica il cibo creato, per chi lo usa come nuovo:<id>. */
internal data class Esito(val applicato: Boolean, val dati: JsonObject, val riferimento: String? = null) {
    val messaggio: String
        get() = dati.testo("messaggio").orEmpty()

    companion object {
        fun rifiutato(messaggio: String, codice: String) =
            Esito(
                applicato = false,
                dati =
                    buildJsonObject {
                        put("messaggio", messaggio)
                        put("codice", codice)
                    },
            )
    }
}

@Serializable
internal data class RigaRegistro(
    val id: String,
    val strumento: String,
    val stato: String,
    val esito: String,
    val riferimento: String?,
    val quando: Long,
)

/**
 * Elenco dei comandi già eseguiti. Sta nello stesso database dei dati e la riga si scrive nella
 * stessa transazione della modifica: o ci sono entrambe o nessuna delle due, anche se il processo
 * muore. È una tabella esterna a Room, quindi l'identityHash dello schema non cambia.
 */
internal class Registro(private val database: RoomDatabase, cartella: File) {
    private val riserva = File(cartella, "registro-riserva.json")

    suspend fun prepara() {
        esegui(
            """
            CREATE TABLE IF NOT EXISTS ClaudeComando (
                id TEXT NOT NULL PRIMARY KEY, strumento TEXT NOT NULL, stato TEXT NOT NULL,
                esito TEXT NOT NULL, riferimento TEXT, quando INTEGER NOT NULL
            )
            """
        )
        val salvate = riserva.leggiSeEsiste() ?: return
        runCatching { formato.decodeFromString<List<RigaRegistro>>(salvate) }
            .getOrDefault(emptyList())
            .forEach { scrivi(it) }
        riserva.delete()
    }

    suspend fun trova(id: String): Esito? =
        leggi("SELECT * FROM ClaudeComando WHERE id = ?", { bindText(1, id) }).firstOrNull()?.let {
            Esito(
                applicato = it.stato == APPLICATO,
                dati = formato.decodeFromString(it.esito),
                riferimento = it.riferimento,
            )
        }

    suspend fun scrivi(id: String, strumento: String, esito: Esito, quando: Long) =
        scrivi(
            RigaRegistro(
                id = id,
                strumento = strumento,
                stato = if (esito.applicato) APPLICATO else RIFIUTATO,
                esito = esito.dati.toString(),
                riferimento = esito.riferimento,
                quando = quando,
            )
        )

    private suspend fun scrivi(riga: RigaRegistro) =
        esegui("INSERT OR IGNORE INTO ClaudeComando VALUES (?, ?, ?, ?, ?, ?)") {
            bindText(1, riga.id)
            bindText(2, riga.strumento)
            bindText(3, riga.stato)
            bindText(4, riga.esito)
            riga.riferimento?.let { bindText(5, it) } ?: bindNull(5)
            bindLong(6, riga.quando)
        }

    suspend fun ultimi(quanti: Int): List<RigaRegistro> =
        leggi("SELECT * FROM ClaudeComando ORDER BY quando DESC, rowid DESC LIMIT ?", { bindLong(1, quanti.toLong()) })

    /**
     * Da chiamare prima di sostituire il file del database: il registro si ricarica al primo uso,
     * così un comando già eseguito e non ancora confermato non viene ripetuto sui dati nuovi.
     */
    suspend fun mettiInRiserva() {
        prepara()
        // Nei dati nuovi lo stesso numero può indicare un altro cibo: i riferimenti non si portano dietro.
        val righe = leggi("SELECT * FROM ClaudeComando", {}).map { it.copy(riferimento = null) }
        riserva.scriviIntero(formato.encodeToString(righe))
    }

    private suspend fun esegui(sql: String, collega: SQLiteStatement.() -> Unit = {}) =
        database.useWriterConnection { connessione ->
            connessione.usePrepared(sql.trimIndent()) {
                it.collega()
                val _ = it.step()
            }
        }

    private suspend fun leggi(sql: String, collega: SQLiteStatement.() -> Unit): List<RigaRegistro> =
        database.useWriterConnection { connessione ->
            connessione.usePrepared(sql) {
                it.collega()
                buildList {
                    while (it.step()) {
                        add(
                            RigaRegistro(
                                id = it.getText(0),
                                strumento = it.getText(1),
                                stato = it.getText(2),
                                esito = it.getText(3),
                                riferimento = if (it.isNull(4)) null else it.getText(4),
                                quando = it.getLong(5),
                            )
                        )
                    }
                }
            }
        }

    companion object {
        const val APPLICATO = "applicato"
        const val RIFIUTATO = "rifiutato"
    }
}
