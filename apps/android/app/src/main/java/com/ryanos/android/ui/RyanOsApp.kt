package com.ryanos.android.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Chat
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Event
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material.icons.filled.MenuBook
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Save
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Send
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.ShoppingCart
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.filled.Today
import androidx.compose.material.icons.filled.Undo
import androidx.compose.material.icons.filled.Widgets
import androidx.compose.material.icons.outlined.RadioButtonUnchecked
import androidx.compose.material.icons.outlined.StarBorder
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ElevatedCard
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationRail
import androidx.compose.material3.NavigationRailItem
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import com.ryanos.android.BuildConfig
import com.ryanos.android.MainActivity
import com.ryanos.android.data.AndroidUpdateStatus
import com.ryanos.android.data.CalendarAgendaEntry
import com.ryanos.android.data.CalendarSnapshot
import com.ryanos.android.data.DailyPlanSnapshot
import com.ryanos.android.data.EmailProposal
import com.ryanos.android.data.FocusItem
import com.ryanos.android.data.FocusRecurrenceDay
import com.ryanos.android.data.InboxSnapshot
import com.ryanos.android.data.ItemDetailsSnapshot
import com.ryanos.android.data.MessageSnapshot
import com.ryanos.android.data.OpportunityProposal
import com.ryanos.android.data.ProposalSourceLink
import com.ryanos.android.data.RyanOsSettings
import com.ryanos.android.data.RyanOsWidgetKind
import com.ryanos.android.data.ShoppingItem
import com.ryanos.android.data.ShoppingItemPatch
import com.ryanos.android.data.ShoppingSnapshot
import com.ryanos.android.data.TaskListSnapshot
import com.ryanos.android.data.VocabularyEntry
import com.ryanos.android.data.VocabularyEntryPatch
import com.ryanos.android.data.VocabularySnapshot
import com.ryanos.android.data.WidgetChecklistItem
import com.ryanos.android.data.WidgetScope
import com.ryanos.android.data.WidgetSnapshot
import com.ryanos.android.data.WidgetProgressNote
import com.ryanos.android.data.clampRecurrenceLeadDays
import com.ryanos.android.tags.LinkTagButton
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

private enum class Destination(
  val route: String,
  val label: String,
  val icon: ImageVector
) {
  TODAY(MainActivity.SCREEN_TODAY, "Today", Icons.Filled.Today),
  MORE("more", "More", Icons.Filled.MenuBook),
  TASKS(MainActivity.SCREEN_TASKS, "Tasks", Icons.Filled.Today),
  INBOX(MainActivity.SCREEN_INBOX, "Inbox", Icons.Filled.Search),
  CALENDAR(MainActivity.SCREEN_CALENDAR, "Calendar", Icons.Filled.Event),
  SHOPPING(MainActivity.SCREEN_SHOPPING, "Shopping", Icons.Filled.ShoppingCart),
  VOCABULARY(MainActivity.SCREEN_VOCABULARY, "Words", Icons.Filled.MenuBook),
  CHAT(MainActivity.SCREEN_CHAT, "Chat", Icons.Filled.Chat),
  SETTINGS(MainActivity.SCREEN_SETTINGS, "Settings", Icons.Filled.Settings)
}

private enum class CaptureKind(val label: String) {
  TASK("Task"),
  SHOPPING("Shopping"),
  VOCABULARY("Word"),
  CHAT("Chat")
}

private enum class TaskFilter(val label: String) {
  ALL("All"),
  FOCUS("Focus"),
  DUE("Due"),
  UPCOMING("Upcoming"),
  DONE("Done today")
}

@Composable
@OptIn(ExperimentalMaterial3Api::class)
fun RyanOsApp(viewModel: RyanOsViewModel, initialScreen: String?, initialItemId: String? = null, initialRequestVersion: Int = 0) {
  val navController = rememberNavController()
  val settings by viewModel.settingsFlow.collectAsState(initial = RyanOsSettings())
  val dailyPlan by viewModel.dailyPlanFlow.collectAsState(initial = DailyPlanSnapshot(configured = settings.isConfigured))
  val taskList by viewModel.taskListFlow.collectAsState(initial = TaskListSnapshot(configured = settings.isConfigured))
  val todoSnapshot by viewModel.todoFlow.collectAsState(initial = WidgetSnapshot(configured = settings.isConfigured))
  val shoppingSnapshot by viewModel.shoppingFlow.collectAsState(initial = ShoppingSnapshot(configured = settings.isConfigured))
  val vocabularySnapshot by viewModel.vocabularyFlow.collectAsState(initial = VocabularySnapshot(configured = settings.isConfigured))
  val messageSnapshot by viewModel.messageFlow.collectAsState(initial = MessageSnapshot(configured = settings.isConfigured))
  val inboxSnapshot by viewModel.inboxFlow.collectAsState(initial = InboxSnapshot(configured = settings.isConfigured))
  val calendarSnapshot = viewModel.calendarSnapshot
  val backStackEntry by navController.currentBackStackEntryAsState()
  val currentDestination = destinationForRoute(backStackEntry?.destination?.route)
  var captureKind by remember { mutableStateOf(CaptureKind.TASK) }
  var captureOpen by remember { mutableStateOf(false) }
  var initialRefreshDone by remember { mutableStateOf(false) }

  LaunchedEffect(initialScreen, initialItemId, initialRequestVersion) {
    val destination = destinationForRoute(initialScreen)
    if (initialScreen != null || initialRequestVersion > 0) {
      navController.navigate(destination.route) {
        popUpTo(navController.graph.findStartDestination().id) { saveState = true }
        launchSingleTop = true
        restoreState = true
      }
    }
  }

  LaunchedEffect(settings.isConfigured) {
    if (settings.isConfigured && !initialRefreshDone) {
      initialRefreshDone = true
      viewModel.refreshInitial()
    }
  }

  fun openCapture(kind: CaptureKind = captureKindFor(currentDestination)) {
    captureKind = kind
    captureOpen = true
  }

  if (captureOpen) {
    CaptureSheet(
      initialKind = captureKind,
      error = viewModel.captureError,
      busy = false,
      onDismiss = { captureOpen = false },
      onAddTask = {
        viewModel.addTask(it)
        captureOpen = !viewModel.lastCaptureSaved
      },
      onAddShopping = { name, category, quantity ->
        viewModel.addShoppingItem(name, category, quantity)
        captureOpen = !viewModel.lastCaptureSaved
      },
      onAddVocabulary = { term, languageCode, category, context ->
        viewModel.addVocabularyEntry(term, languageCode, category, context)
        captureOpen = !viewModel.lastCaptureSaved
      },
      onSendChat = {
        viewModel.sendChat(it)
        captureOpen = !viewModel.lastCaptureSaved
        navController.navigate(Destination.CHAT.route) {
          launchSingleTop = true
        }
      }
    )
  }

  BoxWithConstraints(modifier = Modifier.fillMaxSize()) {
    val wide = maxWidth >= 720.dp
    Row(modifier = Modifier.fillMaxSize()) {
      if (wide) {
        RyanOsNavigationRail(
          currentDestination = currentDestination,
          onNavigate = { destination ->
            navController.navigate(destination.route) {
              popUpTo(navController.graph.findStartDestination().id) { saveState = true }
              launchSingleTop = true
              restoreState = true
            }
          }
        )
      }
      Scaffold(
        topBar = {
          TopAppBar(
            title = {
              Column {
                Text(currentDestination.label)
                if (viewModel.busyLabel != null) {
                  Text(
                    text = viewModel.busyLabel.orEmpty(),
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                  )
                }
              }
            },
            actions = {
              IconButton(onClick = { viewModel.refreshInitial() }) {
                Icon(Icons.Filled.Refresh, contentDescription = "Refresh")
              }
              IconButton(
                onClick = {
                  navController.navigate(Destination.SETTINGS.route) {
                    launchSingleTop = true
                  }
                }
              ) {
                Icon(Icons.Filled.Settings, contentDescription = "Settings")
              }
            }
          )
        },
        bottomBar = {
          if (!wide) {
            RyanOsNavigationBar(
              currentDestination = currentDestination,
              onNavigate = { destination ->
                navController.navigate(destination.route) {
                  popUpTo(navController.graph.findStartDestination().id) { saveState = true }
                  launchSingleTop = true
                  restoreState = true
                }
              }
            )
          }
        },
        floatingActionButton = {
          if (
            currentDestination != Destination.SETTINGS &&
            currentDestination != Destination.INBOX &&
            currentDestination != Destination.CALENDAR
          ) {
            if (wide) {
              ExtendedFloatingActionButton(
                onClick = { openCapture() },
                icon = { Icon(Icons.Filled.Add, contentDescription = null) },
                text = { Text("Add") }
              )
            } else {
              FloatingActionButton(onClick = { openCapture() }) {
                Icon(Icons.Filled.Add, contentDescription = "Add")
              }
            }
          }
        }
      ) { padding ->
        NavHost(
          navController = navController,
          startDestination = destinationForRoute(initialScreen).route,
          modifier = Modifier
            .fillMaxSize()
            .padding(padding)
        ) {
          composable(Destination.MORE.route) {
            LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
              item { QuickLinksSection() }
              item { CaptureOutboxSection() }
              item { WidgetViewsSection(todoSnapshot) }
              items(listOf(Destination.SHOPPING, Destination.VOCABULARY, Destination.CHAT, Destination.SETTINGS)) { destination ->
                OutlinedButton(onClick = { navController.navigate(destination.route) }, modifier = Modifier.fillMaxWidth()) {
                  Text(destination.label)
                }
              }
            }
          }
          composable(Destination.TODAY.route) {
            TodayScreen(
              plan = dailyPlan, todoSnapshot = todoSnapshot, statusText = viewModel.statusText,
              busy = viewModel.busy, onRefresh = viewModel::refreshTasks,
              onToggle = { viewModel.toggleFocusItem(it, dailyPlan.date) },
              onToggleDay = viewModel::toggleFocusItem, onToggleStar = viewModel::toggleStar,
              onDelete = viewModel::deleteTask, onAddTask = { openCapture(CaptureKind.TASK) },
              onOpenSettings = { navController.navigate(Destination.SETTINGS.route) }
            )
          }
          composable(Destination.TASKS.route) {
            androidx.compose.runtime.key(initialRequestVersion) {
            TasksScreen(
              initialItemId = initialItemId,
              plan = dailyPlan,
              tasks = taskList,
              todoSnapshot = todoSnapshot,
              detailsByItemId = viewModel.itemDetails,
              statusText = viewModel.statusText,
              busy = viewModel.busy,
              onRefresh = viewModel::refreshTasks,
              onLoadMore = viewModel::loadMoreTasks,
              onLoadDetails = viewModel::loadItemDetails,
              onToggle = { item -> viewModel.toggleFocusItem(item, dailyPlan.date) },
              onToggleDay = viewModel::toggleFocusItem,
              onToggleStar = viewModel::toggleStar,
              onDelete = viewModel::deleteTask,
              onUpdateSummary = viewModel::updateItemSummary,
              onAddProgressNote = viewModel::addProgressNote,
              onUpdateProgressNote = viewModel::updateProgressNote,
              onDeleteProgressNote = viewModel::deleteProgressNote,
              onAddChecklistItem = viewModel::addChecklistItem,
              onUpdateChecklistItem = viewModel::updateChecklistItem,
              onCheckChecklistItem = viewModel::checkChecklistItem,
              onDeleteChecklistItem = viewModel::deleteChecklistItem,
              onAddTask = { openCapture(CaptureKind.TASK) },
              onOpenSettings = {
                navController.navigate(Destination.SETTINGS.route) {
                  launchSingleTop = true
                }
              }
            )
            }
          }
          composable(Destination.INBOX.route) {
            InboxScreen(
              snapshot = inboxSnapshot,
              busy = viewModel.busy,
              statusText = viewModel.statusText,
              onRefresh = viewModel::refreshInbox,
              onEmailAction = viewModel::actOnEmailProposal,
              onEmailSenderPreference = viewModel::setEmailSenderPreference,
              onOpportunityAction = viewModel::actOnOpportunityProposal,
              onOpenSettings = {
                navController.navigate(Destination.SETTINGS.route) {
                  launchSingleTop = true
                }
              }
            )
          }
          composable(Destination.CALENDAR.route) {
            CalendarScreen(
              initialItemId = initialItemId,
              snapshot = calendarSnapshot,
              busy = viewModel.busy,
              statusText = viewModel.statusText,
              onRefresh = viewModel::refreshCalendar,
              onGenerate = viewModel::generateCalendarPlan,
              onSelectDate = viewModel::selectCalendarDate,
              onPublish = viewModel::publishCalendarPlan,
              onOpenSettings = {
                navController.navigate(Destination.SETTINGS.route) {
                  launchSingleTop = true
                }
              }
            )
          }
          composable(Destination.SHOPPING.route) {
            androidx.compose.runtime.key(initialRequestVersion) {
            ShoppingScreen(
              initialItemId = initialItemId,
              snapshot = shoppingSnapshot,
              busy = viewModel.busy,
              statusText = viewModel.statusText,
              onRefresh = viewModel::refreshShopping,
              onAdd = viewModel::addShoppingItem,
              onToggle = viewModel::toggleShoppingItem,
              onEdit = viewModel::editShoppingItem,
              onSetStaple = viewModel::setShoppingStaple
            )
            }
          }
          composable(Destination.VOCABULARY.route) {
            androidx.compose.runtime.key(initialRequestVersion) {
            VocabularyScreen(
              initialItemId = initialItemId,
              snapshot = vocabularySnapshot,
              busy = viewModel.busy,
              statusText = viewModel.statusText,
              onRefresh = viewModel::refreshVocabulary,
              onAdd = viewModel::addVocabularyEntry,
              onEdit = viewModel::editVocabularyEntry
            )
            }
          }
          composable(Destination.CHAT.route) {
            ChatScreen(
              snapshot = messageSnapshot,
              busy = viewModel.busy,
              statusText = viewModel.statusText,
              onRefresh = viewModel::refreshMessages,
              onSend = viewModel::sendChat
            )
          }
          composable(Destination.SETTINGS.route) {
            SettingsScreen(
              settings = settings,
              androidUpdateStatus = viewModel.androidUpdateStatus,
              busy = viewModel.busy,
              statusText = viewModel.statusText,
              canPinWidgets = viewModel.repository.canRequestPinWidgets(),
              onSave = viewModel::saveSettings,
              onSignIn = viewModel::signIn,
              onSignOut = viewModel::signOut,
              onCheckAndroidUpdate = viewModel::checkAndroidUpdate,
              onRefreshWidgets = viewModel::refreshWidgetCaches,
              onPinWidget = viewModel::requestPinWidget
            )
          }
        }
      }
    }
  }
}

