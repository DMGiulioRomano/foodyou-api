package com.maksimowiczm.foodyou.claude

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlin.coroutines.cancellation.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

internal class ClaudeViewModel(
    private val context: Context,
    private val sincronizzatore: Sincronizzatore,
    private val attivita: Attivita,
    private val backup: Backup,
) : ViewModel() {
    val stato = sincronizzatore.stato

    private val _avviso = MutableStateFlow<String?>(null)
    val avviso = _avviso.asStateFlow()

    private val _occupato = MutableStateFlow(false)
    val occupato = _occupato.asStateFlow()

    init {
        esegui { sincronizzatore.aggiornaStato() }
    }

    fun avvisoLetto() {
        _avviso.value = null
    }

    fun collega(testo: String) = esegui {
        val problema = sincronizzatore.collega(testo)
        if (problema != null) {
            _avviso.value = problema
        } else {
            _avviso.value = "Telefono collegato."
            attivita.pianifica()
            attivita.sincronizza()
        }
    }

    fun sincronizza() = esegui { attivita.sincronizza() }

    fun scollega() = esegui {
        attivita.ferma()
        _avviso.value =
            if (sincronizzatore.scollega()) "Telefono scollegato e dati cancellati dal server."
            else "Telefono scollegato qui, ma il server non è raggiungibile: scollegalo anche dalla sua pagina."
    }

    fun ripristina(nome: String) = esegui {
        sincronizzatore.sostituisciDatabase { backup.preparaRipristino(nome) }
        RiavvioActivity.riavvia(context)
    }

    private fun esegui(azione: suspend () -> Unit) {
        viewModelScope.launch(Dispatchers.IO) {
            _occupato.value = true
            try {
                azione()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _avviso.value = "Non riuscito: ${e::class.simpleName}. I dati non sono cambiati."
            } finally {
                _occupato.value = false
            }
        }
    }
}
