package com.ordinaryshapes.horizontime.complications

import android.content.Context
import androidx.wear.watchface.complications.data.ColorRamp
import androidx.wear.watchface.complications.data.ComplicationData
import androidx.wear.watchface.complications.data.ComplicationText
import androidx.wear.watchface.complications.data.ComplicationType
import androidx.wear.watchface.complications.data.LongTextComplicationData
import androidx.wear.watchface.complications.data.PlainComplicationText
import androidx.wear.watchface.complications.data.RangedValueComplicationData
import androidx.wear.watchface.complications.data.ShortTextComplicationData
import androidx.wear.watchface.complications.datasource.ComplicationDataTimeline
import androidx.wear.watchface.complications.datasource.ComplicationRequest
import androidx.wear.watchface.complications.datasource.SuspendingTimelineComplicationDataSourceService
import androidx.wear.watchface.complications.datasource.TimeInterval
import androidx.wear.watchface.complications.datasource.TimelineEntry
import com.ordinaryshapes.horizontime.Ink
import com.ordinaryshapes.horizontime.Moment
import com.ordinaryshapes.horizontime.PlaceStore
import com.ordinaryshapes.horizontime.R
import com.ordinaryshapes.horizontime.Ring
import com.ordinaryshapes.horizontime.TextArea
import com.ordinaryshapes.horizontime.core.HorizonTime
import com.ordinaryshapes.horizontime.core.Sky
import com.ordinaryshapes.horizontime.spoken
import java.time.Instant

/** The reading: `4:30` over `pastrise`, and the phase it's in. */
class ReadingDataSource : ReadingsDataSource() {
  override fun pick(moment: Moment): HorizonTime? = moment.reading
}

/** The flipside, the reading's other half: `7:11` over `tilrise`. */
class FlipsideDataSource : ReadingsDataSource() {
  override fun pick(moment: Moment): HorizonTime? = moment.flipside
}

/**
 * One of a moment's two readings, as a timeline with an entry at every
 * instant its text changes, which is its own minute tick, counted from or to
 * the crossing it names, not the clock's. So the system, which asks at most
 * every five minutes, always has the reading to the minute in hand.
 *
 * As a ranged value, which the face takes, the value is the phase's
 * progress, which the face's ring fills through, and its colours are the
 * ring's and then the ink's, in that order, which the face reads by index:
 * Watch Face Format can't work either out itself. As short or long text,
 * for any other face, it's the reading alone.
 */
abstract class ReadingsDataSource : SuspendingTimelineComplicationDataSourceService() {
  /** The reading this complication shows. */
  abstract fun pick(moment: Moment): HorizonTime?

  override suspend fun onComplicationRequest(request: ComplicationRequest): ComplicationDataTimeline? {
    val type = request.complicationType
    if (type !in TYPES) return null
    val now = System.currentTimeMillis()
    val place = PlaceStore(this).read()
    val first = data(Moment(now, place), type)
    // Without a place nothing moves, until the app finds one and asks for
    // fresh data.
    if (place == null) return ComplicationDataTimeline(first, emptyList())

    val entries = mutableListOf<TimelineEntry>()
    var start = now
    while (start < now + SPAN_MS) {
      val moment = Moment(start, place)
      // Always forward, so a reading that changes exactly now can't stall it.
      val end = maxOf(pick(moment)?.changesAt ?: (start + Moment.SKY_STEP_MS), start + 1)
      entries +=
        TimelineEntry(
          TimeInterval(Instant.ofEpochMilli(start), Instant.ofEpochMilli(end)),
          data(moment, type),
        )
      start = end
    }
    return ComplicationDataTimeline(first, entries)
  }

  override fun getPreviewData(type: ComplicationType): ComplicationData? =
    if (type !in TYPES) null
    else data(Moment(System.currentTimeMillis(), Moment.SAMPLE_PLACE), type)

  /** A moment as [type], one of [TYPES]. */
  private fun data(moment: Moment, type: ComplicationType): ComplicationData {
    val reading = pick(moment)
    val digits = reading?.display ?: "—"
    val title =
      when {
        reading != null -> reading.label.text
        moment.place == null -> getString(R.string.no_place_title)
        else -> getString(R.string.no_crossing_title)
      }
    val description = text(reading?.spoken(this) ?: getString(if (moment.place == null) R.string.place_needed else R.string.no_crossing))
    val tap = Complications.openApp(this)
    return when (type) {
      ComplicationType.RANGED_VALUE ->
        RangedValueComplicationData.Builder(moment.progress.toFloat(), 0f, 1f, description)
          .setText(text(digits))
          .setTitle(text(title))
          .setColorRamp(ColorRamp(colors(moment), false))
          .setTapAction(tap)
          .build()
      ComplicationType.SHORT_TEXT ->
        ShortTextComplicationData.Builder(text(digits), description)
          .setTitle(text(title))
          .setTapAction(tap)
          .build()
      ComplicationType.LONG_TEXT ->
        LongTextComplicationData.Builder(text("$digits $title"), description).setTapAction(tap).build()
      else -> error("$type isn't one of $TYPES")
    }
  }

  /**
   * The ring's colour, then the ink's. With no place the face sits on black,
   * so the ink is the one for black. With no phase there's no ring, since
   * its progress is 0, but its colour must still be one: the face reads the
   * ramp as text, and a colour with no alpha (`#0`) spoils the whole ramp.
   */
  private fun colors(moment: Moment): IntArray {
    val place = moment.place ?: return intArrayOf(Ink.ON_BLACK, Ink.ON_BLACK)
    val ink = Ink.of(Sky.at(moment.instant, place, TextArea.focus))
    return intArrayOf(moment.phase?.let(Ring::of) ?: ink, ink)
  }

  private companion object {
    /** As the manifest declares them. */
    val TYPES = setOf(ComplicationType.RANGED_VALUE, ComplicationType.SHORT_TEXT, ComplicationType.LONG_TEXT)

    /** How far ahead each timeline runs: well past the five minutes before the next ask, in case it comes late, as it does with the watch asleep. */
    const val SPAN_MS = 60 * 60_000L

    fun text(text: String): ComplicationText = PlainComplicationText.Builder(text).build()
  }
}
