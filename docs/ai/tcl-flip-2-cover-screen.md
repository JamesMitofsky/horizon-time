# TCL Flip 2 Exterior Cover Screen (`Display 1`)

This document explains how Horizon Time renders exclusively on the exterior cover display of dual-screen Android 11 (AOSP) flip phones such as the TCL Flip 2, how the responsive sizing works, and why the simulator display dimensions and layout rules were adjusted.

## Goals & Constraints

- **Exterior screen only:** Horizon Time replaces/overlays only the secondary outer display (`displayId != Display.DEFAULT_DISPLAY`). The inner screen (`Display 0`) is left completely untouched.
- **Pure AOSP / Android 11 (API 30):** No Google Play Services (`com.google.android.gms`). Uses platform `DisplayManager`, `Presentation`, `WindowManager`, `LocationManager`, and standard `View`/`Canvas` drawing.
- **Low-memory footprint:** The TCL Flip 2 (MT6739-CH) has 1 GB RAM, so the cover screen renders directly onto a lightweight Android `View` rather than spinning up a Compose/Glance tree on the secondary display.
- **Visual parity with iOS:** Uses the site's exact sky (`SkyPainter` + `apps/web/src/assets/sky` — solar glow, paper noise, stars with cloud cutouts at night, and clouds) with bold rounded tabular figures matching iOS's `.system(design: .rounded).monospacedDigit()`. Because AOSP has no rounded system font, OFL-licensed Nunito is bundled at `apps/android/app/src/main/assets/fonts/Nunito.ttf` and rendered at weight 800 with `tnum`.

## Architecture

All cover-screen code lives in `apps/android/app/src/main/java/com/ordinaryshapes/horizoncalendar/cover/`:

| File | Role |
| :--- | :--- |
| `CoverScreenService.kt` | Foreground service (`foregroundServiceType="specialUse"`) that locates any non-default display via `DisplayManager` (checking `DISPLAY_CATEGORY_PRESENTATION` first, then falling back to `dm.displays.firstOrNull { it.displayId != Display.DEFAULT_DISPLAY }` because vendor cover screens and emulator virtual displays often omit `FLAG_PRESENTATION`). Attaches `CoverScreenPresentation`, listens for `DisplayListener` and screen/time/timezone broadcasts, and reattaches if the outer display changes or drops its window. |
| `CoverScreenPresentation.kt` | Subclass of `android.app.Presentation` bound to the outer display's `createDisplayContext(outer)`. Uses `TYPE_APPLICATION_OVERLAY` when `SYSTEM_ALERT_WINDOW` is granted so it stays visible above the cover lock screen while keeping `FLAG_NOT_FOCUSABLE` so it never steals D-pad/key focus from the inner screen. |
| `CoverScreenView.kt` | Custom `View` that caches and draws the `SkyPainter.paintPixels(...)` bitmap, renders the rounded Horizon Time reading and flipside, reads `PlaceStore` for saved coordinates, and self-schedules redraws via `Handler` on `WidgetTicks.nextChange(...)`. |
| `CoverLockActivity.kt` | Full-bleed fallback activity launched onto `Display 1` via `ActivityOptions.setLaunchDisplayId(...)` only if overlay permission is not granted yet. |
| `CoverPreferences.kt` | Persists whether the Outer Cover Screen service is enabled across reboots (restarted in `WidgetTickReceiver` on `BOOT_COMPLETED`, refreshed when `LocationModel` updates coordinates, and toggled from `SettingsScreen.kt`). |

## Screen Size Changes & Why They Were Made

### 1. Why the simulator initially looked too wide

The TCL Flip 2 pairs a 2.8" `240 × 320` portrait inner screen (`Display 0`) with a 1.44" outer cover screen (`Display 1`, commonly cited as `128 × 128`, though the exact OEM logical resolution/density on a given firmware should be confirmed with `adb shell dumpsys display`).

When setting up the Android 11 AOSP simulator (`TCL_Flip_2_API30`):

