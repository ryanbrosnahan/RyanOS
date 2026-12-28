package com.ryanos.android.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import androidx.work.*
import com.ryanos.android.MainActivity
import com.ryanos.android.R
import com.ryanos.android.data.RyanOsRepository
import kotlinx.coroutines.flow.first
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

open class TodayOverviewWidget : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    WorkManager.getInstance(context).enqueueUniqueWork("overview-widgets", ExistingWorkPolicy.REPLACE, OneTimeWorkRequestBuilder<OverviewWidgetWorker>().build())
  }
}
class AgendaOverviewWidget : TodayOverviewWidget()

class OverviewWidgetWorker(context: Context, parameters: WorkerParameters) : CoroutineWorker(context, parameters) {
  override suspend fun doWork(): Result {
    val context = applicationContext
    val repository = RyanOsRepository.getInstance(context)
    val manager = AppWidgetManager.getInstance(context)
    val todayIds = manager.getAppWidgetIds(ComponentName(context, TodayOverviewWidget::class.java))
    val agendaIds = manager.getAppWidgetIds(ComponentName(context, AgendaOverviewWidget::class.java))
    if (todayIds.isEmpty() && agendaIds.isEmpty()) return Result.success()
    val settings = repository.settingsFlow.first()
    val plan = repository.dailyPlanSnapshotFlow.first()
    val calendar = repository.refreshCalendar()
    val time = DateTimeFormatter.ofPattern("h:mm a").withZone(ZoneId.of(settings.timezone))
    fun render(ids: IntArray, title: String, content: List<Triple<String, String, String>>, route: String, status: String) {
      ids.forEach { id ->
        val views = RemoteViews(context.packageName, R.layout.overview_widget)
        views.setTextViewText(R.id.overview_title, title)
        val rowIds = listOf(R.id.overview_row_0, R.id.overview_row_1, R.id.overview_row_2, R.id.overview_row_3, R.id.overview_row_4)
        val height = manager.getAppWidgetOptions(id).getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 220)
        val count = ((height - 56) / 40).coerceIn(1, 5)
        rowIds.forEachIndexed { index, rowId ->
          val entry = content.getOrNull(index)
          views.setViewVisibility(rowId, if (entry != null && index < count) android.view.View.VISIBLE else android.view.View.GONE)
          if (entry != null) {
            views.setTextViewText(rowId, entry.first)
            val intent = Intent(context, MainActivity::class.java)
              .setData(android.net.Uri.parse("ryanos://overview/$id/${entry.third}"))
              .putExtra(MainActivity.EXTRA_INITIAL_SCREEN, entry.second).putExtra(MainActivity.EXTRA_ITEM_ID, entry.third)
            views.setOnClickPendingIntent(rowId, PendingIntent.getActivity(context, id * 10 + index, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
          }
        }
        views.setTextViewText(R.id.overview_status, status)
        views.setOnClickPendingIntent(R.id.overview_root, PendingIntent.getActivity(context, id,
          Intent(context, MainActivity::class.java).putExtra(MainActivity.EXTRA_INITIAL_SCREEN, route),
          PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
        manager.updateAppWidget(id, views)
      }
    }
    val next = (calendar.events + calendar.blocks).filter { runCatching { Instant.parse(it.endAt) > Instant.now() }.getOrDefault(false) }.sortedBy { it.startAt }
    render(todayIds, "Today", next.take(1).map { Triple("${time.format(Instant.parse(it.startAt))} ${it.title}", "calendar", it.id) } +
      (plan.starredItems + plan.dueItems).distinctBy { it.id }.take(4).map { Triple(it.title, "tasks", it.id) }, MainActivity.SCREEN_TODAY, plan.error ?: "Tap an item to open")
    render(agendaIds, "Agenda", next.take(5).map { Triple("${time.format(Instant.parse(it.startAt))} ${it.title}${if (it.source == "plan") " · ${it.status}" else ""}", "calendar", it.id) }, MainActivity.SCREEN_CALENDAR, calendar.error ?: if (next.isEmpty()) "No upcoming events today" else "Tap an event to open")
    return Result.success()
  }
}
