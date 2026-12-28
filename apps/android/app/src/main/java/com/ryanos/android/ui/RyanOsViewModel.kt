package com.ryanos.android.ui

import android.app.Application
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.ryanos.android.BuildConfig
import com.ryanos.android.data.AndroidUpdateStatus
import com.ryanos.android.data.CalendarSnapshot
import com.ryanos.android.data.FocusItem
import com.ryanos.android.data.ItemDetailsSnapshot
import com.ryanos.android.data.RyanOsRepository
import com.ryanos.android.data.RyanOsSettings
import com.ryanos.android.data.RyanOsWidgetKind
import com.ryanos.android.data.ShoppingItem
import com.ryanos.android.data.ShoppingItemPatch
import com.ryanos.android.data.VocabularyEntryPatch
import com.ryanos.android.widget.RyanOsShoppingWidgetRenderer
import com.ryanos.android.widget.RyanOsVocabularyWidgetRenderer
import com.ryanos.android.widget.RyanOsWidgetRenderer
import kotlinx.coroutines.launch
import kotlinx.coroutines.flow.first

class RyanOsViewModel(application: Application) : AndroidViewModel(application) {
  private val appContext = application.applicationContext
  val repository: RyanOsRepository = RyanOsRepository.getInstance(appContext)

  val settingsFlow = repository.settingsFlow
  val todoFlow = repository.snapshotFlow
  val dailyPlanFlow = repository.dailyPlanSnapshotFlow
  val taskListFlow = repository.taskListSnapshotFlow
  val shoppingFlow = repository.shoppingSnapshotFlow
  val vocabularyFlow = repository.vocabularySnapshotFlow
  val messageFlow = repository.messageSnapshotFlow
  val inboxFlow = repository.inboxSnapshotFlow

  var busyLabel by mutableStateOf<String?>(null)
    private set
  var statusText by mutableStateOf("")
    private set
  var androidUpdateStatus by mutableStateOf<AndroidUpdateStatus?>(null)
    private set
  var itemDetails by mutableStateOf<Map<String, ItemDetailsSnapshot>>(emptyMap())
    private set
  var calendarSnapshot by mutableStateOf(CalendarSnapshot())
    private set

  val busy: Boolean
    get() = busyLabel != null

  fun setStatus(message: String) {
    statusText = message
  }

  fun refreshInitial() {
    com.ryanos.android.data.CaptureOutbox.get(appContext).schedule()
    launchWork("Refreshing") {
      repository.resolveAccountIdentity()
      repository.refreshDailyPlan()
      repository.refreshTaskList()
      repository.refresh()
      repository.refreshShopping()
      repository.refreshVocabulary()
      repository.refreshMessages()
      repository.refreshInbox()
      calendarSnapshot = repository.refreshCalendar(calendarSnapshot.date.takeIf { it.isNotBlank() })
      updateWidgets()
      statusText = "Refreshed"
    }
  }

  fun refreshToday() {
    launchWork("Refreshing today") {
      repository.refreshDailyPlan()
      repository.refreshTaskList()
      repository.refresh()
      updateWidgets()
      statusText = "Today refreshed"
    }
  }

  fun refreshTasks() {
    launchWork("Refreshing tasks") {
      repository.refreshDailyPlan()
      repository.refreshTaskList()
      repository.refresh()
      updateWidgets()
      statusText = "Tasks refreshed"
    }
  }

  fun loadMoreTasks() {
    launchWork("Loading tasks") {
      repository.refreshTaskList(loadMore = true)
      statusText = "Loaded more tasks"
    }
  }

  var captureError by mutableStateOf<String?>(null)
    private set
  var lastCaptureSaved = false
    private set
  private fun capture(kind: String, payload: org.json.JSONObject) {
    lastCaptureSaved = false
    captureError = null
    runCatching {
      val settings = kotlinx.coroutines.runBlocking { repository.settingsFlow.first() }
      com.ryanos.android.data.CaptureOutbox.get(appContext).add(settings, kind, payload)
    }.onSuccess { lastCaptureSaved = true; statusText = "Saved on device · queued to send" }
      .onFailure { captureError = it.message ?: "Could not save capture"; statusText = captureError.orEmpty() }
  }

  fun addTask(title: String) {
    val cleanTitle = title.trim()
    if (cleanTitle.isBlank()) return
    capture("task", org.json.JSONObject().put("title", cleanTitle).put("kind", "task").put("priority", "normal"))
  }

  fun toggleFocusItem(item: FocusItem, date: String? = null) {
    val targetCompleted = !item.checkedFor(date ?: "")
    launchWork(if (targetCompleted) "Checking task" else "Undoing task") {
      repository.toggleDailyItemOptimistically(item, targetCompleted, date)
      val sent = repository.sendToggleDailyItem(item, targetCompleted, date)
      if (sent) {
        repository.refreshDailyPlan()
        repository.refreshTaskList()
        repository.refresh()
      }
      updateWidgets()
      statusText = if (!sent) "Saved on device · waiting to sync" else if (targetCompleted) "Marked done" else "Restored"
    }
  }

