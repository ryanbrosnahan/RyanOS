package com.ryanos.android

import android.app.Instrumentation
import android.os.Bundle
import com.ryanos.android.data.*
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.flow.first
import org.json.JSONObject

/** Runs against the connected app account; creates and cleans up one uniquely named task. */
class RefreshInstrumentation : Instrumentation() {
  private fun containsText(node: android.view.accessibility.AccessibilityNodeInfo?, text: String): Boolean {
    if (node == null) return false
    if (node.text?.toString()?.contains(text) == true) return true
    return (0 until node.childCount).any { containsText(node.getChild(it), text) }
  }
  private var chatOnly = false
  private var offline = false
  private suspend fun verifyLink(route: String, id: String, text: String) {
    startActivitySync(android.content.Intent(targetContext, MainActivity::class.java)
      .addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK or android.content.Intent.FLAG_ACTIVITY_CLEAR_TASK)
      .putExtra(MainActivity.EXTRA_INITIAL_SCREEN, route).putExtra(MainActivity.EXTRA_ITEM_ID, id))
    val deadline = System.currentTimeMillis() + 30000
    while (!containsText(uiAutomation.rootInActiveWindow, text) && System.currentTimeMillis() < deadline) kotlinx.coroutines.delay(500)
    check(containsText(uiAutomation.rootInActiveWindow, text)) { "Exact $route link did not display requested record" }
  }
  override fun onCreate(arguments: Bundle?) { super.onCreate(arguments); offline = arguments?.getString("phase") == "offline"; chatOnly = arguments?.getString("phase") == "chat"; start() }
  override fun onStart() {
    val serviceInfo = uiAutomation.serviceInfo
    serviceInfo.flags = serviceInfo.flags or android.accessibilityservice.AccessibilityServiceInfo.FLAG_INCLUDE_NOT_IMPORTANT_VIEWS or android.accessibilityservice.AccessibilityServiceInfo.FLAG_RETRIEVE_INTERACTIVE_WINDOWS
    uiAutomation.serviceInfo = serviceInfo
    val results = Bundle()
    try {
      runBlocking {
        val repository = RyanOsRepository.getInstance(targetContext)
        val settings = repository.settingsFlow.first()
        check(settings.hasSession) { "Sign-in required" }
        if (chatOnly) {
          val outbox = CaptureOutbox.get(targetContext)
          val text = "RyanOS mobile QA ${System.currentTimeMillis()}: reply OK only. Do not create or change any records."
          outbox.add(settings, "chat", JSONObject().put("text", text))
          val deadline = System.currentTimeMillis() + 120000
          while (outbox.entries.value.any { JSONObject(it).getJSONObject("payload").optString("text") == text } && System.currentTimeMillis() < deadline) kotlinx.coroutines.delay(1000)
          check(outbox.entries.value.none { JSONObject(it).getJSONObject("payload").optString("text") == text }) { "Chat capture not confirmed" }
          check(repository.refreshMessages().messages.any { it.text == text }) { "Chat capture not in history" }
          results.putString("verified", "chat outbox delivery and message history")
          return@runBlocking
        }
        val testPrefs = targetContext.getSharedPreferences("refresh_qa", 0)
        val previous = testPrefs.getString("offlineTitle", null)
        val title = previous ?: "RyanOS-QA-${System.currentTimeMillis()}"
        val outbox = CaptureOutbox.get(targetContext)
        if (previous == null) outbox.add(settings, "task", JSONObject().put("title", title).put("kind", "task").put("priority", "normal"))
        if (offline) {
          check(testPrefs.edit().putString("offlineTitle", title).commit())
          check(outbox.entries.value.any { JSONObject(it).getJSONObject("payload").optString("title") == title })
          results.putString("verified", "offline capture persisted on device")
          return@runBlocking
        }
        outbox.schedule()
        val deadline = System.currentTimeMillis() + 90000
        while (outbox.entries.value.any { JSONObject(it).getJSONObject("payload").optString("title") == title } && System.currentTimeMillis() < deadline) {
          kotlinx.coroutines.delay(1000)
        }
        check(outbox.entries.value.none { JSONObject(it).getJSONObject("payload").optString("title") == title }) { "Outbox did not deliver test capture" }
        val shoppingName = "$title-shopping"
        val word = "$title-word"
        outbox.add(settings, "shopping", JSONObject().put("name", shoppingName).put("quantity", "2"))
        outbox.add(settings, "word", JSONObject().put("term", word).put("languageCode", "en"))
        val captureDeadline = System.currentTimeMillis() + 90000
        while (outbox.entries.value.any { raw -> raw.contains(shoppingName) || raw.contains(word) } && System.currentTimeMillis() < captureDeadline) kotlinx.coroutines.delay(1000)
        val shopping = repository.refreshShopping().items.single { it.name == shoppingName }
        val vocabulary = repository.refreshVocabulary().entries.single { it.term == word }
        verifyLink("shopping", shopping.id, shoppingName)
        verifyLink("vocabulary", vocabulary.id, word)
        RyanOsApi.toggleShoppingItem(settings, shopping.id, true)
        RyanOsApi.archiveVocabulary(settings, vocabulary.id)
        outbox.entries.value.map { JSONObject(it) }.filter { it.getJSONObject("payload").optString("title") == "RyanOS-QA-offline-20261109" }.forEach { outbox.discard(it.getString("id")) }
        val tasks = repository.refreshTaskList()
        val task = tasks.items.single { it.title == title }
        try {
          RyanOsApi.taskCommand(settings, "item.update", JSONObject().put("itemRef", task.id).put("patch", JSONObject().put("title", "$title-edited").put("priority", "high").put("dueAt", "2026-12-01T18:00:00Z")))
          val otherArea = tasks.items.mapNotNull { it.scope?.area }.firstOrNull { it.id != task.scope?.area?.id }
          if (otherArea != null) RyanOsApi.taskCommand(settings, "item.classify", JSONObject().put("itemRef", task.id).put("areaRef", otherArea.name).put("clearProject", true).put("createMissing", false))
          val details = repository.fetchItemDetails(task.id)
          if (otherArea != null) check(details.item?.scope?.area?.id == otherArea.id) { "Area classification did not persist" }
          check(details.item?.title == "$title-edited") { "Title update not persisted" }
          check(details.item?.priority == "high") { "Priority update not persisted" }
          check(details.item?.dueAt?.startsWith("2026-12-01") == true) { "Due date not persisted" }
          startActivitySync(android.content.Intent(targetContext, MainActivity::class.java)
            .addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK or android.content.Intent.FLAG_ACTIVITY_CLEAR_TASK)
            .putExtra(MainActivity.EXTRA_INITIAL_SCREEN, "tasks").putExtra(MainActivity.EXTRA_ITEM_ID, task.id))
          val uiDeadline = System.currentTimeMillis() + 30000
          while (!containsText(uiAutomation.rootInActiveWindow, "$title-edited") && System.currentTimeMillis() < uiDeadline) kotlinx.coroutines.delay(500)
          uiAutomation.takeScreenshot()?.let { bitmap -> java.io.File(targetContext.cacheDir, "refresh-test.png").outputStream().use { bitmap.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, it) } }
          check(containsText(uiAutomation.rootInActiveWindow, "$title-edited")) { "Exact task link did not display requested task" }
          val recurringId = tasks.items.first { it.recurrence != null }.id
          val report = JSONObject(RyanOsApi.fetchAdherence(settings, recurringId))
          check(report.has("report")) { "Missing adherence report" }
          val pdf = RyanOsApi.downloadAdherence(settings, recurringId)
          check(String(pdf.take(4).toByteArray()) == "%PDF") { "Invalid PDF export" }
          results.putString("verified", "task/shopping/word outbox delivery; task title/priority/due-date editing; area classification; authenticated details; exact task/shopping/word navigation; adherence JSON/PDF")
        } finally { RyanOsApi.deleteItem(settings, task.id); testPrefs.edit().remove("offlineTitle").commit() }
        repository.refreshTaskList(); repository.refreshDailyPlan()
      }
      finish(android.app.Activity.RESULT_OK, results)
    } catch (error: Throwable) {
      results.putString("failure", error.javaClass.simpleName + ": " + error.message)
      finish(android.app.Activity.RESULT_CANCELED, results)
    }
  }
}
