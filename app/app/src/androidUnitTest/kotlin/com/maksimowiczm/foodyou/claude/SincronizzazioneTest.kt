package com.maksimowiczm.foodyou.claude

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.google.zxing.BarcodeFormat
import com.google.zxing.BinaryBitmap
import com.google.zxing.MultiFormatReader
import com.google.zxing.RGBLuminanceSource
import com.google.zxing.common.HybridBinarizer
import com.google.zxing.qrcode.QRCodeWriter
import com.maksimowiczm.foodyou.app.infrastructure.room.DATABASE_NAME
import io.ktor.http.HttpStatusCode
import kotlin.test.AfterTest
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

@RunWith(AndroidJUnit4::class)
@Config(sdk = [34], application = android.app.Application::class)
class SincronizzazioneTest {
    private val context: Context = ApplicationProvider.getApplicationContext()
    private val server = ServerFinto()
    private val cifratura = CifraturaFinta()
    private lateinit var banco: Banco

    @BeforeTest fun prima() = runBlocking { banco = Banco.pronto(context, server) }

    @AfterTest fun dopo() = banco.chiudi()

    private fun riapri() {
        banco.chiudi()
        banco = Banco(context, server, cifratura)
    }

    private val mela = """{"voci":[{"data":"2026-02-01","pasto":1,"manuale":{"nome":"Mela","nutrienti":{"energia_kcal":52}}}]}"""

    private suspend fun mele() = banco.numero("SELECT count(*) FROM ManualDiaryEntry")

    @Test
    fun app_chiusa_tra_scrittura_e_conferma_niente_doppioni_ne_perdite() = runBlocking {
        // Ogni punto in cui la rete o l'app possono fermarsi, prima e dopo ciascuna richiesta.
        val punti = listOf("comandi", "copia", "conferma").flatMap { listOf("prima di $it", "dopo $it") }
        punti.forEachIndexed { i, punto ->
            val id = server.accoda("aggiungi_al_diario", mela)
            server.guasto = punto
            assertEquals(Risultato.DaRiprovare, banco.sincronizzatore.sincronizza(), punto)
            riapri()
            if ("conferma" in punto || "copia" in punto) assertEquals(i + 1L, mele(), "scritta prima di: $punto")
            assertEquals(Risultato.Fatto, banco.sincronizzatore.sincronizza(), punto)
            assertEquals(i + 1L, mele(), punto)
            assertEquals("applicato", server.esito(id).first, punto)
            assertEquals(i + 1, server.json("giorno", "2026-02-01")!!["voci"]!!.let { it as kotlinx.serialization.json.JsonArray }.size)
        }
    }

    @Test
    fun se_il_registro_non_si_scrive_nemmeno_la_modifica_resta() = runBlocking {
        assertEquals(Risultato.Fatto, banco.sincronizzatore.sincronizza())
        // Simula un guasto esattamente tra la modifica e la riga del registro.
        banco.sql("CREATE TRIGGER guasto BEFORE INSERT ON ClaudeComando BEGIN SELECT RAISE(ABORT, 'guasto'); END")
        val id = server.accoda("aggiungi_al_diario", mela)
        assertEquals(Risultato.DaRiprovare, banco.sincronizzatore.sincronizza())
        assertEquals(0, mele())
        assertEquals("in_coda", server.esito(id).first)
        banco.sql("DROP TRIGGER guasto")
        riapri()
        assertEquals(Risultato.Fatto, banco.sincronizzatore.sincronizza())
        assertEquals(1, mele())
        assertEquals("applicato", server.esito(id).first)
    }

    @Test
    fun invia_solo_cio_che_e_cambiato() = runBlocking {
        server.accoda("aggiungi_al_diario", mela)
        server.accoda("crea_prodotto", """{"nome":"Riso","liquido":false,"nutrienti":{}}""")
        assertEquals(Risultato.Fatto, banco.sincronizzatore.sincronizza())
        server.richieste.clear()
        assertEquals(Risultato.Fatto, banco.sincronizzatore.sincronizza())
        assertEquals(listOf("comandi", "conferma"), server.richieste)
        // Una cancellazione fatta a mano sparisce anche dal server.
        banco.prodotti.deleteProduct(banco.prodotti.observeProducts(1, 0).first().single())
        assertEquals(Risultato.Fatto, banco.sincronizzatore.sincronizza())
        assertNull(server.json("prodotto", "1"))
        // Un server collegato di nuovo riparte dal suo elenco, non da quello che ricordava il telefono.
        server.copia.clear()
        server.copia["giorno" to "1999-01-01"] = formato.decodeFromString("""{"impronta":"vecchia","json":"{}"}""")
        server.contrassegno = "b"
        assertEquals(Risultato.Fatto, banco.sincronizzatore.sincronizza())
        assertNotNull(server.json("giorno", "2026-02-01"))
        assertNull(server.json("giorno", "1999-01-01"))
    }

    @Test
    fun chiave_revocata_o_illeggibile_chiede_di_ricollegarsi() = runBlocking {
        server.stato = HttpStatusCode.Unauthorized
        assertEquals(Risultato.NonCollegato, banco.sincronizzatore.sincronizza())
        assertEquals(StatoCollegamento.DaRicollegare, banco.sincronizzatore.stato.value.collegamento)
        server.stato = HttpStatusCode.OK
        assertNull(banco.sincronizzatore.collega(Banco.QR))
        assertEquals(StatoCollegamento.Collegato, banco.collegamento.stato())
        cifratura.rotta = true
        riapri()
        assertEquals(Risultato.NonCollegato, banco.sincronizzatore.sincronizza())
        assertEquals(StatoCollegamento.DaRicollegare, banco.sincronizzatore.stato.value.collegamento)
        cifratura.rotta = false
    }

