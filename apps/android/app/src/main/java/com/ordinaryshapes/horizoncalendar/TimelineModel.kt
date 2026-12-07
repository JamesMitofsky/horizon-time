package com.ordinaryshapes.horizoncalendar

import android.util.LruCache
import com.ordinaryshapes.horizontimekit.Day
import com.ordinaryshapes.horizontimekit.Daylight
import com.ordinaryshapes.horizontimekit.HiddenCalendars
import com.ordinaryshapes.horizontimekit.HorizonCoordinates
import com.ordinaryshapes.horizontimekit.HorizonCrossing
import com.ordinaryshapes.horizontimekit.HorizonLabel
import com.ordinaryshapes.horizontimekit.HorizonTime
import com.ordinaryshapes.horizontimekit.SunCycle
import com.ordinaryshapes.horizontimekit.TimeSpan
import com.ordinaryshapes.horizontimekit.TimelineLayout
import com.ordinaryshapes.horizontimekit.secondsUntil
import java.time.Instant
import kotlin.math.ceil
import kotlin.math.floor
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * What a timeline lays out, short of how tall an hour is: the frame's shading,
 * every gutter line it might show with its text already formatted, where the
 * days either side begin, the middays, and the events as plain values with
 * their readings, clock times and columns worked out. Built once for a day,
 * place and set of events, and laid out at any hour height from then on.
 *
 * Every instant is also held as hours from the top of the frame, so placing
 * it at an hour height is one multiplication.
 */
