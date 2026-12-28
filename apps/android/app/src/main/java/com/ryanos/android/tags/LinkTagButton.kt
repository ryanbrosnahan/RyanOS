package com.ryanos.android.tags

import android.nfc.NfcAdapter
import androidx.activity.compose.LocalActivity
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import com.ryanos.android.data.PhoneTag
import com.ryanos.android.data.RyanOsApi
import com.ryanos.android.data.RyanOsRepository
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

/** Writes a sticker that marks this task done when the phone touches it. */
@Composable
fun LinkTagButton(itemId: String, title: String) {
  val activity = LocalActivity.current ?: return
  val adapter = remember { NfcAdapter.getDefaultAdapter(activity) } ?: return
  var open by remember { mutableStateOf(false) }
  TextButton(onClick = { open = true }) { Text("Link a phone tag") }
  if (!open) return

  var linked by remember { mutableStateOf(false) }
  var message by remember { mutableStateOf("Getting ready") }
  DisposableEffect(itemId) {
    val scope = CoroutineScope(Dispatchers.IO)
    val repository = RyanOsRepository.getInstance(activity.applicationContext)
    var tag: PhoneTag? = null
    scope.launch {
      runCatching { RyanOsApi.createTag(repository.settingsFlow.first(), itemId) }
        .onSuccess { created ->
          tag = created
          message = if (adapter.isEnabled) "Hold the back of the phone against the sticker." else "Turn on NFC in the phone's settings, then try again."
        }
        .onFailure { message = it.message ?: "That did not work." }
    }
    adapter.enableReaderMode(activity, { found ->
      val ready = tag
      if (ready != null && !linked) {
        runCatching { TagWriter.write(activity, found, ready.token) }
          .onSuccess {
            linked = true
            message = "Touch the phone to it to mark “$title” done."
          }
          .onFailure { message = "${it.message ?: "The tag moved away too soon."} Hold it there again to retry." }
      }
    }, NfcAdapter.FLAG_READER_NFC_A or NfcAdapter.FLAG_READER_NFC_B or NfcAdapter.FLAG_READER_NFC_F or NfcAdapter.FLAG_READER_NFC_V, null)
    onDispose {
      runCatching { adapter.disableReaderMode(activity) }
      val unused = tag
      // No sticker carries this code, so there is nothing to keep.
      if (unused != null && !linked) scope.launch { runCatching { RyanOsApi.deleteTag(repository.settingsFlow.first(), unused.id) } }
    }
  }
  AlertDialog(
    onDismissRequest = { open = false },
    title = { Text(if (linked) "Tag linked" else "Link a phone tag") },
    text = { Text(message) },
    confirmButton = { TextButton(onClick = { open = false }) { Text(if (linked) "OK" else "Cancel") } }
  )
}
