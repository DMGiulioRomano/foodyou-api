package com.maksimowiczm.foodyou.claude

import android.content.Context
import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.room.Room
import androidx.room.useWriterConnection
import com.maksimowiczm.foodyou.app.infrastructure.room.DATABASE_NAME
import com.maksimowiczm.foodyou.app.infrastructure.room.FoodYouDatabase
import com.maksimowiczm.foodyou.common.crypto.MasterCrypto
import com.maksimowiczm.foodyou.common.domain.date.DateProvider
import com.maksimowiczm.foodyou.common.domain.event.EventBus
import com.maksimowiczm.foodyou.common.domain.event.IntegrationEvent
import com.maksimowiczm.foodyou.common.log.Logger
import com.maksimowiczm.foodyou.food.domain.entity.FoodId
import com.maksimowiczm.foodyou.food.domain.entity.Product
import com.maksimowiczm.foodyou.food.domain.repository.ProductRepository
import com.maksimowiczm.foodyou.food.domain.usecase.CreateProductUseCase
import com.maksimowiczm.foodyou.food.domain.usecase.CreateRecipeUseCase
import com.maksimowiczm.foodyou.food.domain.usecase.UpdateProductUseCase
import com.maksimowiczm.foodyou.food.domain.usecase.UpdateRecipeUseCase
import com.maksimowiczm.foodyou.food.infrastructure.repository.RoomFoodHistoryRepository
import com.maksimowiczm.foodyou.food.infrastructure.repository.RoomProductRepository
import com.maksimowiczm.foodyou.food.infrastructure.repository.RoomRecipeRepository
import com.maksimowiczm.foodyou.fooddiary.domain.usecase.CreateFoodDiaryEntryUseCase
import com.maksimowiczm.foodyou.fooddiary.domain.usecase.UpdateFoodDiaryEntryUseCase
import com.maksimowiczm.foodyou.fooddiary.infrastructure.repository.RoomFoodDiaryEntryRepository
import com.maksimowiczm.foodyou.fooddiary.infrastructure.repository.RoomManualDiaryEntryRepository
import com.maksimowiczm.foodyou.fooddiary.infrastructure.repository.RoomMealRepository
import com.maksimowiczm.foodyou.goals.infrastructure.DataStoreGoalsRepository
import io.ktor.client.HttpClient
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.MockRequestHandleScope
import io.ktor.client.engine.mock.respond
import io.ktor.client.engine.mock.toByteArray
import io.ktor.client.request.HttpRequestData
import io.ktor.http.HttpStatusCode
import java.io.File
import java.io.IOException
import kotlin.time.Clock
import kotlin.time.Duration
import kotlin.time.Instant
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.emptyFlow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.runBlocking
import kotlinx.datetime.LocalDate
import kotlinx.datetime.TimeZone
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okio.Path.Companion.toOkioPath

/** Il server visto dal telefono: stesso contratto di server/src/telefono.ts, con guasti a comando. */
internal class ServerFinto {
    class Voce(val comando: String, val id: String, var esito: JsonObject? = null, var stato: String = "in_coda")

    val comandi = mutableListOf<Voce>()
    val copia = mutableMapOf<Pair<String, String>, JsonObject>()
    val richieste = mutableListOf<String>()
    val pesoPezzi = mutableListOf<Int>()
    var contrassegno = "a"
    var guasto: String? = null
    var stato = HttpStatusCode.OK
    private var numero = 0

    /** Nomi: "prima di X" perde la richiesta, "dopo X" perde la risposta. */
    private fun rompi(quando: String) {
        if (guasto == quando) {
            guasto = null
            throw IOException("rete caduta")
        }
    }

    fun accoda(strumento: String, argomenti: String, epoca: String? = null): String {
        val id = "c${++numero}"
        comandi += Voce("""{"id":"$id","strumento":"$strumento","argomenti":$argomenti,"epoca":${epoca?.let { "\"$it\"" }}}""", id)
        return id
    }

    fun esito(id: String) = comandi.first { it.id == id }.let { it.stato to it.esito?.testo("messaggio") }