@Composable
private fun RyanOsNavigationBar(
  currentDestination: Destination,
  onNavigate: (Destination) -> Unit
) {
  NavigationBar {
    listOf(Destination.TODAY, Destination.TASKS, Destination.CALENDAR, Destination.INBOX, Destination.MORE).forEach { destination ->
      NavigationBarItem(
        selected = destination == currentDestination,
        onClick = { onNavigate(destination) },
        icon = { Icon(destination.icon, contentDescription = null) },
        label = { Text(destination.label) }
      )
    }
  }
}

@Composable
private fun RyanOsNavigationRail(
  currentDestination: Destination,
  onNavigate: (Destination) -> Unit
) {
  NavigationRail {
    Spacer(Modifier.height(12.dp))
    Destination.entries.forEach { destination ->
      NavigationRailItem(
        selected = destination == currentDestination,
        onClick = { onNavigate(destination) },
        icon = { Icon(destination.icon, contentDescription = null) },
        label = { Text(destination.label) }
      )
    }
  }
}

@Composable
private fun CalendarScreen(
  initialItemId: String? = null,
  snapshot: CalendarSnapshot,
  busy: Boolean,
  statusText: String,
  onRefresh: () -> Unit,
  onGenerate: () -> Unit,
  onSelectDate: (String) -> Unit,
  onPublish: () -> Unit,
  onOpenSettings: () -> Unit
) {
  var confirmPublish by remember { mutableStateOf(false) }
  val agenda = (snapshot.events + snapshot.blocks).sortedBy { it.startAt }.sortedBy { if (it.id == initialItemId) 0 else 1 }

  if (confirmPublish) {
    AlertDialog(
      onDismissRequest = { confirmPublish = false },
      icon = { Icon(Icons.Filled.Event, contentDescription = null) },
      title = { Text("Publish this schedule?") },
      text = { Text("Draft time blocks will be added to your selected Google Calendar.") },
      confirmButton = {
        TextButton(
          onClick = {
            confirmPublish = false
            onPublish()
          }
        ) {
          Text("Publish")
        }
      },
      dismissButton = {
        TextButton(onClick = { confirmPublish = false }) {
          Text("Cancel")
        }
      }
    )
  }

  LazyColumn(
    modifier = Modifier.fillMaxSize(),
    contentPadding = PaddingValues(16.dp),
    verticalArrangement = Arrangement.spacedBy(12.dp)
  ) {
    item {
      Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        val selected = runCatching { java.time.LocalDate.parse(snapshot.date) }.getOrDefault(java.time.LocalDate.now())
        OutlinedButton(enabled = !busy, onClick = { onSelectDate(selected.minusDays(1).toString()) }) { Text("Previous") }
        OutlinedButton(enabled = !busy, onClick = { onSelectDate(java.time.LocalDate.now().toString()) }) { Text("Today") }
        OutlinedButton(enabled = !busy, onClick = { onSelectDate(selected.plusDays(1).toString()) }) { Text("Next") }
      }
    }
    item {
      HeaderActions(
        title = snapshot.date.ifBlank { "Calendar" },
        subtitle = syncSubtitle(snapshot.lastSyncedAt, snapshot.error),
        primaryLabel = "Refresh",
        primaryIcon = Icons.Filled.Refresh,
        onPrimary = onRefresh,
        busy = busy
      )
    }
    item {
      StatusBanner(
        configured = snapshot.configured,
        error = snapshot.error,
        statusText = statusText,
        emptyMessage = "Connect Google Calendar in RyanOS Admin.",
        onOpenSettings = onOpenSettings
      )
    }
    if (snapshot.configured && !snapshot.enabled) {
      item {
        EmptyText("Google Calendar is disabled. Enable it from RyanOS Admin.")
      }
    }
    if (snapshot.configured && snapshot.enabled) {
      item { CalendarEditor(snapshot, onRefresh) }
      item { CalendarRulesEditor(snapshot.writableCalendars) }
      item {
        Row(
          modifier = Modifier.fillMaxWidth(),
          horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
          Button(
            enabled = !busy,
            onClick = onGenerate,
            modifier = Modifier.weight(1f)
          ) {
            Icon(Icons.Filled.Event, contentDescription = null)
            Spacer(Modifier.width(8.dp))
            Text("Build day")
          }
          if (snapshot.planId != null && snapshot.planStatus == "draft") {
            OutlinedButton(
              enabled = !busy && snapshot.blocks.isNotEmpty(),
              onClick = { confirmPublish = true },
              modifier = Modifier.weight(1f)
            ) {
              Text("Publish")
            }
          }
        }
      }
      if (snapshot.planStatus != null) {
        item {
          Text(
            text = "Schedule ${snapshot.planStatus.replaceFirstChar { it.titlecase() }}",
            style = MaterialTheme.typography.labelLarge,
            color = MaterialTheme.colorScheme.primary
          )
        }
      }
      if (agenda.isEmpty()) {
        item { EmptyText("No events or time blocks for this day.") }
      } else {
        items(agenda, key = { "${it.source}:${it.id}" }) { entry ->
          CalendarAgendaCard(entry)
        }
      }
      if (snapshot.unscheduledTasks.isNotEmpty()) {
        item {
          Text(
            text = "Not scheduled",
            style = MaterialTheme.typography.titleMedium,
            fontWeight = FontWeight.SemiBold
          )
        }
        items(snapshot.unscheduledTasks, key = { "unscheduled:${it.id}" }) { task ->
          Column(
            modifier = Modifier
              .fillMaxWidth()
              .padding(vertical = 4.dp)
          ) {
            Text(
              text = task.title,
              style = MaterialTheme.typography.bodyLarge,
              maxLines = 2,
              overflow = TextOverflow.Ellipsis
            )
            Text(
              text = listOfNotNull(
                task.priority.replaceFirstChar { it.titlecase() },
                task.dueAt?.let { "Due ${shortDateTime(it)}" }
              ).joinToString(" · "),
              style = MaterialTheme.typography.bodySmall,
              color = MaterialTheme.colorScheme.onSurfaceVariant
            )
          }
        }
      }
    }
  }
}

@Composable
private fun CalendarAgendaCard(entry: CalendarAgendaEntry) {
  ElevatedCard(modifier = Modifier.fillMaxWidth()) {
    Row(
      modifier = Modifier
        .fillMaxWidth()
        .padding(14.dp),
      horizontalArrangement = Arrangement.spacedBy(12.dp),
      verticalAlignment = Alignment.Top
    ) {
      Text(
        text = calendarTime(entry.startAt),
        style = MaterialTheme.typography.labelLarge,
        color = MaterialTheme.colorScheme.primary,
        modifier = Modifier.width(72.dp)
      )
      Column(
        modifier = Modifier.weight(1f),
        verticalArrangement = Arrangement.spacedBy(3.dp)
      ) {
        Text(
          text = entry.title,
          style = MaterialTheme.typography.bodyLarge,
          fontWeight = FontWeight.SemiBold,
          maxLines = 3,
          overflow = TextOverflow.Ellipsis
        )
        Text(
          text = "${calendarTime(entry.startAt)} - ${calendarTime(entry.endAt)} · ${
            if (entry.source == "plan") "Time block" else "Calendar"
          }",
          style = MaterialTheme.typography.bodySmall,
          color = MaterialTheme.colorScheme.onSurfaceVariant
        )
        entry.location?.takeIf { it.isNotBlank() }?.let { location ->
          Text(
            text = location,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis
          )
        }
        if (entry.pinned) {
          Text(
            text = "Pinned after a calendar edit",
            style = MaterialTheme.typography.labelSmall,
            color = MaterialTheme.colorScheme.tertiary
          )
        }
        entry.error?.let { error ->
          Text(
            text = error,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.error
          )
        }
      }
    }
  }
}

