package com.maksimowiczm.foodyou.app.infrastructure

import com.maksimowiczm.foodyou.app.BuildConfig
import com.maksimowiczm.foodyou.common.config.AppConfig
import com.maksimowiczm.foodyou.common.config.NetworkConfig

internal class FoodYouConfig : AppConfig, NetworkConfig {
    override val versionName: String = BuildConfig.VERSION_NAME
    // Versione personale non ufficiale: niente segnalazioni all'autore di Food You.
    override val contactEmailUri: String = "https://github.com/DMGiulioRomano/foodyou-api#readme"
    override val translationUri: String = "https://crowdin.com/project/food-you"
    override val sourceCodeUri: String = "https://github.com/DMGiulioRomano/foodyou-api"
    override val issueTrackerUri: String = "https://github.com/DMGiulioRomano/foodyou-api/issues"
    override val privacyPolicyUri: String = "https://github.com/DMGiulioRomano/foodyou-api#privacy"
    override val openFoodFactsTermsOfUseUri: String = "https://world.openfoodfacts.org/terms-of-use"
    override val openFoodFactsPrivacyPolicyUri: String = "https://world.openfoodfacts.org/privacy"
    override val foodDataCentralPrivacyPolicyUri: String = "https://www.usda.gov/privacy-policy"

    override val userAgent: String = "FoodYouAPI/$versionName (unofficial personal build)"
}
