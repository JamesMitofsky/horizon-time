package com.ordinaryshapes.horizoncalendar.ui

import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.remember
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.TextMeasurer
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.sp
import com.ordinaryshapes.horizoncalendar.TimelineModel
import com.ordinaryshapes.horizontimekit.Daylight
import java.time.Instant
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * A day's hours, top to bottom, with its timed events laid over them, as the
 * iOS app's `DayTimeline` and `TimelineColumn` draw it.
 *
 * It lays out the frame every page shares (`DayFrame`), a day on from the page
 * before's, so a time of day is at the same height on every page and only the
 * sun's crossings move from one to the next. On a sun day the day's own
 * timeline runs from the middle of the night before to the middle of the next;
 * above and below it the frame shows the few minutes of night either side
 * that belong to the days before and after, marked off from this one. Its
 * gutter reads Horizon Time: the crossings, and between them whole hours
 * counted from the nearer crossing (`3:00 PR`, for pastrise), with the clock
 * time beneath each. Each part of the day is a band of its own colour, a step
 * from the one before, in the device's appearance (`phaseTint`).
 *
 * It's drawn rather than laid out: a page is one canvas, which draws from its
 * model at the hour height and scroll offset it's given. Scrolling reads the
 * offset in the draw phase only, so it redraws and lays nothing out, and a
 * pinch, which changes the hour height every frame, measures only the events'
 * text, which the measurer caches. Nothing on either path runs solar maths,
 * formats a date, or reads the calendar provider.
 */
object Timeline {
  /** An hour's height, in dp, before the person has pinched to change it. */
  const val DEFAULT_HOUR_HEIGHT = 60f

  /** The room a gutter label keeps either side: from the screen's edge, and from the timeline. */
  const val GUTTER_MARGIN = 6f

  /** The widest reading, `10:00 PR`, in medium 13sp. Anything wider shrinks to fit. */
  const val GUTTER_LABEL_WIDTH = 58f

  /** A day's gutter and a week's alike: a label between its two margins. */
  const val GUTTER_WIDTH = GUTTER_MARGIN + GUTTER_LABEL_WIDTH + GUTTER_MARGIN

  /** Room above the first line and below the last for their labels. */
  const val EDGE_INSET = 24f

  /**
   * Gutter labels closer than this to the one above are left out. Marks near a
   * phase's midpoint can be minutes apart, where the count switches from one
   * crossing to the other. A label's height and a little more, so neighbours
   * never touch.
   */
  const val MINIMUM_LABEL_SPACING = 34f

  /**
   * The least an hour can be drawn: three quarters of its height before any
   * pinch, so the pages never draw so tight that their events are too short to
   * read. It stays a little over the labels' spacing, so every hour keeps its
   * label.
   */
  val LEAST_HOUR_HEIGHT = max(DEFAULT_HOUR_HEIGHT * 0.75f, MINIMUM_LABEL_SPACING + 1)

  /** A few dp a minute: the most an hour spreads to. */
  const val GREATEST_HOUR_HEIGHT = 240f

  /** The height, in dp, of a timeline laying out `hours`. */
  fun height(hours: Float, hourHeight: Float): Float = 2 * EDGE_INSET + hours * hourHeight
}

/**
 * A phase's band, in the device's appearance. Each phase is a step on from the
 * one before in OKLCH lightness, from day to night, so the shading reads as the
 * light going in both appearances: in Light Mode white, a warm cream, a
 * rose-peach and a pale blue night, every band light enough for dark text;
 * in Dark Mode a near-black blue, a dark amber, a dark rose and a grey-blue
 * night, the lightest, every band dark enough for light text.
 */
fun phaseTint(phase: Daylight.Phase, dark: Boolean): Color =
  when (phase) {
    Daylight.Phase.DAY -> if (dark) Color(0xFF0B111F) else Color(0xFFFFFFFF)
    Daylight.Phase.GOLDEN_HOUR -> if (dark) Color(0xFF3B260D) else Color(0xFFFFEED2)
    Daylight.Phase.TWILIGHT -> if (dark) Color(0xFF523431) else Color(0xFFFBD8D4)
    Daylight.Phase.NIGHT -> if (dark) Color(0xFF454E58) else Color(0xFFC7D1E9)
  }

