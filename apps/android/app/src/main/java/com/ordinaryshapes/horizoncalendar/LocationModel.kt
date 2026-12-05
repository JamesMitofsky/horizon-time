package com.ordinaryshapes.horizoncalendar

import android.Manifest
import android.content.Context
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.Bundle
import android.os.Looper
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.ContextCompat
import com.ordinaryshapes.horizoncalendar.cover.CoverScreenService
import com.ordinaryshapes.horizoncalendar.widget.WidgetTicks
import com.ordinaryshapes.horizontimekit.HorizonCoordinates

/**
 * Where the person is, roughly: sunrise moves about four minutes per degree
 * of longitude, so an approximate location (a few kilometres) is plenty, and
 * is all the app asks for.
 *
 * The last place is kept across launches, so the calendar opens straight away
 * and still works where no fix arrives. The widgets read it too, and are told
 * whenever it moves.
 *
 * It asks the platform's LocationManager rather than Google Play services, so
 * it works the same on every Android, with or without Google's apps.
 */
class LocationModel(private val context: Context, private val places: PlaceStore) {
  var coordinates by mutableStateOf(if (DemoMode.isOn) DemoMode.coordinates else places.saved())
    private set

  var access by mutableStateOf(currentAccess())
    private set

  private val manager = context.getSystemService(LocationManager::class.java)
  private var requesting = false

  /** Picks up a permission changed in Settings while the app was away. */
  fun refreshAccess() {
    if (DemoMode.isOn) {
      coordinates = DemoMode.coordinates
      access = Access.GRANTED
      return
    }
    access = currentAccess()
  }

  /** Asks for a fresh fix, e.g. when the app comes to the front. */
  fun refresh() {
    refreshAccess()
    if (DemoMode.isOn) return
    if (access != Access.GRANTED || requesting || manager == null) return
    val candidates = providers(manager)
    if (candidates.isEmpty()) return
    // A recent fix the system already has answers at once, where there's
    // no place yet to open the calendar on.
    if (coordinates == null) {
      for (name in candidates) {
        val last = runCatching { manager.getLastKnownLocation(name) }.getOrNull()
        if (last != null) {
          update(last)
          break
        }
      }
    }
    requesting = true
    if (coordinates == null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      // On first launch, race all enabled providers so an emulator's mock GPS
      // answers immediately instead of waiting 30s for fused/network to time out.
      var pending = candidates.size
      for (provider in candidates) {
        try {
          manager.getCurrentLocation(provider, null, ContextCompat.getMainExecutor(context)) { location ->
            pending -= 1
            if (pending <= 0 || location != null) requesting = false
            location?.let(::update)
          }
        } catch (_: SecurityException) {
          pending -= 1
          if (pending <= 0) requesting = false
        }
      }
    } else {
      requestFrom(manager, candidates, 0)
    }
  }

  private fun requestFrom(manager: LocationManager, candidates: List<String>, index: Int) {
    if (index >= candidates.size) {
      requesting = false
      return
    }
    val provider = candidates[index]
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        manager.getCurrentLocation(provider, null, ContextCompat.getMainExecutor(context)) { location ->
          if (location != null) {
            requesting = false
            update(location)
          } else {
            // Try the next enabled provider (e.g. GPS when network has no fix).
            requestFrom(manager, candidates, index + 1)
          }
        }
      } else {
        requestSingleUpdate(manager, provider)
      }
    } catch (_: SecurityException) {
      requestFrom(manager, candidates, index + 1)
    }
  }

  /** Android 10's one-shot fix, which Android 11's `getCurrentLocation` replaced. */
  @Suppress("DEPRECATION")
  private fun requestSingleUpdate(manager: LocationManager, provider: String) {
    val listener =
      object : LocationListener {
        override fun onLocationChanged(location: Location) {
          requesting = false
          update(location)
        }

        // Abstract before Android 11, so each needs a body here.
        override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}

        override fun onProviderEnabled(provider: String) {}

        override fun onProviderDisabled(provider: String) {
          requesting = false
        }
      }
    manager.requestSingleUpdate(provider, listener, Looper.getMainLooper())
  }

  /**
   * The provider to ask: the fused one where the platform has it (Android
   * 12), which answers from Wi-Fi and cell towers at an approximate fix; else
   * the network one; and only else satellites, which an approximate fix may
   * not use before Android 12, and which take longest.
   */
  private fun providers(manager: LocationManager): List<String> {
    val hasFine = Permissions.has(context, Manifest.permission.ACCESS_FINE_LOCATION)
    val candidates = buildList {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) add(LocationManager.FUSED_PROVIDER)
      add(LocationManager.NETWORK_PROVIDER)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S || hasFine) add(LocationManager.GPS_PROVIDER)
      add(LocationManager.PASSIVE_PROVIDER)
    }
    return candidates.filter { name ->
      runCatching { manager.isProviderEnabled(name) }.getOrDefault(false)
    }
  }

  private fun update(location: Location) {
    coordinates?.let { previous ->
      val distance = FloatArray(1)
      Location.distanceBetween(
        previous.latitude,
        previous.longitude,
        location.latitude,
        location.longitude,
        distance,
      )
      // Closer than this, a new fix isn't worth recomputing the day for.
      if (distance[0] < MEANINGFUL_MOVE_METERS) return
    }
    val new = HorizonCoordinates(location.latitude, location.longitude)
    coordinates = new
    places.save(new)
    WidgetTicks.refreshSoon(context)
    CoverScreenService.refreshIfRunning(context)
  }

  private fun currentAccess(): Access =
    Permissions.access(
      context,
      Manifest.permission.ACCESS_COARSE_LOCATION,
      Manifest.permission.ACCESS_FINE_LOCATION,
    )

  private companion object {
    const val MEANINGFUL_MOVE_METERS = 1_000f
  }
}