  fun toggleFocusItem(item: FocusItem, dateKey: String, completed: Boolean) {
    launchWork(if (completed) "Checking day" else "Undoing day") {
      repository.toggleDailyItemOptimistically(item, completed, dateKey)
      val sent = repository.sendToggleDailyItem(item, completed, dateKey)
      if (sent) {
        repository.refreshDailyPlan()
        repository.refreshTaskList()
        repository.refresh()
      }
      updateWidgets()
      statusText = if (!sent) "Saved on device · waiting to sync" else if (completed) "Day marked done" else "Day restored"
    }
  }

  fun toggleStar(item: FocusItem) {
    val targetStarred = !item.starred
    launchWork(if (targetStarred) "Starring task" else "Unstarring task") {
      repository.toggleStarOptimistically(item.id, targetStarred)
      val sent = repository.sendToggleStar(item.id, targetStarred)
      if (sent) {
        repository.refreshDailyPlan()
        repository.refreshTaskList()
        repository.refresh()
      }
      updateWidgets()
      statusText = if (targetStarred) "Starred" else "Unstarred"
    }
  }

  fun deleteTask(item: FocusItem) {
    launchWork("Deleting task") {
      repository.deleteItemAndRefreshToday(item.id)
      repository.refreshTaskList()
      repository.refresh()
      updateWidgets()
      statusText = "Task deleted"
    }
  }

  fun addShoppingItem(name: String, category: String?, quantity: String?) {
    val cleanName = name.trim()
    if (cleanName.isBlank()) return
    capture("shopping", org.json.JSONObject().put("name", cleanName).apply {
      category?.takeIf { it.isNotBlank() }?.let { put("category", it) }
      quantity?.takeIf { it.isNotBlank() }?.let { put("quantity", it) }
    })
  }

  fun toggleShoppingItem(item: ShoppingItem) {
    val targetChecked = !item.checked
    launchWork(if (targetChecked) "Checking shopping item" else "Restoring shopping item") {
      repository.toggleShoppingItemOptimistically(item.id, targetChecked)
      updateWidgets()
      val sent = repository.sendShoppingToggle(item.id, targetChecked)
      if (sent) repository.refreshShopping()
      else com.ryanos.android.widget.ShoppingWidgetSyncScheduler.enqueueToggle(appContext, item.id, targetChecked)
      updateWidgets()
      statusText = if (!sent) "Saved on device · waiting to sync" else if (targetChecked) "Marked bought" else "Shopping item restored"
    }
  }

  fun editShoppingItem(itemId: String, patch: ShoppingItemPatch) {
    launchWork("Saving shopping item") {
      repository.patchShoppingItem(itemId, patch)
      updateWidgets()
      statusText = "Shopping item saved"
    }
  }

  fun setShoppingStaple(name: String, normalizedName: String, category: String, staple: Boolean) {
    launchWork(if (staple) "Setting staple" else "Unsetting staple") {
      repository.setShoppingStaple(name, normalizedName, category, staple)
      updateWidgets()
      statusText = if (staple) "Shopping staple set" else "Shopping staple removed"
    }
  }

  fun addVocabularyEntry(term: String, languageCode: String?, category: String?, context: String?) {
    val cleanTerm = term.trim()
    if (cleanTerm.isBlank()) return
    capture("word", org.json.JSONObject().put("term", cleanTerm).put("languageCode", languageCode ?: "en").apply {
      category?.takeIf { it.isNotBlank() }?.let { put("category", it) }
      context?.takeIf { it.isNotBlank() }?.let { put("context", it) }
    })
  }

  fun editVocabularyEntry(entryId: String, patch: VocabularyEntryPatch) {
    launchWork("Saving vocabulary") {
      repository.patchVocabularyEntry(entryId, patch)
      updateWidgets()
      statusText = "Vocabulary entry saved"
    }
  }

  fun refreshShopping() {
    launchWork("Refreshing shopping") {
      repository.refreshShopping()
      updateWidgets()
      statusText = "Shopping refreshed"
    }
  }

  fun refreshVocabulary() {
    launchWork("Refreshing vocabulary") {
      repository.refreshVocabulary()
      updateWidgets()
      statusText = "Vocabulary refreshed"
    }
  }

  fun refreshMessages() {
    launchWork("Refreshing chat") {
      repository.refreshMessages()
      statusText = "Chat refreshed"
    }
  }

  fun refreshInbox() {
    launchWork("Refreshing inbox") {
      repository.refreshInbox()
      statusText = "Inbox refreshed"
    }
  }