@Composable
private fun TasksScreen(
  initialItemId: String? = null,
  plan: DailyPlanSnapshot,
  tasks: TaskListSnapshot,
  todoSnapshot: WidgetSnapshot,
  detailsByItemId: Map<String, ItemDetailsSnapshot>,
  statusText: String,
  busy: Boolean,
  onRefresh: () -> Unit,
  onLoadMore: () -> Unit,
  onLoadDetails: (String) -> Unit,
  onToggle: (FocusItem) -> Unit,
  onToggleDay: (FocusItem, String, Boolean) -> Unit,
  onToggleStar: (FocusItem) -> Unit,
  onDelete: (FocusItem) -> Unit,
  onUpdateSummary: (String, String) -> Unit,
  onAddProgressNote: (String, String) -> Unit,
  onUpdateProgressNote: (String, String, String) -> Unit,
  onDeleteProgressNote: (String, String) -> Unit,
  onAddChecklistItem: (String, String) -> Unit,
  onUpdateChecklistItem: (String, String, String) -> Unit,
  onCheckChecklistItem: (String, String, Boolean) -> Unit,
  onDeleteChecklistItem: (String, String) -> Unit,
  onAddTask: () -> Unit,
  onOpenSettings: () -> Unit
) {
  var deleteItem by remember { mutableStateOf<FocusItem?>(null) }
  var expandedItemIds by remember { mutableStateOf(setOf<String>()) }
  var filter by remember { mutableStateOf(TaskFilter.ALL) }
  var search by remember { mutableStateOf("") }
  var scopeFilter by remember { mutableStateOf("") }
  var scopeMenu by remember { mutableStateOf(false) }

  deleteItem?.let { item ->
    AlertDialog(
      onDismissRequest = { deleteItem = null },
      icon = { Icon(Icons.Filled.Delete, contentDescription = null) },
      title = { Text("Delete task?") },
      text = {
        Text(
          text = item.title,
          maxLines = 3,
          overflow = TextOverflow.Ellipsis
        )
      },
      confirmButton = {
        TextButton(
          onClick = {
            onDelete(item)
            deleteItem = null
          }
        ) {
          Text("Delete")
        }
      },
      dismissButton = {
        TextButton(onClick = { deleteItem = null }) {
          Text("Cancel")
        }
      }
    )
  }

  LaunchedEffect(initialItemId) {
    if (initialItemId != null) {
      expandedItemIds = expandedItemIds + initialItemId
      onLoadDetails(initialItemId)
    }
  }
  val allItems = (tasks.items.ifEmpty { plan.items } + listOfNotNull(initialItemId?.let { detailsByItemId[it]?.item })).distinctBy { it.id }.sortedBy { if (it.id == initialItemId) 0 else 1 }.filter { item ->
    (scopeFilter.isBlank() || scopeFilter == item.scope?.area?.name || scopeFilter == item.scope?.project?.name) &&
    (search.isBlank() || listOfNotNull(item.title, item.scope?.area?.name, item.scope?.project?.name).any { it.contains(search, ignoreCase = true) })
  }
  val focusIds = plan.starredItems.map { it.id }.toSet()
  val visibleItems = when (filter) {
    TaskFilter.ALL -> allItems
    TaskFilter.FOCUS -> allItems.filter { it.starred || focusIds.contains(it.id) }
    TaskFilter.DUE -> allItems.filter { item ->
      val today = plan.date.ifBlank { tasks.date }
      val dueDay = item.dueAt?.let { value ->
        runCatching { java.time.Instant.parse(value).atZone(ZoneId.of(plan.timezone)).toLocalDate().toString() }.getOrDefault(value.take(10))
      }
      (dueDay != null && dueDay <= today && item.status != "done") || plan.dueItems.any { it.id == item.id }
    }
    TaskFilter.UPCOMING -> allItems.filter { it.dueAt?.take(10)?.let { date -> date > plan.date.ifBlank { tasks.date } } == true && it.status != "done" }
    TaskFilter.DONE -> allItems.filter { it.status == "done" || it.completion.completedToday }
  }

  LazyColumn(
    modifier = Modifier.fillMaxSize(),
    contentPadding = PaddingValues(16.dp),
    verticalArrangement = Arrangement.spacedBy(14.dp)
  ) {
    item {
      HeaderActions(
        title = "Tasks",
        subtitle = syncSubtitle(tasks.lastSyncedAt ?: plan.lastSyncedAt, tasks.error ?: plan.error),
        primaryLabel = "Refresh",
        primaryIcon = Icons.Filled.Refresh,
        onPrimary = onRefresh,
        busy = busy
      )
    }
    item {
      StatusBanner(
        configured = tasks.configured || plan.configured,
        error = tasks.error ?: plan.error,
        statusText = statusText,
        emptyMessage = "Connect RyanOS in Settings to load tasks.",
        onOpenSettings = onOpenSettings
      )
    }
    item { OutlinedTextField(value = search, onValueChange = { search = it }, label = { Text("Search tasks, areas, projects") }, modifier = Modifier.fillMaxWidth()) }
    item {
      TextButton(onClick = { scopeMenu = true }) { Text(scopeFilter.ifBlank { "All areas and projects" }) }
      androidx.compose.material3.DropdownMenu(expanded = scopeMenu, onDismissRequest = { scopeMenu = false }) {
        (listOf("") + tasks.items.flatMap { listOfNotNull(it.scope?.area?.name, it.scope?.project?.name) }.distinct().sorted()).forEach { value ->
          androidx.compose.material3.DropdownMenuItem(text = { Text(value.ifBlank { "All areas and projects" }) }, onClick = { scopeFilter = value; scopeMenu = false })
        }
      }
    }
    if (tasks.configured || plan.configured) {
      item {
        Row(modifier = Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
          TaskFilter.entries.forEach { candidate ->
            FilterChip(
              selected = filter == candidate,
              onClick = { filter = candidate },
              label = { Text(candidate.label) }
            )
          }
        }
      }
      if (visibleItems.isEmpty()) {
        item { EmptyText(if (filter == TaskFilter.ALL) "No open tasks." else "No tasks in this view.") }
      } else {
        items(visibleItems, key = { it.id }) { item ->
          val expanded = expandedItemIds.contains(item.id)
          FocusItemRow(
            item = item,
            dateKey = plan.date.ifBlank { tasks.date },
            expanded = expanded,
            details = detailsByItemId[item.id],
            onToggle = { onToggle(item) },
            onToggleDay = { day ->
              val completed = day.status != "completed"
              onToggleDay(item, day.date, completed)
            },
            onToggleStar = { onToggleStar(item) },
            onDelete = { deleteItem = item },
            onToggleExpanded = {
              expandedItemIds = if (expanded) expandedItemIds - item.id else expandedItemIds + item.id
              if (!expanded && detailsByItemId[item.id] == null) onLoadDetails(item.id)
            },
            onUpdateSummary = { body -> onUpdateSummary(item.id, body) },
            onAddProgressNote = { body -> onAddProgressNote(item.id, body) },
            onUpdateProgressNote = { noteId, body -> onUpdateProgressNote(item.id, noteId, body) },
            onDeleteProgressNote = { noteId -> onDeleteProgressNote(item.id, noteId) },
            onAddChecklistItem = { title -> onAddChecklistItem(item.id, title) },
            onUpdateChecklistItem = { checklistItemId, title -> onUpdateChecklistItem(item.id, checklistItemId, title) },
            onCheckChecklistItem = { checklistItemId, checked -> onCheckChecklistItem(item.id, checklistItemId, checked) },
            onDeleteChecklistItem = { checklistItemId -> onDeleteChecklistItem(item.id, checklistItemId) }
          )
        }
      }
      if (tasks.hasMore) {
        item {
          OutlinedButton(
            enabled = !busy,
            onClick = onLoadMore,
            modifier = Modifier.fillMaxWidth()
          ) {
            Text("Load more tasks")
          }
        }
      }
      item {
        WidgetPreviewCard(todoSnapshot = todoSnapshot, onAddTask = onAddTask)
      }
    }
  }
}

@Composable
private fun TodayScreen(
  plan: DailyPlanSnapshot,
  todoSnapshot: WidgetSnapshot,
  statusText: String,
  busy: Boolean,
  onRefresh: () -> Unit,
  onToggle: (FocusItem) -> Unit,
  onToggleDay: (FocusItem, String, Boolean) -> Unit,
  onToggleStar: (FocusItem) -> Unit,
  onDelete: (FocusItem) -> Unit,
  onAddTask: () -> Unit,
  onOpenSettings: () -> Unit
) {
  var deleteItem by remember { mutableStateOf<FocusItem?>(null) }

  deleteItem?.let { item ->
    AlertDialog(
      onDismissRequest = { deleteItem = null },
      icon = { Icon(Icons.Filled.Delete, contentDescription = null) },
      title = { Text("Delete task?") },
      text = {
        Text(
          text = item.title,
          maxLines = 3,
          overflow = TextOverflow.Ellipsis
        )
      },
      confirmButton = {
        TextButton(
          onClick = {
            onDelete(item)
            deleteItem = null
          }
        ) {
          Text("Delete")
        }
      },
      dismissButton = {
        TextButton(onClick = { deleteItem = null }) {
          Text("Cancel")
        }
      }
    )
  }

  LazyColumn(
    modifier = Modifier.fillMaxSize(),
    contentPadding = PaddingValues(16.dp),
    verticalArrangement = Arrangement.spacedBy(14.dp)
  ) {
    item {
      HeaderActions(
        title = if (plan.date.isBlank()) "Today" else formatDateLabel(plan.date),
        subtitle = syncSubtitle(plan.lastSyncedAt, plan.error),
        primaryLabel = "Refresh",
        primaryIcon = Icons.Filled.Refresh,
        onPrimary = onRefresh,
        busy = busy
      )
    }
    item {
      StatusBanner(
        configured = plan.configured,
        error = plan.error,
        statusText = statusText,
        emptyMessage = "Connect RyanOS in Settings to load today.",
        onOpenSettings = onOpenSettings
      )
    }
    item { QuickLinksSection() }
              item { CaptureOutboxSection() }
    if (plan.configured) {
      val focusItems = plan.starredItems
      item {
        FocusSection(
          title = "Focus",
          items = focusItems,
          dateKey = plan.date,
          emptyText = "No focus items yet.",
          onToggle = onToggle,
          onToggleDay = onToggleDay,
          onToggleStar = onToggleStar,
          onDelete = { deleteItem = it }
        )
      }
      item {
        FocusSection(
          title = "Due and recurring",
          items = plan.dueItems.filterNot { candidate -> focusItems.any { it.id == candidate.id } }.take(8),
          dateKey = plan.date,
          emptyText = "Nothing else needs attention.",
          onToggle = onToggle,
          onToggleDay = onToggleDay,
          onToggleStar = onToggleStar,
          onDelete = { deleteItem = it }
        )
      }
      item {
        FocusSection(
          title = "All tasks",
          items = plan.items.take(12),
          dateKey = plan.date,
          emptyText = "No open tasks.",
          onToggle = onToggle,
          onToggleDay = onToggleDay,
          onToggleStar = onToggleStar,
          onDelete = { deleteItem = it }
        )
      }
      item {
        WidgetPreviewCard(todoSnapshot = todoSnapshot, onAddTask = onAddTask)
      }
    }
  }
}

@Composable
private fun InboxScreen(
  snapshot: InboxSnapshot,
  busy: Boolean,
  statusText: String,
  onRefresh: () -> Unit,
  onEmailAction: (String, String) -> Unit,
  onEmailSenderPreference: (String, String?) -> Unit,
  onOpportunityAction: (String, String) -> Unit,
  onOpenSettings: () -> Unit
) {
  val actionableEmailProposals = snapshot.emailProposals.filter { it.triageOutcome != "maybe" }
  val maybeEmailProposals = snapshot.emailProposals
    .filter { it.triageOutcome == "maybe" }
    .sortedByDescending { it.confidence ?: 0 }
  var showMaybeEmail by remember { mutableStateOf(false) }
  LazyColumn(
    modifier = Modifier.fillMaxSize(),
    contentPadding = PaddingValues(16.dp),
    verticalArrangement = Arrangement.spacedBy(14.dp)
  ) {
    item {
      HeaderActions(
        title = "Inbox",
        subtitle = syncSubtitle(snapshot.lastSyncedAt, snapshot.error),
        primaryLabel = "Refresh",
        primaryIcon = Icons.Filled.Refresh,
        onPrimary = onRefresh,
        busy = busy
      )
    }
    item {
      StatusBanner(
        configured = snapshot.configured,
        error = snapshot.error,
        statusText = statusText,
        emptyMessage = "Connect RyanOS in Settings to load proposed tasks.",
        onOpenSettings = onOpenSettings
      )
    }
    if (snapshot.configured) {
      item {
        CodexAutomationCard(
          status = snapshot.codexStatus,
          onOpenSettings = onOpenSettings
        )
      }
      item {
        SectionTitle("Email proposals", actionableEmailProposals.size.takeIf { it > 0 }?.toString())
      }
      if (actionableEmailProposals.isEmpty() && maybeEmailProposals.isEmpty()) {
        item { EmptyText("No proposed email tasks.") }
      } else {
        items(actionableEmailProposals, key = { it.id }) { proposal ->
          EmailProposalRow(
            proposal = proposal,
            busy = busy,
            onAccept = { onEmailAction(proposal.id, "accept") },
            onReject = { onEmailAction(proposal.id, "reject") },
            onSenderPreference = { disposition -> onEmailSenderPreference(proposal.id, disposition) }
          )
        }
        if (maybeEmailProposals.isNotEmpty()) {
          item {
            OutlinedButton(onClick = { showMaybeEmail = !showMaybeEmail }, modifier = Modifier.fillMaxWidth()) {
              Text(if (showMaybeEmail) "Hide maybe actionable" else "Maybe actionable (${maybeEmailProposals.size})")
            }
          }
          if (showMaybeEmail) {
            items(maybeEmailProposals, key = { "maybe:${it.id}" }) { proposal ->
              EmailProposalRow(
                proposal = proposal,
                busy = busy,
                onAccept = { onEmailAction(proposal.id, "accept") },
                onReject = { onEmailAction(proposal.id, "reject") },
                onSenderPreference = { disposition -> onEmailSenderPreference(proposal.id, disposition) }
              )
            }
          }
        }
      }
      item {
        SectionTitle("Automation proposals", snapshot.opportunityProposals.size.takeIf { it > 0 }?.toString())
      }
      if (snapshot.opportunityProposals.isEmpty()) {
        item {
          EmptyText(
            if (snapshot.codexStatus?.ready == false) {
              "Automation sources are not set up yet."
            } else {
              "No proposed automation tasks."
            }
          )
        }
      } else {
        items(snapshot.opportunityProposals, key = { it.id }) { proposal ->
          OpportunityProposalRow(
            proposal = proposal,
            busy = busy,
            onAccept = { onOpportunityAction(proposal.id, "accept") },
            onReject = { onOpportunityAction(proposal.id, "reject") }
          )
        }
      }
    }
  }
}

