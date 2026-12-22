package com.maksimowiczm.foodyou.claude

import androidx.room.Dao
import androidx.room.Query
import com.maksimowiczm.foodyou.common.domain.measurement.MeasurementType
import com.maksimowiczm.foodyou.common.infrastructure.room.FoodSourceType
import com.maksimowiczm.foodyou.food.infrastructure.room.ProductEntity
import com.maksimowiczm.foodyou.food.infrastructure.room.RecipeEntity
import com.maksimowiczm.foodyou.food.infrastructure.room.RecipeIngredientEntity
import com.maksimowiczm.foodyou.fooddiary.infrastructure.room.DiaryProductEntity
import com.maksimowiczm.foodyou.fooddiary.infrastructure.room.DiaryRecipeEntity
import com.maksimowiczm.foodyou.fooddiary.infrastructure.room.DiaryRecipeIngredientEntity
import com.maksimowiczm.foodyou.fooddiary.infrastructure.room.ManualDiaryEntryEntity
import com.maksimowiczm.foodyou.fooddiary.infrastructure.room.MealEntity
import com.maksimowiczm.foodyou.fooddiary.infrastructure.room.MeasurementEntity

/** Letture per il collegamento con Claude. Non tocca lo schema: nessuna tabella nuova. */
@Dao
interface ClaudeDao {
    /** I cibi dell'utente e quelli usati, non gli elenchi generali scaricati o importati. */
    @Query(
        """
        SELECT * FROM Product
        WHERE sourceType = :utente
            OR id IN (SELECT ingredientProductId FROM RecipeIngredient)
            OR id IN (SELECT productId FROM MeasurementSuggestion)
        ORDER BY id
        """
    )
    suspend fun prodotti(utente: FoodSourceType = FoodSourceType.User): List<ProductEntity>

    @Query("SELECT * FROM Recipe ORDER BY id") suspend fun ricette(): List<RecipeEntity>

    @Query("SELECT * FROM RecipeIngredient ORDER BY recipeId, id")
    suspend fun ingredienti(): List<RecipeIngredientEntity>

    @Query("SELECT * FROM Meal ORDER BY rank, id") suspend fun pasti(): List<MealEntity>

    /** Una riga per giorno, diversa se cambia qualcosa in quel giorno. */
    @Query(
        """
        SELECT giorno, group_concat(riga, '|') AS contenuto, max(quando) AS ultimo FROM (
            SELECT epochDay AS giorno,
                'v' || id || ',' || mealId || ',' || coalesce(productId, '') || ',' ||
                coalesce(recipeId, '') || ',' || measurement || ',' || quantity || ',' || updatedAt AS riga,
                updatedAt AS quando
            FROM Measurement
            UNION ALL
            SELECT dateEpochDay,
                'm' || id || ',' || mealId || ',' || name || ',' || coalesce(energy, '') || ',' ||
                coalesce(proteins, '') || ',' || coalesce(carbohydrates, '') || ',' ||
                coalesce(fats, '') || ',' || updatedEpochSeconds,
                updatedEpochSeconds
            FROM ManualDiaryEntry
            ORDER BY 1, 2
        ) GROUP BY giorno
        """
    )
    suspend fun giorni(): List<GiornoGrezzo>

    @Query("SELECT * FROM Measurement WHERE epochDay IN (:giorni) ORDER BY epochDay, createdAt, id")
    suspend fun voci(giorni: List<Long>): List<MeasurementEntity>

    @Query("SELECT * FROM Measurement WHERE id = :id") suspend fun voce(id: Long): MeasurementEntity?

    @Query(
        "SELECT * FROM ManualDiaryEntry WHERE dateEpochDay IN (:giorni) ORDER BY dateEpochDay, createdEpochSeconds, id"
    )
    suspend fun vociManuali(giorni: List<Long>): List<ManualDiaryEntryEntity>

    @Query(
        """
        WITH RECURSIVE r(id) AS (
            SELECT id FROM DiaryRecipe WHERE id IN (:radici)
            UNION
            SELECT i.ingredientRecipeId FROM DiaryRecipeIngredient i JOIN r ON i.recipeId = r.id
            WHERE i.ingredientRecipeId IS NOT NULL
        )
        SELECT * FROM DiaryRecipe WHERE id IN (SELECT id FROM r)
        """
    )
    suspend fun ricetteDiario(radici: List<Long>): List<DiaryRecipeEntity>

    @Query("SELECT * FROM DiaryRecipeIngredient WHERE recipeId IN (:ricette) ORDER BY id")
    suspend fun ingredientiDiario(ricette: List<Long>): List<DiaryRecipeIngredientEntity>

    @Query("SELECT * FROM DiaryProduct WHERE id IN (:id)")
    suspend fun prodottiDiario(id: List<Long>): List<DiaryProductEntity>

    /**
     * Confronta solo con i prodotti che si vedono da Claude, come [prodotti]. L'origine esatta non si
     * confronta: il CSV non la contiene, e reimportare un prodotto scaricato creerebbe un doppione.
     */
    @Query(
        """
        SELECT id FROM Product
        WHERE name = :nome AND brand IS :marca AND barcode IS :codice
            AND (sourceType = :utente
                OR id IN (SELECT ingredientProductId FROM RecipeIngredient)
                OR id IN (SELECT productId FROM MeasurementSuggestion))
        ORDER BY id LIMIT 1
        """
    )
    suspend fun prodottoUguale(
        nome: String,
        marca: String?,
        codice: String?,
        utente: FoodSourceType = FoodSourceType.User,
    ): Long?

    /** Nome della ricetta indicata, o di una sua sottoricetta, che non ha più ingredienti. */
    @Query(
        """
        WITH RECURSIVE r(id) AS (
            SELECT :ricetta
            UNION
            SELECT i.ingredientRecipeId FROM RecipeIngredient i JOIN r ON i.recipeId = r.id
            WHERE i.ingredientRecipeId IS NOT NULL
        )
        SELECT name FROM Recipe
        WHERE id IN (SELECT id FROM r) AND id NOT IN (SELECT recipeId FROM RecipeIngredient)
        LIMIT 1
        """
    )
    suspend fun ricettaSenzaIngredienti(ricetta: Long): String?

    @Query(
        """
        SELECT r.name FROM RecipeIngredient i JOIN Recipe r ON r.id = i.recipeId
        WHERE i.ingredientProductId = :prodotto AND i.measurement = :misura LIMIT 1
        """
    )
    suspend fun ricettaCheMisura(prodotto: Long, misura: MeasurementType): String?

    @Query("SELECT id FROM Recipe WHERE name = :nome ORDER BY id LIMIT 1")
    suspend fun ricettaUguale(nome: String): Long?
}

data class GiornoGrezzo(val giorno: Long, val contenuto: String, val ultimo: Long)