1. **Initial `128 × 128 @ 120 dpi` was rejected by Android Emulator:** The emulator enforces a hard minimum of `>= 320dp` on both width and height for `hw.display1` (`128 * 160 / 120 = 170dp < 320dp`), printing `Display width and height should be >= 320dp`.
2. **Workaround `320 × 320 @ 160 dpi` distorted proportions and layout:** Setting `320 × 320 @ 160 dpi` (`320dp × 320dp`) satisfied the emulator check, but because the emulator tiles `Display 1` side-by-side at the same `320px` height as `Display 0` (`240 × 320`), the square outer panel appeared **33% wider than the inner phone screen**. Worse, because `widthDp` was `320`, `CoverScreenView` chose its wide full-word label (`2:55 pastrise`) instead of the compact label (`2:55 PR`) intended for small flip-phone cover screens.
3. **Runtime `wm size 128x128 -d 1` failed:** Android's `WindowManagerService` clamps logical overrides to a `200 × 200` floor, and overriding Display 1's size/density at runtime creates a display-metrics mismatch that causes `Presentation` to auto-dismiss itself.
4. **Fix — `240 × 320 @ 120 dpi` in AVD `config.ini`:** At `120 dpi`, `240 × 320` equals **`320dp × 427dp`**, which satisfies Android Emulator's `>= 320dp` minimum natively while matching the exact `240 × 320` width and portrait aspect ratio of the device with zero `Presentation` metrics mismatch.

### 2. How `CoverScreenView` guarantees content fits across `128 × 128`, `240 × 240`, and `240 × 320`

Because the exact pixel geometry of a physical flip phone's outer panel can be anywhere from `128 × 128` to `240 × 320` (with or without system insets), `CoverScreenView.kt` was hardened to fit dynamically rather than assuming one fixed resolution:

- **Compact label threshold (`w <= 300 || widthDp < 250f`):** Uses the two-letter Horizon Time label (`PR`, `TS`, `PS`, `TR` — matching iOS's `.systemSmall` widget) so the primary digits stay large and immediately legible. On ultra-small panels (`w < 180`, such as `128 × 128`), the flipside line also abbreviates (`5:59 TS` instead of `5:59 tilset`).
- **Iterative width fitting (`fitPrimaryLine` / `fitSingleLine`):** `Paint.measureText` is not strictly linear across small pixel sizes due to font hinting and kerning. Running up to 3 refinement passes with a `0.985f` safety factor ensures long readings (e.g., `12:48 PR` / `11:12 pastset`) never clip horizontally.
- **Combined vertical height clamping (`maxTextHeight`):** Measures the combined height of the primary line, gap, and flipside line, scaling both proportionally if they would exceed 46% of the usable vertical space so the upper sky, clouds, and stars remain unobstructed.
- **Safe system-bar insets + dynamic star exclusion:** Reads `rootWindowInsets` (`WindowInsets.Type.systemBars() | displayCutout()` on API 30+) and adds any visible bar inset to the bottom/side padding. On real flip-phone hardware with no software nav bar, `insets.bottom == 0` so padding stays at the clean 8% margin; in the simulator where `NavigationBar1` is present, text automatically lifts clear of the bar, and the sky's star-exclusion box (`textArea`) shifts upward with the text so stars never draw behind digits.
- **Compact star density (`starArea`):** Clamps `SkyPainter`'s `starArea` between `650.0` and `2400.0` (targeting ~18 stars) so small displays (`128 × 128` or `240 × 320`) still render a balanced night sky with sparkles and cloud cutouts.

## Verification & Useful ADB Commands

### Start or preview specific times on the outer display

```bash
# Start live outer cover screen
adb shell am start-foreground-service \
  -n com.ordinaryshapes.horizoncalendar/.cover.CoverScreenService \
  -a com.ordinaryshapes.horizoncalendar.action.COVER_START

# Preview a specific coordinate and time (ISO-8601 UTC or local HH:mm)
adb shell am start-foreground-service \
  -n com.ordinaryshapes.horizoncalendar/.cover.CoverScreenService \
  -a com.ordinaryshapes.horizoncalendar.action.COVER_PREVIEW \
  --ef lat 44.4759 --ef lon -73.2121 --es time 16:05

# Clear preview override and return to live time
adb shell am start-foreground-service \
  -n com.ordinaryshapes.horizoncalendar/.cover.CoverScreenService \
  -a com.ordinaryshapes.horizoncalendar.action.COVER_PREVIEW
```

### Inspecting a physical TCL Flip 2 over ADB

When plugging in the physical phone with USB debugging enabled and the lid closed:

```bash
# Confirm real outer display ID, physical pixel size, DPI, and flags
adb shell dumpsys display | grep -E "DisplayDeviceInfo|mDisplayId=|mState="

# Grant overlay permission without needing a virtual mouse
adb shell appops set com.ordinaryshapes.horizoncalendar SYSTEM_ALERT_WINDOW allow
```
