package com.ordinaryshapes.horizontime.complications

import android.app.PendingIntent
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import androidx.wear.watchface.complications.datasource.ComplicationDataSourceUpdateRequester
import com.ordinaryshapes.horizontime.MainActivity

/** What every complication shares. */
object Complications {
  private val sources =
    listOf(ReadingDataSource::class.java, FlipsideDataSource::class.java, SkyDataSource::class.java)

  /**
   * Asks the system for fresh data from every complication, as when the
   * place moves. The system answers each when it chooses, and may skip asks
   * that come too often.
   */
  fun requestUpdateAll(context: Context) {
    for (source in sources) {
      ComplicationDataSourceUpdateRequester.create(context, ComponentName(context, source))
        .requestUpdateAll()
    }
  }

  /** A tap on any of them opens the app, which is where the place is found. */
  fun openApp(context: Context): PendingIntent =
    PendingIntent.getActivity(
      context,
      0,
      Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
      PendingIntent.FLAG_IMMUTABLE,
    )
}
