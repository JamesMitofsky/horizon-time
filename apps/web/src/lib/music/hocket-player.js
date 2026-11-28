// hocket-player.js
// Plays a Hocket Walk piece (an "HW2." share code) with the Web Audio API.
// No dependencies. Every sound is synthesised at runtime: no samples, no assets.

/** Share code for "Kelp Procession". Any other HW2 code from the tool works too. */
export const KELP_PROCESSION =
  'HW2.eyJ2IjoyLCJiIjoxNiwibiI6IktlbHAgUHJvY2Vzc2lvbiIsInNkIjoxNjc4ODY4MDY3LCJwIjoxODYsInIiOjksInMiOiJvcGVuIiwiaCI6MS4zNSwieCI6MSwiZXQiOjEuNSwiZWYiOjAuNTcsImVtIjowLjU1LCJzcCI6MC45NSwiZHIiOjAuNSwibHgiOjAsImx5IjowLCJ3IjpbWyJvaCIsLTEsNSwwLjM5LC0wLjAyLDE2LDAsMCwwLjM2LCIwMDEwMDAwMDAwMDAwMTAwIl0sWyJkb28iLDAsMywwLjA3LC0wLjU0LDE2LDAsMCwwLjMzLCIxMDAwMTAwMTAwMDEwMDAwIl0sWyJoZXkiLDEsMCwtMC40MiwtMC4yNywxNiwwLDAsMC41LCIwMDAwMDAxMDIwMDAwMDAwIl0sWyJwdWxzZSIsMywyLDAuMzEsMC44NywxNiwwLDAsMC4yLCIxMDAwMTAwMDEwMDAxMDAwIl0sWyJnbGFzcyIsOCw0LC0wLjMyLDAuNDMsMTYsMCwwLDAuNTUsIjEwMTAxMDIwMDIwMTAxMDEiXV19';

// ---------------------------------------------------------------- music data

/** Modes as semitone offsets from the key note. */
const SCALES = {
  open: [0, 2, 4, 7, 9],        // major pentatonic
  minp: [0, 3, 5, 7, 10],       // minor pentatonic
  major: [0, 2, 4, 5, 7, 9, 11],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  aeolian: [0, 2, 3, 5, 7, 8, 10],
  whole: [0, 2, 4, 6, 8, 10],
};

/** Each sound: kind, consonant onset (c) and vowel(s) (v). Two vowels = a glide (diphthong). */
const SOUNDS = {
  bah: { kind: 'voice', c: 'b', v: ['a'] },
  doo: { kind: 'voice', c: 'd', v: ['u'] },
  hey: { kind: 'voice', c: 'h', v: ['e', 'i'] },
  oh: { kind: 'voice', c: '', v: ['o', 'u'] },
  la: { kind: 'voice', c: 'l', v: ['a'] },
  nee: { kind: 'voice', c: 'n', v: ['i'] },
  mm: { kind: 'voice', c: 'm', v: ['m'] },
  reed: { kind: 'reed', c: 'r', v: ['r'] },  // vox humana style: formants + tremulant
  glass: { kind: 'glass' },                 // FM bell
  pulse: { kind: 'pulse' },                 // soft pitched thump
};

/** Vowel formants: [centre Hz x3], [level dB x3], [bandwidth Hz x3]. */
const VOWELS = {
  a: [[800, 1150, 2800], [0, -5, -18], [110, 120, 170]],
  e: [[450, 1950, 2650], [0, -9, -14], [90, 130, 170]],
  i: [[330, 2300, 3000], [0, -13, -16], [80, 140, 180]],
  o: [[470, 820, 2800], [0, -8, -20], [90, 110, 170]],
  u: [[330, 720, 2500], [0, -12, -26], [90, 110, 170]],
  m: [[260, 1100, 2300], [-7, -24, -30], [90, 140, 200]],
  r: [[620, 1180, 2600], [0, -6, -13], [170, 210, 280]],
};

/** Metric weight of each step: strong beats get accented. */
const METER = {
  6: [4, 1, 1, 3, 1, 1],
  8: [4, 1, 2, 1, 3, 1, 2, 1],
  10: [4, 1, 2, 1, 1, 3, 1, 2, 1, 1],
  12: [4, 1, 1, 2, 1, 1, 3, 1, 1, 2, 1, 1],
  16: [4, 1, 2, 1, 3, 1, 2, 1, 3.5, 1, 2, 1, 3, 1, 2, 1],
};

const MAX_STEPS = 16;
const MAX_PARTS = 10;
const LOWEST = 45;   // A2
const HIGHEST = 86;  // D6
const LOOKAHEAD = 0.12; // seconds of audio scheduled ahead
const TICK_MS = 25;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const num = (v, a, b, d) => { v = Number(v); return Number.isFinite(v) ? clamp(v, a, b) : d; };
const mod = (a, n) => ((a % n) + n) % n;
const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);
const meterWeight = (i, L) => (METER[L] ? METER[L][i] : i === 0 ? 4 : i % 2 ? 1 : 2);