@Composable
private fun CodexAutomationCard(
  status: com.ryanos.android.data.CodexAutomationStatus?,
  onOpenSettings: () -> Unit
) {
  ElevatedCard {
    Column(
      modifier = Modifier.padding(14.dp),
      verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
      Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
      ) {
        Column(modifier = Modifier.weight(1f)) {
          Text(
            text = "Automation sources",
            style = MaterialTheme.typography.titleMedium,
            fontWeight = FontWeight.SemiBold
          )
          Text(
            text = when {
              status == null -> "Status has not loaded yet."
              !status.configured -> "Not configured."
              !status.enabled -> "Disabled."
              !status.ready -> "Needs setup."
              else -> "Ready."
            },
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
          )
        }
        OutlinedButton(onClick = onOpenSettings) {
          Icon(Icons.Filled.Settings, contentDescription = null)
          Spacer(Modifier.width(6.dp))
          Text("Settings")
        }
      }
      if (status != null) {
        val meta = listOfNotNull(
          "${status.proposedCount} proposed",
          status.sourceCount.takeIf { it > 0 }?.let { "$it sources" },
          shortDateTime(status.lastIngestAt)?.let { "last ingest $it" }
        ).joinToString(" / ")
        if (meta.isNotBlank()) {
          Text(
            text = meta,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
          )
        }
        status.warnings.take(2).forEach { warning ->
          Text(
            text = warning,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.error
          )
        }
      }
    }
  }
}

@Composable
private fun EmailProposalRow(
  proposal: EmailProposal,
  busy: Boolean,
  onAccept: () -> Unit,
  onReject: () -> Unit,
  onSenderPreference: (String?) -> Unit
) {
  val uriHandler = LocalUriHandler.current
  var confirmNever by remember { mutableStateOf(false) }
  ElevatedCard {
    Column(
      modifier = Modifier.padding(14.dp),
      verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
      Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.Top
      ) {
        Column(modifier = Modifier.weight(1f)) {
          Text(
            text = proposal.title,
            style = MaterialTheme.typography.titleMedium,
            fontWeight = FontWeight.SemiBold,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis
          )
          Text(
            text = listOfNotNull(
              proposal.actionType.takeIf { it.isNotBlank() },
              proposal.priority.takeIf { it.isNotBlank() },
              proposal.dueAt?.take(10),
              proposal.confidence?.let { "$it% confidence" }
            ).joinToString(" / "),
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.primary,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
          )
        }
        ProposalActions(
          busy = busy,
          acceptDescription = "Accept email proposal",
          rejectDescription = "Reject email proposal",
          onAccept = onAccept,
          onReject = onReject
        )
      }
      ProposalContextLine(
        primary = proposal.subject,
        secondary = listOfNotNull(proposal.sender, proposal.accountLabel, shortDateTime(proposal.occurredAt)).joinToString(" / ")
      )
      ProposalBodyText(proposal.body ?: proposal.sourceSummary ?: proposal.rationale)
      proposal.draftReplyText?.takeIf { it.isNotBlank() }?.let {
        Text(
          text = "Draft reply: $it",
          style = MaterialTheme.typography.bodySmall,
          color = MaterialTheme.colorScheme.onSurfaceVariant,
          maxLines = 3,
          overflow = TextOverflow.Ellipsis
        )
      }
      proposal.initialProgressNote?.takeIf { it.isNotBlank() }?.let {
        Text(
          text = "Progress: $it",
          style = MaterialTheme.typography.bodySmall,
          color = MaterialTheme.colorScheme.onSurfaceVariant,
          maxLines = 2,
          overflow = TextOverflow.Ellipsis
        )
      }
      if (proposal.checklistItems.isNotEmpty()) {
        Text(
          text = proposal.checklistItems.joinToString("\n") { "- $it" },
          style = MaterialTheme.typography.bodySmall,
          color = MaterialTheme.colorScheme.onSurfaceVariant,
          maxLines = 5,
          overflow = TextOverflow.Ellipsis
        )
      }
      Column {
        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
          TextButton(enabled = !busy, onClick = { onSenderPreference("likely") }) {
            Text("Usually actionable")
          }
          TextButton(enabled = !busy, onClick = { confirmNever = true }) {
            Text("Never suggest")
          }
        }
        if (proposal.senderPreference != null) {
          TextButton(enabled = !busy, onClick = { onSenderPreference(null) }) {
            Text("Remove rule")
          }
        }
      }
      proposal.sourceUrl?.let { url ->
        TextButton(onClick = { uriHandler.openUri(url) }) {
          Text("Open source")
        }
      }
    }
  }
  if (confirmNever) {
    AlertDialog(
      onDismissRequest = { confirmNever = false },
      title = { Text("Never suggest this sender?") },
      text = { Text("Future messages from ${proposal.senderAddress ?: proposal.sender ?: "this sender"} will be skipped. This proposal will also be rejected.") },
      confirmButton = {
        TextButton(onClick = { confirmNever = false; onSenderPreference("never") }) { Text("Never suggest") }
      },
      dismissButton = { TextButton(onClick = { confirmNever = false }) { Text("Cancel") } }
    )
  }
}

@Composable
private fun OpportunityProposalRow(
  proposal: OpportunityProposal,
  busy: Boolean,
  onAccept: () -> Unit,
  onReject: () -> Unit
) {
  val uriHandler = LocalUriHandler.current
  ElevatedCard {
    Column(
      modifier = Modifier.padding(14.dp),
      verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
      Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.Top
      ) {
        Column(modifier = Modifier.weight(1f)) {
          Text(
            text = proposal.title,
            style = MaterialTheme.typography.titleMedium,
            fontWeight = FontWeight.SemiBold,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis
          )
          Text(
            text = listOfNotNull(
              proposal.automationSource?.name?.takeIf { it.isNotBlank() },
              projectLabel(proposal.automationSource?.projectSlug ?: proposal.projectSlug).takeIf { it.isNotBlank() },
              proposal.automationSource?.platform?.takeIf { it.isNotBlank() },
              proposal.fit.takeIf { it.isNotBlank() },
              proposal.priority.takeIf { it.isNotBlank() },
              proposal.rating?.let { "rating ${"%.1f".format(it)}" },
              proposal.decisionBy?.take(10),
              proposal.dueAt?.take(10)
            ).joinToString(" / "),
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.primary,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis
          )
        }
        ProposalActions(
          busy = busy,
          acceptDescription = "Accept automation proposal",
          rejectDescription = "Reject automation proposal",
          onAccept = onAccept,
          onReject = onReject
        )
      }
      ProposalBodyText(
        proposal.descriptionMarkdown
          ?: proposal.recommendedAction
          ?: proposal.summary
          ?: proposal.sourceSummary
          ?: proposal.rationale
      )
      ProposalContextLine(
        primary = proposal.sourceTitle,
        secondary = listOfNotNull(proposal.valueEstimate, shortDateTime(proposal.occurredAt)).joinToString(" / ")
      )
      val sourceLinks = proposalLinks(proposal)
      if (sourceLinks.isNotEmpty()) {
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
          sourceLinks.take(3).forEachIndexed { index, link ->
            TextButton(onClick = { uriHandler.openUri(link.url) }) {
              Text(link.label?.takeIf { it.isNotBlank() } ?: "Source ${index + 1}")
            }
          }
        }
      }
    }
  }
}

private fun proposalLinks(proposal: OpportunityProposal): List<ProposalSourceLink> {
  val seen = linkedSetOf<String>()
  val links = mutableListOf<ProposalSourceLink>()
  proposal.sourceLinks.forEach { link ->
    if (link.url.isNotBlank() && seen.add(link.url)) links.add(link)
  }
  buildList {
    proposal.sourceUrl?.let { add(it) }
    addAll(proposal.sourceUrls)
  }.forEach { url ->
    if (url.isNotBlank() && seen.add(url)) {
      links.add(ProposalSourceLink(label = if (links.isEmpty()) "Primary source" else "Source ${links.size + 1}", url = url, type = null))
    }
  }
  return links
}

@Composable
private fun ProposalActions(
  busy: Boolean,
  acceptDescription: String,
  rejectDescription: String,
  onAccept: () -> Unit,
  onReject: () -> Unit
) {
  Row(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
    IconButton(enabled = !busy, onClick = onReject) {
      Icon(Icons.Filled.Close, contentDescription = rejectDescription)
    }
    IconButton(enabled = !busy, onClick = onAccept) {
      Icon(
        Icons.Filled.CheckCircle,
        contentDescription = acceptDescription,
        tint = MaterialTheme.colorScheme.primary
      )
    }
  }
}

@Composable
private fun ProposalBodyText(text: String?) {
  if (text.isNullOrBlank()) return
  Text(
    text = text,
    style = MaterialTheme.typography.bodyMedium,
    color = MaterialTheme.colorScheme.onSurface,
    maxLines = 4,
    overflow = TextOverflow.Ellipsis
  )
}

@Composable
private fun ProposalContextLine(primary: String?, secondary: String?) {
  val text = listOfNotNull(
    primary?.takeIf { it.isNotBlank() },
    secondary?.takeIf { it.isNotBlank() }
  ).joinToString(" / ")
  if (text.isBlank()) return
  Text(
    text = text,
    style = MaterialTheme.typography.bodySmall,
    color = MaterialTheme.colorScheme.onSurfaceVariant,
    maxLines = 2,
    overflow = TextOverflow.Ellipsis
  )
}

@Composable
private fun FocusSection(
  title: String,
  items: List<FocusItem>,
  dateKey: String,
  emptyText: String,
  onToggle: (FocusItem) -> Unit,
  onToggleDay: (FocusItem, String, Boolean) -> Unit,
  onToggleStar: (FocusItem) -> Unit,
  onDelete: (FocusItem) -> Unit
) {
  Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
    SectionTitle(title, if (items.isEmpty()) null else items.size.toString())
    if (items.isEmpty()) {
      EmptyText(emptyText)
    } else {
      items.forEach { item ->
        FocusItemRow(
          item = item,
          dateKey = dateKey,
          onToggle = { onToggle(item) },
          onToggleDay = { day ->
            val completed = day.status != "completed"
            onToggleDay(item, day.date, completed)
          },
          onToggleStar = { onToggleStar(item) },
          onDelete = { onDelete(item) }
        )
      }
    }
  }
}

@Composable
private fun FocusItemRow(
  item: FocusItem,
  dateKey: String,
  onToggle: () -> Unit,
  onToggleDay: (FocusRecurrenceDay) -> Unit,
  onToggleStar: () -> Unit,
  onDelete: () -> Unit,
  expanded: Boolean = false,
  details: ItemDetailsSnapshot? = null,
  onToggleExpanded: () -> Unit = {},
  onUpdateSummary: (String) -> Unit = {},
  onAddProgressNote: (String) -> Unit = {},
  onUpdateProgressNote: (String, String) -> Unit = { _, _ -> },
  onDeleteProgressNote: (String) -> Unit = {},
  onAddChecklistItem: (String) -> Unit = {},
  onUpdateChecklistItem: (String, String) -> Unit = { _, _ -> },
  onCheckChecklistItem: (String, Boolean) -> Unit = { _, _ -> },
  onDeleteChecklistItem: (String) -> Unit = {}
) {
  val checked = item.checkedFor(dateKey)
  ElevatedCard(
    colors = CardDefaults.elevatedCardColors(
      containerColor = if (checked) {
        MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.55f)
      } else {
        MaterialTheme.colorScheme.surface
      }
    )
  ) {
    Column(
      modifier = Modifier.padding(12.dp),
      verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
      Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp)
      ) {
        IconButton(onClick = onToggle) {
          Icon(
            imageVector = if (checked) Icons.Filled.Undo else Icons.Outlined.RadioButtonUnchecked,
            contentDescription = if (checked) "Undo" else "Mark done",
            tint = if (checked) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant
          )
        }
        Column(modifier = Modifier.weight(1f)) {
          Text(
            text = item.title,
            style = MaterialTheme.typography.bodyLarge,
            fontWeight = if (checked) FontWeight.Normal else FontWeight.SemiBold,
            textDecoration = if (checked) TextDecoration.LineThrough else TextDecoration.None,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis
          )
          TaskMeta(item)
        }
        IconButton(onClick = onToggleStar) {
          Icon(
            imageVector = if (item.starred) Icons.Filled.Star else Icons.Outlined.StarBorder,
            contentDescription = if (item.starred) "Unstar" else "Star",
            tint = if (item.starred) Color(0xFFB45309) else MaterialTheme.colorScheme.onSurfaceVariant
          )
        }
        IconButton(onClick = onDelete) {
          Icon(
            imageVector = Icons.Filled.Delete,
            contentDescription = "Delete",
            tint = MaterialTheme.colorScheme.onSurfaceVariant
          )
        }
      }
      ScopeChips(item.scope)
      if (item.recurrence != null) {
        Row(
          horizontalArrangement = Arrangement.spacedBy(6.dp),
          verticalAlignment = Alignment.CenterVertically
        ) {
          item.recurrence.week.days.takeLast(7).forEach { day ->
            val dayChecked = day.status == "completed"
            FilterChip(
              selected = dayChecked,
              onClick = { onToggleDay(day) },
              label = {
                Text(
                  text = recurrenceDayLabel(day),
                  maxLines = 1
                )
              },
              leadingIcon = if (dayChecked) {
                { Icon(Icons.Filled.CheckCircle, contentDescription = null) }
              } else {
                null
              }
            )
          }
        }
      }
      if (item.checklist.total > 0 || item.progress.count > 0) {
        Text(
          text = listOfNotNull(
            if (item.checklist.total > 0) "${item.checklist.completed}/${item.checklist.total} checklist" else null,
            if (item.progress.count > 0) "${item.progress.count} notes" else null
          ).joinToString(" / "),
          style = MaterialTheme.typography.labelMedium,
          color = MaterialTheme.colorScheme.onSurfaceVariant
        )
      }
      TextButton(onClick = onToggleExpanded) {
        Text(if (expanded) "Hide details" else "Details")
      }
      if (expanded) {
        TaskControls(item)
        LinkTagButton(itemId = item.id, title = item.title)
        if (item.recurrence != null) AdherenceReport(item.id)
        TaskDetailsContent(
          item = item,
          details = details,
          onAddProgressNote = onAddProgressNote,
          onUpdateSummary = onUpdateSummary,
          onUpdateProgressNote = onUpdateProgressNote,
          onDeleteProgressNote = onDeleteProgressNote,
          onAddChecklistItem = onAddChecklistItem,
          onUpdateChecklistItem = onUpdateChecklistItem,
          onCheckChecklistItem = onCheckChecklistItem,
          onDeleteChecklistItem = onDeleteChecklistItem
        )
      }
    }
  }
}

