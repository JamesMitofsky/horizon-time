import org.jetbrains.kotlin.gradle.dsl.JvmTarget

// Horizon Time in Kotlin, with nothing but the JDK, so `gradle
// :horizontimekit:test` checks it against the fixtures on any machine with a
// JDK, no Android SDK or emulator needed.
plugins {
  alias(libs.plugins.kotlin.jvm)
}

java {
  sourceCompatibility = JavaVersion.VERSION_17
  targetCompatibility = JavaVersion.VERSION_17
}

kotlin {
  compilerOptions {
    jvmTarget.set(JvmTarget.JVM_17)
    // Compiled against Java 17's API whatever JDK runs Gradle, so nothing
    // newer (JDK 21's `List.reversed()` above all, which Kotlin would pick
    // over its own) reaches the app, whose oldest Android has no such method.
    freeCompilerArgs.add("-Xjdk-release=17")
  }
}

dependencies {
  testImplementation(kotlin("test-junit"))
  // To read the fixtures. Android has org.json built in, the JVM doesn't.
  testImplementation(libs.json)
}

tasks.test {
  // The fixture comparisons collect every mismatch before failing, so the
  // report says how many differ rather than stopping at the first.
  testLogging {
    events("failed")
    exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL
  }
}
