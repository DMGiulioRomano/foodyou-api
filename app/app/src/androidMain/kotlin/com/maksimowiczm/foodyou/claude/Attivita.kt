package com.maksimowiczm.foodyou.claude

import android.app.Activity
import android.app.ActivityManager
import android.app.Application
import android.content.Context
import android.os.Bundle
import androidx.room.RoomDatabase
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.maksimowiczm.foodyou.goals.domain.repository.GoalsRepository
import java.util.concurrent.TimeUnit
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.FlowPreview
import kotlinx.coroutines.flow.debounce
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.merge
import kotlinx.coroutines.flow.onEach
import kotlinx.coroutines.launch
import org.koin.core.component.KoinComponent
import org.koin.core.component.get

/** Quando sincronizzare: all'apertura, dopo una modifica fatta a mano e ogni tanto da sola. */
internal class Attivita(
    private val context: Context,
    private val sincronizzatore: Sincronizzatore,
    private val collegamento: Collegamento,
    private val database: RoomDatabase,
    private val obiettivi: GoalsRepository,
    private val scope: CoroutineScope,
) {
    private val lavori by lazy { WorkManager.getInstance(context) }
    private val conRete = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()
    private val collegato
        get() = collegamento.stato() == StatoCollegamento.Collegato

    @OptIn(FlowPreview::class)
    fun avvia(app: Application) {
        app.registerActivityLifecycleCallbacks(AllApertura { scope.launch { sincronizza() } })
        scope.launch {
            if (collegato) pianifica()
            val cibi = database.invalidationTracker.createFlow(*TABELLE, emitInitialState = false).map {}
            val altri = obiettivi.observeWeeklyGoals().distinctUntilChanged().drop(1).map {}
            merge(cibi, altri)
                .filter { collegato }
                // Se l'app viene chiusa prima che la sincronizzazione finisca, ci pensa WorkManager.
                .onEach { piuTardi() }
                .debounce(3.seconds)
                .collect { sincronizza() }
        }
    }

    suspend fun sincronizza() {
        when (sincronizzatore.sincronizza()) {
            Risultato.Fatto -> lavori.cancelUniqueWork(DOPO_MODIFICA)
            Risultato.DaRiprovare -> piuTardi()
            Risultato.NonCollegato -> ferma()
        }
    }

    fun pianifica() {
        lavori.enqueueUniquePeriodicWork(
            PERIODICA,
            ExistingPeriodicWorkPolicy.KEEP,
            PeriodicWorkRequestBuilder<LavoroSincronizza>(15, TimeUnit.MINUTES).setConstraints(conRete).build(),
        )
    }

    fun ferma() {
        lavori.cancelUniqueWork(PERIODICA)
        lavori.cancelUniqueWork(DOPO_MODIFICA)
    }

    private fun piuTardi() {
        lavori.enqueueUniqueWork(
            DOPO_MODIFICA,
            ExistingWorkPolicy.KEEP,
            OneTimeWorkRequestBuilder<LavoroSincronizza>()
                .setConstraints(conRete)
                .setInitialDelay(1, TimeUnit.MINUTES)
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 1, TimeUnit.MINUTES)
                .build(),
        )
    }

    private class AllApertura(private val azione: () -> Unit) : Application.ActivityLifecycleCallbacks {
        private var visibili = 0

        override fun onActivityStarted(activity: Activity) {
            if (visibili++ == 0) azione()
        }

        override fun onActivityStopped(activity: Activity) {
            visibili--
        }

        override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) = Unit

        override fun onActivityResumed(activity: Activity) = Unit

        override fun onActivityPaused(activity: Activity) = Unit

        override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) = Unit

        override fun onActivityDestroyed(activity: Activity) = Unit
    }

    companion object {
        private const val PERIODICA = "claude-periodica"
        private const val DOPO_MODIFICA = "claude-dopo-modifica"
        private val TABELLE =
            arrayOf("Product", "Recipe", "RecipeIngredient", "Meal", "Measurement", "ManualDiaryEntry", "MeasurementSuggestion")

        /**
         * Chiude l'app: il database si può cambiare solo alla prossima apertura. Non la riapre da
         * sola perché ogni tanto Android affidava la nuova schermata al processo che stava per
         * finire, e l'app restava chiusa senza dirlo.
         */
        fun chiudi(context: Context): Nothing {
            context.getSystemService(ActivityManager::class.java).appTasks.forEach { it.finishAndRemoveTask() }
            Runtime.getRuntime().exit(0)
            error("Il processo è terminato")
        }
    }
}

internal class LavoroSincronizza(context: Context, parametri: WorkerParameters) :
    CoroutineWorker(context, parametri), KoinComponent {
    override suspend fun doWork(): Result =
        when (get<Sincronizzatore>().sincronizza()) {
            Risultato.DaRiprovare -> if (runAttemptCount < 5) Result.retry() else Result.failure()
            else -> Result.success()
        }
}
