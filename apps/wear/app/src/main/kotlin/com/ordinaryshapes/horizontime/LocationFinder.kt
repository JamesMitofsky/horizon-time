package com.ordinaryshapes.horizontime

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import com.google.android.gms.location.CurrentLocationRequest
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import com.ordinaryshapes.horizontime.complications.Complications
import com.ordinaryshapes.horizontime.core.HorizonCoordinates
import kotlinx.coroutines.tasks.await

/**
 * Finds where the watch is, while the app is open, and saves it for the
 * complications.
 *
 * Only while it's open: a complication is served in the background, and
 * location there needs Android's background permission, which a person can
 * grant only in Settings and which Play asks a reason for. Sun times need no
 * more than a place a few kilometres either way, so the app asks for
 * approximate location only, and the face reads the place the app last
 * found, as the Apple Watch's complications do.
 */
class LocationFinder(private val context: Context) {
  fun hasPermission(): Boolean =
    context.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) ==
      PackageManager.PERMISSION_GRANTED

  /**
   * A fix, from the fused provider, which takes it from the phone when one is
   * near and costs less: a recent one if it has one, otherwise a new one.
   * Saved, and the complications told, when the place has moved. Null
   * without permission or a fix.
   */
  @SuppressLint("MissingPermission")
  suspend fun find(): HorizonCoordinates? {
    if (!hasPermission()) return null
    val client = LocationServices.getFusedLocationProviderClient(context)
    val request =
      CurrentLocationRequest.Builder()
        .setPriority(Priority.PRIORITY_BALANCED_POWER_ACCURACY)
        .setMaxUpdateAgeMillis(MAX_AGE_MS)
        .build()
    val location = client.getCurrentLocation(request, null).await() ?: client.lastLocation.await()
    val place = location?.let { HorizonCoordinates(it.latitude, it.longitude) } ?: return null
    if (PlaceStore(context).write(place, location.time)) Complications.requestUpdateAll(context)
    return place
  }

  private companion object {
    /** How old a fix the provider may hand back rather than take a new one. */
    const val MAX_AGE_MS = 30 * 60_000L
  }
}
