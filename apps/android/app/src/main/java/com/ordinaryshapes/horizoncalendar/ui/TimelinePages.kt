package com.ordinaryshapes.horizoncalendar.ui

import android.content.Context
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.ScrollableState
import androidx.compose.foundation.gestures.animateScrollBy
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.calculateCentroid
import androidx.compose.foundation.gestures.calculateZoom
import androidx.compose.foundation.gestures.scrollable
import androidx.compose.foundation.gestures.stopScroll
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.overscroll
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.PagerState
import androidx.compose.foundation.rememberOverscrollEffect
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.core.content.edit
import com.ordinaryshapes.horizoncalendar.TimelineModel
import com.ordinaryshapes.horizoncalendar.TimelineModels
import com.ordinaryshapes.horizoncalendar.horizonApp
import com.ordinaryshapes.horizontimekit.CalendarDate
import com.ordinaryshapes.horizontimekit.Day
import com.ordinaryshapes.horizontimekit.DayFrame
import com.ordinaryshapes.horizontimekit.HorizonCoordinates
import com.ordinaryshapes.horizontimekit.daysSince
import com.ordinaryshapes.horizontimekit.secondsDouble
import java.time.Instant
import java.time.ZoneId
import kotlin.math.max
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/**
 * Dates a fixed number of days apart, a day or a week, each worked out when
 * it's asked for, so a span of years costs nothing to make.
 */
data class DateSpan(val start: CalendarDate, val count: Int, val step: Int) {
  operator fun get(index: Int): CalendarDate = start.addingDays(index * step)

  fun indexOf(date: CalendarDate): Int = date.daysSince(start) / step

  operator fun contains(date: CalendarDate): Boolean {
    val days = date.daysSince(start)
    return days >= 0 && days < count * step && days % step == 0
  }
}

/** A page showing another page's date while a move slides it in. */
data class StandIn(val page: CalendarDate, val date: CalendarDate)

/**
 * Which page of a pager is in view, and the date each page shows: its own,
 * except for one standing in for another while a move slides it in.
 *
 * A move goes a page at a time, as a swipe does, however far it's going, so
 * the date it goes to seems to sit beside whichever one is in view. Paging
 * there outright would slide past, and build, every page between, so the page
 * beside the one in view, on the side the date lies, shows that date instead
 * of its own for as long as the slide takes. Once it's in, the pager is set
 * down on the date's own page, which looks the same, so a swipe from there
 * finds its real neighbours.
 */
@Stable
class PagerController(val pages: DateSpan, val state: PagerState) {
  var standIn by mutableStateOf<StandIn?>(null)
    private set

  /** The date `page` shows. */
  fun dateAt(page: CalendarDate): CalendarDate = standIn?.takeIf { it.page == page }?.date ?: page

  /** The date in view: the page nearest the middle of the screen, as a swipe passes it. */
  val dateInView: CalendarDate
    get() = dateAt(pages[state.currentPage])

  /**
   * Slides from `current`, the date in view, to `target`, one of the pages, as
   * though it were the next page: in from the trailing side if it's later, the
   * leading side if it's earlier.
   */
  suspend fun move(target: CalendarDate, current: CalendarDate) {
    if (target !in pages || target == current) return
    // Already sliding, as when the day rolls over partway through: set the
    // pager down where it's going.
    if (standIn != null) {
      state.scrollToPage(pages.indexOf(target))
      standIn = null
      return
    }
    val beside = current.addingDays(if (target > current) pages.step else -pages.step)
    // At either end of the pages, there's no page beside to slide.
    if (beside !in pages) {
      state.scrollToPage(pages.indexOf(target))
      return
    }
    if (beside == target) {
      state.animateScrollToPage(pages.indexOf(target))
      return
    }
    val slide = StandIn(beside, target)
    // Offscreen until the slide brings it in, so it changes without animating.
    standIn = slide
    try {
      state.animateScrollToPage(pages.indexOf(beside))
    } catch (cancelled: CancellationException) {
      // A swipe took over the slide and left it elsewhere: there's only the
      // stand-in to undo.
      if (standIn == slide) standIn = null
      throw cancelled
    }
    // A later move has already set the pages down.
    if (standIn != slide) return
    // Set on the date's own page, then the stand-in given back its own date,
    // so neither shows: the one looks just like the page left, and the other
    // is now offscreen.
    if (state.currentPage == pages.indexOf(beside)) state.scrollToPage(pages.indexOf(target))
    standIn = null
  }
}

/**
 * Where the pages are scrolled to, in pixels from the top of their content to
 * the top of the screen: one offset for every page, so paging sideways keeps
 * the clock where it was.
 *
 * Kept as one number rather than a scroll view's state because a pinch sets
 * it outright on every frame, together with the hour height, and the bounds it
 * clamps to are worked out from the hour height rather than read back from a
 * layout a frame behind. Pages read it only as they draw, so scrolling
 * redraws them and lays nothing out.
 */
@Stable
class TimelineScroll(initial: Float) {
  var offset by mutableFloatStateOf(initial)
    private set

