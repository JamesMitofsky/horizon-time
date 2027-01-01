/**
 * The page the render script drives: it lists the frames, and draws one at a
 * moment when asked, resolving once its type and images are ready.
 */
import { frames } from "./frames.ts";

declare global {
  interface Window {
    frames_: {
      file: string;
      width: number;
      height: number;
      scale: number;
      duration?: number;
    }[];
    draw: (file: string, t: number) => Promise<void>;
  }
}

window.frames_ = frames.map(({ file, width, height, scale, duration }) => ({
  file,
  width,
  height,
  scale,
  duration,
}));

window.draw = async (file, t) => {
  const frame = frames.find((f) => f.file === file);
  if (!frame) throw new Error(`No frame ${file}`);
  const root = document.getElementById("root")!;
  root.style.width = `${frame.width}px`;
  root.style.height = `${frame.height}px`;
  root.innerHTML = frame.html(t);
  await document.fonts.ready;
  await Promise.all(
    [...root.querySelectorAll("img")].map((img) =>
      img.decode().catch(() => {}),
    ),
  );
  // Text that shrinks to fit its box, down to half its size, as SwiftUI's
  // minimumScaleFactor(0.5) does.
  for (const el of root.querySelectorAll<HTMLElement>("[data-fit]")) {
    el.style.zoom = "1";
    const widest = Math.max(
      ...[...el.children].map((c) => (c as HTMLElement).scrollWidth),
    );
    if (widest > el.clientWidth)
      el.style.zoom = String(Math.max(0.5, el.clientWidth / widest));
  }
};