    fun json(tipo: String, chiave: String): JsonObject? =
        copia[tipo to chiave]?.let { formato.parseToJsonElement(it.testo("json")!!).jsonObject }

    val http =
        HttpClient(
            MockEngine { richiesta ->
                val nome = richiesta.url.encodedPath.removePrefix("/app/")
                rompi("prima di $nome")
                richieste += nome
                val risposta = if (stato == HttpStatusCode.OK) gestisci(nome, richiesta) else "{}"
                rompi("dopo $nome")
                scrivi(risposta)
            }
        )

    private fun MockRequestHandleScope.scrivi(testo: String) = respond(testo, stato)

    private suspend fun gestisci(nome: String, r: HttpRequestData): String {
        fun corpo(testo: ByteArray) = formato.parseToJsonElement(testo.decodeToString()).jsonObject
        return when (nome) {
            "collega", "scollega" -> "{}"
            "comandi" ->
                """{"copia":"$contrassegno","comandi":[${comandi.filter { it.stato == "in_coda" }.take(20).joinToString(",") { it.comando }}]}"""
            "manifesto" ->
                """{"per_pagina":1000,"documenti":[${copia.entries.joinToString(",") { (k, v) -> """["${k.first}","${k.second}","${v.testo("impronta")}"]""" }}]}"""
            "copia" -> {
                val byte = r.body.toByteArray()
                pesoPezzi += byte.size
                val c = corpo(byte)
                c["documenti"]!!.jsonArray.map { it.jsonObject }.forEach { copia[it.testo("tipo")!! to it.testo("chiave")!!] = it }
                c["elimina"]!!.jsonArray.map { it.jsonObject }.forEach { copia.remove(it.testo("tipo")!! to it.testo("chiave")!!) }
                "{}"
            }
            "conferma" -> {
                (corpo(r.body.toByteArray())["esiti"] as JsonArray).map { it.jsonObject }.forEach { e ->
                    comandi.first { it.id == e["id"]!!.jsonPrimitive.content }.let {
                        it.stato = e.testo("stato")!!
                        it.esito = formato.parseToJsonElement(e.testo("esito")!!).jsonObject
                    }
                }
                """{"ok":true,"in_coda":${comandi.count { it.stato == "in_coda" }}}"""
            }
            else -> error(nome)
        }
    }
}

/** I prodotti veri, con un guasto a comando: la lettura che non risponde mai. */
internal class ProdottiBloccabili(private val veri: ProductRepository) : ProductRepository by veri {
    var bloccati = false

    override fun observeProduct(id: FoodId.Product): Flow<Product?> =
        if (bloccati) flow { awaitCancellation() } else veri.observeProduct(id)
}

internal class CifraturaFinta(var rotta: Boolean = false) : MasterCrypto {
    override val isSupported: Flow<Boolean> = flowOf(true)

    override suspend fun encrypt(data: ByteArray) = data.map { (it + 1).toByte() }.toByteArray()

    override suspend fun decrypt(encryptedData: ByteArray) =
        if (rotta) throw java.security.GeneralSecurityException() else encryptedData.map { (it - 1).toByte() }.toByteArray()
}

/**
 * L'app senza schermo: database Room vero su file e gli stessi oggetti dell'app. [chiudi] e un nuovo
 * Banco sugli stessi file equivalgono a chiudere e riaprire l'app.
 */
internal class Banco(val context: Context, val server: ServerFinto, val cifratura: CifraturaFinta = CifraturaFinta()) {
    private val lavoro = Job()
    private val cartella = CartellaClaude.di(context)
    val righeDiLog = mutableListOf<String>()
    val eventi = mutableListOf<IntegrationEvent>()

    private val orologio =
        object : DateProvider {
            override fun nowInstant() = Clock.System.now()

            override fun observeInstant(interval: Duration): Flow<Instant> = emptyFlow()

            override fun observeDate(timeZone: TimeZone): Flow<LocalDate> = emptyFlow()
        }
    private val logger =
        object : Logger {
            override fun d(tag: String, throwable: Throwable?, message: () -> String) = scrivi(message())

