package com.ryanos.android.data
import org.junit.Assert.*
import org.junit.Test
class CaptureSafetyTest {
  @Test fun allCaptureKindsUseTheirOwnEndpointAndPreservePayload() {
    val cases = mapOf("task" to "/v1/mobile/items", "shopping" to "/v1/mobile/shopping/items", "word" to "/v1/mobile/vocabulary/entries", "chat" to "/v1/messages")
    cases.forEach { (kind, path) ->
      val payload = org.json.JSONObject().put("text", "Café & quotation \"test\"")
      val request = RyanOsApi.captureRequest("America/Chicago", kind, payload, "stable-id")
      assertEquals(path, request.first)
      assertEquals(payload.getString("text"), request.second.getString("text"))
      assertFalse(payload.has("timezone"))
      if (kind == "chat") assertEquals("stable-id", request.second.getString("id"))
    }
  }

  @Test fun onlyPreConnectionFailuresRetryAutomatically() {
    assertTrue(safeToRetryCapture(java.net.UnknownHostException()))
    assertTrue(safeToRetryCapture(java.net.ConnectException()))
    assertTrue(safeToRetryCapture(java.net.NoRouteToHostException()))
    assertFalse(safeToRetryCapture(java.net.SocketTimeoutException()))
    assertFalse(safeToRetryCapture(java.net.SocketException("Connection reset")))
    assertFalse(safeToRetryCapture(java.io.IOException("API 401")))
  }
  @Test fun captureOwnerSurvivesReauthenticationButNotAccountOrServerChanges() {
    val settings = RyanOsSettings(apiBaseUrl = "https://example.test/api", userId = "account-a", sessionCookie = "first")
    assertEquals(CaptureOutbox.owner(settings), CaptureOutbox.owner(settings.copy(sessionCookie = "renewed")))
    assertNotEquals(CaptureOutbox.owner(settings), CaptureOutbox.owner(settings.copy(userId = "account-b")))
    assertNotEquals(CaptureOutbox.owner(settings), CaptureOutbox.owner(settings.copy(apiBaseUrl = "https://other.test/api")))
  }
}