@Composable
private fun TaskDetailsContent(
  item: FocusItem,
  details: ItemDetailsSnapshot?,
  onUpdateSummary: (String) -> Unit,
  onAddProgressNote: (String) -> Unit,
  onUpdateProgressNote: (String, String) -> Unit,
  onDeleteProgressNote: (String) -> Unit,
  onAddChecklistItem: (String) -> Unit,
  onUpdateChecklistItem: (String, String) -> Unit,
  onCheckChecklistItem: (String, Boolean) -> Unit,
  onDeleteChecklistItem: (String) -> Unit
) {
  val detailItem = details?.item
  val summary = detailItem?.body?.trim() ?: item.body?.trim().orEmpty()
  val notes = details?.progressNotes ?: item.progress.latest
  val checklistItems = details?.checklistItems ?: item.checklist.items
  var summaryDraft by remember(item.id, summary) { mutableStateOf(summary) }
  var editingSummary by remember(item.id) { mutableStateOf(false) }
  var noteDraft by remember(item.id) { mutableStateOf("") }
  var checklistDraft by remember(item.id) { mutableStateOf("") }
  var addingNote by remember(item.id) { mutableStateOf(false) }
  var addingChecklistItem by remember(item.id) { mutableStateOf(false) }

  Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
    if (details?.error != null) {
      Text(
        text = details.error,
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.error
      )
    } else if (details == null) {
      Text(
        text = "Loading details...",
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant
      )
    }

    if (summary.isNotBlank() || editingSummary) {
      DetailSectionTitle("Summary")
      if (editingSummary) {
        OutlinedTextField(
          value = summaryDraft,
          onValueChange = { summaryDraft = it },
          modifier = Modifier.fillMaxWidth(),
          minLines = 2,
          maxLines = 5,
          placeholder = { Text("Add a short task summary") }
        )
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
          Button(
            enabled = summaryDraft.trim().isNotBlank(),
            onClick = {
              onUpdateSummary(summaryDraft)
              editingSummary = false
            }
          ) {
            Text("Save")
          }
          TextButton(onClick = {
            summaryDraft = summary
            editingSummary = false
          }) {
            Text("Cancel")
          }
        }
      } else {
        Text(
          text = summary,
          style = MaterialTheme.typography.bodyMedium,
          color = MaterialTheme.colorScheme.onSurface
        )
        TextButton(onClick = { editingSummary = true }) {
          Text("Edit summary")
        }
      }
    }

    if (notes.isNotEmpty()) {
      DetailSectionTitle("Progress")
      notes.forEach { note ->
        ProgressNoteRow(
          note = note,
          onSave = { body -> onUpdateProgressNote(note.id, body) },
          onDelete = { onDeleteProgressNote(note.id) }
        )
      }
    }
    if (addingNote) {
      OutlinedTextField(
        value = noteDraft,
        onValueChange = { noteDraft = it },
        modifier = Modifier.fillMaxWidth(),
        minLines = 1,
        maxLines = 3,
        placeholder = { Text("Add progress note") }
      )
      Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        TextButton(
          enabled = noteDraft.trim().isNotBlank(),
          onClick = {
            onAddProgressNote(noteDraft)
            noteDraft = ""
            addingNote = false
          }
        ) {
          Text("Save note")
        }
        TextButton(onClick = {
          noteDraft = ""
          addingNote = false
        }) {
          Text("Cancel")
        }
      }
    }

    if (checklistItems.isNotEmpty()) {
      DetailSectionTitle("Checklist")
      checklistItems.forEach { checklistItem ->
        ChecklistDetailRow(
          item = checklistItem,
          onCheck = { checked -> onCheckChecklistItem(checklistItem.id, checked) },
          onSave = { title -> onUpdateChecklistItem(checklistItem.id, title) },
          onDelete = { onDeleteChecklistItem(checklistItem.id) }
        )
      }
    }
    if (addingChecklistItem) {
      Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        OutlinedTextField(
          value = checklistDraft,
          onValueChange = { checklistDraft = it },
          modifier = Modifier.weight(1f),
          singleLine = true,
          placeholder = { Text("Add checklist item") }
        )
        TextButton(
          enabled = checklistDraft.trim().isNotBlank(),
          onClick = {
            onAddChecklistItem(checklistDraft)
            checklistDraft = ""
            addingChecklistItem = false
          }
        ) {
          Text("Save")
        }
      }
      TextButton(onClick = {
        checklistDraft = ""
        addingChecklistItem = false
      }) {
        Text("Cancel")
      }
    }

    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
      if (summary.isBlank() && !editingSummary) {
        TextButton(onClick = { editingSummary = true }) {
          Icon(Icons.Filled.Edit, contentDescription = null)
          Spacer(Modifier.width(6.dp))
          Text("Summary")
        }
      }
      if (!addingNote) {
        TextButton(onClick = { addingNote = true }) {
          Icon(Icons.Filled.Add, contentDescription = null)
          Spacer(Modifier.width(6.dp))
          Text("Note")
        }
      }
      if (!addingChecklistItem) {
        TextButton(onClick = { addingChecklistItem = true }) {
          Icon(Icons.Filled.CheckCircle, contentDescription = null)
          Spacer(Modifier.width(6.dp))
          Text("Step")
        }
      }
    }
  }
}

@Composable
private fun DetailSectionTitle(text: String) {
  Text(
    text = text,
    style = MaterialTheme.typography.labelLarge,
    color = MaterialTheme.colorScheme.onSurfaceVariant
  )
}

@Composable
private fun ProgressNoteRow(
  note: WidgetProgressNote,
  onSave: (String) -> Unit,
  onDelete: () -> Unit
) {
  var editing by remember(note.id) { mutableStateOf(false) }
  var draft by remember(note.id, note.body) { mutableStateOf(note.body) }

  Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
    if (editing) {
      OutlinedTextField(
        value = draft,
        onValueChange = { draft = it },
        modifier = Modifier.fillMaxWidth(),
        minLines = 1,
        maxLines = 4
      )
      Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        TextButton(
          enabled = draft.trim().isNotBlank(),
          onClick = {
            onSave(draft)
            editing = false
          }
        ) {
          Text("Save")
        }
        TextButton(onClick = {
          draft = note.body
          editing = false
        }) {
          Text("Cancel")
        }
      }
    } else {
      Text(
        text = note.body,
        style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.onSurface
      )
      Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        TextButton(onClick = { editing = true }) {
          Text("Edit")
        }
        TextButton(onClick = onDelete) {
          Text("Delete")
        }
      }
    }
  }
}

@Composable
private fun ChecklistDetailRow(
  item: WidgetChecklistItem,
  onCheck: (Boolean) -> Unit,
  onSave: (String) -> Unit,
  onDelete: () -> Unit
) {
  var editing by remember(item.id) { mutableStateOf(false) }
  var draft by remember(item.id, item.title) { mutableStateOf(item.title) }

  Row(
    modifier = Modifier.fillMaxWidth(),
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(8.dp)
  ) {
    IconButton(onClick = { onCheck(!item.checked) }) {
      Icon(
        imageVector = if (item.checked) Icons.Filled.CheckCircle else Icons.Outlined.RadioButtonUnchecked,
        contentDescription = if (item.checked) "Uncheck" else "Check"
      )
    }
    if (editing) {
      OutlinedTextField(
        value = draft,
        onValueChange = { draft = it },
        modifier = Modifier.weight(1f),
        singleLine = true
      )
      TextButton(
        enabled = draft.trim().isNotBlank(),
        onClick = {
          onSave(draft)
          editing = false
        }
      ) {
        Text("Save")
      }
    } else {
      Text(
        text = item.title,
        modifier = Modifier.weight(1f),
        style = MaterialTheme.typography.bodyMedium,
        textDecoration = if (item.checked) TextDecoration.LineThrough else TextDecoration.None
      )
      IconButton(onClick = { editing = true }) {
        Icon(Icons.Filled.Edit, contentDescription = "Edit checklist item")
      }
    }
    IconButton(onClick = onDelete) {
      Icon(Icons.Filled.Delete, contentDescription = "Delete checklist item")
    }
  }
}

@Composable
private fun TaskMeta(item: FocusItem) {
  val meta = listOfNotNull(
    item.kind.takeIf { it.isNotBlank() },
    item.priority.takeIf { it.isNotBlank() },
    item.dueAt?.take(10),
    item.recurrence?.state?.nextDueAt?.take(10)
  ).joinToString(" / ")
  if (meta.isNotBlank()) {
    Text(
      text = meta,
      style = MaterialTheme.typography.bodySmall,
      color = MaterialTheme.colorScheme.onSurfaceVariant,
      maxLines = 1,
      overflow = TextOverflow.Ellipsis
    )
  }
}

@Composable
private fun WidgetPreviewCard(todoSnapshot: WidgetSnapshot, onAddTask: () -> Unit) {
  Card {
    Column(
      modifier = Modifier.padding(14.dp),
      verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
      Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
      ) {
        SectionTitle("Widget cache", todoSnapshot.items.size.toString())
        TextButton(onClick = onAddTask) {
          Text("Add task")
        }
      }
      todoSnapshot.items.take(3).forEach { item ->
        Text(
          text = if (item.checked) "Done: ${item.title}" else item.title,
          style = MaterialTheme.typography.bodyMedium,
          maxLines = 1,
          overflow = TextOverflow.Ellipsis
        )
      }
      if (todoSnapshot.items.isEmpty()) EmptyText("No cached widget tasks.")
    }
  }
}

