package com.ordinaryshapes.horizontime.core

import java.io.File
import kotlin.test.fail
import kotlinx.serialization.json.Json

/** The repository's fixtures, which the build hands the tests the directory of. */
internal object Fixtures {
  @PublishedApi internal val json = Json { ignoreUnknownKeys = true }

  inline fun <reified T> read(name: String): T {
    val directory =
      System.getProperty("fixtures") ?: error("run through Gradle, which passes -Dfixtures")
    return json.decodeFromString(File(directory, name).readText())
  }
}

/**
 * Collects mismatches and reports the first few, so a broken port fails with
 * a readable list rather than thousands of assertions.
 */
internal class Mismatches {
  private val all = mutableListOf<String>()

  fun check(ok: Boolean, message: () -> String) {
    if (!ok) all += message()
  }

  fun report(what: String, total: Int) {
    if (all.isEmpty()) return
    fail(
      "${all.size} of $total $what differ from the TypeScript. First:\n" +
        all.take(10).joinToString("\n")
    )
  }
}
