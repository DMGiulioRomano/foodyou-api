package com.maksimowiczm.foodyou.goals.domain.repository

import com.maksimowiczm.foodyou.goals.domain.entity.DailyGoal
import com.maksimowiczm.foodyou.goals.domain.entity.WeeklyGoals
import kotlinx.coroutines.flow.Flow
import kotlinx.datetime.LocalDate

interface GoalsRepository {
    suspend fun updateWeeklyGoals(weeklyGoals: WeeklyGoals)

    /**
     * Applies [transform] only if the last update made this way had a different [operationId]. The
     * goals and the id are stored in the same write, so repeating a call has no effect.
     */
    suspend fun updateWeeklyGoalsOnce(operationId: String, transform: (WeeklyGoals) -> WeeklyGoals)

    fun observeWeeklyGoals(): Flow<WeeklyGoals>

    fun observeDailyGoals(date: LocalDate): Flow<DailyGoal>
}
