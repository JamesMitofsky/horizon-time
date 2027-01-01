# Where a tied event's sun is read

A note on how the iOS app places an event tied to the sun ("Tied to" in the
event sheet) when the person moves, and on making that a choice. It
describes the code as of December 2026: `HorizonTimeKit`'s
`TetheredEvent.swift` and the app's `SunTetherKeeper.swift`,
`NewEventSheet.swift` and `EventDetailsSheet.swift`. Nothing checks this
prose against that code, so check the code before relying on a detail here.

## What the app does now: the sun of the place it was tied at

A tied event isn't fluid. It is fixed to the sun where it was tied.
`TetheredEvent` stores `coordinates`, documented as "where the person was
when tethering it", and every later step reads the sun there rather than
where the person is:

- `TetheredEvent.sunStart` resolves each date's start against those
  coordinates, and `SunTetherKeeper` writes the resulting clock times into
  the calendar a year ahead.
- The editor opens a tied event at its stored coordinates
  (`NewEventSheet`'s `init(editing:…)`), so a change made after travelling
  is read against the old sun too.
- The details sheet does the same.

So an event tied to solar noon in Washington, DC, stays at DC's solar noon
after a flight to Los Angeles: about 9:00 Pacific. The Los Angeles timeline
then shows it at whatever Los Angeles's Horizon Time reads at that instant.
In effect the app translates between horizons: it keeps the event on one
sun and shows it on another. That's the opposite of not translating
between one Horizon Time and another.

## Why it's fixed: calendars hold instants

Fluid would mean the event always follows the person's own sun:
noon-tied means their solar noon, wherever they are. But calendars store
instants. The keeper writes real clock times into EventKit so that alerts,
other calendar apps and invitees see the right time. A fluid event has no
fixed instant, because its time depends on where the person will be on
that date, which isn't known ahead of time. The app could only rewrite
every future occurrence against where the person is now whenever their
location changes. That means rewriting up to a year of each tied series on
every trip, and an alert stays wrong for any trip not yet taken. Fixed
coordinates were the simple way to give every event exactly one correct
clock time.

## A choice per event: this place, or wherever I am

The two suit different events. A dawn run should follow the person, but a
call with someone in DC belongs to DC's sun. So each tied event could say
which:

- **Here**, as now: the sun of a named place, whose clock times are final.
- **Wherever I am**: the person's current sun, whose clock times are
  provisional. The keeper resolves them again whenever the app's location
  changes by more than it already tolerates (1 km), and the sheet says
  the times will follow the person.

One possible default: wherever I am for an event with no attendees, and
here for an event with attendees, since other people read its clock time.
