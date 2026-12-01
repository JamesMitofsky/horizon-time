// Horizon Time & Calendar for Android: the iOS app's calendar, a day or a
// week at a time from the middle of one night to the middle of the next, and
// its two widgets. Kotlin is built into AGP 9, so only the Compose compiler is
// applied beside it.
plugins {
  alias(libs.plugins.android.application)
  alias(libs.plugins.kotlin.compose)
}

android {
  namespace = "com.ordinaryshapes.horizoncalendar"
  // The newest platform, as the iOS app builds with the newest SDK; the
  // floor is minSdk, which the README's Which devices explains. A minor
  // release, 37.1: Compose 1.13 requires 37.1 or later to compile against,
  // which a plain `compileSdk = 37` (37.0) fails the build's AAR check on.
  compileSdk {
    version = release(37) {
      minorApiLevel = 1
    }
  }

  defaultConfig {
    // The iOS app's bundle ID, so the two are one app in name.
    applicationId = "com.ordinaryshapes.horizoncalendar"
    minSdk = 29
    targetSdk = 37
    versionCode = 1
    versionName = "1.0"
  }

  buildTypes {
    release {
      isMinifyEnabled = true
      isShrinkResources = true
      proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
    }
  }

  compileOptions {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
  }

  buildFeatures {
    compose = true
  }
}

// The site's own sky images (apps/web/src/assets/sky), read straight from
// there as the widget's assets, so the widget's sky is drawn from the same art
// as the site's and the two never drift apart. Renaming one breaks this build.
androidComponents {
  onVariants { variant ->
    variant.sources.assets?.addStaticSourceDirectory("../../web/src/assets/sky")
  }
}

dependencies {
  implementation(project(":horizontimekit"))

  implementation(platform(libs.compose.bom))
  implementation(libs.compose.ui)
  implementation(libs.compose.ui.graphics)
  implementation(libs.compose.ui.tooling.preview)
  implementation(libs.compose.foundation)
  implementation(libs.compose.material3)
  implementation(libs.compose.material.icons.core)
  debugImplementation(libs.compose.ui.tooling)

  implementation(libs.activity.compose)
  implementation(libs.core.ktx)
  implementation(libs.lifecycle.runtime.compose)
  implementation(libs.glance.appwidget)
}
