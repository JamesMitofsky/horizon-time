/**
 * The watches the face is made for, and each one's screen: every Garmin
 * watch with a round AMOLED screen and Connect IQ 5 or later, by its
 * Connect IQ product id, the one manifest.xml lists it by.
 *
 * Each screen is the device's own `resolution` and `displayType` from the
 * SDK's device files (ConnectIQ/Devices/<id>/compiler.json, downloaded by
 * the SDK Manager). All of them give a watch face the 965's 128 KB, draw in
 * 16-bit colour with alpha, and have the calls the face makes
 * (drawBitmap2, AffineTransform, setFill and setStroke, from API 4.2.1).
 *
 * Left out, and why:
 * - MIP screens (the fēnix 7, the Forerunner 255 and 955, the Enduro 3, the
 *   fēnix 8 and 9 Solar): 64 colours, which band the sky's glow, and no
 *   burn-in to guard against, so their asleep view would be a face of its
 *   own.
 * - Rectangular and semi-octagonal screens (the Venu X1, the Venu Sq, the
 *   Instinct E and 3 Solar): the ring, the clouds' passes and the
 *   reading's fit are all laid out for a circle.
 * - The Instinct Crossover AMOLED: its hands are real, and sweep over the
 *   reading.
 *
 * The face is laid out from its screen's width alone: the ring, the stars'
 * places, the clouds' rows and sizes and the gap under the reading in
 * proportion to it, its fonts each at the 965's size scaled by it
 * (scripts/fonts.mjs, into resources-round-<width>x<width>/, which the
 * compiler picks for a watch by its screen). So a watch with a round AMOLED
 * screen of a size listed here needs only its line below and its id in
 * manifest.xml; a new size needs `pnpm garmin-fonts` too, and
 * `pnpm garmin-check` holds the clouds to their promise on it.
 */

/** The screen the face was first laid out for, the Forerunner 965's, which
    every other is scaled from. */
export const REFERENCE_WIDTH = 454;

/** Each watch: its product id, its name, and its screen's width in pixels,
    which is its height. */
export const DEVICES = [
  { id: "fr265s", name: "Forerunner 265S", width: 360 },
  { id: "venu2s", name: "Venu 2S", width: 360 },

  { id: "epix2pro42mm", name: "epix Pro (Gen 2) 42mm", width: 390 },
  { id: "fr165", name: "Forerunner 165", width: 390 },
  { id: "fr165m", name: "Forerunner 165 Music", width: 390 },
  { id: "fr170", name: "Forerunner 170", width: 390 },
  { id: "fr170m", name: "Forerunner 170 Music", width: 390 },
  { id: "fr57042mm", name: "Forerunner 570 42mm", width: 390 },
  { id: "fr70", name: "Forerunner 70", width: 390 },
  { id: "instinct3amoled45mm", name: "Instinct 3 AMOLED 45mm", width: 390 },
  { id: "marq2", name: "MARQ (Gen 2)", width: 390 },
  { id: "marq2aviator", name: "MARQ (Gen 2) Aviator", width: 390 },
  { id: "venu3s", name: "Venu 3S", width: 390 },
  { id: "venu441mm", name: "Venu 4 41mm", width: 390 },
  { id: "vivoactive5", name: "vívoactive 5", width: 390 },
  { id: "vivoactive6", name: "vívoactive 6", width: 390 },

  { id: "epix2", name: "epix (Gen 2) / quatix 7 Sapphire", width: 416 },
  {
    id: "epix2pro47mm",
    name: "epix Pro (Gen 2) 47mm / quatix 7 Pro",
    width: 416,
  },
  { id: "fenix843mm", name: "fēnix 8 43mm", width: 416 },
  { id: "fenix943mm", name: "fēnix 9 43mm", width: 416 },
  { id: "fenix9pro43mm", name: "fēnix 9 Pro 43mm", width: 416 },
  { id: "fenixe", name: "fēnix E", width: 416 },
  { id: "fr265", name: "Forerunner 265", width: 416 },
  { id: "instinct3amoled50mm", name: "Instinct 3 AMOLED 50mm", width: 416 },
  { id: "venu2", name: "Venu 2", width: 416 },
  { id: "venu2plus", name: "Venu 2 Plus", width: 416 },

  { id: "d2mach2pro", name: "D2 Mach 2 Pro", width: 454 },
  {
    id: "epix2pro51mm",
    name: "epix Pro (Gen 2) 51mm / D2 Mach 1 Pro / tactix 7 AMOLED",
    width: 454,
  },
  { id: "fenix847mm", name: "fēnix 8 47mm / 51mm", width: 454 },
  {
    id: "fenix8pro47mm",
    name: "fēnix 8 Pro 47mm / 51mm / MicroLED",
    width: 454,
  },
  { id: "fenix947mm", name: "fēnix 9 47mm / 51mm", width: 454 },
  { id: "fenix9pro47mm", name: "fēnix 9 Pro 47mm", width: 454 },
  { id: "fr57047mm", name: "Forerunner 570 47mm", width: 454 },
  { id: "fr965", name: "Forerunner 965", width: 454 },
  { id: "fr970", name: "Forerunner 970", width: 454 },
  { id: "venu3", name: "Venu 3", width: 454 },
  { id: "venu445mm", name: "Venu 4 45mm / D2 Air X15", width: 454 },

  { id: "fenix9pro51mm", name: "fēnix 9 Pro 51mm", width: 466 },
];

/** Each screen width the face is laid out for, smallest first. */
export const WIDTHS = [...new Set(DEVICES.map((d) => d.width))].sort(
  (a, b) => a - b,
);

/** The resources folder the compiler picks for a round screen `width`
    across, after resources/ (its default.jungle's family qualifier). */
export const resourcesFor = (width) => `resources-round-${width}x${width}`;
