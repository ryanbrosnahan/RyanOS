package com.ryanos.android.ui

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.ui.Modifier
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.platform.LocalContext
import com.ryanos.android.data.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.time.LocalDate
import java.time.ZoneId

@Composable
fun TaskControls(item: FocusItem) {
  val context = LocalContext.current
  val scope = rememberCoroutineScope()
  var open by remember { mutableStateOf(false) }
  var title by remember(item.id, item.title) { mutableStateOf(item.title) }
  var due by remember(item.id, item.dueAt) { mutableStateOf(item.dueAt?.take(10).orEmpty()) }
  var priority by remember(item.id) { mutableStateOf(item.priority) }
  var area by remember(item.id) { mutableStateOf(item.scope?.area?.name.orEmpty()) }
  var project by remember(item.id) { mutableStateOf(item.scope?.project?.name.orEmpty()) }
  var error by remember { mutableStateOf<String?>(null) }
  var busy by remember { mutableStateOf(false) }
  TextButton(onClick = { open = true }) { Text("Edit task") }
  if (open) AlertDialog(onDismissRequest = { if (!busy) open = false }, title = { Text("Edit task") }, text = {
    Column(Modifier.verticalScroll(rememberScrollState())) {
      OutlinedTextField(value = title, onValueChange = { title = it }, label = { Text("Title") })
      OutlinedTextField(value = due, onValueChange = { due = it }, label = { Text("Due date (YYYY-MM-DD)") })
      OutlinedTextField(value = area, onValueChange = { area = it }, label = { Text("Existing area name") })
      OutlinedTextField(value = project, onValueChange = { project = it }, label = { Text("Existing project name") })
      listOf("low", "normal", "high", "urgent").forEach { value -> FilterChip(selected = priority == value, onClick = { priority = value }, label = { Text(value) }) }
      error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
    }
  }, confirmButton = { TextButton(enabled = !busy && title.isNotBlank(), onClick = {
    busy = true
    scope.launch {
      runCatching {
        withContext(Dispatchers.IO) {
          val repository = RyanOsRepository.getInstance(context)
          val settings = repository.settingsFlow.first()
          val patch = JSONObject().put("title", title.trim()).put("priority", priority)
          if (due.isNotBlank()) patch.put("dueAt", LocalDate.parse(due).atTime(12, 0).atZone(ZoneId.of(settings.timezone)).toInstant().toString())
          RyanOsApi.taskCommand(settings, "item.update", JSONObject().put("itemRef", item.id).put("patch", patch))
          if (area != item.scope?.area?.name.orEmpty() || project != item.scope?.project?.name.orEmpty()) {
            val classification = JSONObject().put("itemRef", item.id).put("createMissing", false)
              .put("clearArea", area.isBlank()).put("clearProject", project.isBlank())
            if (area.isNotBlank()) classification.put("areaRef", area.trim())
            if (project.isNotBlank()) classification.put("projectRef", project.trim())
            RyanOsApi.taskCommand(settings, "item.classify", classification)
          }
          repository.refreshTaskList(); repository.refreshDailyPlan(); repository.refresh()
          com.ryanos.android.widget.RyanOsWidgetRenderer.updateAll(context)
        }
      }.onSuccess { open = false; error = null }.onFailure { error = it.message }
      busy = false
    }
  }) { Text("Save") } }, dismissButton = { TextButton(enabled = !busy, onClick = { open = false }) { Text("Cancel") } })
}
