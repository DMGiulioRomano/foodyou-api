package com.maksimowiczm.foodyou.claude

import com.maksimowiczm.foodyou.common.log.Logger
import java.io.File
import java.util.UUID
import kotlin.coroutines.cancellation.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.Serializable

internal data class StatoClaude(
    val collegamento: StatoCollegamento = StatoCollegamento.NonCollegato,
    val server: String? = null,
    val inCorso: Boolean = false,
    val ultimaRiuscita: Long? = null,
    val problema: String? = null,
    val comandi: List<RigaRegistro> = emptyList(),
    val backup: List<CopiaDiRiserva> = emptyList(),
)

internal enum class Risultato {
    Fatto,
    NonCollegato,
    /** Rete assente o server non raggiungibile: vale la pena riprovare più tardi. */
    DaRiprovare,
}

/**
 * L'unico punto che parla con il server. L'ordine conta: prima applica i comandi, poi manda i dati
 * aggiornati, infine conferma. Così un comando risulta fatto solo quando la copia lo mostra.
 */
internal class Sincronizzatore(
    private val collegamento: Collegamento,
    private val cliente: Cliente,
    private val esecutore: Esecutore,
    private val registro: Registro,
    private val copia: Copia,
    private val backup: Backup,
    private val logger: Logger,
    private val cartella: File,
    private val adesso: () -> Long = { System.currentTimeMillis() / 1000 },
) {
    @Serializable
    private data class StatoCopia(
        val contrassegno: String = "",
        /** true mentre si inviano i pezzi: se l'app muore, non si sa quali sono arrivati. */
        val incerto: Boolean = true,
        val giorni: Map<String, String> = emptyMap(),
        val impronte: Map<String, Map<String, String>> = emptyMap(),
    )

    @Serializable private data class Ultima(val riuscita: Long? = null, val problema: String? = null)

    private val occupato = Mutex()
    private val fileCopia = File(cartella, "copia.json")
    private val fileUltima = File(cartella, "ultima.json")
    private val fileEpoca = File(cartella, "epoca")
    private val _stato = MutableStateFlow(StatoClaude())
    val stato: StateFlow<StatoClaude> = _stato.asStateFlow()

    suspend fun aggiornaStato() {
        registro.prepara()
        val ultima = leggi<Ultima>(fileUltima)
        val comandi = registro.ultimi(COMANDI_MOSTRATI)
        _stato.update {
            it.copy(
                collegamento = collegamento.stato(),
                server = collegamento.server(),
                ultimaRiuscita = ultima?.riuscita,
                problema = ultima?.problema,
                comandi = comandi,
                backup = backup.elenco(),
            )
        }
    }

    suspend fun collega(testo: String): String? = occupato.withLock {
        val qr = CodiceQr.leggi(testo) ?: return "Questo non è il codice QR per collegare il telefono."
        try {
            val accesso = collegamento.prepara(qr)
            cliente.collega(accesso, qr.codice, nomeTelefono())
            collegamento.conferma()
            fileCopia.delete()
            fileUltima.delete()
            null
        } catch (e: CancellationException) {
            throw e
        } catch (_: CodiceQrRifiutato) {
            "Il codice è scaduto o già usato: creane uno nuovo nella pagina del server."
        } catch (e: Exception) {
            problema(e)
        } finally {
            aggiornaStato()
        }
    }

    /** Dimentica la chiave in ogni caso. Restituisce false se il server non è stato avvisato. */
    suspend fun scollega(): Boolean = occupato.withLock {
        val avvisato =
            try {
                collegamento.accesso()?.let { cliente.scollega(it) }
                true
            } catch (e: CancellationException) {
                throw e
            } catch (_: NonAutorizzato) {
                true
            } catch (_: Exception) {
                false
            }
        collegamento.dimentica()
        fileCopia.delete()
        fileUltima.delete()
        aggiornaStato()
        avvisato
    }

    suspend fun sincronizza(): Risultato {
        if (collegamento.stato() != StatoCollegamento.Collegato) return Risultato.NonCollegato
        return occupato.withLock {
            _stato.update { it.copy(inCorso = true) }
            try {
                esegui()
            } catch (e: CancellationException) {
                throw e
            } catch (_: NonAutorizzato) {
                collegamento.nonValido()
                Risultato.NonCollegato
            } catch (e: Exception) {
                // Solo il tipo di errore: mai contenuti del diario nei log.
                logger.w(TAG) { "Sincronizzazione non riuscita: ${e::class.simpleName}" }
                val ultima = leggi<Ultima>(fileUltima) ?: Ultima()
                runCatching { fileUltima.scriviIntero(formato.encodeToString(ultima.copy(problema = problema(e)))) }
                Risultato.DaRiprovare
            } finally {
                _stato.update { it.copy(inCorso = false) }
                runCatching { aggiornaStato() }.onFailure { if (it is CancellationException) throw it }
            }
        }
    }

    private suspend fun esegui(): Risultato {
        registro.prepara()
        val accesso = collegamento.accesso() ?: return Risultato.NonCollegato
        var tentativi = 0
        repeat(MASSIMO_GIRI) {
            val coda = cliente.comandi(accesso)
            if (coda.comandi.any { registro.trova(it.id) == null }) backup.crea()
            val esiti =
                coda.comandi.map { comando ->
                    val esito = esecutore.esegui(comando, epoca())
                    val stato = if (esito.applicato) Registro.APPLICATO else Registro.RIFIUTATO
                    EsitoComando(comando.id, stato, esito.dati.toString())
                }
            try {
                inviaCopia(accesso, coda.copia)
            } catch (e: CopiaCambiata) {
                if (++tentativi > 2) throw e
                return@repeat
            }
            var inCoda = 0
            // Sempre almeno una conferma, anche senza esiti: dice al server a che ora risale la copia.
            aPezzi(esiti) { formato.encodeToString(it).toByteArray().size + 1 }.ifEmpty { listOf(emptyList()) }.forEach {
                inCoda = cliente.conferma(accesso, epoca(), it)
            }
            fileUltima.scriviIntero(formato.encodeToString(Ultima(riuscita = adesso())))
            if (inCoda == 0 || coda.comandi.isEmpty()) return Risultato.Fatto
        }
        return Risultato.DaRiprovare
    }

    private suspend fun inviaCopia(accesso: Accesso, contrassegno: String) {
        var prima = leggi<StatoCopia>(fileCopia) ?: StatoCopia()
        if (prima.incerto || prima.contrassegno != contrassegno) {
            prima = StatoCopia(contrassegno = contrassegno, impronte = manifesto(accesso))
        }
        val foto = copia.fotografa(prima.giorni, adesso())
        fun impronta(tipo: String, chiave: String) = prima.impronte[tipo]?.get(chiave)
        val tutti = foto.cibi + foto.giorni
        // Un singolo elemento enorme (una nota di mezzo milione di caratteri) resta solo sul telefono.
        val nuovi = tutti.filter { it.impronta != impronta(it.tipo, it.chiave) && peso(it) <= MASSIMO_ELEMENTO }
        val presenti = foto.cibi.groupBy({ it.tipo }, { it.chiave }).mapValues { it.value.toSet() } + ("giorno" to foto.tuttiIGiorni)
        val spariti =
            prima.impronte.flatMap { (tipo, chiavi) ->
                (chiavi.keys - presenti[tipo].orEmpty()).map { ChiaveDocumento(tipo, it) }
            }
        val dopo =
            StatoCopia(
                contrassegno = contrassegno,
                incerto = false,
                giorni = foto.impronteGiorni,
                impronte =
                    presenti.mapValues { (tipo, chiavi) ->
                        val calcolate = tutti.filter { it.tipo == tipo }.associate { it.chiave to it.impronta }
                        chiavi.associateWith { calcolate[it] ?: impronta(tipo, it).orEmpty() }
                    },
            )
        if (nuovi.isNotEmpty() || spariti.isNotEmpty()) {
            fileCopia.scriviIntero(formato.encodeToString(prima.copy(incerto = true)))
            aPezzi(nuovi, ::peso).forEach { cliente.copia(accesso, contrassegno, PezzoCopia(it, emptyList())) }
            spariti.chunked(1000).forEach { cliente.copia(accesso, contrassegno, PezzoCopia(emptyList(), it)) }
        }
        if (dopo != prima) fileCopia.scriviIntero(formato.encodeToString(dopo))
    }

    private suspend fun manifesto(accesso: Accesso): Map<String, Map<String, String>> {
        val tutto = mutableMapOf<String, MutableMap<String, String>>()
        var ultimo: ChiaveDocumento? = null
        do {
            val pagina = cliente.manifesto(accesso, ultimo)
            pagina.documenti.forEach { (tipo, chiave, impronta) -> tutto.getOrPut(tipo) { mutableMapOf() }[chiave] = impronta }
            ultimo = pagina.documenti.lastOrNull()?.let { ChiaveDocumento(it[0], it[1]) }
        } while (pagina.documenti.size >= pagina.per_pagina)
        return tutto
    }

    private fun peso(d: Documento) = formato.encodeToString(d).toByteArray().size + 1

    private fun <T> aPezzi(elementi: List<T>, peso: (T) -> Int): List<List<T>> {
        val pezzi = mutableListOf<MutableList<T>>()
        var totale = 0
        elementi.forEach {
            val suo = peso(it)
            if (pezzi.isEmpty() || totale + suo > MASSIMO_PEZZO || pezzi.last().size >= MASSIMO_DOCUMENTI) {
                pezzi += mutableListOf<T>()
                totale = 0
            }
            pezzi.last() += it
            totale += suo
        }
        return pezzi
    }

    /** Identifica i dati di questo telefono. Cambia quando il database viene sostituito. */
    private fun epoca(): String =
        fileEpoca.leggiSeEsiste()?.takeIf(String::isNotBlank)
            ?: UUID.randomUUID().toString().also { fileEpoca.scriviIntero(it) }

    /**
     * Ferma la sincronizzazione e mette al sicuro l'elenco dei comandi già eseguiti. Se [azione]
     * riesce il blocco resta: chi la chiama deve terminare il processo.
     */
    suspend fun <T> sostituisciDatabase(azione: suspend () -> T): T {
        occupato.lock()
        try {
            registro.mettiInRiserva()
            fileEpoca.scriviIntero(UUID.randomUUID().toString())
            fileCopia.delete()
            return azione()
        } catch (e: Throwable) {
            occupato.unlock()
            throw e
        }
    }

    private fun problema(e: Exception): String =
        when (e) {
            is ErroreServer -> "Il server ha risposto con un errore (${e.stato})."
            is java.io.IOException -> "Server non raggiungibile: controlla la connessione."
            else -> "Errore imprevisto (${e::class.simpleName})."
        }

    private inline fun <reified T> leggi(file: File): T? =
        file.leggiSeEsiste()?.let { runCatching { formato.decodeFromString<T>(it) }.getOrNull() }

    private fun nomeTelefono() = "${android.os.Build.MANUFACTURER} ${android.os.Build.MODEL}".trim()

    private companion object {
        const val TAG = "Claude"
        /** Il server ha 10 ms di CPU per richiesta: 400 KB ne usavano 24, 60 KB meno di 5 (misurato su Cloudflare). */
        const val MASSIMO_PEZZO = 60_000
        const val MASSIMO_ELEMENTO = 500_000
        const val MASSIMO_GIRI = 100
        const val MASSIMO_DOCUMENTI = 500
        const val COMANDI_MOSTRATI = 20
    }
}