  fun selectCalendarDate(date: String) {
    launchWork("Loading calendar") {
      calendarSnapshot = repository.refreshCalendar(date)
      statusText = calendarSnapshot.error ?: "Calendar refreshed"
    }
  }

  fun refreshCalendar() {
    launchWork("Refreshing calendar") {
      calendarSnapshot = repository.refreshCalendar(calendarSnapshot.date.takeIf { it.isNotBlank() })
      statusText = calendarSnapshot.error ?: "Calendar refreshed"
    }
  }

  fun generateCalendarPlan() {
    launchWork("Building day") {
      calendarSnapshot = repository.generateCalendarPlan(calendarSnapshot.date.takeIf { it.isNotBlank() })
      statusText = calendarSnapshot.error ?: "Draft schedule ready"
    }
  }

  fun publishCalendarPlan() {
    val planId = calendarSnapshot.planId ?: return
    launchWork("Publishing schedule") {
      calendarSnapshot = repository.publishCalendarPlan(planId, calendarSnapshot.date.takeIf { it.isNotBlank() })
      statusText = calendarSnapshot.error ?: "Schedule published"
    }
  }

  fun loadItemDetails(itemId: String) {
    launchWork("Loading task") {
      val details = repository.fetchItemDetails(itemId)
      itemDetails = itemDetails + (itemId to details)
      statusText = if (details.error == null) "Task details loaded" else details.error
    }
  }

  fun addProgressNote(itemId: String, body: String) {
    if (body.trim().isBlank()) return
    launchWork("Adding note") {
      val details = repository.addProgressNote(itemId, body)
      itemDetails = itemDetails + (itemId to details)
      repository.refreshTaskList()
      repository.refreshDailyPlan()
      repository.refresh()
      updateWidgets()
      statusText = "Note added"
    }
  }

  fun updateItemSummary(itemId: String, body: String) {
    if (body.trim().isBlank()) return
    launchWork("Saving summary") {
      val details = repository.updateItemSummary(itemId, body)
      itemDetails = itemDetails + (itemId to details)
      repository.refreshTaskList()
      repository.refreshDailyPlan()
      repository.refresh()
      updateWidgets()
      statusText = "Summary saved"
    }
  }

  fun updateProgressNote(itemId: String, noteId: String, body: String) {
    if (body.trim().isBlank()) return
    launchWork("Saving note") {
      val details = repository.updateProgressNote(itemId, noteId, body)
      itemDetails = itemDetails + (itemId to details)
      repository.refreshTaskList()
      repository.refreshDailyPlan()
      repository.refresh()
      updateWidgets()
      statusText = "Note saved"
    }
  }

  fun deleteProgressNote(itemId: String, noteId: String) {
    launchWork("Deleting note") {
      val details = repository.deleteProgressNote(itemId, noteId)
      itemDetails = itemDetails + (itemId to details)
      repository.refreshTaskList()
      repository.refreshDailyPlan()
      repository.refresh()
      updateWidgets()
      statusText = "Note deleted"
    }
  }

  fun addChecklistItem(itemId: String, title: String) {
    if (title.trim().isBlank()) return
    launchWork("Adding checklist item") {
      val details = repository.addChecklistItem(itemId, title)
      itemDetails = itemDetails + (itemId to details)
      repository.refreshTaskList()
      repository.refreshDailyPlan()
      repository.refresh()
      updateWidgets()
      statusText = "Checklist item added"
    }
  }

  fun updateChecklistItem(itemId: String, checklistItemId: String, title: String) {
    if (title.trim().isBlank()) return
    launchWork("Saving checklist item") {
      val details = repository.updateChecklistItem(itemId, checklistItemId, title)
      itemDetails = itemDetails + (itemId to details)
      repository.refreshTaskList()
      repository.refreshDailyPlan()
      repository.refresh()
      updateWidgets()
      statusText = "Checklist item saved"
    }
  }

  fun checkChecklistItem(itemId: String, checklistItemId: String, checked: Boolean) {
    launchWork(if (checked) "Checking step" else "Undoing step") {
      val details = repository.checkChecklistItem(itemId, checklistItemId, checked)
      itemDetails = itemDetails + (itemId to details)
      repository.refreshTaskList()
      repository.refreshDailyPlan()
      repository.refresh()
      updateWidgets()
      statusText = if (checked) "Step checked" else "Step unchecked"
    }
  }

  fun deleteChecklistItem(itemId: String, checklistItemId: String) {
    launchWork("Deleting step") {
      val details = repository.deleteChecklistItem(itemId, checklistItemId)
      itemDetails = itemDetails + (itemId to details)
      repository.refreshTaskList()
      repository.refreshDailyPlan()
      repository.refresh()
      updateWidgets()
      statusText = "Checklist item deleted"
    }
  }

