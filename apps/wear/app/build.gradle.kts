// The Wear OS app: it finds where the watch is and serves Horizon Time and
// the sky as complications, which the face (`:face`) draws, and which any
// other face can show too. Its own screen shows the face's design.
plugins {
  alias(libs.plugins.android.application)
  alias(libs.plugins.kotlin.compose)
  alias(libs.plugins.kotlin.serialization)
}

android {
  namespace = "com.ordinaryshapes.horizontime"
  compileSdk = 37

  defaultConfig {
    // The app's identity on the watch and in the Store: it never changes,
    // and the face names its data sources by it.
    applicationId = "com.ordinaryshapes.horizontime"
    // Wear OS 6, as the face needs: every Galaxy Watch from the 4 on, and
    // every Pixel Watch, runs it.
    minSdk = 36
    targetSdk = 36
    versionCode = 1
    versionName = "1.0"
  }

  buildFeatures { compose = true }

  // The site's sky images, compiled in as drawables (see `skyImages`), so
  // apps/web/src/assets/sky stays their only copy.
  sourceSets["main"].res.directories.add(layout.buildDirectory.dir("generated/sky").get().toString())
}

kotlin { jvmToolchain(17) }

/**
 * The site's sky images as Android drawables. Android decodes WebP itself;
 * only the names change, since a resource's can't hold a hyphen.
 */
val skyImages =
  tasks.register<Sync>("skyImages") {
    from(rootDir.resolve("../web/src/assets/sky")) {
      include("*.webp")
      rename { it.replace('-', '_') }
    }
    into(layout.buildDirectory.dir("generated/sky/drawable-nodpi"))
  }

tasks.named("preBuild") { dependsOn(skyImages) }

dependencies {
  implementation(project(":core"))
  implementation(libs.androidx.core.ktx)
  implementation(libs.androidx.activity.compose)
  implementation(libs.androidx.lifecycle.runtime.compose)
  implementation(platform(libs.compose.bom))
  implementation(libs.compose.ui)
  implementation(libs.compose.ui.tooling.preview)
  implementation(libs.wear.compose.foundation)
  implementation(libs.wear.compose.material3)
  implementation(libs.wear.complications.data.source.ktx)
  implementation(libs.play.services.location)
  implementation(libs.kotlinx.coroutines.play.services)
  implementation(libs.kotlinx.serialization.json)
  debugImplementation(libs.compose.ui.tooling)
}
