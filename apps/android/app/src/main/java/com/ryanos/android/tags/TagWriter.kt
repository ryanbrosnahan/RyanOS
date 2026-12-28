package com.ryanos.android.tags

import android.content.Context
import android.net.Uri
import android.nfc.NdefMessage
import android.nfc.NdefRecord
import android.nfc.Tag
import android.nfc.tech.Ndef
import android.nfc.tech.NdefFormatable
import java.io.IOException

object TagWriter {
  private const val PREFIX = "ryanos://tag/"

  fun tokenFrom(uri: Uri?): String? =
    uri?.takeIf { it.scheme == "ryanos" && it.host == "tag" }?.lastPathSegment?.takeIf { it.isNotBlank() && it.length <= 100 }

  /** The sticker holds only a random code, so it tells a stranger nothing. */
  @Throws(IOException::class)
  fun write(context: Context, tag: Tag, token: String) {
    val link = NdefRecord.createUri(PREFIX + token)
    val withApp = NdefMessage(arrayOf(link, NdefRecord.createApplicationRecord(context.packageName)))
    val ndef = Ndef.get(tag)
    if (ndef != null) {
      ndef.use {
        it.connect()
        if (!it.isWritable) throw IOException("This tag is locked and can't be written.")
        val message = if (withApp.byteArrayLength <= it.maxSize) withApp else NdefMessage(arrayOf(link))
        if (message.byteArrayLength > it.maxSize) throw IOException("This tag is too small.")
        it.writeNdefMessage(message)
      }
      return
    }
    val blank = NdefFormatable.get(tag) ?: throw IOException("This kind of tag can't be used.")
    blank.use {
      it.connect()
      it.format(withApp)
    }
  }
}