@Composable
private fun ShoppingScreen(
  initialItemId: String? = null,
  snapshot: ShoppingSnapshot,
  busy: Boolean,
  statusText: String,
  onRefresh: () -> Unit,
  onAdd: (String, String?, String?) -> Unit,
  onToggle: (ShoppingItem) -> Unit,
  onEdit: (String, ShoppingItemPatch) -> Unit,
  onSetStaple: (String, String, String, Boolean) -> Unit
) {
  val categories = snapshot.categories.ifEmpty { defaultShoppingCategories }
  var name by remember { mutableStateOf("") }
  var quantity by remember { mutableStateOf("") }
  var category by remember { mutableStateOf("") }
  var editItem by remember { mutableStateOf<ShoppingItem?>(null) }
  var linkHandled by remember(initialItemId) { mutableStateOf(false) }
  LaunchedEffect(initialItemId, snapshot.items) {
    if (!linkHandled && initialItemId != null) snapshot.items.firstOrNull { it.id == initialItemId }?.let { editItem = it; linkHandled = true }
  }
  val openItems = snapshot.items
    .filterNot { it.checked }
    .sortedWith(compareByDescending<ShoppingItem> { it.staple }.thenBy { it.name.lowercase() })
  val checkedItems = snapshot.items.filter { it.checked }
  val groupedOpen = openItems.groupBy { it.category }

  editItem?.let { item ->
    ShoppingEditSheet(
      item = item,
      categories = categories,
      onDismiss = { editItem = null },
      onSave = { patch ->
        onEdit(item.id, patch)
        editItem = null
      }
    )
  }

  LazyColumn(
    modifier = Modifier.fillMaxSize(),
    contentPadding = PaddingValues(16.dp),
    verticalArrangement = Arrangement.spacedBy(14.dp)
  ) {
    item {
      HeaderActions(
        title = "Shopping",
        subtitle = syncSubtitle(snapshot.lastSyncedAt, snapshot.error),
        primaryLabel = "Refresh",
        primaryIcon = Icons.Filled.Refresh,
        onPrimary = onRefresh,
        busy = busy
      )
    }
    item {
      StatusBanner(snapshot.configured, snapshot.error, statusText, "Connect RyanOS in Settings to load shopping.")
    }
    item {
      QuickShoppingForm(
        name = name,
        quantity = quantity,
        category = category,
        categories = categories,
        busy = false,
        onNameChange = { name = it },
        onQuantityChange = { quantity = it },
        onCategoryChange = { category = it },
        onAdd = {
          onAdd(name, category.takeIf { it.isNotBlank() }, quantity.takeIf { it.isNotBlank() })
          name = ""
          quantity = ""
        }
      )
    }
    if (snapshot.configured) {
      if (groupedOpen.isEmpty() && checkedItems.isEmpty()) {
        item { EmptyText("Nothing on the list.") }
      } else {
        groupedOpen.forEach { (group, itemsForGroup) ->
          item {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
              SectionTitle(displayCategory(group), itemsForGroup.size.toString())
              itemsForGroup.forEach { item ->
                ShoppingItemRow(
                  item = item,
                  onToggle = { onToggle(item) },
                  onEdit = { editItem = item },
                  onToggleStaple = {
                    onSetStaple(item.name, item.normalizedName, item.category, !item.staple)
                  }
                )
              }
            }
          }
        }
        if (checkedItems.isNotEmpty()) {
          item {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
              SectionTitle("Bought today", checkedItems.size.toString())
              checkedItems.forEach { item ->
                ShoppingItemRow(
                  item = item,
                  onToggle = { onToggle(item) },
                  onEdit = { editItem = item },
                  onToggleStaple = {
                    onSetStaple(item.name, item.normalizedName, item.category, !item.staple)
                  }
                )
              }
            }
          }
        }
      }
      if (snapshot.suggestions.isNotEmpty()) {
        item {
          Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            SectionTitle("Staples")
            snapshot.suggestions.take(8).forEach { suggestion ->
              Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp)
              ) {
                AssistChip(
                  modifier = Modifier.weight(1f),
                  onClick = {
                    name = suggestion.name
                    category = suggestion.category
                  },
                  label = {
                    Text(
                      text = "${suggestion.name} / ${displayCategory(suggestion.category)}",
                      maxLines = 1,
                      overflow = TextOverflow.Ellipsis
                    )
                  }
                )
                IconButton(
                  onClick = {
                    onSetStaple(
                      suggestion.name,
                      suggestion.normalizedName,
                      suggestion.category,
                      !suggestion.staple
                    )
                  }
                ) {
                  Icon(
                    imageVector = if (suggestion.staple) Icons.Filled.Star else Icons.Outlined.StarBorder,
                    contentDescription = if (suggestion.staple) "Unset staple" else "Set staple",
                    tint = if (suggestion.staple) Color(0xFFB45309) else MaterialTheme.colorScheme.onSurfaceVariant
                  )
                }
              }
            }
          }
        }
      }
    }
  }
}

@Composable
private fun QuickShoppingForm(
  name: String,
  quantity: String,
  category: String,
  categories: List<String>,
  busy: Boolean,
  onNameChange: (String) -> Unit,
  onQuantityChange: (String) -> Unit,
  onCategoryChange: (String) -> Unit,
  onAdd: () -> Unit
) {
  ElevatedCard {
    Column(
      modifier = Modifier.padding(14.dp),
      verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
      OutlinedTextField(
        value = name,
        onValueChange = onNameChange,
        modifier = Modifier.fillMaxWidth(),
        singleLine = true,
        label = { Text("Item") }
      )
      Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        OutlinedTextField(
          value = quantity,
          onValueChange = onQuantityChange,
          modifier = Modifier.weight(0.8f),
          singleLine = true,
          label = { Text("Qty") }
        )
        OutlinedTextField(
          value = category,
          onValueChange = onCategoryChange,
          modifier = Modifier.weight(1.2f),
          singleLine = true,
          label = { Text("Category") },
          placeholder = { Text("auto") }
        )
      }
      CategoryChips(categories, category, onCategoryChange)
      Button(
        enabled = !busy && name.isNotBlank(),
        onClick = onAdd
      ) {
        Icon(Icons.Filled.Add, contentDescription = null)
        Spacer(Modifier.width(8.dp))
        Text("Add")
      }
    }
  }
}

@Composable
private fun ShoppingItemRow(
  item: ShoppingItem,
  onToggle: () -> Unit,
  onEdit: () -> Unit,
  onToggleStaple: () -> Unit
) {
  ElevatedCard {
    Row(
      modifier = Modifier
        .fillMaxWidth()
        .padding(12.dp),
      verticalAlignment = Alignment.CenterVertically,
      horizontalArrangement = Arrangement.spacedBy(8.dp)
    ) {
      IconButton(onClick = onToggle) {
        Icon(
          imageVector = if (item.checked) Icons.Filled.Undo else Icons.Outlined.RadioButtonUnchecked,
          contentDescription = if (item.checked) "Undo" else "Bought"
        )
      }
      Column(modifier = Modifier.weight(1f)) {
        Text(
          text = item.name,
          style = MaterialTheme.typography.bodyLarge,
          fontWeight = if (item.checked) FontWeight.Normal else FontWeight.SemiBold,
          textDecoration = if (item.checked) TextDecoration.LineThrough else TextDecoration.None,
          maxLines = 1,
          overflow = TextOverflow.Ellipsis
        )
        Text(
          text = listOfNotNull(item.quantity, displayCategory(item.category), item.note).joinToString(" / "),
          style = MaterialTheme.typography.bodySmall,
          color = MaterialTheme.colorScheme.onSurfaceVariant,
          maxLines = 1,
          overflow = TextOverflow.Ellipsis
        )
      }
      IconButton(onClick = onToggleStaple) {
        Icon(
          imageVector = if (item.staple) Icons.Filled.Star else Icons.Outlined.StarBorder,
          contentDescription = if (item.staple) "Unset staple" else "Set staple",
          tint = if (item.staple) Color(0xFFB45309) else MaterialTheme.colorScheme.onSurfaceVariant
        )
      }
      IconButton(onClick = onEdit) {
        Icon(Icons.Filled.Edit, contentDescription = "Edit")
      }
    }
  }
}

@Composable
private fun VocabularyScreen(
  initialItemId: String? = null,
  snapshot: VocabularySnapshot,
  busy: Boolean,
  statusText: String,
  onRefresh: () -> Unit,
  onAdd: (String, String?, String?, String?) -> Unit,
  onEdit: (String, VocabularyEntryPatch) -> Unit
) {
  val categories = snapshot.categories.ifEmpty { defaultVocabularyCategories }
  var term by remember { mutableStateOf("") }
  var languageCode by remember { mutableStateOf("en") }
  var category by remember { mutableStateOf("") }
  var context by remember { mutableStateOf("") }
  var query by remember { mutableStateOf("") }
  var filterCategory by remember { mutableStateOf("") }
  var selectedEntry by remember { mutableStateOf<VocabularyEntry?>(null) }
  var linkHandled by remember(initialItemId) { mutableStateOf(false) }
  LaunchedEffect(initialItemId, snapshot.entries) {
    if (!linkHandled && initialItemId != null) snapshot.entries.firstOrNull { it.id == initialItemId }?.let { selectedEntry = it; linkHandled = true }
  }
  val filtered = snapshot.entries.filter { entry ->
    val matchesQuery = query.isBlank() ||
      entry.term.contains(query, ignoreCase = true) ||
      entry.definition.orEmpty().contains(query, ignoreCase = true) ||
      entry.tags.any { it.contains(query, ignoreCase = true) }
    val matchesCategory = filterCategory.isBlank() || entry.category == filterCategory
    matchesQuery && matchesCategory
  }

  selectedEntry?.let { entry ->
    VocabularyDetailSheet(
      entry = entry,
      categories = categories,
      encounters = snapshot.encountersByEntryId[entry.id].orEmpty(),
      onDismiss = { selectedEntry = null },
      onSave = { patch ->
        onEdit(entry.id, patch)
        selectedEntry = null
      }
    )
  }

  LazyColumn(
    modifier = Modifier.fillMaxSize(),
    contentPadding = PaddingValues(16.dp),
    verticalArrangement = Arrangement.spacedBy(14.dp)
  ) {
    item {
      HeaderActions(
        title = "Vocabulary",
        subtitle = syncSubtitle(snapshot.lastSyncedAt, snapshot.error),
        primaryLabel = "Refresh",
        primaryIcon = Icons.Filled.Refresh,
        onPrimary = onRefresh,
        busy = busy
      )
    }
    item {
      StatusBanner(snapshot.configured, snapshot.error, statusText, "Connect RyanOS in Settings to load vocabulary.")
    }
    item {
      ElevatedCard {
        Column(
          modifier = Modifier.padding(14.dp),
          verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
          OutlinedTextField(
            value = term,
            onValueChange = { term = it },
            modifier = Modifier.fillMaxWidth(),
            singleLine = true,
            label = { Text("Word or term") }
          )
          Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            OutlinedTextField(
              value = languageCode,
              onValueChange = { languageCode = it },
              modifier = Modifier.weight(0.7f),
              singleLine = true,
              label = { Text("Lang") }
            )
            OutlinedTextField(
              value = category,
              onValueChange = { category = it },
              modifier = Modifier.weight(1.3f),
              singleLine = true,
              label = { Text("Category") },
              placeholder = { Text("auto") }
            )
          }
          OutlinedTextField(
            value = context,
            onValueChange = { context = it },
            modifier = Modifier.fillMaxWidth(),
            label = { Text("Context") },
            maxLines = 3
          )
          CategoryChips(categories, category, { category = it })
          Button(
            enabled = !busy && term.isNotBlank(),
            onClick = {
              onAdd(term, languageCode, category.takeIf { it.isNotBlank() }, context.takeIf { it.isNotBlank() })
              term = ""
              context = ""
            }
          ) {
            Icon(Icons.Filled.Add, contentDescription = null)
            Spacer(Modifier.width(8.dp))
            Text("Add")
          }
        }
      }
    }
    item {
      OutlinedTextField(
        value = query,
        onValueChange = { query = it },
        modifier = Modifier.fillMaxWidth(),
        singleLine = true,
        label = { Text("Search") },
        leadingIcon = { Icon(Icons.Filled.Search, contentDescription = null) }
      )
    }
    item { CategoryChips(categories, filterCategory, { filterCategory = it }) }
    if (snapshot.configured) {
      if (filtered.isEmpty()) {
        item { EmptyText("No vocabulary entries match.") }
      } else {
        items(filtered, key = { it.id }) { entry ->
          VocabularyEntryRow(
            entry = entry,
            onClick = { selectedEntry = entry }
          )
        }
      }
    }
  }
}

@Composable
private fun VocabularyEntryRow(entry: VocabularyEntry, onClick: () -> Unit) {
  ElevatedCard(onClick = onClick) {
    Column(
      modifier = Modifier.padding(14.dp),
      verticalArrangement = Arrangement.spacedBy(5.dp)
    ) {
      Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
      ) {
        Text(
          text = entry.term,
          style = MaterialTheme.typography.titleMedium,
          fontWeight = FontWeight.SemiBold,
          modifier = Modifier.weight(1f),
          maxLines = 1,
          overflow = TextOverflow.Ellipsis
        )
        Text(
          text = "${entry.languageCode} / ${displayCategory(entry.category)}",
          style = MaterialTheme.typography.labelMedium,
          color = MaterialTheme.colorScheme.onSurfaceVariant
        )
      }
      entry.partOfSpeech?.let {
        Text(it, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary)
      }
      Text(
        text = entry.definition?.takeIf { it.isNotBlank() } ?: "No definition yet.",
        style = MaterialTheme.typography.bodyMedium,
        maxLines = 3,
        overflow = TextOverflow.Ellipsis
      )
      if (entry.tags.isNotEmpty()) {
        Text(
          text = entry.tags.joinToString(", "),
          style = MaterialTheme.typography.labelSmall,
          color = MaterialTheme.colorScheme.onSurfaceVariant,
          maxLines = 1,
          overflow = TextOverflow.Ellipsis
        )
      }
    }
  }
}

