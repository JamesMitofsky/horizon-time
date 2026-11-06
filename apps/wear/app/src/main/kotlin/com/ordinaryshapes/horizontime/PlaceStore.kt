package com.ordinaryshapes.horizontime

import android.content.Context
import android.util.AtomicFile
import com.ordinaryshapes.horizontime.core.HorizonCoordinates
import java.io.File
import java.io.IOException
import kotlinx.serialization.Serializable
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json

/**
 * Where the watch last was, kept in a JSON file in the app's own storage, so
 * the complications, which can't take a fix of their own (see
 * [LocationFinder]), read the place the app last found.
 *
 * An [AtomicFile], so a complication reading while the app writes sees the
 * old place or the new one, never half of either.
 */
class PlaceStore(context: Context) {
  private val file = AtomicFile(File(context.filesDir, "place.json"))

  @Serializable
  private data class Saved(
    val latitude: Double,
    val longitude: Double,
    /** Unix milliseconds. */
    val foundAt: Long,
  )

  /** The place last saved, or null if none has been, or the file can't be read. */
  fun read(): HorizonCoordinates? =
    try {
      val saved = json.decodeFromString<Saved>(file.readFully().decodeToString())
      HorizonCoordinates(saved.latitude, saved.longitude)
    } catch (_: IOException) {
      null
    } catch (_: SerializationException) {
      null
    } catch (_: IllegalArgumentException) {
      null
    }

  /** Saves [place], found at [foundAt]. Returns whether it differs from the place saved before. */
  fun write(place: HorizonCoordinates, foundAt: Long): Boolean {
    val moved = read() != place
    val stream = file.startWrite()
    try {
      stream.write(json.encodeToString(Saved(place.latitude, place.longitude, foundAt)).toByteArray())
      file.finishWrite(stream)
    } catch (e: IOException) {
      file.failWrite(stream)
      throw e
    }
    return moved
  }

  private companion object {
    val json = Json { ignoreUnknownKeys = true }
  }
}