/** The text styles and colours a timeline is drawn in, for one appearance and font scale. */
@Immutable
class TimelineStyle(val colors: HorizonColors) {
  private val tabular = "tnum"

  /** iOS's footnote, medium, with figures of one width. */
  val gutterPrimary = TextStyle(fontSize = 13.sp, fontWeight = FontWeight.Medium, fontFeatureSettings = tabular)

  /** iOS's caption 2. */
  val gutterSecondary = TextStyle(fontSize = 11.sp, fontFeatureSettings = tabular)

  val eventTitle = TextStyle(fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
  val compactEventTitle = TextStyle(fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
  val eventSubtitle = TextStyle(fontSize = 11.sp, fontFeatureSettings = tabular)
}

@Composable
fun rememberTimelineStyle(colors: HorizonColors): TimelineStyle = remember(colors) { TimelineStyle(colors) }

/** A gutter line's text, laid out once per model: its reading or crossing, and its clock time beneath. */
class GutterText(val primary: TextLayoutResult, val secondary: TextLayoutResult?)

/**
 * Every gutter line's text laid out, each shrunk as far as `minimumScale` to
 * fit the gutter and cut short past that.
 */
fun layoutGutter(
  model: TimelineModel,
  measurer: TextMeasurer,
  style: TimelineStyle,
  density: Density,
  minimumScale: Float,
): List<GutterText> {
  val width = Timeline.GUTTER_LABEL_WIDTH * density.density
  fun fit(text: String, base: TextStyle, color: Color): TextLayoutResult {
    val styled = base.copy(color = color)
    val natural = measurer.measure(text, styled, maxLines = 1, softWrap = false, density = density)
    if (natural.size.width <= width) return natural
    val scale = max(minimumScale, width / natural.size.width)
    return measurer.measure(
      text,
      styled.copy(fontSize = base.fontSize * scale),
      overflow = TextOverflow.Ellipsis,
      maxLines = 1,
      softWrap = false,
      constraints = Constraints(maxWidth = width.roundToInt()),
      density = density,
    )
  }
  return model.gutterLines.map { line ->
    GutterText(
      fit(line.primaryText, style.gutterPrimary, style.colors.secondaryText),
      line.secondary.takeIf { it.isNotEmpty() }?.let { fit(it, style.gutterSecondary, style.colors.tertiaryText) },
    )
  }
}

/**
 * Where a timeline sits in a canvas, in pixels: its column, how far its
 * frame's top is from the canvas's top (negative once scrolled), and how tall
 * an hour is.
 */
class TimelineGeometry(
  val left: Float,
  val width: Float,
  /** Where the rules, events and the rest begin, past any gutter. The shading runs under it too. */
  val leading: Float,
  val frameTop: Float,
  val hourPx: Float,
  val density: Density,
  /** Narrow, as a week's columns are: events take less room either side and show only their titles. */
  val isCompact: Boolean,
) {
  private val edge = Timeline.EDGE_INSET * density.density

  /** The vertical position of a point `hours` into the frame, on the pixel grid. */
  fun y(hours: Float): Float = (frameTop + edge + hours * hourPx).roundToInt().toFloat()

  fun px(dp: Float): Float = dp * density.density

  /** Where an event is drawn, and where a tap finds it. */
  fun eventRect(item: TimelineModel.EventItem): Rect {
    val inset = px(if (isCompact) 1f else 4f)
    val available = width - leading - 2 * inset
    val columnWidth = available / item.columns
    val top = y(item.top)
    val bottom = y(item.bottom)
    return Rect(
      offset = Offset(left + leading + inset + item.column * columnWidth, top + px(1f)),
      size = Size(max(0f, columnWidth - px(2f)), max(0f, bottom - top - px(2f))),
    )
  }
}

/**
 * The model's gutter lines with those too close to the one above left out, as
 * indices into `model.gutterLines`: crossings always stay, and an hour mark
 * gives way to anything within `MINIMUM_LABEL_SPACING` of it, above or below.
 */
fun shownLines(model: TimelineModel, geometry: TimelineGeometry): List<Int> {
  val spacing = geometry.px(Timeline.MINIMUM_LABEL_SPACING)
  val lines = model.gutterLines
  val kept = ArrayList<Int>(lines.size)
  for (index in lines.indices) {
    val line = lines[index]
    val last = kept.lastOrNull()?.let { lines[it] }
    if (!line.isCrossing && last != null && geometry.y(line.hours) - geometry.y(last.hours) < spacing) continue
    if (line.isCrossing && last != null && !last.isCrossing &&
      geometry.y(line.hours) - geometry.y(last.hours) < spacing
    ) {
      kept.removeAt(kept.size - 1)
    }
    kept.add(index)
  }
  return kept.filterIndexed { position, index ->
    val line = lines[index]
    if (line.isCrossing || position + 1 >= kept.size) return@filterIndexed true
    val next = lines[kept[position + 1]]
    !(next.isCrossing && geometry.y(next.hours) - geometry.y(line.hours) < spacing)
  }
}

/**
 * Day, golden hour, twilight and night, each a band of its own tint across the
 * column. The first band runs up past the frame and the last down past it, to
 * the canvas's edges, so what shows above and below the page, in its insets and
 * when it's pulled past either end, is the tint the frame starts or ends in.
 */
fun DrawScope.drawShading(model: TimelineModel, geometry: TimelineGeometry, dark: Boolean) {
  val zones = model.zones
  if (zones.isEmpty()) {
    drawRect(phaseTint(Daylight.Phase.DAY, dark), Offset(geometry.left, 0f), Size(geometry.width, size.height))
    return
  }
  for ((index, zone) in zones.withIndex()) {
    val top = if (index == 0) 0f else max(0f, geometry.y(zone.top))
    val bottom = if (index == zones.lastIndex) size.height else min(size.height, geometry.y(zone.bottom))
    if (bottom <= top) continue
    drawRect(phaseTint(zone.phase, dark), Offset(geometry.left, top), Size(geometry.width, bottom - top))
  }
}

/** Each shown gutter line run across the column from its leading edge: the crossings in orange, the hours fainter. */
fun DrawScope.drawRules(model: TimelineModel, shown: List<Int>, geometry: TimelineGeometry, style: TimelineStyle) {
  val start = geometry.left + geometry.leading
  val end = geometry.left + geometry.width
  if (end <= start) return
  for (index in shown) {
    val line = model.gutterLines[index]
    val y = geometry.y(line.hours)
    if (y < -2 || y > size.height + 2) continue
    if (line.isCrossing) {
      drawLine(style.colors.crossing.copy(alpha = 0.6f), Offset(start, y), Offset(end, y), geometry.px(1f))
    } else {
      drawLine(style.colors.secondaryText.copy(alpha = 0.25f), Offset(start, y), Offset(end, y), geometry.px(0.5f))
    }
  }
}

/**
 * A dotted line across the events wherever one count gives way to the next:
 * each midday, where the count switches from `pastrise` to `tilset`, and the
 * night's switch that begins each day, where it turns from `pastset` to
 * `tilrise`. Every switch is drawn alike, so none reads as more of a break
 * than another, and the longer gap between the hour marks either side reads
 * as the two counts meeting rather than a missing hour.
 */
fun DrawScope.drawSwitches(model: TimelineModel, geometry: TimelineGeometry, style: TimelineStyle) {
  val start = geometry.left + geometry.leading
  val end = geometry.left + geometry.width
  if (end <= start) return
  val dash = PathEffect.dashPathEffect(floatArrayOf(geometry.px(2f), geometry.px(3f)))
  for (hours in model.boundaries + model.middays) {
    val y = geometry.y(hours)
    if (y < -2 || y > size.height + 2) continue
    drawLine(
      style.colors.secondaryText.copy(alpha = 0.4f),
      Offset(start, y),
      Offset(end, y),
      geometry.px(1f),
      pathEffect = dash,
    )
  }
}

/**
 * The events, each a tinted block with its calendar's colour down its leading
 * edge, its title, and, where there's room and the column isn't narrow, its
 * reading and clock time beneath. Those over before this day begins, or
 * starting once the next has, are the days either side's, so drawn faint.
 */
fun DrawScope.drawEvents(
  model: TimelineModel,
  geometry: TimelineGeometry,
  style: TimelineStyle,
  measurer: TextMeasurer,
) {
  val compact = geometry.isCompact
  val radius = CornerRadius(geometry.px(if (compact) 3f else 5f))
  val barWidth = geometry.px(if (compact) 2f else 3f)
  val padH = geometry.px(if (compact) 2f else 5f)
  val padV = geometry.px(if (compact) 2f else 3f)
  for (item in model.events) {
    val rect = geometry.eventRect(item)
    if (rect.bottom < 0 || rect.top > size.height || rect.width <= 0 || rect.height <= 0) continue
    val alpha = if (item.isOutsideSpan) 0.5f else 1f
    val color = Color(item.color).copy(alpha = 1f)
    val shape = Path().apply { addRoundRect(RoundRect(rect, radius)) }
    clipPath(shape) {
      drawRect(color.copy(alpha = 0.18f * alpha), rect.topLeft, rect.size)
      drawRect(color.copy(alpha = alpha), rect.topLeft, Size(barWidth, rect.height))

      val textLeft = rect.left + barWidth + padH
      val textWidth = (rect.right - padH - textLeft).roundToInt()
      if (textWidth <= 0) return@clipPath
      val heightDp = rect.height / geometry.density.density
      val titleLines =
        if (compact) max(1, ((heightDp - 4) / 13).toInt()) else if (heightDp < 40) 1 else 2
      val title =
        measurer.measure(
          item.title,
          (if (compact) style.compactEventTitle else style.eventTitle).copy(color = style.colors.primaryText),
          overflow = TextOverflow.Ellipsis,
          maxLines = titleLines,
          constraints = Constraints(maxWidth = textWidth),
          density = geometry.density,
        )
      drawText(title, topLeft = Offset(textLeft, rect.top + padV), alpha = alpha)
      if (!compact && heightDp >= 40) {
        val subtitle =
          measurer.measure(
            item.subtitle,
            style.eventSubtitle.copy(color = style.colors.secondaryText),
            overflow = TextOverflow.Ellipsis,
            maxLines = 1,
            softWrap = false,
            constraints = Constraints(maxWidth = textWidth),
            density = geometry.density,
          )
        drawText(
          subtitle,
          topLeft = Offset(textLeft, rect.top + padV + title.size.height + geometry.px(1f)),
          alpha = alpha,
        )
      }
    }
  }
}

/** A red line across the column at now, with a dot on its leading end, where `now` is in `span` (hours from the frame's top). */
fun DrawScope.drawNow(
  model: TimelineModel,
  now: Instant,
  spanTop: Float,
  spanBottom: Float,
  geometry: TimelineGeometry,
  style: TimelineStyle,
) {
  if (now.isBefore(model.extent.start) || !now.isBefore(model.extent.end)) return
  val hours = model.hoursAt(now)
  if (hours < spanTop || hours >= spanBottom) return
  val y = geometry.y(hours)
  val start = geometry.left + geometry.leading
  drawLine(style.colors.now, Offset(start, y), Offset(geometry.left + geometry.width, y), geometry.px(1.5f))
  drawCircle(style.colors.now, geometry.px(4f), Offset(start, y))
}

/** The shown lines' labels, right-aligned in the gutter at `x`, each centred on its line. */
fun DrawScope.drawGutterLabels(
  model: TimelineModel,
  texts: List<GutterText>,
  shown: List<Int>,
  geometry: TimelineGeometry,
  x: Float,
) {
  val labelWidth = geometry.px(Timeline.GUTTER_LABEL_WIDTH)
  for (index in shown) {
    val text = texts.getOrNull(index) ?: continue
    val y = geometry.y(model.gutterLines[index].hours)
    val height = text.primary.size.height + (text.secondary?.size?.height ?: 0)
    val top = y - height / 2f
    if (top > size.height || top + height < 0) continue
    drawText(text.primary, topLeft = Offset(x + labelWidth - text.primary.size.width, top))
    text.secondary?.let {
      drawText(it, topLeft = Offset(x + labelWidth - it.size.width, top + text.primary.size.height))
    }
  }
}

/** The event under `point`, the topmost where blocks overlap, or null. */
fun eventAt(model: TimelineModel, geometry: TimelineGeometry, point: Offset): TimelineModel.EventItem? =
  model.events.lastOrNull { geometry.eventRect(it).contains(point) }
