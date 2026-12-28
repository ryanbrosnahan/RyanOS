package com.ryanos.android.reminders

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.ryanos.android.MainActivity
import com.ryanos.android.R
import com.ryanos.android.data.PhoneReminder
import java.time.Instant
import org.json.JSONArray
import org.json.JSONObject

/** Sets the phone's own alarms, so a reminder arrives on time even when the server is out of reach. */
object Reminders {
  private const val CHANNEL = "reminders"
  private const val NOTIFICATION_ID = 1

  /** Makes the alarms match the server's list, and clears notifications for tasks that are done. */
  @Synchronized
  fun replace(context: Context, reminders: List<PhoneReminder>, now: Instant = Instant.now()) {
    val keep = reminders.map { it.key }.toSet()
    saved(context).filter { it.key !in keep }.forEach { old ->
      alarms(context).cancel(alarmIntent(context, old))
      dismiss(context, old.key)
    }
    save(context, reminders)
    reminders.filter { Instant.parse(it.at).isAfter(now) }.forEach { setAlarm(context, it) }
  }

  /** Alarms do not survive a restart or an update. One missed while the phone was off is shown now. */
  fun restore(context: Context, now: Instant = Instant.now()) {
    saved(context).forEach { reminder ->
      val at = Instant.parse(reminder.at)
      if (at.isAfter(now)) setAlarm(context, reminder)
      else if (!wasShown(context, reminder.key) && at.isAfter(now.minusSeconds(MISSED_WINDOW_SECONDS))) context.sendBroadcast(fireIntent(context, reminder))
    }
  }

  fun hasAny(context: Context): Boolean = saved(context).isNotEmpty()

  fun show(context: Context, reminder: PhoneReminder) {
    val manager = NotificationManagerCompat.from(context)
    if (!manager.areNotificationsEnabled()) return
    ensureChannel(context)
    val notification = NotificationCompat.Builder(context, CHANNEL)
      .setSmallIcon(R.drawable.ic_widget_check_circle)
      .setContentTitle(reminder.title)
      .setCategory(NotificationCompat.CATEGORY_REMINDER)
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      // The lock screen says that something is due without naming it.
      .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
      .setPublicVersion(
        NotificationCompat.Builder(context, CHANNEL).setSmallIcon(R.drawable.ic_widget_check_circle).setContentTitle("RyanOS reminder").build()
      )
      .setAutoCancel(true)
      .setContentIntent(openIntent(context, reminder))
      .addAction(0, "Done", doneIntent(context, reminder))
      .build()
    try {
      manager.notify(reminder.key, NOTIFICATION_ID, notification)
      markShown(context, reminder.key)
    } catch (_: SecurityException) {
      // Notifications were turned off between the check and the call.
    }
  }

  fun showProblem(context: Context, reminder: PhoneReminder) {
    val manager = NotificationManagerCompat.from(context)
    if (!manager.areNotificationsEnabled()) return
    ensureChannel(context)
    val notification = NotificationCompat.Builder(context, CHANNEL)
      .setSmallIcon(R.drawable.ic_widget_check_circle)
      .setContentTitle("Not marked done: ${reminder.title}")
      .setContentText("Open the task to check it.")
      .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
      .setAutoCancel(true)
      .setContentIntent(openIntent(context, reminder))
      .build()
    try { manager.notify(reminder.key, NOTIFICATION_ID, notification) } catch (_: SecurityException) { }
  }

  fun dismiss(context: Context, key: String) = NotificationManagerCompat.from(context).cancel(key, NOTIFICATION_ID)

  private fun setAlarm(context: Context, reminder: PhoneReminder) {
    val at = Instant.parse(reminder.at).toEpochMilli()
    val alarms = alarms(context)
    val exact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarms.canScheduleExactAlarms()
    if (exact) alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, alarmIntent(context, reminder))
    else alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, alarmIntent(context, reminder))
  }

  private fun ensureChannel(context: Context) {
    context.getSystemService(NotificationManager::class.java)
      .createNotificationChannel(NotificationChannel(CHANNEL, "Task reminders", NotificationManager.IMPORTANCE_HIGH))
  }

  private fun alarms(context: Context) = context.getSystemService(AlarmManager::class.java)

  private fun fireIntent(context: Context, reminder: PhoneReminder) = Intent(context, ReminderReceiver::class.java)
    .setAction(ReminderReceiver.ACTION_FIRE)
    // The address keeps one task's alarm from replacing another's.
    .setData(Uri.fromParts("ryanos-reminder", reminder.key, null))
    .putExtra(ReminderReceiver.EXTRA_REMINDER, toJson(reminder).toString())

  private fun alarmIntent(context: Context, reminder: PhoneReminder) =
    PendingIntent.getBroadcast(context, 0, fireIntent(context, reminder), FLAGS)

  private fun doneIntent(context: Context, reminder: PhoneReminder) =
    PendingIntent.getBroadcast(context, 0, fireIntent(context, reminder).setAction(ReminderReceiver.ACTION_DONE), FLAGS)

  private fun openIntent(context: Context, reminder: PhoneReminder) = PendingIntent.getActivity(
    context, 0,
    Intent(context, MainActivity::class.java)
      .setData(Uri.fromParts("ryanos-reminder", reminder.key, null))
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
      .putExtra(MainActivity.EXTRA_INITIAL_SCREEN, MainActivity.SCREEN_TASKS)
      .putExtra(MainActivity.EXTRA_ITEM_ID, reminder.itemId),
    FLAGS
  )

  private fun preferences(context: Context) = context.getSharedPreferences("reminders", Context.MODE_PRIVATE)

  private fun saved(context: Context): List<PhoneReminder> = runCatching {
    val array = JSONArray(preferences(context).getString("list", "[]"))
    (0 until array.length()).map { fromJson(array.getJSONObject(it)) }
  }.getOrDefault(emptyList())

  private fun save(context: Context, reminders: List<PhoneReminder>) {
    val keys = reminders.map { it.key }.toSet()
    preferences(context).edit()
      .putString("list", JSONArray(reminders.map(::toJson)).toString())
      .putStringSet("shown", shown(context).filter { it in keys }.toSet())
      .apply()
  }

  private fun shown(context: Context): Set<String> = preferences(context).getStringSet("shown", emptySet()).orEmpty()
  fun wasShown(context: Context, key: String): Boolean = key in shown(context)
  private fun markShown(context: Context, key: String) =
    preferences(context).edit().putStringSet("shown", shown(context) + key).apply()

  fun toJson(reminder: PhoneReminder): JSONObject = JSONObject()
    .put("key", reminder.key).put("itemId", reminder.itemId).put("title", reminder.title).put("date", reminder.date).put("at", reminder.at)

  fun fromJson(value: JSONObject) = PhoneReminder(
    key = value.getString("key"), itemId = value.getString("itemId"), title = value.getString("title"),
    date = value.getString("date"), at = value.getString("at")
  )

  /** How long after its time a reminder is still worth showing. */
  const val MISSED_WINDOW_SECONDS = 12L * 60 * 60
  private const val FLAGS = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
}
