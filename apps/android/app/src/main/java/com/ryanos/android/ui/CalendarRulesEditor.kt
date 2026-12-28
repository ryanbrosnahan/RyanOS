package com.ryanos.android.ui

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import com.ryanos.android.data.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

@Composable
fun CalendarRulesEditor(calendars: List<CalendarChoice>) {
  val context = LocalContext.current
  val scope = rememberCoroutineScope()
  var rules by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
  var draft by remember { mutableStateOf<JSONObject?>(null) }
  var id by remember { mutableStateOf<String?>(null) }
  var error by remember { mutableStateOf<String?>(null) }
  var busy by remember { mutableStateOf(false) }
  suspend fun reload() {
    rules = withContext(Dispatchers.IO) {
      val settings = RyanOsRepository.getInstance(context).settingsFlow.first()
      val array = JSONObject(RyanOsApi.calendarRules(settings)).optJSONArray("rules") ?: JSONArray()
      (0 until array.length()).map { array.getJSONObject(it) }
    }
  }
  LaunchedEffect(Unit) { runCatching { reload() }.onFailure { error = it.message } }
  fun change(key: String, value: Any) { draft = JSONObject(draft.toString()).put(key, value) }
  Column {
    Text("Scheduling rules", style = MaterialTheme.typography.titleMedium)
    error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
    rules.forEach { entry ->
      val policy = entry.optJSONObject("policy")
      TextButton(enabled = !busy, onClick = { id = policy?.optString("id"); draft = JSONObject(entry.getJSONObject("rule").toString()).put("enabled", policy?.optString("status") == "active") }) {
        Text(entry.getJSONObject("rule").optString("name"))
      }
    }
    TextButton(enabled = !busy, onClick = {
      id = null
      draft = JSONObject().put("name", "Daily schedule").put("targetCalendarId", calendars.firstOrNull()?.id.orEmpty())
        .put("availability", JSONObject()).put("includeStarred", true).put("includeDue", true).put("splitTasks", true)
        .put("enabled", true).put("areaIds", JSONArray()).put("projectIds", JSONArray())
        .put("bufferBeforeMinutes", 15).put("bufferAfterMinutes", 15).put("defaultEstimateMinutes", 30)
        .put("minimumChunkMinutes", 15).put("maximumBlockMinutes", 120)
    }) { Text("Add scheduling rule") }
  }
  draft?.let { rule ->
    AlertDialog(onDismissRequest = { if (!busy) draft = null }, title = { Text("Scheduling rule") },
      text = { Column(Modifier.verticalScroll(rememberScrollState())) {
        OutlinedTextField(value = rule.optString("name"), onValueChange = { change("name", it) }, label = { Text("Name") })
        calendars.forEach { calendar -> FilterChip(selected = rule.optString("targetCalendarId") == calendar.id, onClick = { change("targetCalendarId", calendar.id) }, label = { Text(calendar.name) }) }
        listOf("Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat").forEachIndexed { day, label ->
          val availability = rule.optJSONObject("availability") ?: JSONObject()
          val window = availability.optJSONArray(day.toString())?.optJSONObject(0)
          fun setWindow(value: JSONObject?) {
            val next = JSONObject(availability.toString()).put(day.toString(), JSONArray().apply { if (value != null) put(value) })
            change("availability", next)
          }
          Row { Checkbox(checked = window != null, onCheckedChange = { setWindow(if (it) JSONObject().put("start", "08:00").put("end", "17:00") else null) }); Text(label) }
          if (window != null) {
            OutlinedTextField(value = window.optString("start"), onValueChange = { setWindow(JSONObject(window.toString()).put("start", it)) }, label = { Text("$label start (HH:mm)") })
            OutlinedTextField(value = window.optString("end"), onValueChange = { setWindow(JSONObject(window.toString()).put("end", it)) }, label = { Text("$label end (HH:mm)") })
          }
        }
        listOf("defaultEstimateMinutes" to "Default minutes", "minimumChunkMinutes" to "Minimum chunk", "maximumBlockMinutes" to "Maximum block", "bufferBeforeMinutes" to "Buffer before", "bufferAfterMinutes" to "Buffer after").forEach { (key, label) ->
          OutlinedTextField(value = rule.optInt(key).toString(), onValueChange = { it.toIntOrNull()?.let { value -> change(key, value) } }, label = { Text(label) })
        }
        OutlinedTextField(value = rule.optString("scheduledDraftTime"), onValueChange = { if (it.isBlank()) { val next = JSONObject(rule.toString()); next.remove("scheduledDraftTime"); draft = next } else change("scheduledDraftTime", it) }, label = { Text("Draft time (optional HH:mm)") })
        listOf("enabled" to "Enabled", "includeStarred" to "Starred tasks", "includeDue" to "Due tasks", "splitTasks" to "Split tasks").forEach { (key, label) ->
          Row { Checkbox(checked = rule.optBoolean(key), onCheckedChange = { change(key, it) }); Text(label) }
        }
        error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
      } },
      confirmButton = { TextButton(enabled = !busy, onClick = {
        busy = true
        scope.launch {
          runCatching {
            withContext(Dispatchers.IO) {
              val settings = RyanOsRepository.getInstance(context).settingsFlow.first()
              RyanOsApi.saveCalendarRule(settings, id, JSONObject(rule.toString()).put("timezone", rule.optString("timezone").ifBlank { settings.timezone }))
            }
            reload()
          }.onSuccess { draft = null; error = null }.onFailure { error = it.message }
          busy = false
        }
      }) { Text("Save") } },
      dismissButton = { TextButton(enabled = !busy, onClick = { draft = null }) { Text("Cancel") } })
  }
}
