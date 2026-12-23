package com.maksimowiczm.foodyou.claude

import android.app.Activity
import android.app.Application
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.os.Process
import android.os.SystemClock
import java.io.File

/**
 * Chiude l'app e la riapre, da un processo separato (vedi il manifest). Se l'app si riaprisse da
 * sola, Android potrebbe affidare la nuova schermata al processo che sta per chiudersi: ogni tanto
 * l'app restava chiusa.
 */
internal class RiavvioActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val vecchio = intent.getIntExtra(PROCESSO, 0)
        if (vecchio > 0) {
            Process.killProcess(vecchio)
            val scadenza = SystemClock.elapsedRealtime() + ATTESA
            while (File("/proc/$vecchio").exists() && SystemClock.elapsedRealtime() < scadenza) Thread.sleep(20)
            // Anche Android deve accorgersi che il processo non c'è più.
            Thread.sleep(300)
        }
        val avvio = checkNotNull(packageManager.getLaunchIntentForPackage(packageName))
        startActivity(Intent.makeRestartActivityTask(avvio.component))
        finish()
        Runtime.getRuntime().exit(0)
    }

    companion object {
        private const val PROCESSO = "processo"
        private const val ATTESA = 5_000L

        /** In questo processo l'app non va avviata: il database è ancora in mano a quello principale. */
        fun inCorso(): Boolean = Application.getProcessName().endsWith(":riavvio")

        /** Chiude tutto e riapre l'app da capo: il database si può cambiare solo così. */
        fun riavvia(context: Context): Nothing {
            context.startActivity(
                Intent(context, RiavvioActivity::class.java)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)
                    .putExtra(PROCESSO, Process.myPid())
            )
            // Di solito viene chiuso molto prima. Se no si chiude da solo: il ripristino è già
            // pronto e si completa alla prossima apertura.
            Thread.sleep(2 * ATTESA)
            Runtime.getRuntime().exit(0)
            error("Il processo è terminato")
        }
    }
}