// ---------------------------------------------------------------- decoding

/**
 * @typedef {Object} Part
 * @property {string} id
 * @property {keyof SOUNDS} snd   sound name
 * @property {number} deg         scale degree (0 = key note, octave = scale length)
 * @property {number} x           position, -1 (left) .. 1 (right)
 * @property {number} y           position, -1 (far front) .. 1 (far behind)
 * @property {number} len         loop length in steps (2..16)
 * @property {number} lag         straggle, as a fraction of a step (0..0.5)
 * @property {boolean} mute
 * @property {number} send        echo send (0..1)
 * @property {number[]} cells     16 steps: 0 rest, 1 note, 2 note an octave up
 *
 * @typedef {Object} Piece
 * @property {string} name
 * @property {number} base        length of the tune's loop, in steps
 * @property {number} pace        steps per minute at speed 1
 * @property {number} root        key, 0 = C .. 11 = B
 * @property {keyof SCALES} scale
 * @property {number} hold        note length as a fraction of a step
 * @property {number} echoT       echo time in steps
 * @property {number} echoFb      echo feedback (0..0.85)
 * @property {number} echoMix     echo level (0..1)
 * @property {number} space       reverb level (0..1)
 * @property {number} drone       drone level (0 = off)
 * @property {number} lx          listener position
 * @property {number} ly
 * @property {Part[]} parts
 */

function midiOf(piece, deg) {
  const sc = SCALES[piece.scale], n = sc.length, o = Math.floor(deg / n);
  return 60 + piece.root - (piece.root >= 7 ? 12 : 0) + sc[deg - o * n] + 12 * o;
}

/** The pitch a part actually sounds; the pulse always sits in the bass. */
function soundingMidi(piece, part) {
  let m = midiOf(piece, part.deg);
  if (part.snd === 'pulse') { while (m > 52) m -= 12; while (m < 36) m += 12; }
  return m;
}

/** Decode an "HW2." share code into a validated Piece. Throws on anything else. */
export function decodeHocketCode(code) {
  const m = String(code).match(/HW2\.([A-Za-z0-9_-]+)/);
  if (!m) throw new Error('Not an HW2 share code');
  let b64 = m[1].replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4) b64 += '=';
  const o = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))));
  if (!o || !Array.isArray(o.w) || !o.w.length) throw new Error('Share code has no parts');

  const piece = {
    name: String(o.n || 'Untitled piece').slice(0, 40),
    base: 0,
    pace: num(o.p, 60, 220, 140),
    root: Math.round(num(o.r, 0, 11, 0)),
    scale: Object.prototype.hasOwnProperty.call(SCALES, o.s) ? o.s : 'open',
    hold: num(o.h, 0.3, 1.6, 0.85),
    echoT: num(o.et, 0.5, 4, 1.5),
    echoFb: num(o.ef, 0, 0.85, 0.45),
    echoMix: num(o.em, 0, 1, 0.5),
    space: num(o.sp, 0, 1, 0.4),
    drone: num(o.dr, 0, 1, 0.4),
    lx: num(o.lx, -1, 1, 0),
    ly: num(o.ly, -1, 1, 0),
    parts: [],
  };
  o.w.slice(0, MAX_PARTS).forEach((a, i) => {
    if (!Array.isArray(a)) return;
    const cells = [...String(a[9] || '')].map(Number);
    const part = {
      id: 'p' + i,
      snd: Object.prototype.hasOwnProperty.call(SOUNDS, a[0]) ? a[0] : 'bah',
      deg: Math.round(num(a[1], -24, 24, 0)),
      x: num(a[3], -1, 1, 0),
      y: num(a[4], -1, 1, 0.5),
      len: Math.round(num(a[5], 2, MAX_STEPS, 8)),
      lag: num(a[6], 0, 0.5, 0),
      mute: a[7] === 1,
      send: num(a[8], 0, 1, 0.35),
      cells: Array.from({ length: MAX_STEPS }, (_, k) => (cells[k] === 1 || cells[k] === 2 ? cells[k] : 0)),
    };
    // keep every part inside a singable range
    let guard = 0;
    while (midiOf(piece, part.deg) > HIGHEST && guard++ < 60) part.deg--;
    while (midiOf(piece, part.deg) < LOWEST && guard++ < 120) part.deg++;
    piece.parts.push(part);
  });
  const b = Math.round(num(o.b, 0, MAX_STEPS, 0));
  piece.base = b >= 2 ? b : Math.max(...piece.parts.map((p) => p.len));
  return piece;
}

