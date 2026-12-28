package com.ryanos.android.reminders

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.ryanos.android.data.PhoneReminder
import com.ryanos.android.data.RyanOsApi
import com.ryanos.android.data.RyanOsRepository
import java.time.Instant
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONObject

class ReminderReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val reminder = intent.getStringExtra(EXTRA_REMINDER)?.let { runCatching { Reminders.fromJson(JSONObject(it)) }.getOrNull() } ?: return
    val app = context.applicationContext
    when (intent.action) {
      ACTION_DONE -> {
        Reminders.dismiss(app, reminder.key)
        ReminderSync.markDone(app, reminder)
      }
      ACTION_FIRE -> {
        val pending = goAsync()
        scope.launch {
          try {
            if (stillOpen(app, reminder)) Reminders.show(app, reminder)
          } finally { pending.finish() }
        }
      }
    }
  }

  /** The task may have been done on the website since the last sync. With no answer in time, remind anyway. */
  private suspend fun stillOpen(context: Context, reminder: PhoneReminder): Boolean {
    val answer = scope.async {
      runCatching {
        val settings = RyanOsRepository.getInstance(context).settingsFlow.first()
        RyanOsApi.fetchReminders(settings, Instant.parse(reminder.at).minusSeconds(60)).any { it.key == reminder.key }
      }.getOrDefault(true)
    }
    return withTimeoutOrNull(CHECK_TIMEOUT_MS) { answer.await() } ?: true
  }

  companion object {
    const val ACTION_FIRE = "com.ryanos.android.reminders.FIRE"
    const val ACTION_DONE = "com.ryanos.android.reminders.DONE"
    const val EXTRA_REMINDER = "reminder"
    private const val CHECK_TIMEOUT_MS = 6_000L
    private val scope = CoroutineScope(Dispatchers.IO)
  }
}

class ReminderRestoreReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != Intent.ACTION_BOOT_COMPLETED && intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
    Reminders.restore(context.applicationContext)
    ReminderSync.start(context.applicationContext)
  }
}
