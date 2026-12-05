package com.ordinaryshapes.horizontimekit

import java.io.File
import org.json.JSONObject
import kotlin.test.fail

/**
 * A fixture file from the repository's `fixtures/`, found by walking up from
 * where Gradle runs the tests (the module's directory) rather than copied into
 * the module, because the file is shared with the TypeScript that writes it.
 */
internal fun loadFixture(name: String): JSONObject {
  var directory: File? = File(System.getProperty("user.dir")).absoluteFile
  while (directory != null) {
    val candidate = File(directory, "fixtures/$name")
    if (candidate.isFile) return JSONObject(candidate.readText())
    directory = directory.parentFile
  }
  fail("fixtures/$name not found above ${System.getProperty("user.dir")}")
}

/** A number that may be JSON null. */
internal fun JSONObject.optionalDouble(key: String): Double? = if (isNull(key)) null else getDouble(key)

/** An object that may be JSON null. */
internal fun JSONObject.optionalObject(key: String): JSONObject? = if (isNull(key)) null else getJSONObject(key)

/**
 * Collects mismatches and reports the first few, so a broken port fails with a
 * readable list rather than thousands of assertions.
 */
internal class Mismatches {
  private val all = ArrayList<String>()

  fun check(ok: Boolean, message: () -> String) {
    if (!ok) all.add(message())
  }

  fun report(what: String, total: Int) {
    if (all.isEmpty()) return
    fail(
      "${all.size} of $total $what differ from the TypeScript. First:\n" +
        all.take(10).joinToString("\n")
    )
  }
}
