# Still unfinished: do not use

**Nothing in this folder is ready to be made public.** Don't upload it to
App Store Connect, post it, send it to press or put it on the site.

It holds the App Preview film (`app-preview/app-preview.mp4`) with its
poster frame and stills. They're committed so the work isn't lost, but
this version is a draft:

- Its sky is the site's own, frame by frame. The screenshots in
  `../assets/sun-cycle/` have moved on to one sky lit by its suns
  (`fieldAt` in `../src/sky.ts`), and the film doesn't match them yet.
- It still carries captions over the sky, which the screenshots dropped.
- Its soundtrack (`../scripts/soundtrack.ts`) is a placeholder.

To finish it, bring `../src/sets/preview.ts` in line with the screenshots
and render it again with `pnpm app-store app-preview --video`, which writes
here. Then move it to `../assets/` and point `../src/frames.ts` there, and
only then use it.
