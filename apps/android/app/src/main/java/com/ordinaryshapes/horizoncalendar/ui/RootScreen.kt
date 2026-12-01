package com.ordinaryshapes.horizoncalendar.ui

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.DateRange
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.ordinaryshapes.horizoncalendar.Access
import com.ordinaryshapes.horizoncalendar.CalendarEvent
import com.ordinaryshapes.horizoncalendar.Permissions
import com.ordinaryshapes.horizoncalendar.horizonApp
import com.ordinaryshapes.horizontimekit.HorizonCoordinates

/** The screens past the calendar, each pushed over the one before. */
private enum class Screen {
  CALENDAR,
  SETTINGS,
  CALENDARS,
}

/**
 * The calendar once both permissions are in hand, and what's needed until
 * then: calendar access to have anything to show, and location to know where
 * the sun rises.
 */
@Composable
fun RootScreen() {
  val app = LocalContext.current.horizonApp
  val store = app.calendars
  val location = app.location

  when (store.access) {
    Access.UNDETERMINED -> Welcome()
    Access.DENIED ->
      PermissionNeeded(
        title = "Calendar Access Is Off",
        icon = Icons.Filled.DateRange,
        message = "Horizon Time & Calendar needs to read your calendars. It never changes them.",
        permission = Manifest.permission.READ_CALENDAR,
      )
    Access.GRANTED -> {
      val coordinates = location.coordinates
      when {
        coordinates != null -> Navigation(coordinates)
        location.access == Access.DENIED ->
          PermissionNeeded(
            title = "Location Is Off",
            icon = Icons.Filled.LocationOn,
            message =
              "Your days start at sunrise where you are, so Horizon Time & Calendar needs your approximate location.",
            permission = Manifest.permission.ACCESS_COARSE_LOCATION,
          )
        else -> FindingSunrise()
      }
    }
  }
}

@Composable
private fun Navigation(coordinates: HorizonCoordinates) {
  val context = LocalContext.current
  var screen by rememberSaveable { mutableStateOf(Screen.CALENDAR) }
  /** An event shown in the app's own sheet, where no calendar app could open it. */
  var selected by remember { mutableStateOf<CalendarEvent?>(null) }

  BackHandler(enabled = screen != Screen.CALENDAR) {
    screen = if (screen == Screen.CALENDARS) Screen.SETTINGS else Screen.CALENDAR
  }

  when (screen) {
    Screen.CALENDAR ->
      CalendarScreen(
        coordinates = coordinates,
        onSettings = { screen = Screen.SETTINGS },
        onSelect = { event ->
          // The calendar app's own view of the event, as iOS shows Calendar's;
          // the app's own sheet only where no calendar app answers.
          if (!openEvent(context, event)) selected = event
        },
      )
    Screen.SETTINGS ->
      SettingsScreen(onBack = { screen = Screen.CALENDAR }, onCalendars = { screen = Screen.CALENDARS })
    Screen.CALENDARS -> CalendarPicker(onBack = { screen = Screen.SETTINGS })
  }
  selected?.let { EventSheet(it, onDismiss = { selected = null }) }
}

/** The first screen: what the app is, what it asks for, and a button that asks. */
@Composable
private fun Welcome() {
  val context = LocalContext.current
  val app = context.horizonApp
  val permissions = arrayOf(Manifest.permission.READ_CALENDAR, Manifest.permission.ACCESS_COARSE_LOCATION)
  val request =
    rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
      Permissions.noteAsked(context, permissions.toList())
      app.calendars.refreshAccess()
      app.location.refresh()
    }
  Column(
    Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).safeDrawingPadding().padding(32.dp),
    horizontalAlignment = Alignment.CenterHorizontally,
    verticalArrangement = Arrangement.spacedBy(24.dp),
  ) {
    Spacer(Modifier.weight(1f))
    SunriseGlyph(Modifier.size(72.dp))
    Text(
      "Horizon Time & Calendar",
      fontSize = 34.sp,
      fontWeight = FontWeight.Bold,
      textAlign = TextAlign.Center,
      lineHeight = 40.sp,
    )
    Text(
      "Your calendar, with each day running from one sunrise to the next, and its times read against the horizon.",
      textAlign = TextAlign.Center,
      color = LocalHorizonColors.current.secondaryText,
      fontSize = 17.sp,
    )
    Spacer(Modifier.weight(1f))
    Text(
      "It asks to read your calendars and for your approximate location.",
      textAlign = TextAlign.Center,
      color = LocalHorizonColors.current.secondaryText,
      fontSize = 13.sp,
    )
    Button(onClick = { request.launch(permissions) }, modifier = Modifier.fillMaxWidth().height(52.dp)) {
      Text("Continue", fontSize = 17.sp)
    }
  }
}

/**
 * A permission that's off, and the way back to it: asked for again where
 * Android still lets the app ask, and otherwise the app's page in Settings,
 * where the person can turn it on themselves.
 */
@Composable
private fun PermissionNeeded(title: String, icon: ImageVector, message: String, permission: String) {
  val context = LocalContext.current
  val app = context.horizonApp
  val activity = context.findActivity()
  val request =
    rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {
      Permissions.noteAsked(context, listOf(permission))
      app.calendars.refreshAccess()
      app.location.refresh()
    }
  val canAsk = activity?.shouldShowRequestPermissionRationale(permission) == true
  Column(
    Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).safeDrawingPadding().padding(32.dp),
    horizontalAlignment = Alignment.CenterHorizontally,
    verticalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterVertically),
  ) {
    Icon(icon, contentDescription = null, Modifier.size(56.dp), tint = LocalHorizonColors.current.secondaryText)
    Text(title, fontSize = 22.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center)
    Text(message, textAlign = TextAlign.Center, color = LocalHorizonColors.current.secondaryText)
    Button(
      onClick = {
        if (canAsk) request.launch(permission)
        else
          context.startActivity(
            Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null))
          )
      }
    ) {
      Text(if (canAsk) "Allow" else "Open Settings")
    }
  }
}

/** Waiting for the first fix, asking for location first if it hasn't been asked for. */
@Composable
private fun FindingSunrise() {
  val context = LocalContext.current
  val app = context.horizonApp
  val request =
    rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {
      Permissions.noteAsked(context, listOf(Manifest.permission.ACCESS_COARSE_LOCATION))
      app.location.refresh()
    }
  LaunchedEffect(Unit) {
    if (app.location.access == Access.UNDETERMINED) request.launch(Manifest.permission.ACCESS_COARSE_LOCATION)
    else app.location.refresh()
  }
  Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background), contentAlignment = Alignment.Center) {
    Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(16.dp)) {
      CircularProgressIndicator()
      Text("Finding your sunrise…", color = LocalHorizonColors.current.secondaryText)
    }
  }
}

/** The mark from the app's icon: golden hour over twilight over night, in a circle. */
@Composable
private fun SunriseGlyph(modifier: Modifier) {
  Canvas(modifier) {
    val radius = size.minDimension / 2
    val centre = Offset(size.width / 2, size.height / 2)
    drawCircle(Color(0xFFE59B94), radius, centre)
    val third = 2 * radius / 3
    // The top and bottom bands, each a third of the circle's height, cut
    // from it by clipping.
    clipRect(bottom = centre.y - radius + third) { drawCircle(Color(0xFFFAD18A), radius, centre) }
    clipRect(top = centre.y + radius - third) { drawCircle(Color(0xFF6778AA), radius, centre) }
  }
}

private fun Context.findActivity(): Activity? {
  var context: Context? = this
  while (context is ContextWrapper) {
    if (context is Activity) return context
    context = context.baseContext
  }
  return null
}
