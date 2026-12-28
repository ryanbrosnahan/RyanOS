package com.ryanos.android.tags

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.lifecycleScope
import com.ryanos.android.data.RyanOsApi
import com.ryanos.android.data.RyanOsRepository
import com.ryanos.android.data.TagTap
import com.ryanos.android.reminders.ReminderSync
import com.ryanos.android.ui.RyanOsTheme
import com.ryanos.android.widget.RyanOsWidgetRenderer
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** Opens when the phone touches a RyanOS tag, marks that task done and says so. */
class TagActivity : ComponentActivity() {
  private sealed interface State {
    data object Working : State
    data class Answer(val tap: TagTap) : State
    data object Undone : State
    data class Failed(val message: String) : State
  }

  private var state by mutableStateOf<State>(State.Working)
  private var token: String? = null
  private var job: Job? = null

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    setContent { RyanOsTheme { Result() } }
    // Turning the phone recreates this screen, and that is not a second tap.
    if (savedInstanceState == null) read(intent) else finish()
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    read(intent)
  }

  private fun read(intent: Intent) {
    token = TagWriter.tokenFrom(intent.data)
    if (token == null) finish() else tap(allowEarly = false)
  }

  private fun tap(allowEarly: Boolean) {
    val code = token ?: return
    run { settings -> State.Answer(RyanOsApi.tapTag(settings, code, allowEarly)) }
  }

  private fun undo(tap: TagTap) = run { settings ->
    RyanOsApi.toggleItem(settings, tap.itemId, completed = false, date = tap.date, allowEarly = false)
    State.Undone
  }

  private fun run(action: suspend (com.ryanos.android.data.RyanOsSettings) -> State) {
    job?.cancel()
    state = State.Working
    job = lifecycleScope.launch {
      state = withContext(Dispatchers.IO) {
        runCatching { action(RyanOsRepository.getInstance(applicationContext).settingsFlow.first()) }
          .getOrElse { State.Failed(if (it.message.orEmpty().startsWith("RyanOS API 404")) "This tag is not linked to a task. You can link it again from the task." else it.message ?: "That did not work.") }
      }
      if (state is State.Failed) return@launch
      ReminderSync.now(applicationContext)
      withContext(Dispatchers.IO) {
        runCatching {
          RyanOsRepository.getInstance(applicationContext).refresh()
          RyanOsWidgetRenderer.updateAll(applicationContext)
        }
      }
    }
  }

  @Composable
  private fun Result() {
    val current = state
    val tap = (current as? State.Answer)?.tap
    AlertDialog(
      onDismissRequest = ::finish,
      title = {
        Text(when {
          current is State.Working -> "One moment"
          current is State.Undone -> "Undone"
          current is State.Failed -> "Not saved"
          tap?.status == "early" -> "Sooner than planned"
          tap?.status == "already" -> "Already done today"
          else -> "Done"
        })
      },
      text = {
        Text(when (current) {
          is State.Working -> "Saving"
          is State.Undone -> "The task is open again."
          is State.Failed -> current.message
          is State.Answer -> if (current.tap.status == "early") "${current.tap.title} was done more recently than the gap you set. Nothing is saved yet." else current.tap.title
        })
      },
      confirmButton = {
        when {
          tap?.status == "early" -> TextButton(onClick = { tap(allowEarly = true) }) { Text("Record it anyway") }
          current is State.Failed -> TextButton(onClick = { tap(allowEarly = false) }) { Text("Try again") }
          current is State.Working -> Unit
          else -> TextButton(onClick = ::finish) { Text("OK") }
        }
      },
      dismissButton = {
        when {
          tap?.status == "done" -> TextButton(onClick = { undo(tap) }) { Text("Undo") }
          tap?.status == "early" || current is State.Failed -> TextButton(onClick = ::finish) { Text("Cancel") }
        }
      }
    )
  }
}
