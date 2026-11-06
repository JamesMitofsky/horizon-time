package com.ordinaryshapes.horizontime

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.wear.compose.material3.Text
import com.ordinaryshapes.horizontime.core.HorizonCoordinates
import com.ordinaryshapes.horizontime.core.Sky
import kotlinx.coroutines.delay

/**
 * The face's design in the app, as the face itself (face/src/main/res/raw/
 * watchface.xml) draws it from the complications: the reading large, its
 * label beneath and its flipside beneath that, over the site's sky, with the
 * ring round the edge filling clockwise from six through the phase.
 *
 * It redraws at each instant either reading changes, not every second:
 * nothing on it moves faster than a minute.
 */
@Composable
fun Face(place: HorizonCoordinates, modifier: Modifier = Modifier) {
  var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
  val moment = remember(now, place) { Moment(now, place) }
  LaunchedEffect(moment) {
    val next = moment.changesAt ?: (moment.instant + Moment.SKY_STEP_MS)
    delay(maxOf(next - System.currentTimeMillis(), 1))
    now = System.currentTimeMillis()
  }
  FaceFrame(moment, modifier)
}

/** One frame of the face. */
@Composable
fun FaceFrame(moment: Moment, modifier: Modifier = Modifier) {
  val context = LocalContext.current
  val painter = remember { SkyPainter(context) }
  val sky = moment.place?.let { Sky.at(moment.instant, it, TextArea.focus) }
  val ink = Color(sky?.let(Ink::of) ?: Ink.ON_BLACK)
  val label = sky?.let { Color(Ink.thinned(Ink.of(it), it.scheme)) } ?: ink.copy(alpha = 0.6f)
  val phase = moment.phase

  BoxWithConstraints(modifier) {
    val width = maxWidth
    Canvas(Modifier.fillMaxSize()) {
      if (sky != null) {
        drawIntoCanvas {
          painter.paint(it.nativeCanvas, size.width, size.height, size.width / SkyPainter.POINTS_ACROSS, sky)
        }
      } else {
        drawRect(Color.Black)
      }
      if (phase != null) {
        // From six, clockwise; Compose's angles start at three.
        val stroke = size.width * Ring.WIDTH.toFloat()
        val inset = stroke / 2 + 1
        drawArc(
          color = Color(Ring.of(phase)),
          startAngle = 90f,
          sweepAngle = (360 * moment.progress).toFloat(),
          useCenter = false,
          topLeft = Offset(inset, inset),
          size = Size(size.width - 2 * inset, size.height - 2 * inset),
          style = Stroke(width = stroke),
        )
      }
    }
    Readings(moment, ink, label, width)
  }
}

/** The reading large, its label beneath, and its flipside beneath that, all sized to the face's width. */
@Composable
private fun Readings(moment: Moment, ink: Color, label: Color, width: Dp) {
  val context = LocalContext.current
  val reading = moment.reading
  val flipside = moment.flipside
  val size = @Composable { fraction: Float -> with(LocalDensity.current) { (width * fraction).toSp() } }
  Box(Modifier.fillMaxSize().padding(horizontal = width * 0.1f), contentAlignment = Alignment.Center) {
    if (reading != null) {
      val spoken = listOfNotNull(reading.spoken(context), flipside?.spoken(context)).joinToString(", ")
      Column(
        modifier = Modifier.semantics(mergeDescendants = true) { contentDescription = spoken },
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
      ) {
        Text(reading.display, color = ink, fontSize = size(0.29f), fontWeight = FontWeight.SemiBold, maxLines = 1)
        Text(reading.label.text, color = label, fontSize = size(0.11f), fontWeight = FontWeight.SemiBold, maxLines = 1)
        if (flipside != null) {
          Text(
            flipside.text,
            color = label,
            fontSize = size(0.075f),
            fontWeight = FontWeight.SemiBold,
            maxLines = 1,
            modifier = Modifier.padding(top = width * 0.05f),
          )
        }
      }
    } else {
      Column(horizontalAlignment = Alignment.CenterHorizontally) {
        Text("—", color = ink, fontSize = size(0.2f), fontWeight = FontWeight.SemiBold)
        Text(
          context.getString(R.string.no_crossing),
          color = label,
          fontSize = size(0.06f),
          textAlign = TextAlign.Center,
        )
      }
    }
  }
}