  /** How far down the content can go: its height less the screen's, set as the pages are laid out. */
  var maxOffset = 0f

  /**
   * Drags and flings: a drag downwards moves the content down, so the offset
   * goes up the content, and whatever runs past either end is left for the
   * overscroll effect.
   */
  val scrollable =
    ScrollableState { delta ->
      val old = offset
      offset = (old - delta).coerceIn(0f, max(0f, maxOffset))
      old - offset
    }

  fun snapTo(value: Float, bound: Float = maxOffset) {
    offset = value.coerceIn(0f, max(0f, bound))
  }

  suspend fun animateTo(value: Float) {
    scrollable.animateScrollBy(offset - value.coerceIn(0f, max(0f, maxOffset)))
  }
}

/** What a page is laid out at, which a pinch changes every frame. */
@Stable
class PageMetrics(
  /** How tall an hour is, in dp. */
  val hourHeight: Float,
  /** Where the pages are scrolled to, which a page reads as it draws. */
  val scroll: TimelineScroll,
)

/** How tall an hour is, as the last pinch left it, kept between launches. */
private class HourHeightPreference(context: Context) {
  private val preferences = context.getSharedPreferences("timeline", Context.MODE_PRIVATE)

  var value: Float
    get() = com.ordinaryshapes.horizoncalendar.DemoMode.hourHeight ?: preferences.getFloat(KEY, Timeline.DEFAULT_HOUR_HEIGHT)
    set(height) = preferences.edit { putFloat(KEY, height) }

  private companion object {
    const val KEY = "timelineHourHeight"
  }
}

/** A pinch under way: how tall an hour was when it began, the time under the fingers in hours from the top of the frame, and where the pages were scrolled to. */
private class Pinch(val startingHourHeight: Float, val hours: Float, val startingTop: Float)

/**
 * The pager's pages: side by side, paging sideways, over one vertical scroll
 * that a pinch zooms. Each page is a day's or a week's, laying out the same
 * frame (`DayFrame`) at the same height, built by `page` for its date: the
 * day, or the week's first.
 *
 * A page can carry a header of `headerHeight` above its timeline, which it
 * keeps pinned to the top of the screen as the timeline scrolls under it.
 *
 * Pinching spreads the hours apart or draws them together, about the time
 * under the fingers, which stays where it is on screen. Drawn together as far
 * as they go, they still leave room for every hour's label, or fit the whole
 * frame on screen where that's taller. The height an hour is left at is kept
 * between launches.
 */
