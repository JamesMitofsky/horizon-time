package com.ordinaryshapes.horizoncalendar.ui

import android.content.ActivityNotFoundException
import android.content.ContentUris
import android.content.Context
import android.content.Intent
import android.provider.CalendarContract
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.ordinaryshapes.horizoncalendar.CalendarEvent
import com.ordinaryshapes.horizoncalendar.TimeFormat
import com.ordinaryshapes.horizoncalendar.horizonApp
import com.ordinaryshapes.horizontimekit.HorizonTime

/**
 * Opens the occurrence in the person's calendar app, as the iOS app shows
 * Calendar's own event view: attendees, location, notes and the rest come for
 * free, laid out the way the calendar lays them out. The occurrence's own
 * times go with it, so a repeating event opens on the day tapped.
 *
 * False where no calendar app answers, which the caller shows its own sheet for.
 */
fun openEvent(context: Context, event: CalendarEvent): Boolean {
  val intent =
    Intent(Intent.ACTION_VIEW, ContentUris.withAppendedId(CalendarContract.Events.CONTENT_URI, event.eventId))
      .putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, event.start.toEpochMilli())
      .putExtra(CalendarContract.EXTRA_EVENT_END_TIME, event.end.toEpochMilli())
  return try {
    context.startActivity(intent)
    true
  } catch (_: ActivityNotFoundException) {
    false
  }
}

/**
 * The event in a sheet of the app's own, for a device with no calendar app to
 * hand it to: its title, when it runs, its Horizon Time reading with the
 * flipside, where it is, and its calendar.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun EventSheet(event: CalendarEvent, onDismiss: () -> Unit) {
  val context = LocalContext.current
  val colors = LocalHorizonColors.current
  val format = TimeFormat.current(context)
  val place = context.horizonApp.location.coordinates
  val reading =
    place?.let { coordinates ->
      HorizonTime.at(event.start, coordinates)?.let { reading ->
        HorizonTime.flipside(event.start, coordinates)?.let { "${reading.text} (${it.text})" } ?: reading.text
      }
    }
  ModalBottomSheet(onDismissRequest = onDismiss) {
    Column(
      Modifier.fillMaxWidth().padding(start = 24.dp, end = 24.dp, bottom = 40.dp),
      verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
      Text(event.title, fontSize = 22.sp, fontWeight = FontWeight.Bold)
      Text("${format.clock(event.start)} – ${format.clock(event.end)}", fontSize = 17.sp)
      reading?.let { Text(it, color = colors.secondaryText, fontSize = 15.sp) }
      if (event.location.isNotBlank()) Text(event.location, fontSize = 15.sp)
      if (event.calendarTitle.isNotBlank()) {
        Text(event.calendarTitle, color = colors.secondaryText, fontSize = 13.sp)
      }
    }
  }
}