            override fun w(tag: String, throwable: Throwable?, message: () -> String) = scrivi(message())

            override fun e(tag: String, throwable: Throwable?, message: () -> String) = scrivi(message())

            override fun i(tag: String, throwable: Throwable?, message: () -> String) = scrivi(message())

            private fun scrivi(testo: String) {
                righeDiLog += testo
            }
        }
    private val bus =
        object : EventBus {
            override val events: Flow<IntegrationEvent> = emptyFlow()

            override fun publish(integrationEvent: IntegrationEvent) {
                eventi += integrationEvent
            }
        }

    init {
        Backup.completaRipristino(context)
    }

    val database = Room.databaseBuilder(context, FoodYouDatabase::class.java, DATABASE_NAME).build()
    private val preferenze =
        PreferenceDataStoreFactory.createWithPath(scope = CoroutineScope(Dispatchers.IO + lavoro)) {
            File(context.filesDir, "preferenze.preferences_pb").toOkioPath()
        }
    val dao = database.claudeDao
    private val prodottiVeri = RoomProductRepository(database.productDao)
    val prodotti = ProdottiBloccabili(prodottiVeri)
    val ricette = RoomRecipeRepository(database.recipeDao, prodottiVeri)
    val pasti = RoomMealRepository(database.mealDao)
    val diario = RoomFoodDiaryEntryRepository(database, database.measurementDao)
    val manuali = RoomManualDiaryEntryRepository(database.manualDiaryEntryDao)
    val obiettivi = DataStoreGoalsRepository(preferenze)
    private val storia = RoomFoodHistoryRepository(database.foodEventDao)
    val registro = Registro(database, cartella)
    val esecutore =
        Esecutore(
            dao = dao,
            registro = registro,
            transazioni = database,
            prodotti = prodotti,
            ricette = ricette,
            pasti = pasti,
            diario = diario,
            manuali = manuali,
            obiettivi = obiettivi,
            creaProdotto = CreateProductUseCase(prodotti, storia, database, logger),
            aggiornaProdotto = UpdateProductUseCase(prodotti, database, logger),
            creaRicetta = CreateRecipeUseCase(ricette, prodotti, storia, database, logger),
            aggiornaRicetta = UpdateRecipeUseCase(ricette, prodotti, database, logger),
            creaVoce = CreateFoodDiaryEntryUseCase(pasti, diario, database, orologio, logger),
            aggiornaVoce = UpdateFoodDiaryEntryUseCase(pasti, diario, orologio, database, logger),
            orologio = orologio,
            eventi = bus,
        )
    val collegamento = Collegamento(cifratura, cartella)
    val backup = Backup(database, preferenze, Backup.cartella(context))
    val sincronizzatore =
        Sincronizzatore(
            collegamento = collegamento,
            cliente = Cliente(server.http),
            esecutore = esecutore,
            registro = registro,
            copia = Copia(dao, obiettivi),
            backup = backup,
            logger = logger,
            cartella = cartella,
        )

    fun chiudi() = runBlocking {
        lavoro.cancelAndJoin()
        database.close()
    }

    suspend fun numero(sql: String): Long =
        database.useWriterConnection { c -> c.usePrepared(sql) { if (it.step()) it.getLong(0) else -1 } }

    suspend fun sql(sql: String) {
        database.useWriterConnection { c -> c.usePrepared(sql) { val _ = it.step() } }
    }

    companion object {
        const val QR = "foodyou-api:1:codice_di_prova_1234567890@http://localhost:8787"

        suspend fun pronto(context: Context, server: ServerFinto): Banco =
            Banco(context, server).apply {
                listOf("Colazione", "Pranzo", "Cena").forEach {
                    pasti.insertMealWithLastRank(it, kotlinx.datetime.LocalTime(8, 0), kotlinx.datetime.LocalTime(20, 0))
                }
                check(sincronizzatore.collega(QR) == null)
            }
    }
}
