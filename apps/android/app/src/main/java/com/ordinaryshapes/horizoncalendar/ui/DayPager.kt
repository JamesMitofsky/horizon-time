package com.ordinaryshapes.horizoncalendar.ui

import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.rememberTextMeasurer
import com.ordinaryshapes.horizoncalendar.CalendarEvent
import com.ordinaryshapes.horizoncalendar.TimeFormat
import com.ordinaryshapes.horizoncalendar.TimelineModel
import com.ordinaryshapes.horizoncalendar.formatted
import com.ordinaryshapes.horizoncalendar.horizonApp
import com.ordinaryshapes.horizontimekit.CalendarDate
import com.ordinaryshapes.horizontimekit.Day
import com.ordinaryshapes.horizontimekit.DayFrame
import com.ordinaryshapes.horizontimekit.Daylight
import com.ordinaryshapes.horizontimekit.HorizonCoordinates
import com.ordinaryshapes.horizontimekit.addingDays
import java.time.Instant
import java.time.ZoneId
import kotlinx.coroutines.launch

/**
 * The days side by side, paging sideways, so a swipe drags the next day in
 * under the finger and lets it settle, and the rollover slides it in.
 *
 * Every page lays out the same length of time, at the same offset from its
 * anchor (`DayFrame`), over one vertical scroll. Aligned by UTC, each frame is
 * a day on from the one before's, so a time of day stays at the same height
 * while the days page past it, during the swipe as well as after, and only the
 * sun's crossings and the shading between them move. The day in view is named,
 * with its daylight, in the bar, which stays put while the timeline scrolls.
 *
 * The pages run ten years either side of the day the screen opened on rather
 * than without end. The pager builds only the pages near the one in view, so
 * the span costs nothing until it's paged through.
 */
@Composable
fun DayPager(
  today: CalendarDate,
  opening: CalendarDate,
  pageFrame: DayFrame,
  coordinates: HorizonCoordinates,
  zone: ZoneId,
  format: TimeFormat,
  now: Instant,
  span: CalendarSpan,
  onSpan: (CalendarSpan) -> Unit,
  onSettings: () -> Unit,
  onShow: (CalendarDate) -> Unit,
  onSelect: (CalendarEvent) -> Unit,
) {
  // Kept across a rotation with the pager's own page, so the two agree.
  val start by rememberSaveable { mutableStateOf(opening.addingDays(-REACH).civilDays) }
  val pages = remember(start) { DateSpan(CalendarDate.fromCivilDays(start), 2 * REACH + 1, 1) }
  val pagerState = rememberPagerState(initialPage = pages.indexOf(opening)) { pages.count }
  val pager = remember(pages, pagerState) { PagerController(pages, pagerState) }
  var openingRequests by remember { mutableIntStateOf(0) }
  val scope = rememberCoroutineScope()
  val shown = pager.dateInView

  // The day in view moves on with the rollover while it's today, and
  // otherwise stays put.
  var previousToday by remember { mutableStateOf(today) }
  LaunchedEffect(today) {
    val old = previousToday
    previousToday = today
    if (old != today && pager.dateInView == old) pager.move(today, old)
  }
  val show by rememberUpdatedState(onShow)
  LaunchedEffect(shown) { show(shown) }

  Column(Modifier.fillMaxSize()) {
    CalendarBar(
      // Without its weekday, the longest fits beside Today in a larger size.
      heading = shown.formatted("MMMMd"),
      isAwayFromToday = shown != today,
      onToday = {
        scope.launch { pager.move(today, shown) }
        openingRequests += 1
      },
      span = span,
      onSpan = onSpan,
      onSettings = onSettings,
    ) {
      DaylightSummary(remember(shown, coordinates, zone) { Day.on(shown, coordinates, zone) })
    }
    TimelinePages(
      today = today,
      pageFrame = pageFrame,
      coordinates = coordinates,
      zone = zone,
      now = now,
      pager = pager,
      openingRequests = openingRequests,
    ) { date, metrics ->
      DayPage(date, pageFrame, coordinates, zone, format, now, metrics, onSelect)
    }
  }
}

/** Ten years of days either side. */
private const val REACH = 3653

/**
 * A day's timeline, from a model built again whenever the day, the place, the
 * calendars shown, or the provider's data change, and drawn again at every
 * hour height and scroll offset without touching any of them. The timeline
 * lays out the frame every page shares, which holds the day's span and the
 * ends of the days either side.
 */
@Composable
private fun DayPage(
  date: CalendarDate,
  pageFrame: DayFrame,
  coordinates: HorizonCoordinates,
  zone: ZoneId,
  format: TimeFormat,
  now: Instant,
  metrics: PageMetrics,
  onSelect: (CalendarEvent) -> Unit,
) {
  val timelines = LocalContext.current.horizonApp.timelines
  val day = remember(date, coordinates, zone) { Day.on(date, coordinates, zone) }
  val next = remember(date, coordinates, zone) { Day.on(date.addingDays(1), coordinates, zone) }
  val extent = remember(day, pageFrame, coordinates) { pageFrame.interval(day, coordinates) }
  val model = rememberTimelineModel(timelines.key(day, next, extent, coordinates, format))
  DayTimeline(model, now, metrics, onSelect)
}

/** A day's timeline with its gutter, drawn into one canvas (see `Timeline`). */
@Composable
private fun DayTimeline(
  model: TimelineModel?,
  now: Instant,
  metrics: PageMetrics,
  onSelect: (CalendarEvent) -> Unit,
) {
  val colors = LocalHorizonColors.current
  val style = rememberTimelineStyle(colors)
  val measurer = rememberTextMeasurer(cacheSize = 64)
  val density = LocalDensity.current
  val gutter = remember(model, style, density) { model?.let { layoutGutter(it, measurer, style, density, 0.8f) } }
  val select by rememberUpdatedState(onSelect)

  fun geometry(width: Float) =
    TimelineGeometry(
      left = 0f,
      width = width,
      leading = Timeline.GUTTER_WIDTH * density.density,
      frameTop = -metrics.scroll.offset,
      hourPx = metrics.hourHeight * density.density,
      density = density,
      isCompact = false,
    )

  Spacer(
    Modifier.fillMaxSize()
      .pointerInput(model, metrics.hourHeight) {
        detectTapGestures { point ->
          val tapped = model?.let { eventAt(it, geometry(size.width.toFloat()), point) }
          tapped?.let { select(it.event) }
        }
      }
      .drawBehind {
        if (model == null) {
          drawRect(phaseTint(Daylight.Phase.DAY, colors.isDark))
          return@drawBehind
        }
        val g = geometry(size.width)
        val shown = shownLines(model, g)
        drawShading(model, g, colors.isDark)
        drawRules(model, shown, g, style)
        drawSwitches(model, g, style)
        drawEvents(model, g, style, measurer)
        // The line for now runs on into the days either side, wherever the
        // page shows any of them.
        drawNow(model, now, 0f, model.hours, g, style)
        gutter?.let { drawGutterLabels(model, it, shown, g, Timeline.GUTTER_MARGIN * density.density) }
      }
  )
}
