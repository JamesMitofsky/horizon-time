// Horizon Time for Wear OS, in three modules:
// - `core`, Horizon Time and the sky in plain Kotlin, tested on the JVM
//   against the repository's fixtures;
// - `app`, the Wear OS app built on it, which finds where the watch is and
//   serves the readings and the sky as complications;
// - `face`, the watch face, in Watch Face Format: XML with no code, which
//   draws the app's complications.
pluginManagement {
  repositories {
    google()
    mavenCentral()
    gradlePluginPortal()
  }
}

dependencyResolutionManagement {
  repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
  repositories {
    google()
    mavenCentral()
  }
}

rootProject.name = "horizon-time-wear"

include(":core", ":app", ":face")
