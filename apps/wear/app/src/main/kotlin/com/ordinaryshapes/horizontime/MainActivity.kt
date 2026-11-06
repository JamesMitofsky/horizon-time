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
import androidx.compose.runtime.mutableIntStateOf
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
import com.ordinaryshapes.horizontime.complications.Complications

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

  /**
   * Each time the app comes to the front, the complications are asked to
   * refresh, as the place may have moved since they last read it, or the
   * app been updated. The system drops asks that come too often.
   */
  override fun onStart() {
    super.onStart()
    Complications.requestUpdateAll(this)
  }
}

/** Where finding the watch's place has got to, before there's a place to show. */
enum class Search {
  /** Not yet allowed to look. */
  ASKING,
  /** Turned away: only Settings can allow it now. */
  DENIED,
  FINDING,
  /** Allowed, but no fix came. */
  NOT_FOUND,
}

@Composable
private fun HorizonTimeApp() {
  val context = LocalContext.current
  val finder = remember { LocationFinder(context) }
  var place by remember { mutableStateOf(PlaceStore(context).read()) }
  var search by remember { mutableStateOf(Search.ASKING) }
  /** Bumped to look again: by being allowed, or by asking to retry. */
  var attempt by remember { mutableIntStateOf(0) }
  val request =
    rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
      if (granted) attempt++ else search = Search.DENIED
    }

  // A fresh fix each time the app comes to the front, which is also when
  // access granted in Settings meanwhile shows up.
  val lifecycle = LocalLifecycleOwner.current.lifecycle
  LaunchedEffect(lifecycle, attempt) {
    lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
      if (!finder.hasPermission()) return@repeatOnLifecycle
      search = Search.FINDING
      val found = finder.find()
      if (found != null) place = found
      search = if (found != null) Search.FINDING else Search.NOT_FOUND
    }
  }

  val found = place
  if (found != null) {
    Face(place = found, modifier = Modifier.fillMaxSize())
  } else {
    PlaceNeeded(
      search,
      onAllow = { request.launch(Manifest.permission.ACCESS_COARSE_LOCATION) },
      onRetry = { attempt++ },
    )
  }
}

/** Before there's a place: asking, finding, turned away, or come back empty. */
@Composable
private fun PlaceNeeded(search: Search, onAllow: () -> Unit, onRetry: () -> Unit) {
  Column(
    modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp),
    horizontalAlignment = Alignment.CenterHorizontally,
    verticalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterVertically),
  ) {
    Text(stringResource(R.string.app_name), style = MaterialTheme.typography.titleMedium)
    when (search) {
      Search.ASKING -> {
        Note(stringResource(R.string.place_needed))
        Button(onClick = onAllow) { Text(stringResource(R.string.allow_location)) }
      }
      Search.FINDING -> {
        CircularProgressIndicator()
        Note(stringResource(R.string.finding_place))
      }
      Search.DENIED ->
        Note(stringResource(R.string.place_needed) + " " + stringResource(R.string.location_denied))
      Search.NOT_FOUND -> {
        Note(stringResource(R.string.place_not_found))
        Button(onClick = onRetry) { Text(stringResource(R.string.try_again)) }
      }
    }
  }
}

@Composable
private fun Note(text: String) {
  Text(text, style = MaterialTheme.typography.bodySmall, textAlign = TextAlign.Center)
}
