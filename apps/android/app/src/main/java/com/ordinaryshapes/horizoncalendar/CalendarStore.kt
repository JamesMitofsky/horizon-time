package com.ordinaryshapes.horizoncalendar

import android.Manifest
import android.content.ContentUris
import android.content.Context
import android.database.ContentObserver
import android.database.Cursor
import android.os.Handler
import android.os.Looper
import android.provider.CalendarContract
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.edit
import com.ordinaryshapes.horizontimekit.CalendarKey
import com.ordinaryshapes.horizontimekit.HiddenCalendars
import com.ordinaryshapes.horizontimekit.TimeSpan
import java.text.Collator
import java.time.Instant
import org.json.JSONArray
import org.json.JSONObject

/** A calendar as the picker lists it, read from the provider's `Calendars` table. */
data class CalendarInfo(
  val id: Long,
  val title: String,
  /** The account it syncs through, as the picker headings name it. */
  val accountName: String,
  val accountType: String,
  /** As an Android colour int, alpha included. */
  val color: Int,
) {
  val key: CalendarKey
    get() = CalendarKey(id.toString(), "$accountType:$accountName", title)
}

/** One occurrence of a timed event, as the timeline places it. */
data class CalendarEvent(
  /** The provider's `Instances._ID`: one occurrence of a repeating event. */
  val instanceId: Long,
  /** The event it's an occurrence of, which the calendar app opens. */
  val eventId: Long,
  val title: String,
  val start: Instant,
  val end: Instant,
  val color: Int,
  val location: String,
  val calendarTitle: String,
)

/**
 * The person's calendars and events, read-only, and which calendars they've
 * chosen to hide.
 *
 * State the screen reads is Compose state, so it recomposes when access, the
 * calendars or the hidden set change, and when the provider says its data
 * did (`revision`).
 */
class CalendarStore(private val context: Context) {
  private val preferences = context.getSharedPreferences("calendars", Context.MODE_PRIVATE)

  var access by mutableStateOf(currentAccess())
    private set

  /** Every calendar that syncs events, grouped by account and sorted for the picker. */
  var calendars by mutableStateOf<List<CalendarInfo>>(emptyList())
    private set

  /** Bumped whenever the provider's data changes, so a view showing events fetches them again. */
  var revision by mutableIntStateOf(0)
    private set

  var hidden by mutableStateOf(loadHidden())
    private set

  private val main = Handler(Looper.getMainLooper())

  /**
   * The provider notifies for every row a sync touches, often in bursts, so
   * the reload waits for a quiet moment rather than running for each.
   */
  private val reload = Runnable {
    reloadCalendars()
    revision += 1
  }

  private val observer =
    object : ContentObserver(main) {
      override fun onChange(selfChange: Boolean) {
        main.removeCallbacks(reload)
        main.postDelayed(reload, 300)
      }
    }

  private var observing = false

  init {
    if (access == Access.GRANTED) start()
  }

  /** Picks up a permission granted or changed while the app was away. */
  fun refreshAccess() {
    if (DemoMode.isOn) {
      access = Access.GRANTED
      calendars = DemoMode.calendars
      revision += 1
      return
    }
    val current = currentAccess()
    if (current == access) return
    access = current
    if (access == Access.GRANTED) start()
    revision += 1
  }

  fun isVisible(calendar: CalendarInfo): Boolean = calendar.key !in hidden

  fun setVisible(visible: Boolean, calendar: CalendarInfo) {
    hidden = hidden.settingHidden(!visible, calendar.key)
    saveHidden(hidden)
  }

  /** The ids of the calendars shown, which a query for events is limited to. */
  fun visibleCalendarIds(): List<Long> = calendars.filter(::isVisible).map { it.id }

