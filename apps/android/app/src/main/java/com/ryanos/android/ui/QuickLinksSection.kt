package com.ryanos.android.ui

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import org.json.JSONArray
import org.json.JSONObject

/** Device-local bookmarks. Never stores or forwards the RyanOS session cookie. */
@Composable
fun QuickLinksSection() {
  val context = LocalContext.current
  val preferences = remember { context.getSharedPreferences("quick_links", Context.MODE_PRIVATE) }
  var links by remember {
    mutableStateOf(runCatching {
      val array = JSONArray(preferences.getString("links", "[]"))
      (0 until array.length()).map { array.getJSONObject(it).let { value -> value.getString("name") to value.getString("url") } }
    }.getOrDefault(emptyList()))
  }
  var editing by remember { mutableStateOf(false) }
  var name by remember { mutableStateOf("Home Reel") }
  var url by remember { mutableStateOf("") }
  var error by remember { mutableStateOf<String?>(null) }
  fun save(updated: List<Pair<String, String>>) {
    links = updated
    val array = JSONArray()
    updated.forEach { (title, address) -> array.put(JSONObject().put("name", title).put("url", address)) }
    preferences.edit().putString("links", array.toString()).apply()
  }
  Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
    Text("Quick links", style = MaterialTheme.typography.titleMedium)
    links.forEach { link ->
      Row(modifier = Modifier.fillMaxWidth()) {
        OutlinedButton(onClick = {
          runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(link.second))) }
            .onFailure { error = "No app can open this link." }
        }, modifier = Modifier.weight(1f)) { Text(link.first) }
        if (editing) TextButton(onClick = { save(links - link) }) { Text("Remove") }
      }
    }
    if (links.isEmpty()) Text("Add Home Reel or another frequently used destination.")
    TextButton(onClick = { editing = !editing }) { Text(if (editing) "Done" else "Manage links") }
    if (editing) {
      OutlinedTextField(value = name, onValueChange = { name = it }, label = { Text("Name") }, modifier = Modifier.fillMaxWidth())
      OutlinedTextField(value = url, onValueChange = { url = it }, label = { Text("HTTPS URL") }, modifier = Modifier.fillMaxWidth())
      Button(onClick = {
        val uri = Uri.parse(url.trim())
        if (name.isBlank() || uri.scheme != "https" || uri.host.isNullOrBlank() || uri.userInfo != null) {
          error = "Enter a name and an HTTPS address without embedded credentials."
        } else {
          save(links + (name.trim() to uri.toString()))
          name = ""; url = ""; error = null
        }
      }) { Text("Add link") }
    }
    error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
  }
}
