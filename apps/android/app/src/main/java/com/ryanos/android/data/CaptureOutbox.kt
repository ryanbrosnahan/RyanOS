package com.ryanos.android.data

import android.content.Context
import androidx.work.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import org.json.JSONArray
import org.json.JSONObject
import java.security.MessageDigest
import java.util.UUID

internal fun safeToRetryCapture(error: Exception): Boolean = error is java.net.UnknownHostException || error is java.net.ConnectException || error is java.net.NoRouteToHostException

/** Captures are persisted before sending. An ambiguous write is never automatically replayed. */
class CaptureOutbox private constructor(context: Context) {
  private val app = context.applicationContext
  private val prefs = app.getSharedPreferences("capture_outbox", Context.MODE_PRIVATE)
  val entries = MutableStateFlow(read())
  private fun read(): List<String> = runCatching {
    val array = JSONArray(prefs.getString("entries", "[]"))
    (0 until array.length()).map { array.getJSONObject(it).toString() }
  }.getOrDefault(emptyList())
  @Synchronized private fun save(values: List<String>) {
    check(prefs.edit().putString("entries", JSONArray(values.map { JSONObject(it) }).toString()).commit()) { "Could not save capture on device" }
    entries.value = values
  }
  @Synchronized fun add(settings: RyanOsSettings, kind: String, payload: JSONObject) {
    require(settings.isConfigured && settings.hasSession) { "Sign in before capturing offline." }
    val entry = JSONObject().put("id", UUID.randomUUID().toString()).put("kind", kind).put("payload", payload)
      .put("owner", owner(settings)).put("state", "pending")
    save(entries.value + entry.toString())
    schedule()
  }
  @Synchronized fun update(id: String, state: String) = save(entries.value.map { raw ->
    val entry = JSONObject(raw)
    if (entry.getString("id") == id) entry.put("state", state)
    entry.toString()
  })
  @Synchronized fun claim(id: String): Boolean {
    val current = entries.value.map { JSONObject(it) }.firstOrNull { it.getString("id") == id } ?: return false
    if (current.getString("state") != "pending") return false
    update(id, "sending")
    return true
  }
  @Synchronized fun discard(id: String) {
    val current = entries.value.map { JSONObject(it) }.firstOrNull { it.getString("id") == id } ?: return
    if (current.getString("state") != "sending") remove(id)
  }
  @Synchronized fun remove(id: String) = save(entries.value.filter { JSONObject(it).getString("id") != id })
  fun schedule() {
    WorkManager.getInstance(app).enqueueUniqueWork("capture-outbox", ExistingWorkPolicy.APPEND_OR_REPLACE,
      OneTimeWorkRequestBuilder<CaptureOutboxWorker>().setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()).build())
  }
  companion object {
    @Volatile private var instance: CaptureOutbox? = null
    fun get(context: Context): CaptureOutbox = instance ?: synchronized(this) { instance ?: CaptureOutbox(context).also { instance = it } }
    fun owner(settings: RyanOsSettings): String = MessageDigest.getInstance("SHA-256").digest((settings.normalizedBaseUrl + "\n" + (if (settings.userId != "local-owner") settings.userId else settings.sessionCookie)).toByteArray()).joinToString("") { "%02x".format(it) }
  }
}

class CaptureOutboxWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
  override suspend fun doWork(): Result {
    val repository = RyanOsRepository.getInstance(applicationContext)
    val outbox = CaptureOutbox.get(applicationContext)
    val settings = repository.settingsFlow.first()
    if (!settings.hasSession) return Result.success()
    for (raw in outbox.entries.value) {
      val entry = JSONObject(raw)
      if (entry.getString("owner") != CaptureOutbox.owner(settings)) continue
      val state = entry.getString("state")
      val id = entry.getString("id")
      if (state == "sending") { outbox.update(id, "Review: interrupted send; check the server before retrying"); continue }
      if (state != "pending") continue
      if (!outbox.claim(id)) continue
      try {
        RyanOsApi.sendCaptureOnce(settings, entry.getString("kind"), entry.getJSONObject("payload"), id)
        outbox.remove(id)
      } catch (error: Exception) {
        if (safeToRetryCapture(error)) {
          outbox.update(id, "pending")
          return Result.retry()
        }
        outbox.update(id, "Review: delivery was not confirmed; check for the item before retrying")
      }
    }
    repository.refreshDailyPlan(); repository.refreshTaskList(); repository.refreshShopping(); repository.refreshVocabulary(); repository.refreshMessages()
    return Result.success()
  }
}
