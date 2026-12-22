package com.maksimowiczm.foodyou.claude

import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import org.koin.core.module.Module

@Composable expect fun ClaudeScreen(onBack: () -> Unit, modifier: Modifier = Modifier)

expect fun Module.claudeModule()
