package com.maksimowiczm.foodyou.claude

import com.maksimowiczm.foodyou.app.infrastructure.room.FoodYouDatabase
import com.maksimowiczm.foodyou.common.config.NetworkConfig
import com.maksimowiczm.foodyou.common.infrastructure.koin.applicationCoroutineScope
import io.ktor.client.HttpClient
import io.ktor.client.engine.okhttp.OkHttp
import io.ktor.client.plugins.HttpTimeout
import io.ktor.client.plugins.UserAgent
import org.koin.android.ext.koin.androidContext
import org.koin.core.module.Module
import org.koin.core.module.dsl.singleOf
import org.koin.core.module.dsl.viewModelOf

actual fun Module.claudeModule() {
    single { get<FoodYouDatabase>().claudeDao }
    single { Registro(get<FoodYouDatabase>(), CartellaClaude.di(androidContext())) }
    single { Collegamento(get(), CartellaClaude.di(androidContext())) }
    single { Backup(get<FoodYouDatabase>(), get(), Backup.cartella(androidContext())) }
    singleOf(::Copia)
    singleOf(::Esecutore)
    single {
        val agente = get<NetworkConfig>().userAgent
        Cliente(
            HttpClient(OkHttp) {
                // Un rinvio porterebbe la chiave a un altro indirizzo.
                followRedirects = false
                install(UserAgent) { this.agent = agente }
                install(HttpTimeout) {
                    connectTimeoutMillis = 15_000
                    requestTimeoutMillis = 60_000
                    socketTimeoutMillis = 60_000
                }
            }
        )
    }
    single {
        Sincronizzatore(get(), get(), get(), get(), get(), get(), get(), CartellaClaude.di(androidContext()))
    }
    single {
        Attivita(androidContext(), get(), get(), get<FoodYouDatabase>(), get(), applicationCoroutineScope())
    }
    viewModelOf(::ClaudeViewModel)
}
