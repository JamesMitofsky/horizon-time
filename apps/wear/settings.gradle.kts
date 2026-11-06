// Horizon Time for Wear OS. `core` is Horizon Time and the sky in plain
// Kotlin, tested on the JVM against the repository's fixtures; the watch's
// modules are built on it.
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

include(":core")