// ---------------------------------------------------------------- player

/**
 * @typedef {Object} PlayerOptions
 * @property {AudioContext} [context]       share an existing context (recommended if your app already has one)
 * @property {AudioNode}    [destination]   where to send the output (defaults to context.destination)
 * @property {number}  [speed=1]     0.5..1.25; changes tempo only, never pitch
 * @property {number}  [daylight=1]  0..1; below 1 the farthest parts rest and the mix darkens
 * @property {boolean} [buildUp=true] parts enter one at a time when playback starts
 * @property {boolean} [evolve=true]  every four loops, one note of the tune shifts, joins or drops out
 * @property {(part: Part, step: number, when: number) => void} [onNote]
 *           called when a note is scheduled; `when` is in AudioContext time, slightly in the future
 */

export class HocketPlayer {
  /** @param {string | Piece} piece  share code or decoded piece  @param {PlayerOptions} [opts] */
  constructor(piece, opts = {}) {
    this.piece = structuredClone(typeof piece === 'string' ? decodeHocketCode(piece) : piece);
    this.opts = opts;
    this.speed = clamp(opts.speed ?? 1, 0.5, 1.25);
    this.daylight = clamp(opts.daylight ?? 1, 0, 1);
    this.buildUp = opts.buildUp ?? true;
    this.evolve = opts.evolve ?? true;
    this.playing = false;
    this.ctx = null;
    this.ownsContext = false;
    this.channels = new Map();
    this.active = new Set();
    this.arrivals = new Map();
    this.tick = 0;
    this.phase0 = 0;
    this.next = 0;
    this.timer = null;
    this.droneVoice = null;
  }

  // ---- public API

  /** Start playback. Call from a user gesture (click/tap/key) so the browser allows audio. */
  async start() {
    if (!this.ctx) this._build();
    if (this.ctx.state !== 'running') await this.ctx.resume();
    if (this.playing) return;
    this.playing = true;
    this.tick = 0;
    this.phase0 = 0;
    this._computeActive();
    this._planArrivals(0);
    this.next = this.ctx.currentTime + 0.08;
    this._startDrone();
    this._startTimer();
    this._schedule();
  }

  stop() {
    this.playing = false;
    this._stopTimer();
    this._stopDrone(0.8);
    this.arrivals = new Map();
  }

  /** Tempo multiplier, 0.5..1.25. Pitch never changes. */
  setSpeed(x) {
    this.speed = clamp(Number(x) || 1, 0.5, 1.25);
    this._applyMix(false);
  }

  /** 0..1. Lower values send the farthest parts home and darken the sound. */
  setDaylight(d) {
    this.daylight = clamp(Number(d), 0, 1);
    this._computeActive();
    this._applyMix(false);
  }

  /** Swap to another piece (share code or object) without stopping. */
  setPiece(piece) {
    this.piece = structuredClone(typeof piece === 'string' ? decodeHocketCode(piece) : piece);
    for (const [id, ch] of this.channels) { ch.out.disconnect(); ch.reverbSend.disconnect(); ch.echoSend.disconnect(); this.channels.delete(id); }
    this._computeActive();
    if (this.ctx) this._applyMix(false);
    if (this.playing) {
      this.phase0 = this.tick;
      this._planArrivals(this.tick);
      this._stopDrone(1.5);
      this._startDrone();
    }
  }

  /** Stop and release audio resources (closes the context only if this player created it). */
  async dispose() {
    this.stop();
    if (!this.ctx) return;
    this.master.disconnect();
    if (this.ownsContext) await this.ctx.close();
    this.ctx = null;
  }

  // ---- audio graph

  _build() {
    const ctx = this.opts.context || new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
    this.ownsContext = !this.opts.context;
    this.ctx = ctx;
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) { /* optional API */ }

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 10; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.25;
    this.master = ctx.createGain();
    this.master.gain.value = 0.8;
    this.master.connect(comp);
    comp.connect(this.opts.destination || ctx.destination);
    this.compressor = comp;

    // "daylight" filter over the whole mix
    this.bus = ctx.createBiquadFilter();
    this.bus.type = 'lowpass'; this.bus.Q.value = 0.4; this.bus.frequency.value = this._dayCutoff();
    this.bus.connect(this.master);

    // reverb: generated impulse response, no files needed
    this.reverbIn = ctx.createGain();
    const conv = ctx.createConvolver();
    conv.buffer = this._impulse(3.4);
    this.reverbOut = ctx.createGain(); this.reverbOut.gain.value = 0;
    this.reverbIn.connect(conv); conv.connect(this.reverbOut); this.reverbOut.connect(this.bus);

