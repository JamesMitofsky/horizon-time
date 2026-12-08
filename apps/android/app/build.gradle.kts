import java.util.Properties

// Horizon Time & Calendar for Android: the iOS app's calendar, a day or a
// week at a time from the middle of one night to the middle of the next, and
// its two widgets. Kotlin is built into AGP 9, so only the Compose compiler is
// applied beside it.
plugins {
  alias(libs.plugins.android.application)
  alias(libs.plugins.kotlin.compose)
}

val keystorePropertiesFile = rootProject.file("keystore.properties")
val keystoreProperties = Properties().apply {
  if (keystorePropertiesFile.exists()) {
    keystorePropertiesFile.inputStream().use { load(it) }
  }
}

fun signingProp(propKey: String, envKey: String): String? =
  keystoreProperties.getProperty(propKey)?.takeIf { it.isNotBlank() }
    ?: System.getenv(envKey)?.takeIf { it.isNotBlank() }

val releaseStoreFile = signingProp("storeFile", "ANDROID_KEYSTORE_PATH")
val releaseStorePassword = signingProp("storePassword", "ANDROID_KEYSTORE_PASSWORD")
val releaseKeyAlias = signingProp("keyAlias", "ANDROID_KEY_ALIAS")
val releaseKeyPassword = signingProp("keyPassword", "ANDROID_KEY_PASSWORD")
val hasReleaseSigning =
  releaseStoreFile != null &&
    releaseStorePassword != null &&
    releaseKeyAlias != null &&
    releaseKeyPassword != null

android {
  namespace = "com.ordinaryshapes.horizoncalendar"
  // The newest platform, as the iOS app builds with the newest SDK; the
  // floor is minSdk, which the README's Which devices explains.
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
    versionCode = (findProperty("versionCode") as String?)?.toInt() ?: 1
    versionName = (findProperty("versionName") as String?) ?: "1.0"
  }

  if (hasReleaseSigning) {
    signingConfigs {
      create("release") {
        storeFile = rootProject.file(releaseStoreFile!!)
        storePassword = releaseStorePassword
        keyAlias = releaseKeyAlias
        keyPassword = releaseKeyPassword
      }
    }
  }

  buildTypes {
    release {
      isMinifyEnabled = true
      isShrinkResources = true
      proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
      if (hasReleaseSigning) {
        signingConfig = signingConfigs.getByName("release")
      }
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
// Beside them, the assets this app shares with the clock (`../assets`): the
// Nunito the cover screen draws in.
androidComponents {
  onVariants { variant ->
    variant.sources.assets?.addStaticSourceDirectory("../../web/src/assets/sky")
    variant.sources.assets?.addStaticSourceDirectory("../assets")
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
  implementation(libs.datastore.preferences)
  implementation(libs.coroutines.android)
  // Not used directly: lifts the WorkManager Glance runs on to a current
  // one (see libs.versions.toml).
  implementation(libs.work.runtime)
}
