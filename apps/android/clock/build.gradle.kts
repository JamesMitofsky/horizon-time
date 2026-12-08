import java.util.Properties

// Horizon Clock: Horizon Time full screen, to leave on in a room, made first
// for the Daylight DC-1. An app of its own, installed apart from Horizon Time
// & Calendar, so a tablet that's only ever a clock never asks for calendars.
// It shares the kit and the font (`../assets`) with the calendar and nothing
// else.
plugins {
  alias(libs.plugins.android.application)
  alias(libs.plugins.kotlin.compose)
}

// Signed with the calendar's key, from the same file or environment, so one
// keystore releases both.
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
  namespace = "com.ordinaryshapes.horizonclock"
  // As the calendar's: the newest platform, with Android 10 the floor.
  compileSdk {
    version = release(37) {
      minorApiLevel = 1
    }
  }

  defaultConfig {
    applicationId = "com.ordinaryshapes.horizonclock"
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

// The font the calendar's cover screen draws in, kept once for both apps.
androidComponents {
  onVariants { variant ->
    variant.sources.assets?.addStaticSourceDirectory("../assets")
  }
}

dependencies {
  implementation(project(":horizontimekit"))

  // Compose for the settings only. The clock itself is a plain View on
  // Android's canvas, so the screen saver needs no Compose host.
  implementation(platform(libs.compose.bom))
  implementation(libs.compose.ui)
  implementation(libs.compose.ui.graphics)
  implementation(libs.compose.ui.tooling.preview)
  implementation(libs.compose.foundation)
  implementation(libs.compose.material3)
  debugImplementation(libs.compose.ui.tooling)

  implementation(libs.activity.compose)
  implementation(libs.core.ktx)
  implementation(libs.lifecycle.runtime.compose)
}
