package com.ordinaryshapes.horizontime.complications

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.drawable.Icon
import androidx.wear.watchface.complications.data.ComplicationData
import androidx.wear.watchface.complications.data.ComplicationType
import androidx.wear.watchface.complications.data.NoDataComplicationData
import androidx.wear.watchface.complications.data.PhotoImageComplicationData
import androidx.wear.watchface.complications.data.PlainComplicationText
import androidx.wear.watchface.complications.datasource.ComplicationRequest
import androidx.wear.watchface.complications.datasource.SuspendingComplicationDataSourceService
import com.ordinaryshapes.horizontime.Moment
import com.ordinaryshapes.horizontime.PlaceStore
import com.ordinaryshapes.horizontime.R
import com.ordinaryshapes.horizontime.SkyPainter
import com.ordinaryshapes.horizontime.TextArea
import com.ordinaryshapes.horizontime.core.HorizonCoordinates
import com.ordinaryshapes.horizontime.core.Sky

/**
 * The sky over the watch, as a photo the face lays under everything else.
 * The system asks for it every five minutes, which the sky, following the
 * sun rather than the clock, can wait.
 *
 * Painted small and scaled up by the face: the glow is smooth, and a photo
 * crosses to the system in one transaction, which holds about a megabyte,
 * so a full-size one wouldn't reliably get there.
 */
class SkyDataSource : SuspendingComplicationDataSourceService() {
  override suspend fun onComplicationRequest(request: ComplicationRequest): ComplicationData? {
    if (request.complicationType != ComplicationType.PHOTO_IMAGE) return null
    // Without a place the face keeps its black ground.
    val place = PlaceStore(this).read() ?: return NoDataComplicationData()
    return photo(System.currentTimeMillis(), place)
  }

  override fun getPreviewData(type: ComplicationType): ComplicationData? =
    if (type == ComplicationType.PHOTO_IMAGE) photo(System.currentTimeMillis(), Moment.SAMPLE_PLACE)
    else null

  private fun photo(instant: Long, place: HorizonCoordinates): ComplicationData {
    val bitmap = Bitmap.createBitmap(SIZE, SIZE, Bitmap.Config.ARGB_8888)
    SkyPainter(this)
      .paint(Canvas(bitmap), SIZE.toFloat(), SIZE.toFloat(), SIZE / SkyPainter.POINTS_ACROSS, Sky.at(instant, place, TextArea.focus))
    return PhotoImageComplicationData.Builder(
        Icon.createWithBitmap(bitmap),
        PlainComplicationText.Builder(getString(R.string.sky_complication)).build(),
      )
      .build()
  }

  private companion object {
    /** Pixels across: 256 KB of photo. */
    const val SIZE = 256  }
}
