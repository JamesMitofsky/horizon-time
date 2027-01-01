/**
 * The App Preview's soundtrack, synthesised: a slow, quiet chord in A that
 * opens up through the day and closes again at night, following the film's
 * sun, with a soft bell at each crossing. App Store Connect wants a stereo
 * track; this is one worth leaving the sound on for, and it is generated,
 * so there's no licence to clear.
 */
import { writeFile } from "node:fs/promises";

const RATE = 48_000;

export async function writeSoundtrack(file: string, duration: number) {
  const n = Math.round(duration * RATE);
  const left = new Float32Array(n);
  const right = new Float32Array(n);

  // How open the chord is, 0 by night to 1 at midday, over the film.
  const brightness = (t: number) => {
    const keys: [number, number][] = [
      [0, 0.1],
      [4, 0.45],
      [9.5, 1],
      [15, 0.7],
      [20, 0.2],
      [25, 0.05],
      [29, 0.5],
      [30, 0.4],
    ];
    const i = Math.max(0, keys.findIndex(([s]) => s > t) - 1);
    const [a, va] = keys[i];
    const [b, vb] = keys[Math.min(i + 1, keys.length - 1)];
    const f = b === a ? 0 : (t - a) / (b - a);
    return va + (vb - va) * (f * f * (3 - 2 * f));
  };

  // A2, E3, A3, C#4, E4, then the upper voices that come in with the light.
  const voices: [freq: number, gain: number, openAt: number, pan: number][] = [
    [110, 0.22, 0, 0],
    [164.81, 0.16, 0, -0.3],
    [220, 0.13, 0.1, 0.25],
    [277.18, 0.09, 0.3, -0.45],
    [329.63, 0.08, 0.45, 0.5],
    [440, 0.05, 0.65, -0.6],
    [493.88, 0.035, 0.8, 0.6],
    [659.25, 0.025, 0.9, 0],
  ];

  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const light = brightness(t);
    const fade = Math.min(1, t / 1.5) * Math.min(1, (duration - t) / 2);
    let l = 0;
    let r = 0;
    voices.forEach(([f, g, openAt, pan], v) => {
      const open = Math.min(1, Math.max(0, (light - openAt) / 0.25));
      if (open <= 0) return;
      // Each voice breathes at its own slow rate, and is detuned a hair
      // either side so the two channels shimmer against each other.
      const swell =
        0.75 + 0.25 * Math.sin(2 * Math.PI * (0.07 + v * 0.013) * t + v);
      const a = g * open * swell;
      const sl = Math.sin(2 * Math.PI * f * 0.9993 * t + v);
      const sr = Math.sin(2 * Math.PI * f * 1.0007 * t + v * 1.7);
      l += a * sl * (1 - pan) * 0.5;
      r += a * sr * (1 + pan) * 0.5;
    });
    left[i] = l * fade;
    right[i] = r * fade;
  }

  // A bell at sunrise (4 s), midday (about 10 s) and sunset (about 17 s),
  // and the next sunrise (29 s): a high fifth, struck softly, ringing out.
  for (const [at, f] of [
    [4, 880],
    [10.1, 1318.5],
    [17.2, 659.25],
    [28.8, 880],
  ] as [number, number][]) {
    const start = Math.round(at * RATE);
    for (let i = 0; i < 4 * RATE && start + i < n; i++) {
      const t = i / RATE;
      const env = Math.exp(-t * 1.6) * Math.min(1, t * 400) * 0.06;
      const s =
        env *
        (Math.sin(2 * Math.PI * f * t) +
          0.35 * Math.sin(2 * Math.PI * f * 2.76 * t) * Math.exp(-t * 3));
      left[start + i] += s * 0.8;
      right[start + i] += s;
    }
  }

  // Normalise to −16 dBFS at the loudest, and write 16-bit PCM.
  let peak = 0;
  for (let i = 0; i < n; i++)
    peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
  const gain = peak > 0 ? 10 ** (-16 / 20) / peak : 0;
  const data = Buffer.alloc(44 + n * 4);
  data.write("RIFF", 0);
  data.writeUInt32LE(36 + n * 4, 4);
  data.write("WAVEfmt ", 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(2, 22);
  data.writeUInt32LE(RATE, 24);
  data.writeUInt32LE(RATE * 4, 28);
  data.writeUInt16LE(4, 32);
  data.writeUInt16LE(16, 34);
  data.write("data", 36);
  data.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) {
    data.writeInt16LE(
      Math.round(Math.max(-1, Math.min(1, left[i] * gain)) * 32767),
      44 + i * 4,
    );
    data.writeInt16LE(
      Math.round(Math.max(-1, Math.min(1, right[i] * gain)) * 32767),
      46 + i * 4,
    );
  }
  await writeFile(file, data);
}
