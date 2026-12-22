package com.maksimowiczm.foodyou.claude

import com.maksimowiczm.foodyou.common.crypto.MasterCrypto
import java.io.File
import java.security.SecureRandom
import java.util.Base64
import kotlin.coroutines.cancellation.CancellationException
import kotlinx.serialization.Serializable

internal data class Accesso(val server: String, val chiave: String) {
    // La chiave non deve finire per sbaglio in un messaggio o in un log.
    override fun toString() = "Accesso($server)"
}

internal enum class StatoCollegamento {
    NonCollegato,
    Collegato,
    /** La chiave c'è ma non funziona più: revocata dal server o illeggibile dopo un ripristino. */
    DaRicollegare,
}

/** Il testo dentro il codice QR mostrato dalla pagina del server. */
internal data class CodiceQr(val codice: String, val server: String) {
    companion object {
        private val forma =
            Regex("foodyou-api:1:([A-Za-z0-9_-]{16,200})@(https://[A-Za-z0-9.-]+(?::\\d{1,5})?|http://localhost(?::\\d{1,5})?)/?")

        fun leggi(testo: String): CodiceQr? =
            forma.matchEntire(testo.trim())?.let { CodiceQr(it.groupValues[1], it.groupValues[2]) }
    }
}

/**
 * Indirizzo del server e chiave di questo telefono. La chiave la inventa l'app, è cifrata con
 * Android Keystore e sta in una cartella esclusa dai backup di Android.
 */
internal class Collegamento(private val cifratura: MasterCrypto, private val cartella: File) {
    @Serializable
    private data class Salvato(val server: String, val chiave: String, val codice: String? = null, val valido: Boolean = true)

    private val file = File(cartella, "collegamento.json")
    private val inAttesa = File(cartella, "collegamento-in-attesa.json")

    fun stato(): StatoCollegamento {
        val salvato = leggi(file) ?: return StatoCollegamento.NonCollegato
        return if (salvato.valido) StatoCollegamento.Collegato else StatoCollegamento.DaRicollegare
    }

    fun server(): String? = leggi(file)?.server

    suspend fun accesso(): Accesso? {
        val salvato = leggi(file)?.takeIf { it.valido } ?: return null
        return try {
            Accesso(salvato.server, decifra(salvato.chiave))
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            nonValido()
            null
        }
    }

    /**
     * Prepara la chiave e la salva prima di mandarne l'impronta: se la risposta del server si
     * perde, riprovando con lo stesso codice si usa la stessa chiave.
     */
    suspend fun prepara(qr: CodiceQr): Accesso {
        val codice = impronta(qr.codice)
        leggi(inAttesa)
            ?.takeIf { it.codice == codice && it.server == qr.server }
            ?.let { salvato -> runCatching { decifra(salvato.chiave) }.getOrNull()?.let { return Accesso(qr.server, it) } }
        val chiave = Base64.getUrlEncoder().withoutPadding().encodeToString(ByteArray(32).also(SecureRandom()::nextBytes))
        val cifrata = Base64.getEncoder().encodeToString(cifratura.encrypt(chiave.toByteArray()))
        inAttesa.scriviIntero(formato.encodeToString(Salvato(qr.server, cifrata, codice)))
        return Accesso(qr.server, chiave)
    }

    fun conferma() {
        file.parentFile?.mkdirs()
        check(inAttesa.renameTo(file)) { "Impossibile salvare il collegamento" }
    }

    fun nonValido() {
        leggi(file)?.let { file.scriviIntero(formato.encodeToString(it.copy(valido = false))) }
    }

    fun dimentica() {
        file.delete()
        inAttesa.delete()
    }

    private suspend fun decifra(testo: String) = cifratura.decrypt(Base64.getDecoder().decode(testo)).decodeToString()

    private fun leggi(f: File): Salvato? =
        f.leggiSeEsiste()?.let { runCatching { formato.decodeFromString<Salvato>(it) }.getOrNull() }
}