    @Test
    fun senza_rete_non_cambia_nulla_e_lo_dice() = runBlocking {
        server.guasto = "prima di comandi"
        assertEquals(Risultato.DaRiprovare, banco.sincronizzatore.sincronizza())
        assertContains(assertNotNull(banco.sincronizzatore.stato.value.problema), "non raggiungibile")
        assertEquals(StatoCollegamento.Collegato, banco.collegamento.stato())
        assertEquals(Risultato.Fatto, banco.sincronizzatore.sincronizza())
        assertNull(banco.sincronizzatore.stato.value.problema)
    }

    @Test
    fun la_chiave_sul_telefono_e_cifrata_e_si_riusa_se_la_risposta_si_perde() = runBlocking {
        assertTrue(banco.sincronizzatore.scollega())
        assertEquals(StatoCollegamento.NonCollegato, banco.collegamento.stato())
        server.guasto = "dopo collega"
        assertNotNull(banco.sincronizzatore.collega(Banco.QR))
        val prima = banco.collegamento.prepara(CodiceQr.leggi(Banco.QR)!!).chiave
        assertNull(banco.sincronizzatore.collega(Banco.QR))
        val chiave = banco.collegamento.accesso()!!.chiave
        assertEquals(prima, chiave)
        assertEquals(43, chiave.length)
        CartellaClaude.di(context).walk().filter { it.isFile }.forEach { assertFalse(chiave in it.readText(), it.name) }
        assertTrue(CartellaClaude.di(context).startsWith(context.noBackupFilesDir))
    }

    @Test
    fun il_codice_qr_si_legge_con_la_libreria_dello_scanner() {
        val testo = "foodyou-api:1:0123456789abcdefghijklmnopqrstuvwxyzABCDEFG@https://foodyou-api.example.com"
        val lato = 400
        val punti = QRCodeWriter().encode(testo, BarcodeFormat.QR_CODE, lato, lato)
        val pixel = IntArray(lato * lato) { if (punti[it % lato, it / lato]) 0xFF000000.toInt() else 0xFFFFFFFF.toInt() }
        val letto = MultiFormatReader().decode(BinaryBitmap(HybridBinarizer(RGBLuminanceSource(lato, lato, pixel))))
        assertEquals("https://foodyou-api.example.com", CodiceQr.leggi(letto.text)?.server)
        listOf(
                "https://esempio.it",
                "foodyou-api:1:corto@https://esempio.it",
                "foodyou-api:1:0123456789abcdefghij@http://esempio.it",
                "foodyou-api:1:0123456789abcdefghij@http://localhost.esempio.it",
                "foodyou-api:1:0123456789abcdefghij@https://example.com@example.org",
                "foodyou-api:1:0123456789abcdefghij@https://buono.it/percorso?x=1",
            )
            .forEach { assertNull(CodiceQr.leggi(it), it) }
    }

    @Test
    fun backup_prima_di_ogni_lotto_ultimi_cinque_e_ripristino() = runBlocking {
        repeat(7) {
            server.accoda("aggiungi_al_diario", mela)
            assertEquals(Risultato.Fatto, banco.sincronizzatore.sincronizza())
        }
        server.accoda("imposta_obiettivi", """{"energia_kcal":3000}""")
        assertEquals(Risultato.Fatto, banco.sincronizzatore.sincronizza())
        val elenco = banco.backup.elenco()
        assertEquals(5, elenco.size)
        assertEquals(7, mele())
        val epoca = java.io.File(CartellaClaude.di(context), "epoca").readText()
        // Comando applicato ma non ancora confermato quando si ripristina.
        val sospeso = server.accoda("aggiungi_al_diario", mela)
        server.guasto = "prima di conferma"
        assertEquals(Risultato.DaRiprovare, banco.sincronizzatore.sincronizza())
        val scelto = banco.backup.elenco()[2] // prima della settima mela
        banco.sincronizzatore.sostituisciDatabase { banco.backup.preparaRipristino(scelto.nome) }
        assertEquals(8, mele(), "fino alla riapertura il database non cambia")
        riapri()
        assertEquals(6, mele())
        assertEquals(2000.0, banco.obiettivi.observeWeeklyGoals().first().monday.macronutrientGoal.energyKcal)
        // Il comando già eseguito non si ripete sui dati ripristinati.
        assertEquals(Risultato.Fatto, banco.sincronizzatore.sincronizza())
        assertEquals("applicato", server.esito(sospeso).first)
        assertEquals(6, mele())
        assertEquals(6, (server.json("giorno", "2026-02-01")!!["voci"] as kotlinx.serialization.json.JsonArray).size)
        // I riferimenti presi dai dati di prima non valgono più, le cose nuove sì.
        assertNotEquals(epoca, java.io.File(CartellaClaude.di(context), "epoca").readText())
        val vecchio = server.accoda("elimina_voce", """{"voce":"manuale:1","nome":"Mela"}""", epoca)
        val nuovo = server.accoda("crea_prodotto", """{"nome":"Riso","liquido":false,"nutrienti":{}}""", epoca)
        assertEquals(Risultato.Fatto, banco.sincronizzatore.sincronizza())
        assertEquals("dati_sostituiti", server.comandi.first { it.id == vecchio }.esito!!.testo("codice"))
        assertEquals("applicato", server.esito(nuovo).first)
        assertEquals(5, banco.backup.elenco().size)
        assertEquals(1, banco.numero("SELECT count(*) FROM room_master_table WHERE identity_hash = 'ca27fee35bbdfeaaa21e6d7770b95444'"))
        assertEquals(32, banco.numero("PRAGMA user_version"))
        assertTrue(context.getDatabasePath(DATABASE_NAME).exists())
    }
}
