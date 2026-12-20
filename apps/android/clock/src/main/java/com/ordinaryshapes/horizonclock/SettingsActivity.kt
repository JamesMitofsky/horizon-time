package com.ordinaryshapes.horizonclock

import android.Manifest
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.clickable
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.ListItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleResumeEffect
import com.ordinaryshapes.horizontimekit.HorizonCoordinates
import java.util.Locale
import kotlin.math.abs

/**
 * What the launcher opens: the clock, the screen saver, the face, and the
 * place. Also what the system's screen saver page opens for the clock's
 * settings (`res/xml/clock_dream.xml`).
 */
class SettingsActivity : ComponentActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    enableEdgeToEdge()
    setContent { ClockTheme { SettingsScreen() } }
  }
}

/** Black and white, as the clock is, rather than Material's tinted surfaces, which a monochrome panel turns grey. */
@Composable
private fun ClockTheme(content: @Composable () -> Unit) {
  val colors =
    if (isSystemInDarkTheme()) {
      darkColorScheme(
        primary = Color.White,
        onPrimary = Color.Black,
        background = Color.Black,
        onBackground = Color.White,
        surface = Color.Black,
        onSurface = Color.White,
      )
    } else {
      lightColorScheme(
        primary = Color.Black,
        onPrimary = Color.White,
        background = Color.White,
        onBackground = Color.Black,
        surface = Color.White,
        onSurface = Color.Black,
      )
    }
  MaterialTheme(colorScheme = colors, content = content)
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SettingsScreen() {
  val context = LocalContext.current
  val places = remember { PlaceStore(context) }
  var place by remember { mutableStateOf(places.saved()) }
  var typedIn by remember { mutableStateOf(places.isTypedIn) }
  var allowed by remember { mutableStateOf(Locator.isAllowed(context)) }
  var refused by remember { mutableStateOf(false) }
  var face by remember { mutableStateOf(ClockPreferences.face(context)) }
  var noScreenSaverSettings by remember { mutableStateOf(false) }
  var typing by remember { mutableStateOf(false) }
  // Asked for the device's location, which a typed place gives way to only
  // once location is allowed, here or in the system's settings.
  var wantsDevice by remember { mutableStateOf(false) }

  fun locate() = Locator.locate(context) { place = places.saved() }

  fun useDevice() {
    wantsDevice = false
    places.useDevice()
    typedIn = false
    locate()
  }

  val askForLocation =
    rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
      allowed = granted
      // Refused, or refused before and not asked again: the system shows
      // nothing a second time, so the app's own settings page is the way.
      refused = !granted
      if (granted) useDevice()
    }

  // Back from the system's settings, or after time away: location may have
  // been allowed meanwhile, and a fix may be due.
  LifecycleResumeEffect(Unit) {
    allowed = Locator.isAllowed(context)
    if (allowed) refused = false
    typedIn = places.isTypedIn
    place = places.saved()
    if (allowed && wantsDevice) useDevice() else if (allowed && !typedIn) locate()
    onPauseOrDispose {}
  }

  Scaffold(topBar = { TopAppBar(title = { Text("Horizon Clock") }) }) { padding ->
    Column(Modifier.fillMaxSize().padding(padding).verticalScroll(rememberScrollState())) {
      SettingRow(
        "Open the Clock",
        "Full screen and kept on until you go back. Also a long press on the app's icon away.",
      ) {
        ClockActivity.open(context)
      }
      HorizontalDivider()
      SettingRow(
        "Use as Screen Saver",
        if (noScreenSaverSettings) {
          "This device has no screen saver settings to open. The clock above stays on while it's open."
        } else {
          "Shows the clock whenever the device sits idle on its charger. Choose Horizon Time under Screen saver."
        },
      ) {
        noScreenSaverSettings = !ClockDreamService.openSettings(context)
      }

      Header("Face")
      for (option in ClockFace.entries) {
        ListItem(
          headlineContent = { Text(option.title) },
          supportingContent = { Text(option.detail) },
          leadingContent = { RadioButton(selected = option == face, onClick = null) },
          modifier =
            Modifier.selectable(selected = option == face, role = Role.RadioButton) {
              ClockPreferences.setFace(context, option)
              face = option
            },
        )
      }

      Header("Place")
      ListItem(
        headlineContent = { Text(placeTitle(place, allowed)) },
        supportingContent = { Text(placeDetail(place, typedIn, allowed, refused)) },
      )
      if (typedIn || !allowed) {
        SettingRow("Use This Device's Location", null) {
          when {
            allowed -> useDevice()
            refused -> {
              wantsDevice = true
              openAppSettings(context)
            }
            else -> askForLocation.launch(Manifest.permission.ACCESS_COARSE_LOCATION)
          }
        }
      }
      SettingRow(if (typedIn) "Change the Place" else "Type the Place In", null) { typing = true }
    }
  }

  if (typing) {
    PlaceDialog(
      initial = place,
      onDismiss = { typing = false },
      onSave = {
        wantsDevice = false
        places.saveTyped(it)
        place = it
        typedIn = true
        typing = false
      },
    )
  }
}

