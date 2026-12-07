// Declared once here and applied in each module. AGP 9 builds Kotlin into
// Android modules itself, so `org.jetbrains.kotlin.android` is never applied.
plugins {
  alias(libs.plugins.android.application) apply false
  alias(libs.plugins.kotlin.jvm) apply false
  alias(libs.plugins.kotlin.compose) apply false
}