@Composable
private fun ChatScreen(
  snapshot: MessageSnapshot,
  busy: Boolean,
  statusText: String,
  onRefresh: () -> Unit,
  onSend: (String) -> Unit
) {
  var input by remember { mutableStateOf("") }
  val prompts = listOf(
    "Plan today",
    "Add dish detergent to shopping",
    "Save the word serendipity",
    "What should I focus on?"
  )

  Column(modifier = Modifier.fillMaxSize()) {
    LazyColumn(
      modifier = Modifier
        .weight(1f)
        .fillMaxWidth(),
      contentPadding = PaddingValues(16.dp),
      verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
      item {
        HeaderActions(
          title = "Chat",
          subtitle = syncSubtitle(snapshot.lastSyncedAt, snapshot.error),
          primaryLabel = "Refresh",
          primaryIcon = Icons.Filled.Refresh,
          onPrimary = onRefresh,
          busy = busy
        )
      }
      item {
        StatusBanner(snapshot.configured, snapshot.error, statusText, "Connect RyanOS in Settings to use chat.")
      }
      item {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
          prompts.take(2).forEach { prompt ->
            AssistChip(onClick = { input = prompt }, label = { Text(prompt) })
          }
        }
      }
      item {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
          prompts.drop(2).forEach { prompt ->
            AssistChip(onClick = { input = prompt }, label = { Text(prompt) })
          }
        }
      }
      if (snapshot.messages.isEmpty()) {
        item { EmptyText("No chat history yet.") }
      } else {
        items(snapshot.messages, key = { it.id }) { message ->
          Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = if (message.role == "user") Arrangement.End else Arrangement.Start
          ) {
            Card(
              colors = CardDefaults.cardColors(
                containerColor = if (message.role == "user") {
                  MaterialTheme.colorScheme.primaryContainer
                } else {
                  MaterialTheme.colorScheme.surfaceVariant
                }
              )
            ) {
              Text(
                text = if (message.pending) "${message.text}\nSending..." else message.text,
                modifier = Modifier
                  .padding(12.dp)
                  .fillMaxWidth(0.82f),
                style = MaterialTheme.typography.bodyMedium
              )
            }
          }
        }
      }
    }
    Row(
      modifier = Modifier
        .fillMaxWidth()
        .padding(16.dp),
      horizontalArrangement = Arrangement.spacedBy(8.dp),
      verticalAlignment = Alignment.CenterVertically
    ) {
      OutlinedTextField(
        value = input,
        onValueChange = { input = it },
        modifier = Modifier.weight(1f),
        minLines = 1,
        maxLines = 4,
        label = { Text("Message") }
      )
      IconButton(
        enabled = !busy && input.isNotBlank(),
        onClick = {
          onSend(input)
          input = ""
        }
      ) {
        Icon(Icons.Filled.Send, contentDescription = "Send")
      }
    }
  }
}

@Composable
private fun SettingsScreen(
  settings: RyanOsSettings,
  androidUpdateStatus: AndroidUpdateStatus?,
  busy: Boolean,
  statusText: String,
  canPinWidgets: Boolean,
  onSave: (RyanOsSettings) -> Unit,
  onSignIn: (String, String, String) -> Unit,
  onSignOut: () -> Unit,
  onCheckAndroidUpdate: () -> Unit,
  onRefreshWidgets: () -> Unit,
  onPinWidget: (RyanOsWidgetKind) -> Unit
) {
  val uriHandler = LocalUriHandler.current
  var apiBaseUrl by remember { mutableStateOf(settings.apiBaseUrl) }
  var email by remember { mutableStateOf("") }
  var password by remember { mutableStateOf("") }
  var timezone by remember { mutableStateOf(settings.timezone) }
  var recurrenceLeadDays by remember { mutableStateOf(settings.recurrenceLeadDaysBeforeDue.toString()) }
  var showTaskDetails by remember { mutableStateOf(settings.showTaskDetails) }
  var colorCodeByArea by remember { mutableStateOf(settings.colorCodeByArea) }

  LaunchedEffect(settings) {
    apiBaseUrl = settings.apiBaseUrl
    timezone = settings.timezone
    recurrenceLeadDays = settings.recurrenceLeadDaysBeforeDue.toString()
    showTaskDetails = settings.showTaskDetails
    colorCodeByArea = settings.colorCodeByArea
  }

  LazyColumn(
    modifier = Modifier.fillMaxSize(),
    contentPadding = PaddingValues(16.dp),
    verticalArrangement = Arrangement.spacedBy(14.dp)
  ) {
    item {
      StatusBanner(true, null, statusText, "")
    }
    item {
      SettingsCard(title = "Phone reminders", icon = Icons.Filled.Notifications) { ReminderSettings() }
    }
    item {
      SettingsCard(title = "Connection", icon = Icons.Filled.Home) {
        OutlinedTextField(
          value = apiBaseUrl,
          onValueChange = { apiBaseUrl = it },
          modifier = Modifier.fillMaxWidth(),
          singleLine = true,
          label = { Text("API base URL") }
        )
        OutlinedTextField(
          value = timezone,
          onValueChange = { timezone = it },
          modifier = Modifier.fillMaxWidth(),
          singleLine = true,
          label = { Text("Timezone") }
        )
        Button(
          enabled = !busy && apiBaseUrl.isNotBlank(),
          onClick = {
            onSave(
              RyanOsSettings(
                apiBaseUrl = apiBaseUrl,
                userId = settings.userId,
                sessionCookie = settings.sessionCookie,
                timezone = timezone,
                recurrenceLeadDaysBeforeDue = clampRecurrenceLeadDays(recurrenceLeadDays.toIntOrNull() ?: 1),
                showTaskDetails = showTaskDetails,
                colorCodeByArea = colorCodeByArea
              )
            )
          }
        ) {
          Icon(Icons.Filled.Save, contentDescription = null)
          Spacer(Modifier.width(8.dp))
          Text("Save")
        }
        Text(
          text = if (settings.hasSession) {
            "Session saved for authenticated API requests."
          } else {
            "No session saved. This only works against a dev-local API."
          },
          style = MaterialTheme.typography.bodyMedium,
          color = MaterialTheme.colorScheme.onSurfaceVariant
        )
        OutlinedTextField(
          value = email,
          onValueChange = { email = it },
          modifier = Modifier.fillMaxWidth(),
          singleLine = true,
          label = { Text("Email") },
          keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email)
        )
        OutlinedTextField(
          value = password,
          onValueChange = { password = it },
          modifier = Modifier.fillMaxWidth(),
          singleLine = true,
          label = { Text("Password") },
          visualTransformation = PasswordVisualTransformation(),
          keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password)
        )
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
          Button(
            enabled = !busy && apiBaseUrl.isNotBlank() && email.isNotBlank() && password.isNotBlank(),
            onClick = {
              onSignIn(apiBaseUrl, email, password)
              password = ""
            }
          ) {
            Text("Sign in")
          }
          OutlinedButton(
            enabled = !busy && settings.hasSession,
            onClick = onSignOut
          ) {
            Text("Clear session")
          }
        }
      }
    }
    item {
      SettingsCard(title = "App updates", icon = Icons.Filled.Refresh) {
        Text(
          text = "Installed ${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE})",
          style = MaterialTheme.typography.bodyMedium,
          color = MaterialTheme.colorScheme.onSurfaceVariant
        )
        if (androidUpdateStatus != null) {
          Text(
            text = if (androidUpdateStatus.updateAvailable) {
              "Available ${androidUpdateStatus.latest.versionName} (${androidUpdateStatus.latest.versionCode})"
            } else {
              "Latest ${androidUpdateStatus.latest.versionName} (${androidUpdateStatus.latest.versionCode})"
            },
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant
          )
        }
        val availableUpdate = androidUpdateStatus?.takeIf { it.updateAvailable }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
          OutlinedButton(
            enabled = !busy && settings.apiBaseUrl.isNotBlank(),
            onClick = onCheckAndroidUpdate
          ) {
            Icon(Icons.Filled.Refresh, contentDescription = null)
            Spacer(Modifier.width(8.dp))
            Text("Check")
          }
          if (availableUpdate != null) {
            Button(
              enabled = !busy,
              onClick = { uriHandler.openUri(availableUpdate.latest.apkUrl) }
            ) {
              Text("Download")
            }
          }
        }
      }
    }
    item {
      SettingsCard(title = "Widget display", icon = Icons.Filled.Widgets) {
        OutlinedTextField(
          value = recurrenceLeadDays,
          onValueChange = { recurrenceLeadDays = it.filter { char -> char.isDigit() }.take(2) },
          modifier = Modifier.fillMaxWidth(),
          singleLine = true,
          label = { Text("Show repeating tasks days before due") },
          keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number)
        )
        SwitchRow("Show task details", showTaskDetails, { showTaskDetails = it })
        SwitchRow("Color code by area", colorCodeByArea, { colorCodeByArea = it })
      }
    }
    item {
      SettingsCard(title = "Sync and diagnostics", icon = Icons.Filled.Refresh) {
        Text(
          text = when {
            !settings.isConfigured -> "Not connected"
            settings.hasSession -> "Connected with saved session"
            else -> "Connected without session"
          },
          style = MaterialTheme.typography.bodyMedium,
          color = MaterialTheme.colorScheme.onSurfaceVariant
        )
        OutlinedButton(enabled = !busy, onClick = onRefreshWidgets) {
          Icon(Icons.Filled.Refresh, contentDescription = null)
          Spacer(Modifier.width(8.dp))
          Text("Refresh widget caches")
        }
      }
    }
    item {
      SettingsCard(title = "Home screen widgets", icon = Icons.Filled.Widgets) {
        Text(
          text = if (canPinWidgets) {
            "Ask Android to place a widget on the home screen."
          } else {
            "This launcher may require adding widgets manually from the home screen."
          },
          style = MaterialTheme.typography.bodyMedium,
          color = MaterialTheme.colorScheme.onSurfaceVariant
        )
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
          OutlinedButton(onClick = { onPinWidget(RyanOsWidgetKind.TODO) }) { Text("To-Do") }
          OutlinedButton(onClick = { onPinWidget(RyanOsWidgetKind.SHOPPING) }) { Text("Shopping") }
          OutlinedButton(onClick = { onPinWidget(RyanOsWidgetKind.VOCABULARY) }) { Text("Words") }
        }
      }
    }
  }
}

@Composable
@OptIn(ExperimentalMaterial3Api::class)
private fun CaptureSheet(
  initialKind: CaptureKind,
  error: String? = null,
  busy: Boolean,
  onDismiss: () -> Unit,
  onAddTask: (String) -> Unit,
  onAddShopping: (String, String?, String?) -> Unit,
  onAddVocabulary: (String, String?, String?, String?) -> Unit,
  onSendChat: (String) -> Unit
) {
  var kind by remember { mutableStateOf(initialKind) }
  var primary by remember { mutableStateOf("") }
  var secondary by remember { mutableStateOf("") }
  var tertiary by remember { mutableStateOf("") }
  var context by remember { mutableStateOf("") }

  ModalBottomSheet(onDismissRequest = onDismiss) {
    Column(
      modifier = Modifier
        .fillMaxWidth()
        .padding(horizontal = 20.dp, vertical = 12.dp),
      verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
      SectionTitle("Quick add")
      Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        CaptureKind.entries.forEach { option ->
          FilterChip(
            selected = kind == option,
            onClick = {
              kind = option
              primary = ""
              secondary = ""
              tertiary = ""
              context = ""
            },
            label = { Text(option.label) }
          )
        }
      }
      error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
      when (kind) {
        CaptureKind.TASK -> {
          OutlinedTextField(primary, { primary = it }, Modifier.fillMaxWidth(), label = { Text("Task") })
          Button(enabled = !busy && primary.isNotBlank(), onClick = { onAddTask(primary) }) {
            Text("Add task")
          }
        }
        CaptureKind.SHOPPING -> {
          OutlinedTextField(primary, { primary = it }, Modifier.fillMaxWidth(), label = { Text("Item") })
          Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            OutlinedTextField(secondary, { secondary = it }, Modifier.weight(1f), label = { Text("Qty") })
            OutlinedTextField(tertiary, { tertiary = it }, Modifier.weight(1.2f), label = { Text("Category") })
          }
          Button(enabled = !busy && primary.isNotBlank(), onClick = {
            onAddShopping(primary, tertiary.takeIf { it.isNotBlank() }, secondary.takeIf { it.isNotBlank() })
          }) {
            Text("Add item")
          }
        }
        CaptureKind.VOCABULARY -> {
          OutlinedTextField(primary, { primary = it }, Modifier.fillMaxWidth(), label = { Text("Word or term") })
          Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            OutlinedTextField(secondary, { secondary = it }, Modifier.weight(0.7f), label = { Text("Lang") })
            OutlinedTextField(tertiary, { tertiary = it }, Modifier.weight(1.3f), label = { Text("Category") })
          }
          OutlinedTextField(context, { context = it }, Modifier.fillMaxWidth(), label = { Text("Context") }, maxLines = 3)
          Button(enabled = !busy && primary.isNotBlank(), onClick = {
            onAddVocabulary(
              primary,
              secondary.ifBlank { "en" },
              tertiary.takeIf { it.isNotBlank() },
              context.takeIf { it.isNotBlank() }
            )
          }) {
            Text("Save word")
          }
        }
        CaptureKind.CHAT -> {
          OutlinedTextField(primary, { primary = it }, Modifier.fillMaxWidth(), label = { Text("Message") }, minLines = 2)
          Button(enabled = !busy && primary.isNotBlank(), onClick = { onSendChat(primary) }) {
            Text("Send")
          }
        }
      }
      Spacer(Modifier.height(12.dp))
    }
  }
}

