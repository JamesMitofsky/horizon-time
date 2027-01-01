# How the iOS app calculates the sun

The technical notes that used to be on the site's iOS app page (`/ios-app`,
later part of `/apps`), kept here as reference, with the bands of day, golden hour, twilight and
night that the site's `/info` page explained until its copy was taken down.
They describe
the code as it was written: `packages/horizon-time` (the specification),
suncalc 2.0.2 beneath it, and the iOS app's `HorizonTimeKit`
(`SunCalc.swift`, `Daylight.swift`, `Day.swift`). Nothing checks this prose
against that code, so check the code before relying on a detail here.

The app's sunrise, sunset, daylight and shading all come from one function of
an instant and a place: the sun's geometric altitude, the angle of its centre
above the observer's horizon, with no correction for refraction. Sunrise,
sunset and the edges of golden hour and twilight are the instants that
altitude crosses a fixed angle. The functions are those of suncalc 2.0.2, a
JavaScript library built on Jean Meeus's _Astronomical Algorithms_. The site
computes with suncalc itself, and the app computes with a Swift port of it,
written to keep JavaScript's order of operations and its truncation of every
instant to a whole millisecond, and tested against golden values generated
from the JavaScript, so both give the same instants to the millisecond.

## Location

The app asks Core Location for a fix at reduced accuracy
(`kCLLocationAccuracyReduced`), iOS's approximate location. It keeps the last
coordinates it received, so it works without a new fix, and replaces them
only when a new fix is at least 1 km from them. Sunrise and sunset move by
4 minutes of time per degree of longitude, so 1 km of east–west error at 45°
latitude moves both by about 3 seconds. The observer is taken to be at sea
level with a flat horizon: no allowance is made for elevation, the dip of the
horizon from a height, or terrain.

## The sun's position

An instant is converted from Unix milliseconds to days _d_ since J2000.0
(Julian Date 2451545.0) on Universal Time. The solar series are defined in
Terrestrial Time, so they are evaluated at _d_ + ΔT, with ΔT from Espenak and
Meeus's polynomial fits (for 2005–2050, ΔT = 62.92 + 0.32217 _t_ +
0.005589 _t_² seconds, _t_ = year − 2000, about 75 s in 2026). Sidereal time
stays on Universal Time. The sun's apparent coordinates follow Meeus
chapter 25's lower-accuracy method, with _T_ the Julian centuries of
Terrestrial Time since J2000.0:

```
L₀ = 280.46646° + 36000.76983° T + 0.0003032° T²
M  = 357.52911° + 35999.05029° T − 0.0001537° T²
C  = (1.914602° − 0.004817° T − 0.000014° T²) sin M
   + (0.019993° − 0.000101° T) sin 2M + 0.000289° sin 3M
Ω  = 125.04° − 1934.136° T
λ☉ = L₀ + C − 0.00569° − 0.00478° sin Ω
ε  = 23.439291° − 0.0130042° T − 0.00000016° T²
   + 0.000000504° T³ + 0.00256° cos Ω
α  = atan2(cos ε sin λ☉, cos λ☉)
δ  = asin(sin ε sin λ☉)
```

These are the sun's mean longitude L₀, its mean anomaly M, the equation of
centre C, the longitude of the Moon's ascending node Ω, the sun's apparent
longitude λ☉ (corrected for nutation and aberration), the obliquity of the
ecliptic ε (Meeus 22.2, corrected for the apparent position), and the right
ascension α and declination δ.

For an observer at latitude _φ_ and longitude _λ_ (east positive), the local
sidereal time is Meeus's formula 12.4 to its linear term, the hour angle
follows from it, and the altitude from the hour angle:

```
θ = 280.46061837° + 360.98564736629° d + λ
H = θ − α
sin h = sin φ sin δ + cos φ cos δ cos H
```

## Sunrise and sunset

Sunrise and sunset are the instants _h_ passes _h₀_ = −50′ (−0.8333…°), the
U.S. Naval Observatory's convention: the upper edge of the sun's disc on the
horizon, taking 34′ of atmospheric refraction at the horizon and 16′ for the
sun's semidiameter. suncalc's own sunrise uses −0.833°, a rounding of this,
but Horizon Time solves at −50/60° exactly. Each is found from a solar
transit:

1. The day is chosen as _n_ = round(_d_ − 0.0009 + _λ_/360°), and transit is
   first estimated at _J_ = _n_ + 0.0009 − _λ_/360°, so the transit found is
   the one nearest the instant asked about.
2. The transit is refined by three steps of _J_ ← _J_ − _H_(_J_)/360°, with
   _H_ wrapped to (−180°, 180°], each bringing the hour angle at _J_ closer to
   zero.
3. With _δ_ at transit, the hour angle at which the sun reaches _h₀_ is
   cos _H₀_ = (sin _h₀_ − sin _φ_ sin _δ_) / (cos _φ_ cos _δ_). Where
   |cos _H₀_| > 1 the sun stays above or below _h₀_ all day and there is no
   crossing.
4. Rise is first estimated at _J_ − _H₀_/360° and set at _J_ + _H₀_/360°.
   Each estimate is corrected twice by Newton's method, recomputing _α_, _δ_,
   _H_ and _h_ at it: _J_ ← _J_ + (_h_ − _h₀_) / (360° · cos _φ_ cos _δ_
   sin _H_), stopping early where |cos _φ_ cos _δ_ sin _H_| is under 10⁻⁶,
   where the sun is grazing the altitude and the correction is
   ill-conditioned.
5. The result is converted back and truncated to a whole millisecond.

