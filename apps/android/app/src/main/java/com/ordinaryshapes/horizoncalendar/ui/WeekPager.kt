package com.ordinaryshapes.horizoncalendar.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.wrapContentSize
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.ordinaryshapes.horizoncalendar.CalendarEvent
import com.ordinaryshapes.horizoncalendar.TimeFormat
import com.ordinaryshapes.horizoncalendar.TimelineModel
import com.ordinaryshapes.horizoncalendar.formatted
import com.ordinaryshapes.horizoncalendar.horizonApp
import com.ordinaryshapes.horizoncalendar.minutesOnly
import com.ordinaryshapes.horizoncalendar.weekTitle
import com.ordinaryshapes.horizontimekit.CalendarDate
import com.ordinaryshapes.horizontimekit.Day
import com.ordinaryshapes.horizontimekit.DayFrame
import com.ordinaryshapes.horizontimekit.Daylight
import com.ordinaryshapes.horizontimekit.HorizonCoordinates
import com.ordinaryshapes.horizontimekit.TimeSpan
import com.ordinaryshapes.horizontimekit.addingDays
import com.ordinaryshapes.horizontimekit.daysSince
import com.ordinaryshapes.horizontimekit.secondsUntil
import com.ordinaryshapes.horizontimekit.startOfWeek
import java.time.Instant
import java.time.ZoneId
import java.time.temporal.WeekFields
import java.util.Locale
import kotlin.math.abs
import kotlin.math.roundToLong
import kotlinx.coroutines.launch

/** The height of the header naming a week's days. */
private val HEADER_HEIGHT = 46.dp

/** Ten years of weeks either side. */
private const val REACH = 522

/**
 * The weeks side by side, as the days are in theirs, each a page of seven
 * columns that begins on the locale's first day of the week.
 *
 * Each column is a day's timeline, laying out that day's own frame
 * (`DayFrame`), so the alignment that holds a time of day still from one
 * day's page to the next holds it at the same height across the week's
 * columns too. They share the day pages' pinch and where they open, so
 * switching between a day and its week keeps the hours the same height.
 */
@Composable
fun WeekPager(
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
  /** Told the first day of the week in view whenever it changes. */
  onShow: (CalendarDate) -> Unit,
  /** Asked to show a day of the week on its own page. */
  onOpen: (CalendarDate) -> Unit,
  onSelect: (CalendarEvent) -> Unit,
) {
  // Weeks begin on the weekday the locale began them on when the pager was
  // made, and the week holding a date is worked out from the pages rather
  // than the locale again, so the two always agree.
  val start by rememberSaveable {
    val firstWeekday = WeekFields.of(Locale.getDefault()).firstDayOfWeek.value
    mutableStateOf(opening.startOfWeek(firstWeekday).addingDays(-7 * REACH).civilDays)
  }
  val weeks = remember(start) { DateSpan(CalendarDate.fromCivilDays(start), 2 * REACH + 1, 7) }
  val opened = remember(weeks) { weekHolding(opening, weeks) }
  val pagerState = rememberPagerState(initialPage = weeks.indexOf(opened)) { weeks.count }
  val pager = remember(weeks, pagerState) { PagerController(weeks, pagerState) }
  var openingRequests by remember { mutableIntStateOf(0) }
  val scope = rememberCoroutineScope()
  val thisWeek = weekHolding(today, weeks)
  val shown = pager.dateInView

  // The week in view moves on with the rollover into the next while it's this
  // week, and otherwise stays put.
  var previousWeek by remember { mutableStateOf(thisWeek) }
  LaunchedEffect(thisWeek) {
    val old = previousWeek
    previousWeek = thisWeek
    if (old != thisWeek && pager.dateInView == old) pager.move(thisWeek, old)
  }
  val show by rememberUpdatedState(onShow)
  LaunchedEffect(shown) { show(shown) }

  Column(Modifier.fillMaxSize()) {
    CalendarBar(
      heading = remember(shown, zone) { weekTitle(shown, shown.addingDays(6), zone) },
      isAwayFromToday = shown != thisWeek,
      onToday = {
        scope.launch { pager.move(thisWeek, shown) }
        openingRequests += 1
      },
      span = span,
      onSpan = onSpan,
      onSettings = onSettings,
    ) {
      WeekDaylightSummary(
        remember(shown, coordinates, zone) { Day.on(shown, coordinates, zone) },
        remember(shown, coordinates, zone) { Day.on(shown.addingDays(6), coordinates, zone) },
      )
    }
    TimelinePages(
      today = today,
      pageFrame = pageFrame,
      coordinates = coordinates,
      zone = zone,
      now = now,
      pager = pager,
      openingRequests = openingRequests,
      headerHeight = HEADER_HEIGHT,
    ) { weekStart, metrics ->
      WeekPage(weekStart, today, pageFrame, coordinates, zone, format, now, metrics, onOpen, onSelect)
    }
  }
}

