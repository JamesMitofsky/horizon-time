package com.ordinaryshapes.horizontime

import android.Manifest
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import androidx.wear.compose.material3.Button
import androidx.wear.compose.material3.CircularProgressIndicator
import androidx.wear.compose.material3.MaterialTheme
import androidx.wear.compose.material3.Text

/**
 * The app: the face's design full-screen, once it knows where the watch is,
 * and where it finds out. Opening it is what keeps the face's place fresh
 * (see [LocationFinder]); tapping the face opens it.
 */
class MainActivity : ComponentActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    setContent { MaterialTheme { HorizonTimeApp() } }
  }
}

/** Whether the app may use the watch's location. */
enum class Access {
  UNDETERMINED,
  GRANTED,
  DENIED,
}

@Composable
private fun HorizonTimeApp() {
  val context = LocalContext.current
  val finder = remember { LocationFinder(context) }
  var place by remember { mutableStateOf(PlaceStore(context).read()) }
  var access by remember {
    mutableStateOf(if (finder.hasPermission()) Access.GRANTED else Access.UNDETERMINED)
  }
  val request =
    rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
      access = if (granted) Access.GRANTED else Access.DENIED
    }

  // A fresh fix each time the app comes to the front, and a look at whether
  // access was granted in Settings meanwhile.
  val lifecycle = LocalLifecycleOwner.current.lifecycle
  LaunchedEffect(lifecycle) {
    lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
      if (finder.hasPermission()) {
        access = Access.GRANTED
        place = finder.find() ?: place
      }
    }
  }
  LaunchedEffect(access) {
    if (access == Access.GRANTED) place = finder.find() ?: place
  }

  val found = place
  if (found != null) {
    Face(place = found, modifier = Modifier.fillMaxSize())
  } else {
    PlaceNeeded(access) { request.launch(Manifest.permission.ACCESS_COARSE_LOCATION) }
  }
}

/** Before there's a place: asking, finding, or turned away. */
@Composable
private fun PlaceNeeded(access: Access, onAllow: () -> Unit) {
  Column(
    modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp),
    horizontalAlignment = Alignment.CenterHorizontally,
    verticalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterVertically),
  ) {
    Text(stringResource(R.string.app_name), style = MaterialTheme.typography.titleMedium)
    when (access) {
      Access.UNDETERMINED -> {
        Text(
          stringResource(R.string.place_needed),
          style = MaterialTheme.typography.bodySmall,
          textAlign = TextAlign.Center,
        )
        Button(onClick = onAllow) { Text(stringResource(R.string.allow_location)) }
      }
      Access.GRANTED -> {
        CircularProgressIndicator()
        Text(stringResource(R.string.finding_place), style = MaterialTheme.typography.bodySmall)
      }
      Access.DENIED ->
        Text(
          stringResource(R.string.place_needed) + " " + stringResource(R.string.location_denied),
          style = MaterialTheme.typography.bodySmall,
          textAlign = TextAlign.Center,
        )
    }
  }
}