@Composable
fun TimelinePages(
  today: CalendarDate,
  pageFrame: DayFrame,
  coordinates: HorizonCoordinates,
  zone: ZoneId,
  now: Instant,
  pager: PagerController,
  /** Scrolls back to where the pages opened on each change. */
  openingRequests: Int,
  headerHeight: Dp = 0.dp,
  modifier: Modifier = Modifier,
  page: @Composable (date: CalendarDate, metrics: PageMetrics) -> Unit,
) {
  val context = LocalContext.current
  val density = LocalDensity.current.density
  val preference = remember { HourHeightPreference(context) }
  var savedHourHeight by remember { mutableFloatStateOf(preference.value) }
  var pinchHourHeight by remember { mutableStateOf<Float?>(null) }
  val scope = rememberCoroutineScope()
  val frameHours = (pageFrame.duration.secondsDouble / 3600).toFloat()
  val header = headerHeight.value

  BoxWithConstraints(modifier.fillMaxSize().clipToBounds()) {
    val viewport = maxHeight.value

    // From an hour each label has room for, or the whole frame on screen at
    // once where that's taller, as on a tablet, to a few dp a minute.
    val fitting = (viewport - header - 2 * Timeline.EDGE_INSET) / frameHours
    val least = fitting.coerceIn(Timeline.LEAST_HOUR_HEIGHT, Timeline.GREATEST_HOUR_HEIGHT)
    fun clamped(height: Float) = height.coerceIn(least, Timeline.GREATEST_HOUR_HEIGHT)
    val hourHeight = clamped(pinchHourHeight ?: savedHourHeight)

    /** The furthest the content scrolls at an hour height, in px. */
    fun maxOffsetAt(height: Float) = max(0f, (header + Timeline.height(frameHours, height) - viewport) * density)

    /**
     * Where to open the pages, or go back to: where today begins at the top of
     * the screen, or half a screen above now, but never above where today
     * begins. So the end of the day before comes into view only by scrolling
     * to it, and paging to other days leaves the clock where this put it.
     */
    fun opening(height: Float): Float {
      val day = Day.on(today, coordinates, zone)
      val extent = pageFrame.interval(day, coordinates)
      val span = day.timeline(Day.on(today.addingDays(1), coordinates, zone), coordinates)
      fun hoursAt(instant: Instant) = (java.time.Duration.between(extent.start, instant).secondsDouble / 3600).toFloat()
      // Less the inset left for the first line's label.
      val start = hoursAt(span.start) * height
      val visible = viewport - header
      val top =
        if (!now.isBefore(span.start) && now.isBefore(span.end)) {
          max(start, Timeline.EDGE_INSET + hoursAt(now) * height - visible / 2)
        } else {
          start
        }
      return max(0f, top) * density
    }

    // Opened in place on the first layout, so the first frame isn't the top
    // of the frame.
    val scroll = remember { TimelineScroll(opening(hourHeight)) }
    scroll.maxOffset = maxOffsetAt(hourHeight)
    val metrics = PageMetrics(hourHeight, scroll)

    val openingNow by rememberUpdatedState { opening(hourHeight) }
    // A request from Today, after the first: slides back to where the pages opened.
    var answered by remember { mutableStateOf(openingRequests) }
    LaunchedEffect(openingRequests) {
      if (openingRequests != answered) {
        answered = openingRequests
        scroll.animateTo(openingNow())
      }
    }
    // A new frame moves every time on the pages, so the place they were
    // scrolled to no longer shows what it did: open them afresh.
    var openedFrame by remember { mutableStateOf(pageFrame) }
    LaunchedEffect(pageFrame) {
      if (pageFrame != openedFrame) {
        openedFrame = pageFrame
        scroll.snapTo(openingNow())
      }
    }

    var pinch by remember { mutableStateOf<Pinch?>(null) }
    val onPinchStart by rememberUpdatedState { depth: Float ->
      // The time under the fingers, in hours from the top of the frame: past
      // the header above the timeline, and the inset above its first line.
      val hours = (scroll.offset / density + depth / density - header - Timeline.EDGE_INSET) / hourHeight
      pinch = Pinch(hourHeight, hours, scroll.offset)
      pinchHourHeight = hourHeight
      // A fling still running would carry on under the fingers.
      scope.launch { scroll.scrollable.stopScroll() }
    }
    val onPinch by rememberUpdatedState { magnification: Float ->
      pinch?.let {
        val height = clamped(it.startingHourHeight * magnification)
        pinchHourHeight = height
        // Laid out at the new height and in the new place in the same frame:
        // where the pinch began plus however far the time under the fingers
        // has moved down the page since.
        scroll.snapTo(it.startingTop + it.hours * (height - it.startingHourHeight) * density, maxOffsetAt(height))
      }
    }
    val onPinchEnd by rememberUpdatedState {
      pinchHourHeight?.let {
        savedHourHeight = it
        preference.value = it
      }
      pinchHourHeight = null
      pinch = null
    }

    val overscroll = rememberOverscrollEffect()
    Box(
      Modifier.fillMaxSize()
        .pinchToZoom(
          onStart = { onPinchStart(it) },
          onZoom = { onPinch(it) },
          onEnd = { onPinchEnd() },
        )
        .overscroll(overscroll)
        .scrollable(
          state = scroll.scrollable,
          orientation = Orientation.Vertical,
          overscrollEffect = overscroll,
          enabled = pinch == null,
        )
    ) {
      HorizontalPager(
        state = pager.state,
        modifier = Modifier.fillMaxSize(),
        // The pages either side are built ahead, so a swipe finds them drawn.
        beyondViewportPageCount = 1,
        key = { pager.pages[it].civilDays },
      ) { index ->
        page(pager.dateAt(pager.pages[index]), metrics)
      }
    }
  }
}

/**
 * Two fingers pinching, seen before the pages and the scroll see them, so a
 * pinch neither pages sideways nor scrolls: `onStart` with how far below the
 * top the fingers are, in px, `onZoom` with the magnification since the start,
 * and `onEnd` once every finger has lifted. One finger is left to the pages.
 */
private fun Modifier.pinchToZoom(
  onStart: (Float) -> Unit,
  onZoom: (Float) -> Unit,
  onEnd: () -> Unit,
): Modifier =
  pointerInput(Unit) {
    awaitEachGesture {
      awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
      var pinching = false
      var magnification = 1f
      while (true) {
        val event = awaitPointerEvent(PointerEventPass.Initial)
        val pressed = event.changes.count { it.pressed }
        if (pressed == 0) break
        if (pressed >= 2) {
          if (!pinching) {
            pinching = true
            onStart(event.calculateCentroid(useCurrent = false).y)
          } else {
            magnification *= event.calculateZoom()
            onZoom(magnification)
          }
          event.changes.forEach { it.consume() }
        } else if (pinching) {
          // A finger lifted mid-pinch: the one left doesn't start a scroll.
          event.changes.forEach { it.consume() }
        }
      }
      if (pinching) onEnd()
    }
  }

/**
 * The model for `key`, built off the main thread the first time it's asked
 * for. A page keeps showing the model it has while a new one for the same day
 * is built, as when the calendar changes, so nothing flashes blank.
 */
@Composable
fun rememberTimelineModel(key: TimelineModels.Key): TimelineModel? {
  val models = LocalContext.current.horizonApp.timelines
  val state = remember(key.day, key.extent, key.readsEvents) { mutableStateOf(models.peek(key)) }
  LaunchedEffect(key) { state.value = models.peek(key) ?: models.load(key) }
  return state.value
}
