package com.ryanos.android.ui

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import androidx.compose.foundation.layout.Column
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.platform.LocalContext
import com.ryanos.android.data.WidgetSnapshot
import com.ryanos.android.widget.RyanOsWidgetReceiver
import com.ryanos.android.widget.RyanOsWidgetRenderer

@Composable
fun WidgetViewsSection(snapshot: WidgetSnapshot) {
  val context = LocalContext.current
  val preferences = remember { context.getSharedPreferences("widget_views", Context.MODE_PRIVATE) }
  val ids = AppWidgetManager.getInstance(context).getAppWidgetIds(ComponentName(context, RyanOsWidgetReceiver::class.java))
  val choices = listOf("all" to "All tasks", "starred" to "Starred", "routine" to "Routines") +
    snapshot.items.mapNotNull { it.scope?.area }.distinctBy { it.id }.map { "area:${it.id}" to "Area: ${it.name}" } +
    snapshot.items.mapNotNull { it.scope?.project }.distinctBy { it.id }.map { "project:${it.id}" to "Project: ${it.name}" }
  Column {
    Text("Task widget views", style = MaterialTheme.typography.titleMedium)
    if (ids.isEmpty()) Text("Add a RyanOS task widget to your home screen to configure its view here.")
    ids.forEachIndexed { index, id ->
      var expanded by remember(id) { mutableStateOf(false) }
      var selected by remember(id) { mutableStateOf(preferences.getString("view_$id", "all")) }
      TextButton(onClick = { expanded = true }) { Text("Widget ${index + 1}: ${choices.firstOrNull { it.first == selected }?.second ?: "All tasks"}") }
      DropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
        choices.forEach { choice ->
          DropdownMenuItem(text = { Text(choice.second) }, onClick = {
            selected = choice.first
            preferences.edit().putString("view_$id", selected).apply()
            RyanOsWidgetRenderer.updateAll(context)
            expanded = false
          })
        }
      }
    }
  }
}
