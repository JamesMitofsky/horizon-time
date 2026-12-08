# The app's own code reaches nothing by reflection: it reads the calendar
# provider by column name. Its libraries carry their own consumer rules, so
# those rules are only as good as the libraries are current: Room 2.2.5's,
# which Glance pulled in by way of an old WorkManager, kept its databases'
# classes but not their constructors, and R8's full mode stripped them. Test
# a release build on a device, not only a debug one.
