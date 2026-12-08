package com.ordinaryshapes.horizoncalendar.ui

import android.app.AlarmManager
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.DateRange
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withLink
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.LifecycleResumeEffect
import com.ordinaryshapes.horizoncalendar.CalendarInfo
import com.ordinaryshapes.horizoncalendar.clock.ClockActivity
import com.ordinaryshapes.horizoncalendar.clock.ClockDreamService
import com.ordinaryshapes.horizoncalendar.clock.ClockFace
import com.ordinaryshapes.horizoncalendar.clock.ClockPreferences
import com.ordinaryshapes.horizoncalendar.cover.CoverPreferences
import com.ordinaryshapes.horizoncalendar.cover.CoverScreenService
import com.ordinaryshapes.horizoncalendar.horizonApp

/** The app's settings, pushed from the bar's menu, each a page of its own, with the site's credit at the foot. */
@Composable
fun SettingsScreen(onBack: () -> Unit, onCalendars: () -> Unit, onClock: () -> Unit) {
  val context = LocalContext.current
  // Whether the widgets can change on the dot. Read again on coming back from
  // the system's page for it.
  var exactAlarms by remember { mutableStateOf(canScheduleExactAlarms(context)) }
  var coverEnabled by remember { mutableStateOf(CoverPreferences.isEnabled(context)) }
  var canOverlay by remember { mutableStateOf(Settings.canDrawOverlays(context)) }
  LifecycleResumeEffect(Unit) {
    exactAlarms = canScheduleExactAlarms(context)
    coverEnabled = CoverPreferences.isEnabled(context)
    canOverlay = Settings.canDrawOverlays(context)
    onPauseOrDispose {}
  }

  Page(title = "Settings", onBack = onBack) {
    Column(Modifier.fillMaxSize()) {
      SettingsRow(Icons.Filled.DateRange, "Calendars", onClick = onCalendars)
      HorizontalDivider(Modifier.padding(start = 56.dp))
      SettingsRow(
        Icons.Filled.Home,
        "Clock",
        detail = "Horizon Time full screen, to leave on in a room.",
        onClick = onClock,
      )
      HorizontalDivider(Modifier.padding(start = 56.dp))
      SettingsRow(
        Icons.Filled.Lock,
        if (coverEnabled) "Outer Cover Screen (On)" else "Outer Cover Screen (Off)",
        detail =
          if (!canOverlay) {
            "Shows Horizon Time exclusively on the exterior cover display. Tap to allow overlay access."
          } else if (coverEnabled) {
            "Showing the current sky on the exterior cover display. Tap to turn off."
          } else {
            "Replace the exterior cover display with the current Horizon Time sky."
          },
        onClick = {
          if (!canOverlay) {
            context.startActivity(
              Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:${context.packageName}"))
            )
          } else if (coverEnabled) {
            CoverScreenService.stop(context)
            coverEnabled = false
          } else {
            CoverScreenService.start(context)
            coverEnabled = true
          }
        },
      )
      // Only where Android asks the person to allow it.
      if (!exactAlarms && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        HorizontalDivider(Modifier.padding(start = 56.dp))
        SettingsRow(
          Icons.Filled.Refresh,
          "Widgets on the minute",
          detail = "Lets the widgets change the moment the reading does, rather than up to a minute late.",
          onClick = {
            context.startActivity(
              Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:${context.packageName}"))
            )
          },
        )
      }
      Spacer(Modifier.weight(1f))
      ParagondayCredit(Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 16.dp, bottom = 32.dp))
    }
  }
}

private fun canScheduleExactAlarms(context: android.content.Context): Boolean =
  Build.VERSION.SDK_INT < Build.VERSION_CODES.S ||
    context.getSystemService(AlarmManager::class.java).canScheduleExactAlarms()

/**
 * The clock: open it, make it the screen saver, and choose its face. Made
 * for a reflective monochrome tablet such as the Daylight DC-1, and as at
 * home on any Android tablet on a stand.
 */
@Composable
fun ClockSettings(onBack: () -> Unit) {
  val context = LocalContext.current
  var face by remember { mutableStateOf(ClockPreferences.face(context)) }
  var noSettings by remember { mutableStateOf(false) }
  Page(title = "Clock", onBack = onBack) {
    LazyColumn(Modifier.fillMaxSize()) {
      item {
        SettingsRow(
          Icons.Filled.PlayArrow,
          "Open the Clock",
          detail = "Full screen and kept on until you go back. Also a long press on the app's icon away.",
          onClick = { ClockActivity.open(context) },
        )
        HorizontalDivider(Modifier.padding(start = 56.dp))
        SettingsRow(
          Icons.Filled.Settings,
          "Use as Screen Saver",
          detail =
            if (noSettings) {
              "This device has no screen saver settings to open. The clock above stays on while it's open."
            } else {
              "Shows the clock whenever the tablet sits idle on its charger. Choose Horizon Time under Screen saver."
            },
          onClick = { noSettings = !ClockDreamService.openSettings(context) },
        )
        Text(
          "Face",
          Modifier.padding(start = 16.dp, end = 16.dp, top = 28.dp, bottom = 6.dp),
          color = LocalHorizonColors.current.secondaryText,
          fontSize = 13.sp,
        )
      }
      items(ClockFace.entries, key = { it.key }) { option ->
        FaceRow(option, selected = option == face) {
          ClockPreferences.setFace(context, option)
          face = option
        }
      }
    }
  }
}