    // ping-pong echo, timed in steps
    this.echoIn = ctx.createGain();
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 220;
    this.echoIn.connect(hp);
    const T = this.piece.echoT * this._stepDur();
    this.delayL = ctx.createDelay(8); this.delayR = ctx.createDelay(8);
    this.delayL.delayTime.value = T; this.delayR.delayTime.value = T; this.echoTime = T;
    hp.connect(this.delayL);
    const lpL = ctx.createBiquadFilter(), lpR = ctx.createBiquadFilter();
    lpL.type = lpR.type = 'lowpass'; lpL.frequency.value = lpR.frequency.value = 2800;
    this.fbL = ctx.createGain(); this.fbR = ctx.createGain();
    this.fbL.gain.value = this.fbR.gain.value = this.piece.echoFb;
    this.delayL.connect(lpL); lpL.connect(this.fbL); this.fbL.connect(this.delayR);
    this.delayR.connect(lpR); lpR.connect(this.fbR); this.fbR.connect(this.delayL);
    const merge = ctx.createChannelMerger(2);
    lpL.connect(merge, 0, 0); lpR.connect(merge, 0, 1);
    this.echoGate = ctx.createGain();
    this.echoOut = ctx.createGain(); this.echoOut.gain.value = 0;
    merge.connect(this.echoGate); this.echoGate.connect(this.echoOut); this.echoOut.connect(this.bus);
    const echoWash = ctx.createGain(); echoWash.gain.value = 0.25;
    this.echoOut.connect(echoWash); echoWash.connect(this.reverbIn);

    // one second of white noise, reused for breath and consonants
    const len = ctx.sampleRate, nb = ctx.createBuffer(1, len, len), d = nb.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noise = nb;

