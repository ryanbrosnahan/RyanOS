package com.ryanos.android.ui
import androidx.compose.foundation.layout.Column
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.platform.LocalContext
import com.ryanos.android.data.*
import org.json.JSONObject
@Composable
fun CaptureOutboxSection() {
  val context = LocalContext.current
  val outbox = remember { CaptureOutbox.get(context) }
  val entries by outbox.entries.collectAsState()
  val settings by RyanOsRepository.getInstance(context).settingsFlow.collectAsState(initial = RyanOsSettings())
  var retry by remember { mutableStateOf<String?>(null) }
  if (entries.isNotEmpty()) Column {
    Text("Capture outbox (${entries.size})", style = MaterialTheme.typography.titleMedium)
    entries.forEach { raw ->
      val entry = JSONObject(raw); val payload = entry.getJSONObject("payload"); val id = entry.getString("id")
      val sameAccount = entry.getString("owner") == CaptureOutbox.owner(settings)
      Text(payload.optString("title", payload.optString("name", payload.optString("term", payload.optString("text")))))
      Text(if (sameAccount) entry.getString("state") else "Paused: original connection/session required")
      if (sameAccount && entry.getString("state").startsWith("Review")) TextButton(onClick = { retry = id }) { Text("Review / retry") }
      if (entry.getString("state") != "sending") TextButton(onClick = { outbox.discard(id) }) { Text("Discard capture") }
    }
  }
  retry?.let { id -> AlertDialog(onDismissRequest = { retry = null }, title = { Text("Retry this capture?") }, text = { Text("First check that it was not created on the server. Retrying an unconfirmed request can create a duplicate.") }, confirmButton = { TextButton(onClick = { outbox.update(id, "pending"); outbox.schedule(); retry = null }) { Text("Checked — retry") } }, dismissButton = { TextButton(onClick = { retry = null }) { Text("Cancel") } }) }
}
