package com.ordinaryshapes.horizoncalendar.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.displayCutout
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.union
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.ordinaryshapes.horizoncalendar.hoursAndMinutes
import com.ordinaryshapes.horizontimekit.Day
import com.ordinaryshapes.horizontimekit.secondsUntil
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.roundToLong
import kotlin.math.sin

/** How much of the calendar a page shows, which the bar's menu changes and the app keeps. */
enum class CalendarSpan {
  DAY,
  WEEK,
}

/**
 * The bar over the pages, a day's or a week's: the one in view named at the
 * leading edge, large, with a summary beneath, and level with the name at the
 * trailing edge Today, where the pages are away from it, then a menu of the
 * spans and Settings.
 *
 * Drawn by the screen itself, as on iOS, so it's as tall as its contents and
 * the name shrinks to fit beside the buttons rather than running under them.
 * Solid, so the timeline doesn't show through it, and it runs up under the
 * status bar.
 */
@Composable
fun CalendarBar(
  heading: String,
  isAwayFromToday: Boolean,
  onToday: () -> Unit,
  span: CalendarSpan,
  onSpan: (CalendarSpan) -> Unit,
  onSettings: () -> Unit,
  summary: @Composable () -> Unit,
) {
  val colors = LocalHorizonColors.current
  Column(
    Modifier.fillMaxWidth()
      .background(MaterialTheme.colorScheme.background)
      .windowInsetsPadding(
        WindowInsets.statusBars
          .union(WindowInsets.displayCutout)
          .only(WindowInsetsSides.Top + WindowInsetsSides.Horizontal)
      )
      .padding(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 8.dp),
    verticalArrangement = Arrangement.spacedBy(3.dp),
  ) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
      BasicText(
        heading,
        Modifier.weight(1f),
        style = TextStyle(fontSize = 34.sp, fontWeight = FontWeight.Bold, color = colors.primaryText),
        maxLines = 1,
        // Shrinks as far as iOS's `minimumScaleFactor(0.6)` lets the name.
        autoSize = TextAutoSize.StepBased(minFontSize = 20.sp, maxFontSize = 34.sp, stepSize = 1.sp),
      )
      BarControls(isAwayFromToday, onToday, span, onSpan, onSettings)
    }
    summary()
  }
}

/** Today, then the menu, in one capsule as a navigation bar groups them. */
@Composable
private fun BarControls(
  isAwayFromToday: Boolean,
  onToday: () -> Unit,
  span: CalendarSpan,
  onSpan: (CalendarSpan) -> Unit,
  onSettings: () -> Unit,
) {
  val colors = LocalHorizonColors.current
  var menuOpen by remember { mutableStateOf(false) }
  Surface(shape = CircleShape, color = MaterialTheme.colorScheme.surfaceContainer) {
    Row(Modifier.heightIn(min = 44.dp), verticalAlignment = Alignment.CenterVertically) {
      if (isAwayFromToday) {
        TextButton(onClick = onToday, modifier = Modifier.padding(start = 4.dp)) {
          Text("Today", color = colors.primaryText, fontWeight = FontWeight.Medium, fontSize = 17.sp)
        }
      }
      // Last, so it keeps the trailing corner whether or not Today shows
      // beside it. One menu for the spans and Settings rather than a button
      // each, so the name keeps the room.
      Box {
        IconButton(onClick = { menuOpen = true }) {
          Icon(Icons.Filled.MoreVert, contentDescription = "More", tint = colors.primaryText)
        }
        DropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }) {
          for ((option, title) in listOf(CalendarSpan.DAY to "Day", CalendarSpan.WEEK to "Week")) {
            DropdownMenuItem(
              text = { Text(title) },
              onClick = {
                menuOpen = false
                onSpan(option)
              },
              leadingIcon = {
                if (option == span) Icon(Icons.Filled.Check, contentDescription = null)
                else Box(Modifier.size(24.dp))
              },
            )
          }
          HorizontalDivider()
          DropdownMenuItem(
            text = { Text("Settings") },
            onClick = {
              menuOpen = false
              onSettings()
            },
            leadingIcon = { Icon(Icons.Filled.Settings, contentDescription = null) },
          )
        }
      }
    }
  }
}

/** A line of the bar's summary: a sun, standing for "of daylight", then the text, in the secondary grey. */
@Composable
fun SummaryLine(text: String, showsSun: Boolean = true) {
  val colors = LocalHorizonColors.current
  Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
    if (showsSun) SunGlyph(15.dp, colors.secondaryText)
    Text(text, color = colors.secondaryText, fontSize = 15.sp, maxLines = 1)
  }
}

/**
 * How long the sun is up on `day`, from its sunrise to its sunset, after a
 * sun, e.g. `☀ 11h 32m`. The crossings themselves are on the timeline.
 */
@Composable
fun DaylightSummary(day: Day) {
  when (day) {
    is Day.Sun -> {
      val minutes = (day.cycle.sunrise.secondsUntil(day.cycle.sunset) / 60).roundToLong()
      SummaryLine(hoursAndMinutes(minutes))
    }
    is Day.Midnight -> SummaryLine("No sunrise or sunset", showsSun = false)
  }
}

/** A sun drawn small: a disc and eight rays, as iOS's `sun.max` symbol has. */
@Composable
fun SunGlyph(size: Dp, color: Color) {
  Canvas(Modifier.size(size)) {
    val centre = Offset(this.size.width / 2, this.size.height / 2)
    val unit = this.size.minDimension / 2
    drawCircle(color, unit * 0.36f, centre)
    for (ray in 0 until 8) {
      val angle = ray * PI / 4
      val direction = Offset(cos(angle).toFloat(), sin(angle).toFloat())
      drawLine(
        color,
        centre + direction * (unit * 0.6f),
        centre + direction * (unit * 0.92f),
        strokeWidth = unit * 0.14f,
        cap = StrokeCap.Round,
      )
    }
  }
}
