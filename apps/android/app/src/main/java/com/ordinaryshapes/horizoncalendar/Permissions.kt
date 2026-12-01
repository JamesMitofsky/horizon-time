package com.ordinaryshapes.horizoncalendar

import android.content.Context
import android.content.pm.PackageManager
import androidx.core.content.ContextCompat
import androidx.core.content.edit

/**
 * Where a permission stands, in the iOS app's three states. Android reports
 * only granted or not, so "not yet asked" is remembered here: the app notes
 * each permission it has asked for, and one not granted after that is denied.
 */
enum class Access {
  UNDETERMINED,
  GRANTED,
  DENIED,
}

object Permissions {
  private const val FILE = "permissions"

  fun access(context: Context, vararg anyOf: String): Access {
    if (anyOf.any { ContextCompat.checkSelfPermission(context, it) == PackageManager.PERMISSION_GRANTED }) {
      return Access.GRANTED
    }
    val asked = context.getSharedPreferences(FILE, Context.MODE_PRIVATE)
    return if (anyOf.any { asked.getBoolean(it, false) }) Access.DENIED else Access.UNDETERMINED
  }

  /** Notes that the app has asked for these, so a refusal reads as denied. */
  fun noteAsked(context: Context, permissions: Collection<String>) {
    context.getSharedPreferences(FILE, Context.MODE_PRIVATE).edit {
      for (permission in permissions) putBoolean(permission, true)
    }
  }
}
