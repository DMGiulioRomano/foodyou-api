package com.maksimowiczm.foodyou.claude

import android.text.format.DateUtils
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.QrCodeScanner
import androidx.compose.material.icons.outlined.Sync
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.ListItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.maksimowiczm.foodyou.app.ui.common.component.ArrowBackIconButton
import com.maksimowiczm.foodyou.app.ui.common.component.FullScreenCameraBarcodeScanner
import org.koin.compose.viewmodel.koinViewModel

private enum class Finestra {
    Fotocamera,
    Testo,
    Scollega,
}

@Composable
actual fun ClaudeScreen(onBack: () -> Unit, modifier: Modifier) {
    val viewModel: ClaudeViewModel = koinViewModel()
    val stato by viewModel.stato.collectAsStateWithLifecycle()
    val occupato by viewModel.occupato.collectAsStateWithLifecycle()
    val avviso by viewModel.avviso.collectAsStateWithLifecycle()
    var finestra by rememberSaveable { mutableStateOf<Finestra?>(null) }
    var daRipristinare by rememberSaveable { mutableStateOf<String?>(null) }
    val barra = remember { SnackbarHostState() }

    LaunchedEffect(avviso) {
        avviso?.let {
            val _ = barra.showSnackbar(it)
            viewModel.avvisoLetto()
        }
    }

    FullScreenCameraBarcodeScanner(
        visible = finestra == Finestra.Fotocamera,
        onBarcodeScan = {
            finestra = null
            viewModel.collega(it)
        },
        onClose = { finestra = null },
    )
    if (finestra == Finestra.Testo) {
        FinestraTesto(
            onChiudi = { finestra = null },
            onTesto = {
                finestra = null
                viewModel.collega(it)
            },
        )
    }
    if (finestra == Finestra.Scollega) {
        Domanda(
            titolo = "Scollegare Claude?",
            testo = "La copia dei dati sul server viene cancellata. I dati sul telefono restano come sono.",
            conferma = "Scollega",
            onChiudi = { finestra = null },
            onConferma = viewModel::scollega,
        )
    }
    daRipristinare?.let { nome ->
        val quando = stato.backup.find { it.nome == nome }?.quando ?: 0
        Domanda(
            titolo = "Ripristinare questo backup?",
            testo =
                "Diario, cibi, ricette e obiettivi tornano com'erano: ${momento(quando)}. " +
                    "Le modifiche fatte dopo si perdono; i dati di adesso vengono prima salvati in un nuovo backup. L'app si chiude: riaprila tu per completare il ripristino.",
            conferma = "Ripristina",
            onChiudi = { daRipristinare = null },
            onConferma = { viewModel.ripristina(nome) },
        )
    }

    Scaffold(
        modifier = modifier,
        topBar = {
            TopAppBar(title = { Text("Claude") }, navigationIcon = { ArrowBackIconButton(onBack) })
        },
        snackbarHost = { SnackbarHost(barra) },
    ) { margini ->
        LazyColumn(modifier = Modifier.fillMaxSize(), contentPadding = margini) {
            item {
                Collegamento(
                    stato = stato,
                    occupato = occupato || stato.inCorso,
                    onFotocamera = { finestra = Finestra.Fotocamera },
                    onTesto = { finestra = Finestra.Testo },
                    onSincronizza = viewModel::sincronizza,
                    onScollega = { finestra = Finestra.Scollega },
                )
            }
            if (stato.comandi.isNotEmpty()) {
                item { Titolo("Ultimi comandi") }
                items(stato.comandi, key = { it.id }) { Comando(it) }
            }
            item {
                Titolo("Backup")
                Text(
                    text =
                        "Prima di applicare i comandi di Claude l'app salva una copia dei dati. Ne tiene cinque, solo su questo telefono.",
                    modifier = Modifier.padding(horizontal = 16.dp),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            if (stato.backup.isEmpty()) {
                item { ListItem(headlineContent = { Text("Ancora nessun backup") }) }
            }
            items(stato.backup, key = { it.nome }) { copia ->
                ListItem(
                    headlineContent = { Text(momento(copia.quando)) },
                    trailingContent = {
                        TextButton(onClick = { daRipristinare = copia.nome }, enabled = !occupato) { Text("Ripristina") }
                    },
                )
            }
        }
    }
}

@Composable
private fun Collegamento(
    stato: StatoClaude,
    occupato: Boolean,
    onFotocamera: () -> Unit,
    onTesto: () -> Unit,
    onSincronizza: () -> Unit,
    onScollega: () -> Unit,
) {
    Column(
        modifier = Modifier.fillMaxWidth().padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        val collegato = stato.collegamento == StatoCollegamento.Collegato
        Text(
            text =
                when (stato.collegamento) {
                    StatoCollegamento.NonCollegato -> "Non collegato"
                    StatoCollegamento.Collegato -> "Collegato"
                    StatoCollegamento.DaRicollegare -> "Da ricollegare"
                },
            style = MaterialTheme.typography.headlineSmall,
        )
        Text(
            text =
                when (stato.collegamento) {
                    StatoCollegamento.NonCollegato ->
                        "Apri la pagina del tuo server su un altro schermo, scegli \"Collega il telefono\" e inquadra il codice QR."
                    StatoCollegamento.Collegato -> "Server: ${stato.server?.substringAfter("://")}"
                    StatoCollegamento.DaRicollegare ->
                        "Il collegamento con ${stato.server?.substringAfter("://")} non è più valido. I tuoi dati sono al sicuro: inquadra un nuovo codice QR."
                },
            style = MaterialTheme.typography.bodyMedium,
        )
        if (collegato) {
            Text(
                text = "Ultima sincronizzazione: ${stato.ultimaRiuscita?.let { momento(it * 1000) } ?: "mai"}",
                style = MaterialTheme.typography.bodyMedium,
            )
            stato.problema?.let {
                Text(text = it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error)
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            if (collegato) {
                Button(onClick = onSincronizza, enabled = !occupato) {
                    Icon(Icons.Outlined.Sync, null, Modifier.padding(end = 8.dp).size(18.dp))
                    Text("Sincronizza ora")
                }
                OutlinedButton(onClick = onScollega, enabled = !occupato) { Text("Scollega") }
            } else {
                Button(onClick = onFotocamera, enabled = !occupato) {
                    Icon(Icons.Outlined.QrCodeScanner, null, Modifier.padding(end = 8.dp).size(18.dp))
                    Text("Inquadra il codice")
                }
                OutlinedButton(onClick = onTesto, enabled = !occupato) { Text("Incolla") }
            }
            if (occupato) CircularProgressIndicator(Modifier.size(24.dp))
        }
    }
}

@Composable
private fun Titolo(testo: String) {
    Text(
        text = testo,
        modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 16.dp, bottom = 4.dp),
        style = MaterialTheme.typography.titleMedium,
        color = MaterialTheme.colorScheme.primary,
    )
}

@Composable
private fun Comando(riga: RigaRegistro) {
    val applicato = riga.stato == Registro.APPLICATO
    val messaggio = remember(riga.esito) { runCatching { formato.parseToJsonElement(riga.esito) as? kotlinx.serialization.json.JsonObject }.getOrNull()?.testo("messaggio") }
    ListItem(
        leadingContent = {
            Icon(
                imageVector = if (applicato) Icons.Outlined.CheckCircle else Icons.Outlined.ErrorOutline,
                contentDescription = if (applicato) "Applicato" else "Rifiutato",
                tint = if (applicato) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.error,
            )
        },
        headlineContent = { Text(messaggio ?: riga.strumento) },
        supportingContent = { Text("${riga.strumento} · ${momento(riga.quando * 1000)}") },
    )
}

@Composable
private fun Domanda(titolo: String, testo: String, conferma: String, onChiudi: () -> Unit, onConferma: () -> Unit) {
    AlertDialog(
        onDismissRequest = onChiudi,
        title = { Text(titolo) },
        text = { Text(testo) },
        confirmButton = {
            TextButton(
                onClick = {
                    onChiudi()
                    onConferma()
                }
            ) {
                Text(conferma)
            }
        },
        dismissButton = { TextButton(onClick = onChiudi) { Text("Annulla") } },
    )
}

@Composable
private fun FinestraTesto(onChiudi: () -> Unit, onTesto: (String) -> Unit) {
    var testo by rememberSaveable { mutableStateOf("") }
    AlertDialog(
        onDismissRequest = onChiudi,
        title = { Text("Incolla il codice") },
        text = {
            OutlinedTextField(
                value = testo,
                onValueChange = { testo = it },
                singleLine = true,
                label = { Text("Testo sotto il codice QR") },
                modifier = Modifier.fillMaxWidth(),
            )
        },
        confirmButton = { TextButton(onClick = { onTesto(testo) }, enabled = testo.isNotBlank()) { Text("Collega") } },
        dismissButton = { TextButton(onClick = onChiudi) { Text("Annulla") } },
    )
}

@Composable
private fun momento(millisecondi: Long): String =
    DateUtils.formatDateTime(
        LocalContext.current,
        millisecondi,
        DateUtils.FORMAT_SHOW_DATE or DateUtils.FORMAT_SHOW_TIME or DateUtils.FORMAT_ABBREV_MONTH,
    )
