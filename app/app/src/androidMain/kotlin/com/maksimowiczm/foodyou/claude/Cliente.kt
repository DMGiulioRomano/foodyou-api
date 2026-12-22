package com.maksimowiczm.foodyou.claude

import io.ktor.client.HttpClient
import io.ktor.client.request.header
import io.ktor.client.request.parameter
import io.ktor.client.request.request
import io.ktor.client.request.setBody
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpMethod
import io.ktor.http.contentType
import kotlinx.serialization.Serializable

/** Il server non accetta più questo telefono. */
internal class NonAutorizzato : Exception()

/** La copia sul server è di un altro collegamento: va ricontrollata da capo. */
internal class CopiaCambiata : Exception()

internal class CodiceQrRifiutato : Exception()

internal class ErroreServer(val stato: Int) : Exception("Il server ha risposto $stato")

@Serializable internal data class ComandiInCoda(val copia: String, val comandi: List<Comando>)

@Serializable internal data class Manifesto(val documenti: List<List<String>>, val per_pagina: Int)

@Serializable internal data class EsitoComando(val id: String, val stato: String, val esito: String)

@Serializable private data class Conferma(val epoca: String, val esiti: List<EsitoComando>)

@Serializable private data class Confermato(val in_coda: Int)

@Serializable private data class Collega(val codice: String, val impronta: String, val nome: String)

@Serializable internal data class ChiaveDocumento(val tipo: String, val chiave: String)

@Serializable internal data class PezzoCopia(val documenti: List<Documento>, val elimina: List<ChiaveDocumento>)

/** Le richieste al server. La chiave viaggia solo nell'intestazione, mai nell'indirizzo. */
internal class Cliente(private val http: HttpClient) {
    suspend fun collega(accesso: Accesso, codice: String, nome: String) {
        val corpo = formato.encodeToString(Collega(codice, impronta(accesso.chiave), nome))
        try {
            chiedi(HttpMethod.Post, "${accesso.server}/app/collega", null, corpo)
        } catch (e: ErroreServer) {
            if (e.stato == 403) throw CodiceQrRifiutato()
            throw e
        }
    }

    suspend fun comandi(a: Accesso): ComandiInCoda =
        formato.decodeFromString(chiedi(HttpMethod.Get, "${a.server}/app/comandi", a))

    suspend fun manifesto(a: Accesso, dopo: ChiaveDocumento?): Manifesto =
        formato.decodeFromString(
            chiedi(HttpMethod.Get, "${a.server}/app/manifesto", a, null, "tipo" to dopo?.tipo, "chiave" to dopo?.chiave)
        )

    suspend fun copia(a: Accesso, contrassegno: String, pezzo: PezzoCopia) {
        try {
            chiedi(HttpMethod.Post, "${a.server}/app/copia", a, formato.encodeToString(pezzo), "copia" to contrassegno)
        } catch (e: ErroreServer) {
            if (e.stato == 409) throw CopiaCambiata()
            throw e
        }
    }

    /** Dice al server che la copia è aggiornata e com'è andata. Restituisce i comandi ancora in coda. */
    suspend fun conferma(a: Accesso, epoca: String, esiti: List<EsitoComando>): Int =
        formato
            .decodeFromString<Confermato>(
                chiedi(HttpMethod.Post, "${a.server}/app/conferma", a, formato.encodeToString(Conferma(epoca, esiti)))
            )
            .in_coda

    suspend fun scollega(a: Accesso) {
        chiedi(HttpMethod.Post, "${a.server}/app/scollega", a, "{}")
    }

    @IgnorableReturnValue
    private suspend fun chiedi(
        metodo: HttpMethod,
        indirizzo: String,
        accesso: Accesso?,
        corpo: String? = null,
        vararg parametri: Pair<String, String?>,
    ): String {
        val risposta =
            http.request(indirizzo) {
                method = metodo
                accesso?.let { header(HttpHeaders.Authorization, "Bearer ${it.chiave}") }
                parametri.forEach { (nome, valore) -> if (valore != null) parameter(nome, valore) }
                if (corpo != null) {
                    contentType(ContentType.Application.Json)
                    setBody(corpo)
                }
            }
        val testo = risposta.bodyAsText()
        when (risposta.status.value) {
            200 -> return testo
            401 -> throw NonAutorizzato()
            else -> throw ErroreServer(risposta.status.value)
        }
    }
}