class TimelineModel(
  /** The stretch of time that's this day's. */
  val span: TimeSpan,
  /** The stretch of time shown, top to bottom: the page's frame, which holds `span` and the ends of the days either side. */
  val extent: TimeSpan,
  val zones: List<ZoneBand>,
  /** Every line the gutter could show, in order. Which are shown depends on how far apart they'd be. */
  val gutterLines: List<GutterLine>,
  /** Where this day begins and where the next one does, wherever the frame shows more than this day's own span. */
  val boundaries: List<Float>,
  /** Each day's midday that the frame shows. */
  val middays: List<Float>,
  val events: List<EventItem>,
  /** `span`, in hours from the top of the frame. */
  val spanTop: Float,
  val spanBottom: Float,
  /** The frame's length, in hours. */
  val hours: Float,
) {
  class ZoneBand(val phase: Daylight.Phase, val top: Float, val bottom: Float)

  class GutterLine(
    val hours: Float,
    /** The reading's count, e.g. `3:00`, or the crossing's name. */
    val primary: String,
    /** The reading's label after its count, shown abbreviated, e.g. `TR`. */
    val label: HorizonLabel?,
    /** The clock time beneath, empty where there's none. */
    val secondary: String,
    /** The horizon crossing this line marks, if it marks one. */
    val crossing: HorizonCrossing?,
  ) {
    val isCrossing: Boolean
      get() = crossing != null

    /** The line's first row of text, e.g. `3:00 PR`. */
    val primaryText: String
      get() = if (label != null) "$primary ${label.abbreviation}" else primary
  }

  class EventItem(
    val event: CalendarEvent,
    val title: String,
    /** Its Horizon Time reading with its flipside, and its clock time, e.g. `3:00 pastrise (7:12 tilset) · 10:52`. */
    val subtitle: String,
    val top: Float,
    /** At least `MINIMUM_EVENT_HOURS` below `top`, since it's drawn at least that tall. */
    val bottom: Float,
    val color: Int,
    /** Over before this day begins, or starting once the next has. */
    val isOutsideSpan: Boolean,
    val column: Int,
    val columns: Int,
  )

  /** The position of `instant` in the frame, in hours from its top, held to the frame. */
  fun hoursAt(instant: Instant): Float = hoursFrom(extent, instant)

  companion object {
    /** Events shorter than this are drawn as if they were this long. */
    const val MINIMUM_EVENT_SECONDS = 20L * 60
    const val MINIMUM_EVENT_HOURS = MINIMUM_EVENT_SECONDS / 3600f

    private fun hoursFrom(extent: TimeSpan, instant: Instant): Float {
      val clamped =
        when {
          instant.isBefore(extent.start) -> extent.start
          instant.isAfter(extent.end) -> extent.end
          else -> instant
        }
      return (extent.start.secondsUntil(clamped) / 3600).toFloat()
    }

    /** Builds a model. Runs solar maths and formats text, so off the main thread. */
    fun build(
      day: Day,
      next: Day,
      extent: TimeSpan,
      coordinates: HorizonCoordinates,
      events: List<CalendarEvent>,
      format: TimeFormat,
    ): TimelineModel {
      val span = day.timeline(next, coordinates)
      fun at(instant: Instant) = hoursFrom(extent, instant)
      fun isShown(instant: Instant) = instant in extent

      val zones =
        Daylight.zones(extent, coordinates).map { ZoneBand(it.phase, at(it.interval.start), at(it.interval.end)) }

      // The sun cycles that reach into the frame: the day's own, and the ones
      // either side where there are any.
      val cycles: List<SunCycle> =
        when (day) {
          is Day.Sun ->
            listOfNotNull(
              SunCycle.on(day.cycle.date.addingDays(-1), coordinates),
              day.cycle,
              SunCycle.on(day.cycle.date.addingDays(1), coordinates),
            )
          is Day.Midnight -> emptyList()
        }

      val gutterLines: List<GutterLine> =
        when (day) {
          is Day.Sun -> {
            fun crossing(instant: Instant, kind: HorizonCrossing) =
              instant to GutterLine(at(instant), kind.title, null, format.clock(instant), kind)
            // Above sunrise is the night before, read against its own sunset,
            // and below the next sunrise is the next day, read against that.
            // One cycle's next sunrise is the next one's sunrise, so it's drawn
            // once.
            val crossings =
              cycles.flatMap {
                listOf(crossing(it.sunrise, HorizonCrossing.SUNRISE), crossing(it.sunset, HorizonCrossing.SUNSET))
              } + listOfNotNull(cycles.lastOrNull()?.let { crossing(it.nextSunrise, HorizonCrossing.SUNRISE) })
            val marks =
              cycles.flatMap { it.hourMarks }.map {
                it.instant to GutterLine(at(it.instant), it.display, it.label, format.clock(it.instant), null)
              }
            (crossings + marks).filter { isShown(it.first) }.sortedBy { it.first }.map { it.second }
          }
          is Day.Midnight -> {
            // Whole hours on the clock, counted from the day's midnight, which
            // the frame's own edges needn't fall on.
            val midnight = day.span.start
            val first = ceil(midnight.secondsUntil(extent.start) / 3600).toLong()
            val last = floor(midnight.secondsUntil(extent.end) / 3600).toLong()
            (first..last).map {
              val instant = midnight.plusSeconds(it * 3600)
              GutterLine(at(instant), format.clock(instant), null, "", null)
            }
          }
        }

      val boundaries = buildList {
        if (extent.start.isBefore(span.start)) add(at(span.start))
        if (span.end.isBefore(extent.end)) add(at(span.end))
      }
      val middays = cycles.map { it.midday }.filter(::isShown).map(::at)

      val placements =
        TimelineLayout.place(
          events.map { TimelineLayout.Item(it.instanceId, it.start, it.end) },
          MINIMUM_EVENT_SECONDS,
        )
      val items =
        events.map { event ->
          val start = event.start
          val end = event.end
          // The reading first, its flipside after it in parentheses, as the
          // site writes the pair where it can't set the flipside smaller.
          val horizon =
            HorizonTime.at(start, coordinates)?.let { reading ->
              HorizonTime.flipside(start, coordinates)?.let { "${reading.text} (${it.text})" } ?: reading.text
            }
          val placement = placements[event.instanceId] ?: TimelineLayout.Placement(0, 1)
          val top = at(start)
          EventItem(
            event = event,
            title = event.title,
            subtitle = listOfNotNull(horizon, format.clock(start)).joinToString(" · "),
            top = top,
            bottom = maxOf(at(end), top + MINIMUM_EVENT_HOURS),
            color = event.color,
            // A zero-length event at the top is still this day's.
            isOutsideSpan = !start.isBefore(span.end) || (!end.isAfter(span.start) && start != span.start),
            column = placement.column,
            columns = placement.columns,
          )
        }

      return TimelineModel(
        span = span,
        extent = extent,
        zones = zones,
        gutterLines = gutterLines,
        boundaries = boundaries,
        middays = middays,
        events = items,
        spanTop = at(span.start),
        spanBottom = at(span.end),
        hours = (extent.duration.toMillis() / 3_600_000.0).toFloat(),
      )
    }
  }
}

