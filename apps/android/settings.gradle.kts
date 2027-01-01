// Two Android apps, Horizon Time & Calendar (`app`) and Horizon Clock
// (`clock`), installed and released separately, and Horizon Time in Kotlin
// (`horizontimekit`), which both build on: a plain JVM library so its tests
// run without an emulator, as HorizonTimeKit's run under `swift test` on
// Linux.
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

include(":app", ":clock", ":horizontimekit")
