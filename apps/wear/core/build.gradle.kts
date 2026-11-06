// Horizon Time and the sky in plain Kotlin, with nothing of Android, so its
// tests run on any JVM, in CI on Linux, against fixtures/ at the repository's
// root.
plugins {
  alias(libs.plugins.kotlin.jvm)
  alias(libs.plugins.kotlin.serialization)
}

kotlin { jvmToolchain(17) }

dependencies {
  testImplementation(kotlin("test"))
  testImplementation(libs.kotlinx.serialization.json)
  testImplementation(platform(libs.junit.bom))
  testImplementation(libs.junit.jupiter)
  testRuntimeOnly(libs.junit.launcher)
}

tasks.test {
  useJUnitPlatform()
  // The fixtures are the repository's, outside this project, so a change to
  // them must rerun the tests.
  val fixtures = rootDir.resolve("../../fixtures")
  inputs.dir(fixtures)
  systemProperty("fixtures", fixtures.absolutePath)
}
