// The watch face: Watch Face Format, which is XML and resources with no code,
// so the system draws it. Every Wear OS face has had to be one since January
// 2026. It draws the app's complications, which do all the arithmetic.
plugins { alias(libs.plugins.android.application) }

android {
  // Nothing here is code: no Kotlin, no classes.dex.
  enableKotlin = false

  // Push-ready: Watch Face Push only installs a face whose package is the
  // app's own followed by `.watchfacepush.`. The id never changes once
  // published, so it's chosen to keep that route open.
  namespace = "com.ordinaryshapes.horizontime.watchfacepush.face"
  compileSdk = 37

  defaultConfig {
    applicationId = "com.ordinaryshapes.horizontime.watchfacepush.face"
    // Watch Face Format 4, Wear OS 6: every Galaxy Watch from the 4 on, and
    // every Pixel Watch, runs it.
    minSdk = 36
    targetSdk = 36
    versionCode = 1
    versionName = "1.0"
  }
}