  /**
   * Timed events from `calendarIds` that overlap `span`, read on whichever
   * thread calls it. All-day events are left out here, so no view can show
   * them: they fall on dates, which a day running from the middle of one
   * night to the middle of the next has no place for. Cancelled occurrences
   * are left out too, as the calendar app leaves them out.
   */
  fun events(span: TimeSpan, calendarIds: List<Long>): List<CalendarEvent> {
    if (DemoMode.isOn) return DemoMode.events(span, calendarIds)
    if (currentAccess() != Access.GRANTED) return emptyList()
    // Nothing visible means no events: no selection at all would mean every
    // calendar.
    if (calendarIds.isEmpty()) return emptyList()
    val uri =
      CalendarContract.Instances.CONTENT_URI.buildUpon()
        .also {
          ContentUris.appendId(it, span.start.toEpochMilli())
          ContentUris.appendId(it, span.end.toEpochMilli())
        }
        .build()
    val placeholders = calendarIds.joinToString(",") { "?" }
    val selection =
      "${CalendarContract.Instances.CALENDAR_ID} IN ($placeholders)" +
        " AND ${CalendarContract.Instances.ALL_DAY} = 0" +
        " AND (${CalendarContract.Instances.STATUS} IS NULL" +
        " OR ${CalendarContract.Instances.STATUS} != ${CalendarContract.Instances.STATUS_CANCELED})"
    val events = ArrayList<CalendarEvent>()
    try {
      val keyedColors = eventColors()
      context.contentResolver
        .query(
          uri,
          INSTANCE_COLUMNS,
          selection,
          calendarIds.map(Long::toString).toTypedArray(),
          "${CalendarContract.Instances.BEGIN} ASC",
        )
        ?.use { cursor ->
          while (cursor.moveToNext()) {
            events.add(
              CalendarEvent(
                instanceId = cursor.getLong(0),
                eventId = cursor.getLong(1),
                title = cursor.getString(2).orEmpty(),
                start = Instant.ofEpochMilli(cursor.getLong(3)),
                end = Instant.ofEpochMilli(cursor.getLong(4)),
                color = eventColor(cursor, keyedColors),
                location = cursor.getString(6).orEmpty(),
                calendarTitle = cursor.getString(7).orEmpty(),
              )
            )
          }
        }
    } catch (_: SecurityException) {
      // Revoked between the check and the query: nothing to show until the
      // screen sees the change.
      return emptyList()
    }
    return events
  }

  /**
   * An occurrence's colour: the one its colour key names, where it has one,
   * else `DISPLAY_COLOR`, the event's own colour or its calendar's.
   *
   * `DISPLAY_COLOR` alone loses colours given to events after they were made.
   * The contract says the provider fills in `EVENT_COLOR` whenever a valid
   * key is written, but AOSP's provider only does so when it inserts an
   * event: an update that recolours one, or a recoloured occurrence of a
   * repeating event, gets the new key and keeps the old colour, often none,
   * so it shows its calendar's. A key is reserved for naming a colour of the
   * `Colors` table, so where one resolves it's the colour the event was given.
   */
  private fun eventColor(cursor: Cursor, keyedColors: Map<ColorKey, Int>): Int {
    val key = cursor.getString(8)
    if (!key.isNullOrEmpty()) {
      keyedColors[ColorKey(cursor.getString(9).orEmpty(), cursor.getString(10).orEmpty(), key)]?.let {
        return it
      }
    }
    return cursor.getInt(5)
  }

  /** Every account's event colours from the `Colors` table, by the key events name them with. */
  private fun eventColors(): Map<ColorKey, Int> {
    val colors = HashMap<ColorKey, Int>()
    context.contentResolver
      .query(
        CalendarContract.Colors.CONTENT_URI,
        COLOR_COLUMNS,
        "${CalendarContract.Colors.COLOR_TYPE} = ${CalendarContract.Colors.TYPE_EVENT}",
        null,
        null,
      )
      ?.use { cursor ->
        while (cursor.moveToNext()) {
          val key = cursor.getString(2)
          if (key.isNullOrEmpty() || cursor.isNull(3)) continue
          colors[ColorKey(cursor.getString(0).orEmpty(), cursor.getString(1).orEmpty(), key)] = cursor.getInt(3)
        }
      }
    return colors
  }

  /** A colour key is unique within an account, so it's looked up with the account's name and type. */
  private data class ColorKey(val accountName: String, val accountType: String, val key: String)

