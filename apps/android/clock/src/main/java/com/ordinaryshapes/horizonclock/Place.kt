package com.ordinaryshapes.horizonclock

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.Bundle
import android.os.Looper
import androidx.core.content.ContextCompat
import androidx.core.content.edit
import com.ordinaryshapes.horizontimekit.HorizonCoordinates

/**
 * Where the clock reads the sun for: found by the device, or typed in where
 * it can't find itself, as a tablet with no GPS and no Google services may
 * not. A place typed in stays until the person asks for the device's again.
 */
class PlaceStore(context: Context) {
  private val preferences = context.applicationContext.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE)

  /** The place saved, or null if none is. A place at 0°, 0° is still a place. */
  fun saved(): HorizonCoordinates? {
    if (!preferences.contains(LATITUDE) || !preferences.contains(LONGITUDE)) return null
    return HorizonCoordinates(
      Double.fromBits(preferences.getLong(LATITUDE, 0)),
      Double.fromBits(preferences.getLong(LONGITUDE, 0)),
    )
  }

  /** Whether the place was typed in, so the device's fixes leave it be. */
  val isTypedIn: Boolean
    get() = preferences.getBoolean(TYPED_IN, false)

  fun saveTyped(place: HorizonCoordinates) = save(place, typedIn = true)

  /** A fix from the device, kept unless the place was typed in. Whether it was kept. */
  fun saveFound(place: HorizonCoordinates): Boolean {
    if (isTypedIn) return false
    save(place, typedIn = false)
    return true
  }

  /** Lets the device's fixes in again. The typed place stays until one arrives. */
  fun useDevice() {
    preferences.edit { putBoolean(TYPED_IN, false) }
  }

  /** Kept bit for bit: preferences have no double, and a float would move it by metres. */
  private fun save(place: HorizonCoordinates, typedIn: Boolean) {
    preferences.edit {
      putLong(LATITUDE, place.latitude.toRawBits())
      putLong(LONGITUDE, place.longitude.toRawBits())
      putBoolean(TYPED_IN, typedIn)
    }
  }

  private companion object {
    const val LATITUDE = "latitude"
    const val LONGITUDE = "longitude"
    const val TYPED_IN = "placeTypedIn"
  }
}

/**
 * One fix from the platform's LocationManager, as the calendar finds its
 * place: no Google Play services, so it works the same on any Android,
 * the DC-1's included. Approximate is plenty, since sunrise moves about four
 * minutes a degree of longitude.
 */
object Locator {
  /** Closer than this, a new fix isn't worth saving. */
  private const val MEANINGFUL_MOVE_METERS = 1_000f

  fun isAllowed(context: Context): Boolean =
    listOf(Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION).any {
      ContextCompat.checkSelfPermission(context, it) == PackageManager.PERMISSION_GRANTED
    }

  /**
   * Saves the freshest fix the system already has at once, then asks every
   * enabled provider for a new one and saves each that answers, calling
   * [onFound] on the main thread whenever the place moves. Nothing happens
   * where the place was typed in or location isn't allowed. A fix that never
   * comes leaves the saved place as it was.
   */
  fun locate(context: Context, onFound: () -> Unit = {}) {
    val app = context.applicationContext
    val places = PlaceStore(app)
    if (places.isTypedIn || !isAllowed(app)) return
    val manager = app.getSystemService(LocationManager::class.java) ?: return
    val providers = providers(app, manager)

    fun found(location: Location) {
      places.saved()?.let { previous ->
        val distance = FloatArray(1)
        Location.distanceBetween(previous.latitude, previous.longitude, location.latitude, location.longitude, distance)
        if (distance[0] < MEANINGFUL_MOVE_METERS) return
      }
      if (places.saveFound(HorizonCoordinates(location.latitude, location.longitude))) onFound()
    }

    providers
      .mapNotNull { runCatching { manager.getLastKnownLocation(it) }.getOrNull() }
      .maxByOrNull { it.time }
      ?.let(::found)

    for (provider in providers) {
      try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
          manager.getCurrentLocation(provider, null, ContextCompat.getMainExecutor(app)) { it?.let(::found) }
        } else {
          requestSingleUpdate(manager, provider, ::found)
        }
      } catch (_: SecurityException) {
        // Revoked since the check, or refused to a screen saver in the
        // background: the saved place stands.
      } catch (_: IllegalArgumentException) {
        // A provider gone since it was listed.
      }
    }
  }

  /** Android 10's one-shot fix, which Android 11's `getCurrentLocation` replaced. */
  @Suppress("DEPRECATION")
  private fun requestSingleUpdate(manager: LocationManager, provider: String, found: (Location) -> Unit) {
    val listener =
      object : LocationListener {
        override fun onLocationChanged(location: Location) = found(location)

        // Abstract before Android 11, so each needs a body here.
        override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}

        override fun onProviderEnabled(provider: String) {}

        override fun onProviderDisabled(provider: String) {}
      }
    manager.requestSingleUpdate(provider, listener, Looper.getMainLooper())
  }

  /**
   * The enabled providers: the fused one where the platform has it (Android
   * 12), the network one, satellites where an approximate fix may use them
   * (Android 12, or with fine location granted), and the passive one, which
   * answers with whatever another app last found.
   */
  private fun providers(context: Context, manager: LocationManager): List<String> {
    val hasFine =
      ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) ==
        PackageManager.PERMISSION_GRANTED
    val candidates = buildList {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) add(LocationManager.FUSED_PROVIDER)
      add(LocationManager.NETWORK_PROVIDER)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S || hasFine) add(LocationManager.GPS_PROVIDER)
      add(LocationManager.PASSIVE_PROVIDER)
    }
    return candidates.filter { runCatching { manager.isProviderEnabled(it) }.getOrDefault(false) }
  }
}