/** The first day of the week holding `date`, as the pages divide weeks. */
private fun weekHolding(date: CalendarDate, weeks: DateSpan): CalendarDate =
  date.addingDays(-Math.floorMod(date.daysSince(weeks.start), 7))

/** One of a week's days, with everything about it that doesn't change while the week is on screen worked out. */
private class WeekDay(
  val date: CalendarDate,
  val day: Day,
  /** The day after, whose top is where this one's timeline ends. */
  val next: Day,
  /** The frame this day's column lays out. */
  val extent: TimeSpan,
  /** Its day of the month, e.g. `12`. */
  val number: String,
)

/**
 * A week's page: a gutter, then the week's seven days side by side, each its
 * own timeline over its own frame, under a header naming them that stays put
 * as the timelines scroll.
 *
 * One gutter reads for all seven, so it reads one day: today, where the week
 * holds it, and otherwise the week's first day. The others' crossings and
 * hours are their own, drawn across each column, and differ from it by the
 * few minutes the sun moves in a week. Aligned by UTC, its clock times read
 * for every column, except across a change of daylight saving, which moves
 * the clock by the hour.
 */
@Composable
private fun WeekPage(
  start: CalendarDate,
  today: CalendarDate,
  pageFrame: DayFrame,
  coordinates: HorizonCoordinates,
  zone: ZoneId,
  format: TimeFormat,
  now: Instant,
  metrics: PageMetrics,
  onOpen: (CalendarDate) -> Unit,
  onSelect: (CalendarEvent) -> Unit,
) {
  val timelines = LocalContext.current.horizonApp.timelines
  // The sun's maths and the labels' formatting run once a week, not once a
  // frame of a pinch.
  val week =
    remember(start, pageFrame, coordinates, zone) {
      (0 until 7).map { offset ->
        val date = start.addingDays(offset)
        val day = Day.on(date, coordinates, zone)
        WeekDay(
          date = date,
          day = day,
          next = Day.on(date.addingDays(1), coordinates, zone),
          extent = pageFrame.interval(day, coordinates),
          number = date.formatted("d"),
        )
      }
    }
  val models = week.map { day ->
    key(day.date) { rememberTimelineModel(timelines.key(day.day, day.next, day.extent, coordinates, format)) }
  }
  val reference = week.firstOrNull { it.date == today } ?: week[0]
  val gutter =
    rememberTimelineModel(
      timelines.key(reference.day, reference.next, reference.extent, coordinates, format, readsEvents = false)
    )

  Column(Modifier.fillMaxSize()) {
    WeekHeader(week, today, onOpen)
    WeekTimelines(models, gutter, now, metrics, onSelect, Modifier.weight(1f))
  }
}

/** The week's days numbered over their columns, today's in red, each opening the day on its own page. */
@Composable
private fun WeekHeader(week: List<WeekDay>, today: CalendarDate, onOpen: (CalendarDate) -> Unit) {
  val colors = LocalHorizonColors.current
  Row(
    Modifier.fillMaxWidth()
      .height(HEADER_HEIGHT)
      .background(MaterialTheme.colorScheme.background)
      .drawBehind {
        drawLine(
          colors.secondaryText.copy(alpha = 0.3f),
          Offset(0f, size.height),
          Offset(size.width, size.height),
          0.5.dp.toPx(),
        )
      }
  ) {
    // Over the gutter.
    Spacer(Modifier.width(Timeline.GUTTER_WIDTH.dp))
    for (day in week) {
      val isToday = day.date == today
      Box(
        Modifier.weight(1f).fillMaxHeight().clickable { onOpen(day.date) },
        contentAlignment = Alignment.Center,
      ) {
        Text(
          day.number,
          modifier =
            Modifier.defaultMinSize(34.dp, 34.dp)
              .then(if (isToday) Modifier.background(colors.now, CircleShape) else Modifier)
              .wrapContentSize(Alignment.Center),
          color = if (isToday) Color.White else colors.primaryText,
          fontSize = 20.sp,
          fontWeight = if (isToday) FontWeight.Bold else FontWeight.Medium,
          maxLines = 1,
        )
      }
    }
  }
}

