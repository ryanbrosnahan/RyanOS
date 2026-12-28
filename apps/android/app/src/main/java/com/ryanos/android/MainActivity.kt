package com.ryanos.android

import android.Manifest
import android.content.Intent
import android.os.Build
import android.os.Bundle
import androidx.compose.runtime.mutableStateOf
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.app.NotificationManagerCompat
import androidx.lifecycle.viewmodel.compose.viewModel
import com.ryanos.android.reminders.ReminderSync
import com.ryanos.android.reminders.Reminders
import com.ryanos.android.ui.RyanOsApp
import com.ryanos.android.ui.RyanOsTheme
import com.ryanos.android.ui.RyanOsViewModel

class MainActivity : ComponentActivity() {
  private val requestVersion = mutableStateOf(0)
  private val selectedItem = mutableStateOf<String?>(null)
  private val destination = mutableStateOf<String?>(null)

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    requestVersion.value += 1
    selectedItem.value = intent.getStringExtra(EXTRA_ITEM_ID)
    destination.value = intent.getStringExtra(EXTRA_INITIAL_SCREEN)
  }

  private val askForNotifications = registerForActivityResult(ActivityResultContracts.RequestPermission()) { }

  override fun onStart() {
    super.onStart()
    ReminderSync.start(applicationContext)
    // Asked once, and only when there is a reminder to show. Settings has the switch after that.
    val preferences = getSharedPreferences("reminder_permission", MODE_PRIVATE)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && Reminders.hasAny(this) &&
      !NotificationManagerCompat.from(this).areNotificationsEnabled() && !preferences.getBoolean("asked", false)
    ) {
      preferences.edit().putBoolean("asked", true).apply()
      askForNotifications.launch(Manifest.permission.POST_NOTIFICATIONS)
    }
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    selectedItem.value = intent?.getStringExtra(EXTRA_ITEM_ID)
    destination.value = intent?.getStringExtra(EXTRA_INITIAL_SCREEN)
    setContent {
      RyanOsTheme {
        RyanOsApp(
          viewModel = viewModel<RyanOsViewModel>(),
          initialScreen = destination.value,
          initialItemId = selectedItem.value,
          initialRequestVersion = requestVersion.value
        )
      }
    }
  }

  companion object {
    const val EXTRA_ITEM_ID = "selected_item_id"
    const val EXTRA_INITIAL_SCREEN = "initial_screen"
    const val SCREEN_TASKS = "tasks"
    const val SCREEN_TODAY = "today"
    const val SCREEN_INBOX = "inbox"
    const val SCREEN_CALENDAR = "calendar"
    const val SCREEN_SHOPPING = "shopping"
    const val SCREEN_VOCABULARY = "vocabulary"
    const val SCREEN_CHAT = "chat"
    const val SCREEN_SETTINGS = "settings"
  }
}
