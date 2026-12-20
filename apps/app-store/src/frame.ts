/** One image the pipeline renders: drawn at `width` × `height` CSS pixels
    and captured at `scale`, so the file is `width * scale` pixels wide. */
export interface Frame {
  /** The file it's written to, under `out/`, without its extension. */
  file: string;
  width: number;
  height: number;
  scale: number;
  /** Seconds, for a moving frame; a still is drawn at 0. */
  duration?: number;
  html(t: number): string;
}