/** The gutter and the seven columns, drawn into one canvas under the header. */
@Composable
private fun WeekTimelines(
  models: List<TimelineModel?>,
  gutter: TimelineModel?,
  now: Instant,
  metrics: PageMetrics,
  onSelect: (CalendarEvent) -> Unit,
  modifier: Modifier,
) {
  val colors = LocalHorizonColors.current
  val style = rememberTimelineStyle(colors)
  val measurer = rememberTextMeasurer(cacheSize = 64)
  val density = LocalDensity.current
  val gutterTexts = remember(gutter, style, density) { gutter?.let { layoutGutter(it, measurer, style, density, 0.7f) } }
  val select by rememberUpdatedState(onSelect)
  val gutterWidth = Timeline.GUTTER_WIDTH * density.density

  fun column(index: Int, width: Float): TimelineGeometry {
    val columnWidth = (width - gutterWidth) / 7
    return TimelineGeometry(
      left = gutterWidth + index * columnWidth,
      width = columnWidth,
      leading = 0f,
      frameTop = -metrics.scroll.offset,
      hourPx = metrics.hourHeight * density.density,
      density = density,
      isCompact = true,
    )
  }

  Spacer(
    modifier.fillMaxWidth()
      .pointerInput(models, metrics.hourHeight) {
        detectTapGestures { point ->
          val width = size.width.toFloat()
          if (point.x < gutterWidth) return@detectTapGestures
          val index = ((point.x - gutterWidth) / ((width - gutterWidth) / 7)).toInt().coerceIn(0, 6)
          val model = models.getOrNull(index) ?: return@detectTapGestures
          eventAt(model, column(index, width), point)?.let { select(it.event) }
        }
      }
      .drawBehind {
        // Behind the gutter, day's own colour, as the timeline's ground.
        drawRect(phaseTint(Daylight.Phase.DAY, colors.isDark), size = size.copy(width = gutterWidth))
        for (index in 0 until 7) {
          val g = column(index, size.width)
          val model = models.getOrNull(index)
          if (model == null) {
            drawRect(phaseTint(Daylight.Phase.DAY, colors.isDark), Offset(g.left, 0f), size.copy(width = g.width))
          } else {
            val shown = shownLines(model, g)
            drawShading(model, g, colors.isDark)
            drawRules(model, shown, g, style)
            drawSwitches(model, g, style)
            drawEvents(model, g, style, measurer)
            // Only in the day's own span: across seven columns, a line in the
            // ends of the days either side would read as now on two days.
            drawNow(model, now, model.spanTop, model.spanBottom, g, style)
          }
          // A hairline between days, at each one's leading edge.
          drawLine(
            colors.secondaryText.copy(alpha = 0.3f),
            Offset(g.left, 0f),
            Offset(g.left, size.height),
            0.5.dp.toPx(),
          )
        }
        if (gutter != null && gutterTexts != null) {
          val g =
            TimelineGeometry(
              left = 0f,
              width = gutterWidth,
              leading = gutterWidth,
              frameTop = -metrics.scroll.offset,
              hourPx = metrics.hourHeight * density.density,
              density = density,
              isCompact = false,
            )
          drawGutterLabels(gutter, gutterTexts, shownLines(gutter, g), g, Timeline.GUTTER_MARGIN * density.density)
        }
      }
  )
}

/**
 * How the daylight changes over the week, from its first day's to its last's:
 * by how many minutes, after a sun, e.g. `☀ −20m`.
 */
@Composable
private fun WeekDaylightSummary(first: Day, last: Day) {
  if (first is Day.Sun && last is Day.Sun) {
    // Each to the minute, so the change matches the day view's figures for
    // the first and last days rather than one a minute off from them.
    val from = (first.cycle.sunrise.secondsUntil(first.cycle.sunset) / 60).roundToLong()
    val to = (last.cycle.sunrise.secondsUntil(last.cycle.sunset) / 60).roundToLong()
    // In whole minutes, however many there are: near the poles a week can
    // change by more than an hour.
    val change = to - from
    val sign = if (change > 0) "+" else if (change < 0) "−" else "±"
    SummaryLine(sign + minutesOnly(abs(change)))
  } else if (first is Day.Midnight && last is Day.Midnight) {
    SummaryLine("No sunrise or sunset", showsSun = false)
  } else {
    SummaryLine("Some days without sunrise or sunset", showsSun = false)
  }
}