  private fun start() {
    reloadCalendars()
    if (!observing) {
      observing = true
      // The provider lives as long as the app, so the observer is never removed.
      context.contentResolver.registerContentObserver(CalendarContract.CONTENT_URI, true, observer)
    }
  }

  private fun reloadCalendars() {
    if (currentAccess() != Access.GRANTED) return
    val found = ArrayList<CalendarInfo>()
    try {
      context.contentResolver
        .query(
          CalendarContract.Calendars.CONTENT_URI,
          CALENDAR_COLUMNS,
          "${CalendarContract.Calendars.SYNC_EVENTS} = 1",
          null,
          null,
        )
        ?.use { cursor ->
          while (cursor.moveToNext()) {
            found.add(
              CalendarInfo(
                id = cursor.getLong(0),
                title = cursor.getString(1).orEmpty(),
                accountName = cursor.getString(2).orEmpty(),
                accountType = cursor.getString(3).orEmpty(),
                color = cursor.getInt(4),
              )
            )
          }
        }
    } catch (_: SecurityException) {
      return
    }
    // Sorted as people sort words, numbers by value and case aside, the way
    // Foundation's `localizedStandardCompare` sorts them on iOS.
    val collator = Collator.getInstance().apply { strength = Collator.SECONDARY }
    calendars =
      found.sortedWith(
        compareBy<CalendarInfo, String>(collator) { it.accountName }.thenBy(collator) { it.title }
      )
  }

  private fun currentAccess(): Access = Permissions.access(context, Manifest.permission.READ_CALENDAR)

  // Hidden calendars, kept as JSON. What doesn't decode shows every calendar,
  // the safe way to be wrong.

  private fun loadHidden(): HiddenCalendars {
    val saved = preferences.getString(HIDDEN, null) ?: return HiddenCalendars()
    return try {
      val array = JSONArray(saved)
      HiddenCalendars(
        (0 until array.length())
          .map { array.getJSONObject(it) }
          .map { CalendarKey(it.getString("id"), it.getString("sourceID"), it.getString("title")) }
          .toSet()
      )
    } catch (_: org.json.JSONException) {
      HiddenCalendars()
    }
  }

  private fun saveHidden(hidden: HiddenCalendars) {
    val array = JSONArray()
    for (key in hidden.keys) {
      array.put(JSONObject().put("id", key.id).put("sourceID", key.sourceID).put("title", key.title))
    }
    preferences.edit { putString(HIDDEN, array.toString()) }
  }

  private companion object {
    const val HIDDEN = "hiddenCalendars.v1"

    val CALENDAR_COLUMNS =
      arrayOf(
        CalendarContract.Calendars._ID,
        CalendarContract.Calendars.CALENDAR_DISPLAY_NAME,
        CalendarContract.Calendars.ACCOUNT_NAME,
        CalendarContract.Calendars.ACCOUNT_TYPE,
        CalendarContract.Calendars.CALENDAR_COLOR,
      )

    val INSTANCE_COLUMNS =
      arrayOf(
        CalendarContract.Instances._ID,
        CalendarContract.Instances.EVENT_ID,
        CalendarContract.Instances.TITLE,
        CalendarContract.Instances.BEGIN,
        CalendarContract.Instances.END,
        CalendarContract.Instances.DISPLAY_COLOR,
        CalendarContract.Instances.EVENT_LOCATION,
        CalendarContract.Instances.CALENDAR_DISPLAY_NAME,
        CalendarContract.Instances.EVENT_COLOR_KEY,
        // Instances has no constants of its own for these, but its rows carry them.
        CalendarContract.Events.ACCOUNT_NAME,
        CalendarContract.Events.ACCOUNT_TYPE,
      )

    val COLOR_COLUMNS =
      arrayOf(
        CalendarContract.Colors.ACCOUNT_NAME,
        CalendarContract.Colors.ACCOUNT_TYPE,
        CalendarContract.Colors.COLOR_KEY,
        CalendarContract.Colors.COLOR,
      )
  }
}
