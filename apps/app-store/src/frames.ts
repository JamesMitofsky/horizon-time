/**
 * Every image the pipeline renders, by the path it's written to under
 * `out/`. Sizes are App Store Connect's (see README.md): a set is drawn in
 * points and captured at the display's scale.
 */
import type { Frame } from "./frame.ts";
import { ipadFrames, sunCycleFrames, watchFrames } from "./sets/sun-cycle.ts";
import { almanacFrames, directionSamples } from "./sets/almanac.ts";
import { previewFrames } from "./sets/preview.ts";
import { bannerFrames } from "./sets/banner.ts";

export const frames: Frame[] = [
  // iPhone, Dynamic Island (large): 1320 × 2868.
  ...sunCycleFrames("sun-cycle/iphone-6.9", 440, 956, 3),
  // iPhone, Dynamic Island (medium), the size App Store Connect requires:
  // 1206 × 2622.
  ...sunCycleFrames("sun-cycle/iphone-6.3", 402, 874, 3),
  // iPad 13": 2064 × 2752, since the app runs on iPad too.
  ...ipadFrames("sun-cycle/ipad-13", 1032, 1376, 2),
  // Apple Watch Ultra 3: 422 × 514, for the watch app's own listing.
  ...watchFrames("sun-cycle/watch-ultra", 211, 257, 2, 50),

  // The alternate set, for a product page optimisation test, at both
  // iPhone sizes.
  ...almanacFrames("almanac/iphone-6.9", 440, 956, 3),
  ...almanacFrames("almanac/iphone-6.3", 402, 874, 3),

  // The App Preview, 886 × 1920, with its poster frame and stills.
  ...previewFrames("sun-cycle/app-preview"),

  // Wide pieces: creative assets, an event card, a banner.
  ...bannerFrames("sun-cycle/wide"),

  // A frame each from the directions not taken, for the record.
  ...directionSamples("directions", 440, 956, 2),
];
