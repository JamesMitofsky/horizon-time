#include "SunCalc.h"

#include <cmath>

namespace suncalc {
namespace {

constexpr double DAY_MS = 86400000.0;
// JavaScript's Math.PI and Math.PI / 180, to the bit. Not `PI`, which
// Arduino.h defines as a macro.
constexpr double kPi = 3.141592653589793;
constexpr double kRad = 0.017453292519943295;
constexpr double J1970 = 2440588.0;
constexpr double J2000 = 2451545.0;
constexpr double kJ0 = 0.0009;
// Horizon Time's CROSSING_ALTITUDE, -50 / 60 degrees. suncalc also adds an
// observer-height correction, which at height 0 changes nothing.
constexpr double SUNRISE_ANGLE = -50.0 / 60.0;

struct Coords {
  double ra;
  double dec;
};

// JavaScript's Math.round: the nearest integer, ties toward +infinity, where
// C++'s std::round takes them away from zero.
double jsRound(double x) {
  const double below = std::floor(x);
  return x - below >= 0.5 ? below + 1.0 : below;
}

double toDays(int64_t ms) {
  return static_cast<double>(ms) / DAY_MS - 0.5 + J1970 - J2000;
}

// JavaScript's `new Date(x)` truncates toward zero, and so does the cast.
int64_t fromJulian(double j) {
  return static_cast<int64_t>((j + 0.5 - J1970) * DAY_MS);
}

// TT - UT in seconds (Espenak & Meeus polynomial fits).
double deltaT(double d) {
  const double y = 2000.0 + d / 365.2425;
  double t;
  if (y < 1920.0) {
    t = y - 1900.0;
    return -2.79 + t * (1.494119 + t * (-0.0598939 + t * (0.0061966 - t * 0.000197)));
  }
  if (y < 1941.0) {
    t = y - 1920.0;
    return 21.20 + t * (0.84493 + t * (-0.076100 + t * 0.0020936));
  }
  if (y < 1961.0) {
    t = y - 1950.0;
    return 29.07 + t * (0.407 + t * (-1.0 / 233.0 + t / 2547.0));
  }
  if (y < 1986.0) {
    t = y - 1975.0;
    return 45.45 + t * (1.067 + t * (-1.0 / 260.0 - t / 718.0));
  }
  if (y < 2005.0) {
    t = y - 2000.0;
    return 63.86 + t * (0.3345 + t * (-0.060374 + t * (0.0017275 + t * (0.000651814 + t * 0.00002373599))));
  }
  if (y < 2050.0) {
    t = y - 2000.0;
    return 62.92 + t * (0.32217 + t * 0.005589);
  }
  t = (y - 1820.0) / 100.0;
  return -20.0 + 32.0 * t * t - 0.5628 * (2150.0 - y);
}

double toDaysTT(double d) { return d + deltaT(d) / 86400.0; }

double altitude(double H, double phi, double dec) {
  return std::asin(std::sin(phi) * std::sin(dec) + std::cos(phi) * std::cos(dec) * std::cos(H));
}

double siderealTime(double d, double lw) {
  return kRad * (280.46061837 + 360.98564736629 * d) - lw;
}

// The sun's apparent right ascension and declination, Meeus ch. 25.
Coords sunCoords(double d) {
  const double t = d / 36525.0;
  const double L0 = kRad * (280.46646 + t * (36000.76983 + t * 0.0003032));
  const double M = kRad * (357.52911 + t * (35999.05029 - t * 0.0001537));
  const double sinM = std::sin(M);
  const double cosM = std::cos(M);
  const double C = kRad * ((1.914602 - t * (0.004817 + t * 0.000014)) * sinM +
                           (0.019993 - 0.000101 * t) * 2.0 * sinM * cosM +
                           0.000289 * sinM * (3.0 - 4.0 * sinM * sinM));
  const double Om = kRad * (125.04 - 1934.136 * t);
  const double L = L0 + C - kRad * (0.00569 + 0.00478 * std::sin(Om));
  const double e = kRad * (23.439291 - t * (0.0130042 + t * (0.00000016 - t * 0.000000504))) +
                   kRad * 0.00256 * std::cos(Om);
  return {std::atan2(std::cos(e) * std::sin(L), std::cos(L)), std::asin(std::sin(e) * std::sin(L))};
}

double wrapPi(double a) { return a - 2.0 * kPi * jsRound(a / (2.0 * kPi)); }

double solarTransit(double dt, double lw) {
  for (int i = 0; i < 3; i++) {
    const double H = wrapPi(siderealTime(dt, lw) - sunCoords(toDaysTT(dt)).ra);
    dt -= H / (2.0 * kPi);
  }
  return dt;
}

// When the sun reaches altitude `h0` on one side of transit (-1 rise, +1
// set), in days since J2000, or empty where it never does that day.
std::optional<double> getSetJ(double h0, double dt, double sign, double lw, double phi, double decT) {
  const double cosH0 = (std::sin(h0) - std::sin(phi) * std::sin(decT)) / (std::cos(phi) * std::cos(decT));
  if (cosH0 < -1.0 || cosH0 > 1.0) return std::nullopt;

  double d = dt + sign * std::acos(cosH0) / (2.0 * kPi);
  for (int i = 0; i < 2; i++) {
    const Coords c = sunCoords(toDaysTT(d));
    const double H = wrapPi(siderealTime(d, lw) - c.ra);
    const double h = altitude(H, phi, c.dec);
    const double sinH = std::cos(phi) * std::cos(c.dec) * std::sin(H);
    if (std::fabs(sinH) < 0.000001) break;
    d += (h - h0) / (2.0 * kPi * sinH);
  }
  return d;
}

}  // namespace

Crossings crossings(int64_t atMs, double latitude, double longitude) {
  const double lw = kRad * -longitude;
  const double phi = kRad * latitude;
  const double day = jsRound(toDays(atMs) - kJ0 - lw / (2.0 * kPi));
  const double dt = solarTransit(day + kJ0 + lw / (2.0 * kPi), lw);
  const double dec = sunCoords(toDaysTT(dt)).dec;

  const double h0 = SUNRISE_ANGLE * kRad;
  const auto rise = getSetJ(h0, dt, -1.0, lw, phi, dec);
  const auto set = getSetJ(h0, dt, 1.0, lw, phi, dec);
  Crossings result;
  if (rise) result.sunrise = fromJulian(*rise + J2000);
  if (set) result.sunset = fromJulian(*set + J2000);
  return result;
}

}  // namespace suncalc
