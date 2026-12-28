package com.ryanos.android.ui

import androidx.compose.foundation.layout.Column
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.platform.LocalContext
import com.ryanos.android.data.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.time.LocalDateTime
import java.time.ZoneId

@Composable
fun CalendarEditor(snapshot: CalendarSnapshot, onRefresh: () -> Unit) {
  val context = LocalContext.current
  val scope = rememberCoroutineScope()
  var open by remember { mutableStateOf(false) }
  var block by remember { mutableStateOf<CalendarAgendaEntry?>(null) }
  var title by remember { mutableStateOf("") }
  var start by remember { mutableStateOf("") }
  var end by remember { mutableStateOf("") }
  var calendarId by remember(snapshot.writableCalendars) { mutableStateOf(snapshot.writableCalendars.firstOrNull()?.id.orEmpty()) }
  var error by remember { mutableStateOf<String?>(null) }
  var remove by remember { mutableStateOf(false) }
  var busy by remember { mutableStateOf(false) }
  Column {
    TextButton(onClick = { remove = false; block = null; title = ""; start = "${snapshot.date}T09:00"; end = "${snapshot.date}T09:30"; error = null; open = true }) { Text("Create event") }
    snapshot.blocks.filter { it.status != "published" && it.status != "removed" }.forEach { entry ->
      TextButton(onClick = {
        remove = false; block = entry; title = entry.title; start = entry.startAt; end = entry.endAt; error = null; open = true
      }) { Text("Edit draft: ${entry.title}") }
    }
  }
  if (open) AlertDialog(
    onDismissRequest = { if (!busy) open = false },
    title = { Text(if (block == null) "New event" else "Edit draft block") },
    text = { Column {
      if (block == null) snapshot.writableCalendars.forEach { calendar ->
        FilterChip(selected = calendarId == calendar.id, onClick = { calendarId = calendar.id }, label = { Text(calendar.name) })
      }
      OutlinedTextField(value = title, onValueChange = { title = it }, label = { Text("Title") })
      OutlinedTextField(value = start, onValueChange = { start = it }, label = { Text("Start · YYYY-MM-DDTHH:mm") })
      OutlinedTextField(value = end, onValueChange = { end = it }, label = { Text("End · YYYY-MM-DDTHH:mm") })
      if (block != null) FilterChip(selected = remove, onClick = { remove = !remove }, label = { Text("Remove this draft block") })
      error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
    } },
    confirmButton = { TextButton(enabled = !busy && title.isNotBlank() && (block != null || calendarId.isNotBlank()), onClick = {
      busy = true
      scope.launch {
        runCatching {
          withContext(Dispatchers.IO) {
            val settings = RyanOsRepository.getInstance(context).settingsFlow.first()
            fun instant(value: String) = runCatching { java.time.Instant.parse(value) }.getOrElse { LocalDateTime.parse(value).atZone(ZoneId.of(settings.timezone)).toInstant() }
            val from = instant(start); val to = instant(end)
            require(to > from) { "End must be after start." }
            val selected = block
            if (selected == null) RyanOsApi.saveCalendarEvent(settings, calendarId, title.trim(), from.toString(), to.toString())
            else RyanOsApi.saveCalendarBlock(settings, requireNotNull(snapshot.planId), selected.id, JSONObject().put("title", title.trim()).put("startAt", from.toString()).put("endAt", to.toString()).put("removed", remove))
          }
        }.onSuccess { open = false; onRefresh() }.onFailure { error = it.message ?: "Save failed" }
        busy = false
      }
    }) { Text(if (busy) "Saving…" else "Save") } },
    dismissButton = { TextButton(enabled = !busy, onClick = { open = false }) { Text("Cancel") } }
  )
}