@Composable
@OptIn(ExperimentalMaterial3Api::class)
private fun ShoppingEditSheet(
  item: ShoppingItem,
  categories: List<String>,
  onDismiss: () -> Unit,
  onSave: (ShoppingItemPatch) -> Unit
) {
  var name by remember(item.id) { mutableStateOf(item.name) }
  var quantity by remember(item.id) { mutableStateOf(item.quantity.orEmpty()) }
  var category by remember(item.id) { mutableStateOf(item.category) }
  var note by remember(item.id) { mutableStateOf(item.note.orEmpty()) }
  ModalBottomSheet(onDismissRequest = onDismiss) {
    Column(
      modifier = Modifier.padding(20.dp),
      verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
      SectionTitle("Edit shopping item")
      OutlinedTextField(name, { name = it }, Modifier.fillMaxWidth(), label = { Text("Item") })
      OutlinedTextField(quantity, { quantity = it }, Modifier.fillMaxWidth(), label = { Text("Qty") })
      OutlinedTextField(category, { category = it }, Modifier.fillMaxWidth(), label = { Text("Category") })
      CategoryChips(categories, category, { category = it })
      OutlinedTextField(note, { note = it }, Modifier.fillMaxWidth(), label = { Text("Note") })
      Button(
        enabled = name.isNotBlank(),
        onClick = {
          onSave(
            ShoppingItemPatch(
              name = name,
              category = category,
              quantity = quantity,
              note = note
            )
          )
        }
      ) {
        Icon(Icons.Filled.Save, contentDescription = null)
        Spacer(Modifier.width(8.dp))
        Text("Save")
      }
    }
  }
}

@Composable
@OptIn(ExperimentalMaterial3Api::class)
private fun VocabularyDetailSheet(
  entry: VocabularyEntry,
  categories: List<String>,
  encounters: List<com.ryanos.android.data.VocabularyEncounter>,
  onDismiss: () -> Unit,
  onSave: (VocabularyEntryPatch) -> Unit
) {
  var term by remember(entry.id) { mutableStateOf(entry.term) }
  var language by remember(entry.id) { mutableStateOf(entry.languageCode) }
  var category by remember(entry.id) { mutableStateOf(entry.category) }
  var definition by remember(entry.id) { mutableStateOf(entry.definition.orEmpty()) }
  var partOfSpeech by remember(entry.id) { mutableStateOf(entry.partOfSpeech.orEmpty()) }
  var pronunciation by remember(entry.id) { mutableStateOf(entry.pronunciation.orEmpty()) }
  var translation by remember(entry.id) { mutableStateOf(entry.translation.orEmpty()) }
  var notes by remember(entry.id) { mutableStateOf(entry.notes.orEmpty()) }
  var tags by remember(entry.id) { mutableStateOf(entry.tags.joinToString(", ")) }
  ModalBottomSheet(onDismissRequest = onDismiss) {
    LazyColumn(
      contentPadding = PaddingValues(20.dp),
      verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
      item { SectionTitle("Edit word") }
      item { OutlinedTextField(term, { term = it }, Modifier.fillMaxWidth(), label = { Text("Term") }) }
      item {
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
          OutlinedTextField(language, { language = it }, Modifier.weight(0.7f), label = { Text("Lang") })
          OutlinedTextField(category, { category = it }, Modifier.weight(1.3f), label = { Text("Category") })
        }
      }
      item { CategoryChips(categories, category, { category = it }) }
      item { OutlinedTextField(definition, { definition = it }, Modifier.fillMaxWidth(), label = { Text("Definition") }, minLines = 2, maxLines = 5) }
      item {
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
          OutlinedTextField(partOfSpeech, { partOfSpeech = it }, Modifier.weight(1f), label = { Text("Part of speech") })
          OutlinedTextField(pronunciation, { pronunciation = it }, Modifier.weight(1f), label = { Text("Pronunciation") })
        }
      }
      item { OutlinedTextField(translation, { translation = it }, Modifier.fillMaxWidth(), label = { Text("Translation") }) }
      item { OutlinedTextField(notes, { notes = it }, Modifier.fillMaxWidth(), label = { Text("Notes") }, minLines = 2, maxLines = 5) }
      item { OutlinedTextField(tags, { tags = it }, Modifier.fillMaxWidth(), label = { Text("Tags") }) }
      if (encounters.isNotEmpty()) {
        item {
          Text(
            text = encounters.first().context ?: "Encounter saved ${encounters.first().occurredAt.take(10)}",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
          )
        }
      }
      item {
        Button(
          enabled = term.isNotBlank(),
          onClick = {
            onSave(
              VocabularyEntryPatch(
                term = term,
                languageCode = language,
                category = category,
                definition = definition,
                partOfSpeech = partOfSpeech,
                pronunciation = pronunciation,
                translation = translation,
                notes = notes,
                tags = tags.split(",").map { it.trim() }.filter { it.isNotBlank() }
              )
            )
          }
        ) {
          Icon(Icons.Filled.Save, contentDescription = null)
          Spacer(Modifier.width(8.dp))
          Text("Save")
        }
      }
    }
  }
}

@Composable
private fun HeaderActions(
  title: String,
  subtitle: String?,
  primaryLabel: String,
  primaryIcon: ImageVector,
  onPrimary: () -> Unit,
  busy: Boolean,
  secondaryLabel: String? = null,
  secondaryIcon: ImageVector? = null,
  onSecondary: (() -> Unit)? = null
) {
  Row(
    modifier = Modifier.fillMaxWidth(),
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.SpaceBetween
  ) {
    Column(modifier = Modifier.weight(1f)) {
      Text(title, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.SemiBold)
      subtitle?.let {
        Text(
          text = it,
          style = MaterialTheme.typography.bodySmall,
          color = MaterialTheme.colorScheme.onSurfaceVariant,
          maxLines = 1,
          overflow = TextOverflow.Ellipsis
        )
      }
    }
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
      if (secondaryLabel != null && secondaryIcon != null && onSecondary != null) {
        OutlinedButton(enabled = !busy, onClick = onSecondary) {
          Icon(secondaryIcon, contentDescription = null)
          Spacer(Modifier.width(6.dp))
          Text(secondaryLabel)
        }
      }
      Button(enabled = !busy, onClick = onPrimary) {
        Icon(primaryIcon, contentDescription = null)
        Spacer(Modifier.width(6.dp))
        Text(primaryLabel)
      }
    }
  }
}

@Composable
private fun SettingsCard(title: String, icon: ImageVector, content: @Composable ColumnScope.() -> Unit) {
  ElevatedCard {
    Column(
      modifier = Modifier.padding(14.dp),
      verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
      Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Icon(icon, contentDescription = null)
        Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
      }
      content()
    }
  }
}

@Composable
private fun SwitchRow(label: String, checked: Boolean, onCheckedChange: (Boolean) -> Unit) {
  Row(
    modifier = Modifier.fillMaxWidth(),
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.SpaceBetween
  ) {
    Text(label, modifier = Modifier.weight(1f))
    Switch(checked = checked, onCheckedChange = onCheckedChange)
  }
}

@Composable
private fun SectionTitle(title: String, count: String? = null) {
  Row(
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(8.dp)
  ) {
    Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
    count?.let {
      Text(
        text = it,
        style = MaterialTheme.typography.labelMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant
      )
    }
  }
}

@Composable
private fun StatusBanner(
  configured: Boolean,
  error: String?,
  statusText: String,
  emptyMessage: String,
  onOpenSettings: (() -> Unit)? = null
) {
  val text = when {
    !configured -> emptyMessage
    error != null -> error
    else -> statusText
  }
  if (text.isBlank()) return
  Card(
    colors = CardDefaults.cardColors(
      containerColor = if (error != null) {
        MaterialTheme.colorScheme.errorContainer
      } else {
        MaterialTheme.colorScheme.surfaceVariant
      }
    ),
    border = if (error != null) BorderStroke(1.dp, MaterialTheme.colorScheme.error) else null
  ) {
    Row(
      modifier = Modifier
        .fillMaxWidth()
        .padding(12.dp),
      horizontalArrangement = Arrangement.SpaceBetween,
      verticalAlignment = Alignment.CenterVertically
    ) {
      Text(
        text = text,
        modifier = Modifier.weight(1f),
        style = MaterialTheme.typography.bodyMedium,
        color = if (error != null) MaterialTheme.colorScheme.onErrorContainer else MaterialTheme.colorScheme.onSurfaceVariant
      )
      if (!configured && onOpenSettings != null) {
        TextButton(onClick = onOpenSettings) { Text("Settings") }
      }
    }
  }
}

@Composable
private fun EmptyText(text: String) {
  Text(
    text = text,
    style = MaterialTheme.typography.bodyMedium,
    color = MaterialTheme.colorScheme.onSurfaceVariant
  )
}

@Composable
private fun CategoryChips(categories: List<String>, selected: String, onSelect: (String) -> Unit) {
  Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
    categories.chunked(3).forEach { row ->
      Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        row.forEach { category ->
          FilterChip(
            selected = selected == category,
            onClick = { onSelect(if (selected == category) "" else category) },
            label = {
              Text(
                text = displayCategory(category),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
              )
            }
          )
        }
      }
    }
  }
}

@Composable
private fun ScopeChips(scope: WidgetScope?) {
  val area = scope?.area
  val project = scope?.project
  if (area == null && project == null) return
  Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
    area?.let {
      AssistChip(
        onClick = {},
        label = { Text(it.name, maxLines = 1, overflow = TextOverflow.Ellipsis) }
      )
    }
    project?.let {
      AssistChip(
        onClick = {},
        label = { Text(it.name, maxLines = 1, overflow = TextOverflow.Ellipsis) }
      )
    }
  }
}

private fun destinationForRoute(route: String?): Destination =
  Destination.entries.firstOrNull { it.route == route } ?: Destination.TODAY

private fun captureKindFor(destination: Destination): CaptureKind =
  when (destination) {
    Destination.SHOPPING -> CaptureKind.SHOPPING
    Destination.VOCABULARY -> CaptureKind.VOCABULARY
    Destination.CHAT -> CaptureKind.CHAT
    else -> CaptureKind.TASK
  }

private fun syncSubtitle(lastSyncedAt: String?, error: String?): String? =
  error ?: lastSyncedAt?.let { "Synced ${it.replace('T', ' ').take(19)}" }

private fun formatDateLabel(dateKey: String): String =
  dateKey

private fun shortDateTime(value: String?): String? =
  value?.replace('T', ' ')?.take(16)

private val calendarTimeFormatter: DateTimeFormatter =
  DateTimeFormatter.ofPattern("h:mm a").withZone(ZoneId.systemDefault())

private fun calendarTime(value: String): String =
  runCatching { calendarTimeFormatter.format(Instant.parse(value)) }
    .getOrElse { value.replace('T', ' ').takeLast(8).take(5) }

private fun projectLabel(value: String): String =
  value
    .replace("_", " ")
    .replace("-", " ")
    .split(" ")
    .filter { it.isNotBlank() }
    .joinToString(" ") { part ->
      part.replaceFirstChar { if (it.isLowerCase()) it.titlecase() else it.toString() }
    }

private fun displayCategory(category: String): String =
  category.replace("_", " ").replaceFirstChar { if (it.isLowerCase()) it.titlecase() else it.toString() }

private fun recurrenceDayLabel(day: FocusRecurrenceDay): String =
  when (day.weekday.take(3)) {
    "Sun" -> "Su"
    "Mon" -> "Mo"
    "Tue" -> "Tu"
    "Wed" -> "We"
    "Thu" -> "Th"
    "Fri" -> "Fr"
    "Sat" -> "Sa"
    else -> day.date.takeLast(2)
  }

private val defaultShoppingCategories = listOf(
  "grocery",
  "personal care",
  "household good",
  "health",
  "miscellaneous"
)

private val defaultVocabularyCategories = listOf(
  "general",
  "medical",
  "language",
  "technical",
  "slang",
  "proper_noun",
  "other"
)