## Length of daylight

A calendar date names a sun cycle: the sunrise on that date, the sunset after
it and the next sunrise. To find them, the date is turned into its mean solar
noon at the place, 12:00 UTC less _λ_/15° hours, which is inside the date at
any longitude, and the crossings are solved around the transit nearest it.
The next sunrise is solved 24 hours later. The daylight in the app's bar is
that sunset minus that sunrise, in hours and minutes, rounded to the nearest
minute. In the week view, the bar gives the change from the first day's
daylight to the last's, each rounded to the minute first, so the change
agrees with the two days' own figures.

A day page doesn't run midnight to midnight. It begins halfway between the
previous sunset and its sunrise, where a Horizon Time reading turns from
counting up from sunset to counting down to sunrise, and ends where the next
page begins, so every instant is on exactly one page and each page opens and
closes in the middle of a night.

## Day, golden hour, twilight and night

The timeline is shaded in four bands by the sun's geometric altitude *h*,
the raw angle of its centre above the horizon before atmospheric refraction.
They are `Daylight.swift`'s golden-hour and nautical angles either side of
Horizon Time's crossing.

| Band        | Sun's centre      | In standard terms                                        |
| ----------- | ----------------- | -------------------------------------------------------- |
| Day         | h > 6°            | —                                                        |
| Golden hour | −50′ < h ≤ 6°     | No astronomical standard; 6° is suncalc's value          |
| Twilight    | −12° < h ≤ −50′   | Civil (to −6°) and nautical (−6° to −12°)                |
| Night       | h ≤ −12°          | Astronomical twilight (−12° to −18°) and night below it  |

The U.S. Naval Observatory defines civil, nautical and astronomical twilight
by the sun's centre reaching 6°, 12° and 18° below the horizon,
geometrically, so each begins or ends at sunrise or sunset, when the sun's
centre is 50′ below the horizon. The app's twilight band is civil and
nautical twilight together, from sunset to the end of nautical dusk and from
the start of nautical dawn to sunrise. It draws no line at −6°, and it
shades astronomical twilight as night.

To cut a stretch of time into bands, the app:

1. solves the rise and set at 6°, −50′ and −12° around every instant at
   24-hour steps from a day before the stretch to a day after it, so every
   crossing of every boundary near the stretch is found;
2. keeps those strictly inside the stretch, in order;
3. takes the altitude at the midpoint between each pair of consecutive cuts,
   since nothing crosses a boundary between two cuts, and assigns that
   interval the band the altitude falls in;
4. merges neighbouring intervals in the same band.

The time the sun takes to cross a band grows with latitude, because the sun
meets the horizon at a shallower angle: near the horizon, the sun's altitude
changes at 15°/hour · |cos φ cos δ sin H|, where φ is the latitude, δ the
sun's declination and H its hour angle.

## Where the sun misses a boundary

Where the sun doesn't reach a boundary, there is no cut at it, and the
midpoint altitude still assigns each interval its band. Taking the 2026
obliquity, 23.436°, and setting aside the change in declination over a day,
the sun at the June solstice stays above −12° all night north of about
54.6°N, so the night is all twilight. At the December solstice it stays under
6° all day north of about 60.6°N, so the day is all golden hour. The same
holds south of 54.6°S and 60.6°S at the opposite solstices.

Poleward of about 65.7° at the summer solstice the sun doesn't set, and
poleward of about 67.4° at the winter solstice it doesn't rise. Wherever a
date lacks its sunrise, its sunset or the next sunrise, it has no sun cycle,
and no Horizon Time is invented for it. The page runs midnight to midnight in
the device's time zone instead, and the bar reads "No sunrise or sunset." Its
bands are still drawn, so where the sun comes within 12° of the horizon,
polar night still shows twilight around midday.

## Accuracy and limits

- Meeus gives the lower-accuracy solar coordinates as good to 0.01°. Near the
  horizon at the equator at an equinox the sun changes altitude by 0.25° a
  minute, so 0.01° is about 2.4 seconds there, and more at higher latitudes.
- The ΔT fit was made in 2004 and extrapolates to the present. The sun moves
  about 0.04° an hour along the ecliptic, so a few seconds of error in ΔT
  moves the computed sun by less than 0.0001°.
- The 34′ of refraction is a standard value. The actual refraction at the
  horizon varies with temperature, pressure and the temperature gradient near
  the ground, so the sun can be seen to rise or set noticeably earlier or
  later than computed, by more where it meets the horizon at a shallow angle.
  Refraction is applied only through _h₀_: the twilight and golden-hour
  boundaries are geometric.
- The 16′ semidiameter is fixed, though the sun's varies from about 15.7′ to
  16.3′ over the year with the Earth's distance from it.
- No crossing accounts for the observer's height or the terrain around them.

## Sources

- Jean Meeus, _Astronomical Algorithms_, 2nd ed. (Willmann-Bell, 1998):
  chapters 12 (sidereal time), 15 (rising, transit and setting),
  22 (obliquity) and 25 (solar coordinates).
- Fred Espenak and Jean Meeus, _Five Millennium Canon of Solar Eclipses:
  −1999 to +3000_ (NASA/TP-2006-214141), the polynomial expressions for ΔT.
- U.S. Naval Observatory,
  [Rise, Set, and Twilight Definitions](https://webarchive.library.unt.edu/web/20130213230241/http://aa.usno.navy.mil/faq/docs/RST_defs.php)
  (archived copy).
- [suncalc](https://github.com/mourner/suncalc), by Vladimir Agafonkin,
  version 2.0.2.