  fun actOnEmailProposal(proposalId: String, action: String) {
    launchWork(if (action == "accept") "Accepting email task" else "Rejecting email task") {
      repository.actOnEmailProposal(proposalId, action)
      if (action == "accept") {
        repository.refreshDailyPlan()
        repository.refresh()
        updateWidgets()
      }
      statusText = if (action == "accept") "Email task accepted" else "Email task rejected"
    }
  }

  fun setEmailSenderPreference(proposalId: String, disposition: String?) {
    launchWork("Saving sender preference") {
      repository.setEmailSenderPreference(proposalId, disposition)
      statusText = when (disposition) {
        "never" -> "Sender blocked"
        "likely" -> "Sender marked usually actionable"
        else -> "Sender preference removed"
      }
    }
  }

  fun actOnOpportunityProposal(proposalId: String, action: String) {
    launchWork(if (action == "accept") "Accepting automation task" else "Rejecting automation task") {
      repository.actOnOpportunityProposal(proposalId, action)
      if (action == "accept") {
        repository.refreshDailyPlan()
        repository.refresh()
        updateWidgets()
      }
      statusText = if (action == "accept") "Automation task accepted" else "Automation task rejected"
    }
  }

  fun sendChat(text: String) {
    val cleanText = text.trim()
    if (cleanText.isBlank()) return
    capture("chat", org.json.JSONObject().put("text", cleanText))
  }

  fun saveSettings(settings: RyanOsSettings) {
    launchWork("Saving settings") {
      repository.saveSettings(settings)
      repository.refreshDailyPlan()
      repository.refreshTaskList()
      repository.refresh()
      repository.refreshShopping()
      repository.refreshVocabulary()
      repository.refreshMessages()
      repository.refreshInbox()
      calendarSnapshot = repository.refreshCalendar(calendarSnapshot.date.takeIf { it.isNotBlank() })
      updateWidgets()
      statusText = "Settings saved"
    }
  }

  fun signIn(apiBaseUrl: String, email: String, password: String) {
    if (apiBaseUrl.isBlank() || email.isBlank() || password.isBlank()) return
    launchWork("Signing in") {
      repository.signIn(apiBaseUrl, email, password)
      repository.refreshDailyPlan()
      repository.refreshTaskList()
      repository.refresh()
      repository.refreshShopping()
      repository.refreshVocabulary()
      repository.refreshMessages()
      repository.refreshInbox()
      calendarSnapshot = repository.refreshCalendar(calendarSnapshot.date.takeIf { it.isNotBlank() })
      updateWidgets()
      com.ryanos.android.data.CaptureOutbox.get(appContext).schedule()
      statusText = "Signed in"
    }
  }

  fun signOut() {
    launchWork("Signing out") {
      repository.signOut()
      calendarSnapshot = CalendarSnapshot()
      statusText = "Signed out"
    }
  }

  fun checkAndroidUpdate() {
    launchWork("Checking app update") {
      val latest = repository.checkAndroidUpdate()
      androidUpdateStatus = AndroidUpdateStatus(
        currentVersionCode = BuildConfig.VERSION_CODE,
        currentVersionName = BuildConfig.VERSION_NAME,
        latest = latest,
        checkedAt = java.time.Instant.now().toString()
      )
      statusText = if (latest.versionCode > BuildConfig.VERSION_CODE) {
        "Android update ${latest.versionName} is available"
      } else {
        "Android app is up to date"
      }
    }
  }

  fun refreshWidgetCaches() {
    launchWork("Refreshing widgets") {
      repository.refresh()
      repository.refreshShopping()
      repository.refreshVocabulary()
      updateWidgets()
      statusText = "Widget caches refreshed"
    }
  }

  fun requestPinWidget(kind: RyanOsWidgetKind) {
    statusText = repository.requestPinWidget(kind)
  }

  private fun launchWork(label: String, block: suspend () -> Unit) {
    viewModelScope.launch {
      busyLabel = label
      runCatching { block() }
        .onFailure { error ->
          statusText = error.message?.take(240)?.ifBlank { null } ?: "Action failed"
        }
      busyLabel = null
    }
  }

  private fun updateWidgets() {
    androidx.work.WorkManager.getInstance(appContext).enqueueUniqueWork(
      "overview-widgets", androidx.work.ExistingWorkPolicy.REPLACE,
      androidx.work.OneTimeWorkRequestBuilder<com.ryanos.android.widget.OverviewWidgetWorker>().build()
    )
    RyanOsWidgetRenderer.updateAll(appContext)
    RyanOsShoppingWidgetRenderer.updateAll(appContext)
    RyanOsVocabularyWidgetRenderer.updateAll(appContext)
  }
}