    this._applyMix(true);
  }

  _impulse(seconds) {
    const ctx = this.ctx, rate = ctx.sampleRate, L = Math.floor(rate * seconds), buf = ctx.createBuffer(2, L, rate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < L; i++) {
        const t = i / rate;
        if (t < 0.02) { d[i] = 0; continue; }                  // 20 ms pre-delay
        lp += ((Math.random() * 2 - 1) - lp) * (0.85 - 0.72 * t / seconds); // darker as it decays
        d[i] = lp * Math.exp(-t * 1.8);
      }
    }
    return buf;
  }

  _stepDur() { return 60 / (this.piece.pace * this.speed); }
  _dayCutoff() { return 500 * Math.pow(36, this.daylight); }

  _applyMix(immediate) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, p = this.piece, day = this.daylight;
    this._retimeEcho(immediate);
    this.fbL.gain.setTargetAtTime(p.echoFb, t, 0.05);
    this.fbR.gain.setTargetAtTime(p.echoFb, t, 0.05);
    this.echoOut.gain.setTargetAtTime(p.echoMix * 1.1 * (1 + (1 - day) * 0.3), t, 0.1);
    this.reverbOut.gain.setTargetAtTime(p.space * 1.4 * (1 + (1 - this.speed) * 1.2) * (1 + (1 - day) * 0.4), t, 0.2);
    this.bus.frequency.setTargetAtTime(this._dayCutoff(), t, 0.2);
    if (this.droneVoice) this.droneVoice.gain.gain.setTargetAtTime(p.drone * 0.05 * (1 + (1 - day) * 0.6), t, 0.4);
    for (const part of p.parts) this._place(part);
  }

  /**
   * Jump the echo to its new timing under a 40 ms duck. Sliding a delay line's
   * length would bend the pitch of every repeat already in it.
   */
  _retimeEcho(immediate) {
    const T = this.piece.echoT * this._stepDur();
    if (Math.abs(T - this.echoTime) < 0.0005) return;
    clearTimeout(this.retimeTimer);
    const go = () => {
      const t = this.ctx.currentTime, g = this.echoGate.gain;
      g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(0, t + 0.04);
      this.delayL.delayTime.setValueAtTime(T, t + 0.045); this.delayR.delayTime.setValueAtTime(T, t + 0.045);
      g.setValueAtTime(0, t + 0.05); g.linearRampToValueAtTime(1, t + 0.15);
      this.echoTime = T;
    };
    if (immediate) go(); else this.retimeTimer = setTimeout(go, 120);
  }

  /** Per-part strip: distance sets level, brightness and reverb; side-to-side sets pan. */
  _channel(part) {
    let ch = this.channels.get(part.id);
    if (ch) return ch;
    const ctx = this.ctx;
    ch = { input: ctx.createGain(), lp: ctx.createBiquadFilter(), pan: ctx.createStereoPanner ? ctx.createStereoPanner() : null, out: ctx.createGain(), reverbSend: ctx.createGain(), echoSend: ctx.createGain() };
    ch.lp.type = 'lowpass'; ch.lp.Q.value = 0.5;
    ch.input.connect(ch.lp);
    let node = ch.lp;
    if (ch.pan) { node.connect(ch.pan); node = ch.pan; }
    node.connect(ch.out); ch.out.connect(this.bus);
    ch.lp.connect(ch.reverbSend); ch.reverbSend.connect(this.reverbIn);
    ch.lp.connect(ch.echoSend); ch.echoSend.connect(this.echoIn);
    this.channels.set(part.id, ch);
    this._place(part, true);
    return ch;
  }

  _place(part, now) {
    const ch = this.ctx && this.channels.get(part.id);
    if (!ch) return;
    const dx = part.x - this.piece.lx, dy = part.y - this.piece.ly;
    const d = Math.min(1.4, Math.hypot(dx, dy)), t = this.ctx.currentTime, k = now ? 0.001 : 0.05;
    ch.out.gain.setTargetAtTime(1 / (1 + 2 * d * d), t, k);
    ch.lp.frequency.setTargetAtTime(15000 * Math.pow(0.11, Math.min(d / 1.3, 1)), t, k);
    ch.reverbSend.gain.setTargetAtTime(0.1 + 0.7 * Math.min(d, 1), t, k);
    ch.echoSend.gain.setTargetAtTime(part.send, t, k);
    if (ch.pan) ch.pan.pan.setTargetAtTime(clamp(dx, -1, 1) * 0.85, t, k);
  }

  /** Nearest parts stay active as daylight falls; the farthest rest first. */
  _computeActive() {
    const p = this.piece;
    const order = p.parts.slice().sort((a, b) => Math.hypot(a.x - p.lx, a.y - p.ly) - Math.hypot(b.x - p.lx, b.y - p.ly));
    const n = Math.ceil(this.daylight * order.length - 0.001);
    this.active = new Set(order.slice(0, n).map((q) => q.id));
  }

  // ---- drone: key note, fifth (third in Lydian) and octave on detuned saws

  _startDrone() {
    const p = this.piece;
    if (!this.ctx || this.droneVoice || p.drone <= 0) return;
    const ctx = this.ctx, t = ctx.currentTime, sc = SCALES[p.scale];
    const fifth = p.scale === 'lydian' ? 2 : sc.indexOf(7) >= 0 ? sc.indexOf(7) : 2;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(p.drone * 0.05 * (1 + (1 - this.daylight) * 0.6), t + 3);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 850; lp.Q.value = 0.7;
    const lfo = ctx.createOscillator(), lfoDepth = ctx.createGain();
    lfo.frequency.value = 0.06; lfoDepth.gain.value = 420; lfo.connect(lfoDepth); lfoDepth.connect(lp.frequency); lfo.start(t);
    lp.connect(gain); gain.connect(this.bus);
    const toReverb = ctx.createGain(); toReverb.gain.value = 0.6; gain.connect(toReverb); toReverb.connect(this.reverbIn);
    const base = 48 + p.root - (p.root >= 7 ? 12 : 0), oscs = [];
    for (const dg of [0, fifth, sc.length]) {
      const m = base + sc[dg % sc.length] + 12 * Math.floor(dg / sc.length);
      for (const cents of [-7, 6]) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth'; o.frequency.value = hz(m); o.detune.value = cents;
        o.connect(lp); o.start(t); oscs.push(o);
      }
    }
    this.droneVoice = { gain, oscs, lfo };
  }

  _stopDrone(fade = 1.2) {
    const dv = this.droneVoice;
    if (!dv) return;
    this.droneVoice = null;
    const t = this.ctx.currentTime;
    dv.gain.gain.cancelScheduledValues(t);
    dv.gain.gain.setValueAtTime(dv.gain.gain.value, t);
    dv.gain.gain.linearRampToValueAtTime(0, t + fade);
    for (const o of [...dv.oscs, dv.lfo]) { try { o.stop(t + fade + 0.1); } catch (e) { /* already stopped */ } }
  }

  // ---- note synthesis

  _detune(id) { let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) | 0; return (Math.abs(h) % 9) - 4; }

  _note(part, t, dur, v, accent) {
    let m = soundingMidi(this.piece, part) + (v === 2 ? 12 : 0);
    if (m > 93) m -= 12;
    const acc = (v === 2 ? 1.12 : 1) * accent;
    const kind = SOUNDS[part.snd].kind;
    if (kind === 'glass') this._glass(part, t, dur, m, acc);
    else if (kind === 'pulse') this._pulse(part, t, dur, m, acc);
    else this._sing(part, t, dur, m, acc);
  }

  /** Formant singer: three detuned saws -> tilt -> three vowel band-passes, with breath and consonants. */
  _sing(part, t, dur, midi, acc) {
    const ctx = this.ctx, ch = this._channel(part), snd = SOUNDS[part.snd], C = snd.c, reed = part.snd === 'reed';
    const v1 = VOWELS[snd.v[0]], v2 = VOWELS[snd.v[1] || snd.v[0]], f0 = hz(midi);
    if (reed) dur *= 4;
    const sc = f0 < 170 ? 0.9 : f0 > 420 ? 1.07 : 1;
    const formant = (v, k) => (k === 0 ? Math.max(v[0][0] * sc, f0 * 1.12) : v[0][k] * sc);

    const out = ctx.createGain(), fin = ctx.createGain(), mix = ctx.createGain(), breath = ctx.createGain();
    const tilt = ctx.createBiquadFilter(); tilt.type = 'lowpass'; tilt.frequency.value = reed ? 3400 : 2700; tilt.Q.value = 0.5;
    out.connect(ch.input); mix.connect(tilt); tilt.connect(fin); breath.connect(fin);

    const attack = { b: 0.014, d: 0.016, h: 0.05, l: 0.04, n: 0.03, m: 0.05, '': 0.045, r: 0.06 }[C];
    const voiceStart = t + (C === 'h' ? 0.05 : 0), end = t + dur, stopAt = end + 0.45;
    mix.gain.value = 0;
    mix.gain.setValueAtTime(0, voiceStart);
    mix.gain.linearRampToValueAtTime(0.36, voiceStart + attack);
    mix.gain.setTargetAtTime(0.29, voiceStart + attack, 0.15);
    out.gain.value = 0;
    out.gain.setValueAtTime((reed ? 1.9 : 2.9) * acc, t);
    out.gain.setTargetAtTime(0, end, 0.06);

    // vibrato (and tremulant for the reed)
    const vib = ctx.createOscillator(), vibDepth = ctx.createGain();
    vib.frequency.value = reed ? 6.4 : 4.8 + Math.random() * 1.2;
    vibDepth.gain.value = 0;
    vibDepth.gain.setValueAtTime(reed ? 12 : 0, t);
    if (!reed) vibDepth.gain.linearRampToValueAtTime(16, t + Math.min(0.4, dur + 0.05));
    vib.connect(vibDepth);

    const det = this._detune(part.id);
    const oscs = [-9, 0, 8].map((cents) => {
      const o = ctx.createOscillator();
      o.type = 'sawtooth'; o.frequency.value = f0; o.detune.value = cents + det;
      if (!reed) { o.detune.setValueAtTime(cents + det - 30, t); o.detune.linearRampToValueAtTime(cents + det, t + 0.07); } // singers scoop into the note
      vibDepth.connect(o.detune); o.connect(mix); o.start(t); o.stop(stopAt);
      return o;
    });
    vib.start(t); vib.stop(stopAt);
    if (reed) { const trem = ctx.createGain(); trem.gain.value = 0.3; vib.connect(trem); trem.connect(out.gain); }

    // breath noise through the same vowel filters
    const ns = ctx.createBufferSource(); ns.buffer = this.noise; ns.loop = true; ns.connect(breath);
    ns.start(t, Math.random() * 0.8); ns.stop(stopAt);
    breath.gain.value = 0;
    if (C === 'h') {
      breath.gain.setValueAtTime(0, t); breath.gain.linearRampToValueAtTime(0.2, t + 0.025);
      breath.gain.setValueAtTime(0.2, t + 0.055); breath.gain.linearRampToValueAtTime(0.012, t + 0.12);
    } else breath.gain.setValueAtTime(reed ? 0.004 : 0.012, t);

    // three formants; consonants shape where they start, diphthongs where they end
    const glide = C === 'l' ? 0.09 : C === 'h' ? 0.07 : 0.055, dip = Math.max(t + glide + 0.02, t + dur * 0.35);
    for (let k = 0; k < 3; k++) {
      const bp = ctx.createBiquadFilter(), g = ctx.createGain();
      bp.type = 'bandpass'; fin.connect(bp); bp.connect(g); g.connect(out);
      const a = formant(v1, k), b = formant(v2, k);
      bp.Q.value = a / v1[2][k];
      let s0 = a;
      if (C === 'b') s0 = a * [0.55, 0.75, 0.92][k];
      else if (C === 'd') s0 = [a * 0.7, 1750, a][k];
      else if (C === 'l') s0 = [360, 1050, a][k];
      else if (C === 'n') s0 = [280, a, a][k];
      bp.frequency.setValueAtTime(s0, t);
      bp.frequency.exponentialRampToValueAtTime(a, t + glide);
      if (b !== a) { bp.frequency.setValueAtTime(a, dip); bp.frequency.exponentialRampToValueAtTime(b, Math.max(dip + 0.05, end)); }
      const amp = 10 ** (v1[1][k] / 20);
      g.gain.value = amp;
      if (C === 'n' && k) { g.gain.setValueAtTime(amp * 0.15, t); g.gain.linearRampToValueAtTime(amp, t + 0.07); }
    }
    const body = ctx.createBiquadFilter(), bodyGain = ctx.createGain();
    body.type = 'lowpass'; body.frequency.value = Math.max(320, formant(v1, 0) * 1.1); body.Q.value = 0.7;
    bodyGain.gain.value = C === 'm' ? 0.22 : reed ? 0.2 : 0.1;
    fin.connect(body); body.connect(bodyGain); bodyGain.connect(out);

    // plosive burst for b and d
    if (C === 'b' || C === 'd') {
      const bs = ctx.createBufferSource(), bf = ctx.createBiquadFilter(), bz = ctx.createGain();
      bs.buffer = this.noise;
      bf.type = C === 'b' ? 'lowpass' : 'bandpass'; bf.frequency.value = C === 'b' ? 500 : 3800; bf.Q.value = C === 'b' ? 0.7 : 1.2;
      bz.gain.setValueAtTime(C === 'b' ? 0.06 : 0.04, t); bz.gain.exponentialRampToValueAtTime(0.0005, t + 0.028);
      bs.connect(bf); bf.connect(bz); bz.connect(out); bs.start(t, Math.random() * 0.8); bs.stop(t + 0.05);
    }
    oscs[1].onended = () => { try { out.disconnect(); } catch (e) { /* gone */ } };
  }

  /** FM bell: two sines modulated at 3.5x, index decaying fast. */
  _glass(part, t, dur, midi, acc) {
    const ctx = this.ctx, ch = this._channel(part), f = hz(midi), out = ctx.createGain();
    out.connect(ch.input);
    const car = ctx.createOscillator(), car2 = ctx.createOscillator(), modOsc = ctx.createOscillator(), index = ctx.createGain();
    car.frequency.value = car2.frequency.value = f; car2.detune.value = 7; modOsc.frequency.value = f * 3.5;
    index.gain.setValueAtTime(f * 2.2, t); index.gain.exponentialRampToValueAtTime(f * 0.04, t + 0.5);
    modOsc.connect(index); index.connect(car.frequency); index.connect(car2.frequency);
    const decay = 0.6 + dur * 1.6;
    out.gain.setValueAtTime(0, t); out.gain.linearRampToValueAtTime(0.12 * acc, t + 0.004); out.gain.exponentialRampToValueAtTime(0.0006, t + decay);
    car.connect(out); car2.connect(out);
    for (const o of [car, car2, modOsc]) { o.start(t); o.stop(t + decay + 0.05); }
    car.onended = () => { try { out.disconnect(); } catch (e) { /* gone */ } };
  }

  /** Soft pitched thump with a triangle overtone (audible on phone speakers) and a tiny click. */
  _pulse(part, t, dur, midi, acc) {
    const ctx = this.ctx, ch = this._channel(part), f = hz(midi);
    const g = ctx.createGain(), o = ctx.createOscillator(), o2 = ctx.createOscillator(), g2 = ctx.createGain();
    o.frequency.setValueAtTime(f * 3.2, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.07);
    o2.type = 'triangle'; o2.frequency.value = f * 2; g2.gain.value = 0.35;
    const decay = 0.3 + dur * 0.3;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.75 * acc, t + 0.004); g.gain.exponentialRampToValueAtTime(0.001, t + decay);
    o.connect(g); o2.connect(g2); g2.connect(g); g.connect(ch.input);
    const bs = ctx.createBufferSource(), bf = ctx.createBiquadFilter(), bz = ctx.createGain();
    bs.buffer = this.noise; bf.type = 'highpass'; bf.frequency.value = 2500;
    bz.gain.setValueAtTime(0.06, t); bz.gain.exponentialRampToValueAtTime(0.001, t + 0.012);
    bs.connect(bf); bf.connect(bz); bz.connect(g); bs.start(t, Math.random() * 0.8); bs.stop(t + 0.02);
    for (const x of [o, o2]) { x.start(t); x.stop(t + decay + 0.05); }
    o.onended = () => { try { g.disconnect(); } catch (e) { /* gone */ } };
  }

  // ---- clock: look-ahead scheduling on the audio clock, ticked from a worker so background tabs keep time

  _startTimer() {
    const fallback = () => { const id = setInterval(() => this._schedule(), TICK_MS); this.timer = { stop: () => clearInterval(id) }; };
    try {
      const src = 'let i;onmessage=e=>{clearInterval(i);if(e.data)i=setInterval(()=>postMessage(0),' + TICK_MS + ')}';
      const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
      const w = new Worker(url);
      w.onmessage = () => this._schedule();
      w.onerror = () => { w.terminate(); fallback(); };   // e.g. a CSP that blocks blob: workers
      w.postMessage(1);
      this.timer = { stop: () => { w.postMessage(0); w.terminate(); URL.revokeObjectURL(url); } };
    } catch (e) { fallback(); }
  }

  _stopTimer() { if (this.timer) { this.timer.stop(); this.timer = null; } }

  _schedule() {
    if (!this.playing) return;
    const now = this.ctx.currentTime, sd = this._stepDur();
    if (this.next < now - 0.05) this.next = now + 0.02; // tab was asleep: skip ahead rather than burst
    while (this.next < now + LOOKAHEAD) { this._step(this.tick, this.next, sd); this.next += sd; this.tick++; }
  }

  _step(k, t, sd) {
    const p = this.piece, kk = k - this.phase0, L = p.base;
    const accent = 0.8 + 0.07 * meterWeight(mod(kk, L), L);
    if (this.evolve && kk > 0 && kk % (L * 4) === 0) this._evolveStep();
    for (const part of p.parts) {
      const i = mod(kk, part.len), v = part.cells[i];
      const at = this.arrivals.get(part.id);
      if (at !== undefined && k < at) continue;
      if (!v || part.mute || !this.active.has(part.id)) continue;
      const when = Math.max(t + part.lag * sd + (Math.random() - 0.5) * 0.01, this.ctx.currentTime + 0.005);
      this._note(part, when, sd * p.hold * (v === 2 ? 1.1 : 1), v, accent);
      if (this.opts.onNote) this.opts.onNote(part, i, when);
    }
  }

  /** Parts enter one at a time: pulse, singers low to high, bells, reed. */
  _planArrivals(from) {
    if (!this.buildUp) { this.arrivals = new Map(); return; }
    const p = this.piece, L = p.base, gap = L <= 8 && p.parts.length <= 6 ? L : Math.max(2, Math.round(L / 2));
    const isVoice = (q) => SOUNDS[q.snd].kind === 'voice';
    const order = [
      ...p.parts.filter((q) => q.snd === 'pulse'),
      ...p.parts.filter(isVoice).sort((a, b) => soundingMidi(p, a) - soundingMidi(p, b)),
      ...p.parts.filter((q) => q.snd === 'glass'),
      ...p.parts.filter((q) => q.snd === 'reed'),
    ];
    this.arrivals = new Map(order.map((q, i) => [q.id, from + i * gap]));
  }

  /** One small, singable change to the tune: move a note to a neighbouring singer, add a passing note, or drop a weak one. */
  _evolveStep() {
    const p = this.piece, L = p.base;
    const vs = p.parts.filter((q) => SOUNDS[q.snd].kind === 'voice' && q.len === L && !q.mute).sort((a, b) => soundingMidi(p, a) - soundingMidi(p, b));
    if (vs.length < 2) return;
    const who = (i) => vs.findIndex((q) => q.cells[i] > 0);
    const on = [...Array(L).keys()].filter((i) => who(i) >= 0), density = on.length / L;
    const pick = (a) => a[Math.floor(Math.random() * a.length)];
    const prevOn = (i) => { for (let d = 1; d < L; d++) { const j = mod(i - d, L); if (who(j) >= 0) return j; } return -1; };
    const nextOn = (i) => { for (let d = 1; d < L; d++) { const j = mod(i + d, L); if (who(j) >= 0) return j; } return -1; };
    const r = Math.random();
    if (r < 0.4) {
      const c = on.filter((i) => i > 0); if (!c.length) return;
      const i = pick(c), j = who(i), a = who(prevOn(i)), b = who(nextOn(i));
      const opts = [j - 1, j + 1].filter((x) => x >= 0 && x < vs.length && x !== a && x !== b); if (!opts.length) return;
      const x = pick(opts), v = vs[j].cells[i]; vs[j].cells[i] = 0; vs[x].cells[i] = v;
    } else if (r < 0.7 && density < 0.8) {
      const c = [...Array(L).keys()].filter((i) => who(i) < 0); if (!c.length) return;
      const i = pick(c), a = who(prevOn(i)), b = who(nextOn(i));
      let x;
      if (a >= 0 && b >= 0 && Math.abs(a - b) === 2) x = (a + b) / 2;
      else { const opts = [a - 1, a + 1].filter((y) => y >= 0 && y < vs.length && y !== b); if (!opts.length) return; x = pick(opts); }
      vs[x].cells[i] = 1;
    } else if (density > 0.45) {
      const c = on.filter((i) => i > 0 && meterWeight(i, L) <= 1); if (!c.length) return;
      const i = pick(c); vs[who(i)].cells[i] = 0;
    }
  }
}
