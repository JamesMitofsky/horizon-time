package com.ordinaryshapes.horizoncalendar.ui

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color

/** The iOS app's accent, `AccentColor`: an orange near the site's sunset. */
val Accent = Color(0xFFE67A2E)

/**
 * The few colours the app draws in besides Material's: the system greys the
 * iOS app takes its secondary text and hairlines from, and the orange and red
 * of its crossings and now, in each appearance.
 */
@Immutable
data class HorizonColors(
  val isDark: Boolean,
  val primaryText: Color,
  /** iOS's `.secondary`: the label colour at 60%. */
  val secondaryText: Color,
  /** iOS's `.tertiary`: the label colour at 30%. */
  val tertiaryText: Color,
  val background: Color,
  val crossing: Color,
  val now: Color,
)

private val LightColors =
  HorizonColors(
    isDark = false,
    primaryText = Color.Black,
    secondaryText = Color(0x993C3C43),
    tertiaryText = Color(0x4D3C3C43),
    background = Color.White,
    crossing = Color(0xFFFF9500),
    now = Color(0xFFFF3B30),
  )

private val DarkColors =
  HorizonColors(
    isDark = true,
    primaryText = Color.White,
    secondaryText = Color(0x99EBEBF5),
    tertiaryText = Color(0x4DEBEBF5),
    background = Color.Black,
    crossing = Color(0xFFFF9F0A),
    now = Color(0xFFFF453A),
  )

val LocalHorizonColors = staticCompositionLocalOf { LightColors }

/**
 * Neutral surfaces, white or black as iOS's system background is, rather than
 * the wallpaper's dynamic colours: the timeline's bands are fixed tints that a
 * tinted surface beside them would clash with.
 */
@Composable
fun HorizonTheme(content: @Composable () -> Unit) {
  val dark = isSystemInDarkTheme()
  val scheme =
    if (dark) {
      darkColorScheme(
        primary = Accent,
        onPrimary = Color.White,
        background = Color.Black,
        surface = Color.Black,
        surfaceContainer = Color(0xFF1C1C1E),
        surfaceContainerHigh = Color(0xFF2C2C2E),
        onBackground = Color.White,
        onSurface = Color.White,
      )
    } else {
      lightColorScheme(
        primary = Accent,
        onPrimary = Color.White,
        background = Color.White,
        surface = Color.White,
        surfaceContainer = Color(0xFFF2F2F7),
        surfaceContainerHigh = Color(0xFFE5E5EA),
        onBackground = Color.Black,
        onSurface = Color.Black,
      )
    }
  CompositionLocalProvider(LocalHorizonColors provides if (dark) DarkColors else LightColors) {
    MaterialTheme(colorScheme = scheme, content = content)
  }
}
