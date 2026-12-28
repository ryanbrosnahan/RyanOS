package com.ryanos.android.ui

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.platform.LocalContext
import com.ryanos.android.data.RyanOsApi
import com.ryanos.android.data.RyanOsRepository
import kotlinx.coroutines.launch
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withContext
import org.json.JSONObject

@Composable
fun AdherenceReport(itemId: String) {
  val context = LocalContext.current
  var open by remember(itemId) { mutableStateOf(false) }
  var report by remember(itemId) { mutableStateOf<JSONObject?>(null) }
  var error by remember(itemId) { mutableStateOf<String?>(null) }
  val scope = rememberCoroutineScope()
  var downloading by remember { mutableStateOf(false) }
  val export = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/pdf")) { uri ->
    if (uri != null) scope.launch {
      downloading = true
      runCatching {
        withContext(Dispatchers.IO) {
          val settings = RyanOsRepository.getInstance(context).settingsFlow.first()
          val bytes = RyanOsApi.downloadAdherence(settings, itemId)
          requireNotNull(context.contentResolver.openOutputStream(uri)).use { it.write(bytes) }
        }
      }.onFailure { error = it.message ?: "Export failed" }
      downloading = false
    }
  }
  LaunchedEffect(open, itemId) {
    if (open) {
      error = null
      runCatching {
        withContext(Dispatchers.IO) {
          val settings = RyanOsRepository.getInstance(context).settingsFlow.first()
          JSONObject(RyanOsApi.fetchAdherence(settings, itemId)).getJSONObject("report")
        }
      }.onSuccess { report = it }.onFailure { error = it.message ?: "Unable to load report" }
    }
  }
  TextButton(onClick = { open = !open }) { Text(if (open) "Hide adherence report" else "Adherence report") }
  if (open) {
    TextButton(enabled = !downloading, onClick = { export.launch("adherence-$itemId.pdf") }) { Text(if (downloading) "Exporting…" else "Export PDF") }
    error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
    if (report == null && error == null) CircularProgressIndicator()
    report?.let { data ->
      Text("${data.optInt("total")} completed days", style = MaterialTheme.typography.titleMedium)
      Text("${data.optDouble("weeklyAverage", 0.0)} average / week · ${data.optDouble("monthlyAverage", 0.0)} average / month")
      data.optJSONObject("adherence")?.let { adherence ->
        Text("${adherence.optInt("met")} of ${adherence.optInt("windows")} closed periods met the goal")
      }
      Text("Monthly completed days", style = MaterialTheme.typography.titleSmall)
      val months = data.optJSONArray("months")
      if (months != null) for (index in 0 until months.length()) {
        val month = months.getJSONObject(index)
        Text("${month.optString("month")}: ${month.optInt("completed")} completed${if (month.optBoolean("partial")) " (partial)" else ""}")
      }
      val days = data.optJSONArray("calendar")
      if (days != null) for (index in (days.length() - 31).coerceAtLeast(0) until days.length()) {
        val day = days.getJSONObject(index)
        Text("${day.optString("date")} · ${day.optString("status").replace('_', ' ')}")
      }
      val notes = data.optJSONArray("notes")
      if (notes != null) for (index in 0 until notes.length()) Text(notes.getString(index), style = MaterialTheme.typography.bodySmall)
    }
  }
}
