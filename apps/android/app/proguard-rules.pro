# The app's own code reaches nothing by reflection: it reads the calendar
# provider by column name. Its libraries carry their own consumer rules, so
# those rules are only as good as the libraries are current: an old Room that
# Jetpack Glance once brought in kept its databases' classes but not their
# constructors, which R8's full mode stripped, and the app crashed on launch.
# Test a release build on a device, not only a debug one.