@Composable
private fun SettingRow(title: String, detail: String?, onClick: () -> Unit) {
  ListItem(
    headlineContent = { Text(title) },
    supportingContent = detail?.let { text -> @Composable { Text(text) } },
    modifier = Modifier.clickable(onClick = onClick),
  )
}

@Composable
private fun Header(title: String) {
  Text(
    title,
    Modifier.padding(start = 16.dp, end = 16.dp, top = 28.dp, bottom = 6.dp),
    style = MaterialTheme.typography.titleSmall,
  )
}

private fun placeTitle(place: HorizonCoordinates?, allowed: Boolean): String =
  when {
    place == null && allowed -> "Finding where you are…"
    place == null -> "No place yet"
    else -> format(place)
  }

private fun placeDetail(place: HorizonCoordinates?, typedIn: Boolean, allowed: Boolean, refused: Boolean): String =
  when {
    typedIn -> "Typed in. The device's own location is left alone until you ask for it again."
    refused -> "Location is off for Horizon Clock. Allow it in the app's settings, or type the place in."
    place == null && allowed ->
      "A device with no GPS and no Google services may never find itself. If nothing comes, type the place in."
    place == null -> "The clock needs a place to know when the sun rises there. Approximate is plenty."
    allowed -> "Found by this device, and found again each time the clock opens."
    else -> "Last found by this device. Allow location to keep it current."
  }

/** Two places, as a map shows them: `45.76° N, 4.84° E`. */
private fun format(place: HorizonCoordinates): String {
  fun part(value: Double, positive: String, negative: String) =
    String.format(Locale.getDefault(), "%.2f° %s", abs(value), if (value >= 0) positive else negative)
  return "${part(place.latitude, "N", "S")}, ${part(place.longitude, "E", "W")}"
}

/**
 * Latitude and longitude in one field, as a map app copies them
 * (`45.7640, 4.8357`), south and west negative. Null until both are numbers
 * on the globe.
 */
internal fun parsePlace(text: String): HorizonCoordinates? {
  val parts = text.trim().split(Regex("""\s*[,;\s]\s*""")).filter { it.isNotEmpty() }
  if (parts.size != 2) return null
  val latitude = parts[0].toDoubleOrNull() ?: return null
  val longitude = parts[1].toDoubleOrNull() ?: return null
  if (latitude !in -90.0..90.0 || longitude !in -180.0..180.0) return null
  return HorizonCoordinates(latitude, longitude)
}

@Composable
private fun PlaceDialog(initial: HorizonCoordinates?, onDismiss: () -> Unit, onSave: (HorizonCoordinates) -> Unit) {
  var text by remember {
    mutableStateOf(initial?.let { String.format(Locale.ROOT, "%.4f, %.4f", it.latitude, it.longitude) } ?: "")
  }
  val parsed = parsePlace(text)
  AlertDialog(
    onDismissRequest = onDismiss,
    title = { Text("Where Is the Clock?") },
    text = {
      OutlinedTextField(
        value = text,
        onValueChange = { text = it },
        label = { Text("Latitude, longitude") },
        placeholder = { Text("45.76, 4.84") },
        supportingText = {
          Text(
            if (text.isNotBlank() && parsed == null) {
              "Two numbers, latitude first, with a point for decimals."
            } else {
              "As a map app copies them. South and west are negative."
            }
          )
        },
        isError = text.isNotBlank() && parsed == null,
        singleLine = true,
        // Text rather than a number pad, which on some keyboards has no minus.
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Text),
      )
    },
    confirmButton = { TextButton(onClick = { parsed?.let(onSave) }, enabled = parsed != null) { Text("Save") } },
    dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } },
  )
}

private fun openAppSettings(context: Context) {
  context.startActivity(
    Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null))
  )
}
