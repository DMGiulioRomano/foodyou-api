package com.maksimowiczm.foodyou.claude

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.room.RoomDatabase
import androidx.room.useWriterConnection
import com.maksimowiczm.foodyou.app.infrastructure.room.DATABASE_NAME
import java.io.File
import kotlinx.coroutines.flow.first
import kotlinx.serialization.Serializable

internal data class CopiaDiRiserva(val nome: String, val quando: Long)

/**
 * Copie complete del database fatte prima di ogni lotto di comandi. Il ripristino si completa
 * all'avvio successivo, prima che il database venga aperto: così non resta mai a metà.
 */
internal class Backup(
    private val database: RoomDatabase,
    private val preferenze: DataStore<Preferences>,
    private val cartella: File,
    private val adesso: () -> Long = { System.currentTimeMillis() },
) {
    @Serializable private data class Altro(val obiettivi: String?)

    fun elenco(): List<CopiaDiRiserva> =
        cartella
            .listFiles { f -> nomeFile.matches(f.name) }
            .orEmpty()
            .map { CopiaDiRiserva(it.name, it.name.removePrefix("backup-").removeSuffix(".db").toLong()) }
            .sortedByDescending { it.quando }

    @IgnorableReturnValue
    suspend fun crea(): CopiaDiRiserva {
        cartella.mkdirs()
        val quando = maxOf(adesso(), (elenco().firstOrNull()?.quando ?: 0) + 1)
        val file = File(cartella, "backup-$quando.db")
        val provvisorio = File(cartella, "in-corso.db")
        provvisorio.delete()
        database.useWriterConnection { connessione ->
            connessione.usePrepared("VACUUM INTO ?") {
                it.bindText(1, provvisorio.absolutePath)
                val _ = it.step()
            }
        }
        val obiettivi = preferenze.data.first()[OBIETTIVI]
        altro(file.name).scriviIntero(formato.encodeToString(Altro(obiettivi)))
        check(provvisorio.renameTo(file)) { "Impossibile salvare il backup" }
        elenco().drop(QUANTI).forEach {
            File(cartella, it.nome).delete()
            altro(it.nome).delete()
        }
        return CopiaDiRiserva(file.name, quando)
    }

    /**
     * Prepara il ripristino. Va chiamata con la sincronizzazione ferma e seguita dalla chiusura
     * dell'app: il database cambia in [completaRipristino].
     */
    suspend fun preparaRipristino(nome: String) {
        require(nomeFile.matches(nome))
        val sorgente = File(cartella, nome)
        val provvisorio = File(cartella, "ripristino-in-corso.db")
        sorgente.inputStream().use { da ->
            provvisorio.outputStream().use { a ->
                da.copyTo(a)
                a.fd.sync()
            }
        }
        val salvato = altro(nome).leggiSeEsiste()
        // Anche i dati di adesso restano tra i backup: un ripristino sbagliato si può annullare.
        crea()
        salvato?.let { testo ->
            val obiettivi = formato.decodeFromString<Altro>(testo).obiettivi
            preferenze.edit { if (obiettivi == null) it.remove(OBIETTIVI) else it[OBIETTIVI] = obiettivi }
        }
        check(provvisorio.renameTo(File(cartella, PRONTO))) { "Impossibile preparare il ripristino" }
    }

    private fun altro(nome: String) = File(cartella, nome.removeSuffix(".db") + ".json")

    companion object {
        private const val QUANTI = 5
        private const val PRONTO = "ripristino-pronto.db"
        private val nomeFile = Regex("backup-\\d+\\.db")
        private val OBIETTIVI = stringPreferencesKey("fooddiary:weekly_goals_2")

        fun cartella(context: Context) = File(CartellaClaude.di(context), "backup")

        /** Da chiamare all'avvio, prima di aprire il database. */
        fun completaRipristino(context: Context) {
            val pronto = File(cartella(context), PRONTO)
            if (!pronto.exists()) return
            val vero = context.getDatabasePath(DATABASE_NAME)
            vero.parentFile?.mkdirs()
            // Se l'app muore qui in mezzo, il file pronto c'è ancora e si riparte da capo.
            listOf("-wal", "-shm", "-journal").forEach { File(vero.path + it).delete() }
            if (!pronto.renameTo(vero)) {
                pronto.copyTo(vero, overwrite = true)
                pronto.delete()
            }
        }
    }
}

/** Tutto ciò che riguarda Claude sta in una cartella esclusa dai backup di Android. */
internal object CartellaClaude {
    fun di(context: Context) = File(context.noBackupFilesDir, "claude")
}