/** What the crossing's called, in the gutter. */
val HorizonCrossing.title: String
  get() =
    when (this) {
      HorizonCrossing.SUNRISE -> "Sunrise"
      HorizonCrossing.SUNSET -> "Sunset"
    }

/** The label's initials, for the gutter's narrow readings: `PR`, `TS`, `PS`, `TR`. */
val HorizonLabel.abbreviation: String
  get() =
    when (this) {
      HorizonLabel.PASTRISE -> "PR"
      HorizonLabel.TILSET -> "TS"
      HorizonLabel.PASTSET -> "PS"
      HorizonLabel.TILRISE -> "TR"
    }

/**
 * Builds timeline models off the main thread and keeps the recent ones, so a
 * page sliding in, or laid out again at a new hour height, takes the one
 * already built. A page asks with everything its model depends on in the
 * key: the day, its frame, the place, the store's revision and the calendars
 * shown, and the clock's format.
 */
class TimelineModels(private val store: CalendarStore) {
  data class Key(
    val day: Day,
    val next: Day,
    val extent: TimeSpan,
    val coordinates: HorizonCoordinates,
    val revision: Int,
    val hidden: HiddenCalendars,
    val calendarIds: List<Long>,
    /** False for a week's gutter, which wants the day's lines and not its events. */
    val readsEvents: Boolean,
    val format: TimeFormat,
  )

  private val cache = LruCache<Key, TimelineModel>(48)

  /** The model for `key` if it's already built. */
  fun peek(key: Key): TimelineModel? = cache.get(key)

  /** The model for `key`, built on a background thread if it isn't already. */
  suspend fun load(key: Key): TimelineModel {
    cache.get(key)?.let { return it }
    return withContext(Dispatchers.IO) {
      val events =
        if (key.readsEvents) {
          // A zero-length event at the top still belongs here.
          store.events(key.extent, key.calendarIds).filter {
            (it.start.isBefore(key.extent.end) && it.end.isAfter(key.extent.start)) ||
              it.start == key.extent.start
          }
        } else {
          emptyList()
        }
      TimelineModel.build(key.day, key.next, key.extent, key.coordinates, events, key.format).also {
        cache.put(key, it)
      }
    }
  }

  /** A key for `day`'s model as the store stands now. */
  fun key(
    day: Day,
    next: Day,
    extent: TimeSpan,
    coordinates: HorizonCoordinates,
    format: TimeFormat,
    readsEvents: Boolean = true,
  ): Key =
    Key(
      day = day,
      next = next,
      extent = extent,
      coordinates = coordinates,
      // Without events, nothing the store changes reaches the model.
      revision = if (readsEvents) store.revision else 0,
      hidden = if (readsEvents) store.hidden else HiddenCalendars(),
      calendarIds = if (readsEvents) store.visibleCalendarIds() else emptyList(),
      readsEvents = readsEvents,
      format = format,
    )
}
