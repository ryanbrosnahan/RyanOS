package com.ryanos.android.reminders

import android.content.Context
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import com.ryanos.android.data.PhoneReminder
import com.ryanos.android.data.RyanOsApi
import com.ryanos.android.data.RyanOsRepository
import com.ryanos.android.widget.RyanOsWidgetRenderer
import java.time.Instant
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withContext
import org.json.JSONObject

class ReminderSyncWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
  override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
    val settings = RyanOsRepository.getInstance(applicationContext).settingsFlow.first()
    if (!settings.isConfigured) return@withContext Result.success()
    try {
      Reminders.replace(applicationContext, RyanOsApi.fetchReminders(settings, Instant.now().minusSeconds(Reminders.MISSED_WINDOW_SECONDS)))
      Result.success()
    } catch (error: Exception) {
      when {
        // Signed out: this phone should no longer show anyone's tasks.
        error.message.orEmpty().startsWith("RyanOS API 401") -> { Reminders.replace(applicationContext, emptyList()); Result.success() }
        runAttemptCount < 3 -> Result.retry()
        else -> Result.failure()
      }
    }
  }
}

class ReminderDoneWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
  override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
    val reminder = inputData.getString(KEY_REMINDER)?.let { Reminders.fromJson(JSONObject(it)) } ?: return@withContext Result.success()
    val repository = RyanOsRepository.getInstance(applicationContext)
    try {
      RyanOsApi.toggleItem(repository.settingsFlow.first(), reminder.itemId, completed = true, date = reminder.date, allowEarly = false)
    } catch (error: Exception) {
      // The server said no, for example because it is too soon. Trying again would not help.
      if (error.message.orEmpty().startsWith("RyanOS API 4")) {
        Reminders.showProblem(applicationContext, reminder)
        return@withContext Result.success()
      }
      return@withContext Result.retry()
    }
    runCatching {
      repository.refresh()
      RyanOsWidgetRenderer.updateAll(applicationContext)
    }
    ReminderSync.now(applicationContext)
    Result.success()
  }

  companion object { const val KEY_REMINDER = "reminder" }
}

object ReminderSync {
  private val online = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()

  /** Keeps alarms up to date in the background, with or without a widget on the home screen. */
  fun start(context: Context) {
    WorkManager.getInstance(context).enqueueUniquePeriodicWork(
      "ryanos_reminders_periodic",
      ExistingPeriodicWorkPolicy.KEEP,
      PeriodicWorkRequestBuilder<ReminderSyncWorker>(30, TimeUnit.MINUTES).setConstraints(online).build()
    )
    now(context)
  }

  fun now(context: Context) {
    WorkManager.getInstance(context).enqueueUniqueWork(
      "ryanos_reminders_now",
      ExistingWorkPolicy.REPLACE,
      OneTimeWorkRequestBuilder<ReminderSyncWorker>().setConstraints(online).build()
    )
  }

  fun markDone(context: Context, reminder: PhoneReminder) {
    WorkManager.getInstance(context).enqueueUniqueWork(
      "ryanos_reminder_done:${reminder.key}",
      ExistingWorkPolicy.KEEP,
      OneTimeWorkRequestBuilder<ReminderDoneWorker>()
        .setConstraints(online)
        .setInputData(workDataOf(ReminderDoneWorker.KEY_REMINDER to Reminders.toJson(reminder).toString()))
        .build()
    )
  }
}
