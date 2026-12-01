// The Android app (`app`) and Horizon Time in Kotlin (`horizontimekit`), a
// plain JVM library so its tests run without an emulator, as HorizonTimeKit's
// run under `swift test` on Linux.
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

rootProject.name = "HorizonCalendar"

include(":app", ":horizontimekit")