@Composable
private fun FaceRow(face: ClockFace, selected: Boolean, onClick: () -> Unit) {
  Row(
    Modifier.fillMaxWidth().clickable(onClick = onClick).padding(horizontal = 16.dp, vertical = 12.dp),
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(14.dp),
  ) {
    if (selected) {
      Icon(Icons.Filled.CheckCircle, contentDescription = null, Modifier.size(26.dp), tint = Accent)
    } else {
      val ring = LocalHorizonColors.current.tertiaryText
      Canvas(Modifier.size(26.dp)) {
        drawCircle(ring, size.minDimension / 2 - 2.dp.toPx(), Offset(size.width / 2, size.height / 2), style = Stroke(1.5.dp.toPx()))
      }
    }
    Column(Modifier.weight(1f)) {
      Text(face.title, fontSize = 17.sp)
      Text(face.detail, fontSize = 13.sp, color = LocalHorizonColors.current.secondaryText)
    }
  }
}

/** Which calendars the timeline shows, by account. Choices are kept across launches (`HiddenCalendars`). */
@Composable
fun CalendarPicker(onBack: () -> Unit) {
  val store = LocalContext.current.horizonApp.calendars
  // The store's calendars arrive sorted by account, so grouping keeps that order.
  val accounts = store.calendars.groupBy { it.accountType to it.accountName }.toList()
  Page(title = "Calendars", onBack = onBack) {
    if (store.calendars.isEmpty()) {
      Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        Text("No Calendars", color = LocalHorizonColors.current.secondaryText, fontSize = 17.sp)
      }
    } else {
      CalendarList(accounts)
    }
  }
}

@Composable
private fun CalendarList(accounts: List<Pair<Pair<String, String>, List<CalendarInfo>>>) {
  LazyColumn(Modifier.fillMaxSize()) {
    for ((account, calendars) in accounts) {
      item(key = "${account.first}:${account.second}") {
        Text(
          account.second,
          Modifier.padding(start = 16.dp, end = 16.dp, top = 20.dp, bottom = 6.dp),
          color = LocalHorizonColors.current.secondaryText,
          fontSize = 13.sp,
        )
      }
      items(calendars, key = { it.id }) { calendar -> CalendarRow(calendar) }
    }
  }
}

@Composable
private fun CalendarRow(calendar: CalendarInfo) {
  val store = LocalContext.current.horizonApp.calendars
  val visible = store.isVisible(calendar)
  val color = Color(calendar.color).copy(alpha = 1f)
  Row(
    Modifier.fillMaxWidth().clickable { store.setVisible(!visible, calendar) }.padding(horizontal = 16.dp, vertical = 12.dp),
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(14.dp),
  ) {
    if (visible) {
      Icon(Icons.Filled.CheckCircle, contentDescription = null, Modifier.size(26.dp), tint = color)
    } else {
      Canvas(Modifier.size(26.dp)) {
        drawCircle(color, size.minDimension / 2 - 2.dp.toPx(), Offset(size.width / 2, size.height / 2), style = Stroke(1.5.dp.toPx()))
      }
    }
    Text(calendar.title, fontSize = 17.sp)
  }
}

/** A page of Settings: a bar with a back arrow and the page's title over `content`. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun Page(title: String, onBack: () -> Unit, content: @Composable () -> Unit) {
  Scaffold(
    topBar = {
      TopAppBar(
        title = { Text(title) },
        navigationIcon = {
          IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back") }
        },
        colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.background),
      )
    },
    containerColor = MaterialTheme.colorScheme.background,
  ) { padding ->
    Box(Modifier.padding(padding).navigationBarsPadding()) { content() }
  }
}

@Composable
private fun SettingsRow(icon: ImageVector, title: String, detail: String? = null, onClick: () -> Unit) {
  Row(
    Modifier.fillMaxWidth().clickable(onClick = onClick).padding(horizontal = 16.dp, vertical = 14.dp),
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(16.dp),
  ) {
    Icon(icon, contentDescription = null, tint = Accent)
    Column(Modifier.weight(1f)) {
      Text(title, fontSize = 17.sp)
      detail?.let { Text(it, fontSize = 13.sp, color = LocalHorizonColors.current.secondaryText) }
    }
    Icon(
      Icons.AutoMirrored.Filled.KeyboardArrowRight,
      contentDescription = null,
      tint = LocalHorizonColors.current.tertiaryText,
    )
  }
}

/**
 * The credit at the foot of every page of the site
 * (`apps/web/src/components/ParagondayCredit.svelte`), in the same words, with
 * the name drawn the way the site draws it: italic, serif, underlined faintly
 * and followed by an arrow. As on the site, the name alone is the link, in
 * teal, on a line of its own close beneath the rest. The site's face is a
 * commercial one licensed for the web, so the name is set in the system serif.
 */
@Composable
private fun ParagondayCredit(modifier: Modifier) {
  val colors = LocalHorizonColors.current
  val teal = Color(0xFF008080)
  val text = buildAnnotatedString {
    append("An artifact in dialogue with\n")
    withLink(
      LinkAnnotation.Url(
        "https://paragonday.systems/",
        TextLinkStyles(
          SpanStyle(
            color = teal,
            fontFamily = FontFamily.Serif,
            fontStyle = FontStyle.Italic,
            textDecoration = TextDecoration.Underline,
          )
        ),
      )
    ) {
      // A no-break space and a word joiner keep the name and its arrow on one
      // line, as the site's whitespace-nowrap does.
      append("Paragonday Systems")
    }
    append("⁠")
    withStyle(SpanStyle(color = colors.tertiaryText)) { append(" ↗") }
  }
  Text(
    text,
    modifier.background(MaterialTheme.colorScheme.background),
    // Between the label colour and the secondary grey, as on iOS.
    color = colors.primaryText.copy(alpha = 0.72f),
    fontSize = 16.sp,
    lineHeight = 26.sp,
    textAlign = TextAlign.Center,
  )
}
