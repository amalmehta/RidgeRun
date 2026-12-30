// A race sent as a link: the run's name, the clock at each gate and the line skied, all inside the link itself after
// a "#", which browsers keep to themselves. So there is no server to hold it, and nothing else is in it.
import { EVERY, LONGEST } from './ghost.js';

const KEY = 'race=';
const VERSION = 1;
const ON_A_BOARD = 2; // the version for a run on a snowboard, otherwise the same
const THIN = 3; // of the places kept each fifth of a second, one in this many goes in the link
const LONGEST_LINK = 12000; // characters; anything longer isn't one of these
const MOST_BYTES = 40000; // once unzipped
const FARTHEST = 40; // metres a skier may go between two places in the link, 0.6 s apart

class Writer {
  bytes = [];
  /** A whole number of any size, in as few bytes as it needs. */
  number(v) {
    for (v = Math.round(v); v > 127; v = Math.floor(v / 128)) this.bytes.push((v % 128) + 128);
    this.bytes.push(v);
  }
  /** One that may be below nought. */
  signed(v) {
    this.number(v < 0 ? -2 * Math.round(v) - 1 : 2 * Math.round(v));
  }
  text(s) {
    const bytes = new TextEncoder().encode(s);
    this.number(bytes.length);
    this.bytes.push(...bytes);
  }
}

class Reader {
  constructor(bytes) {
    Object.assign(this, { bytes, at: 0 });
  }
  number() {
    for (let v = 0, scale = 1, k = 0; k < 6; k++, scale *= 128) {
      if (this.at >= this.bytes.length) break;
      const b = this.bytes[this.at++];
      v += (b & 127) * scale;
      if (b < 128) return v;
    }
    throw new Error('cut short');
  }
  signed() {
    const v = this.number();
    return v % 2 ? -(v + 1) / 2 : v / 2;
  }
  text() {
    const long = this.number();
    if (long > 200 || this.at + long > this.bytes.length) throw new Error('cut short');
    this.at += long;
    return new TextDecoder('utf-8', { fatal: true }).decode(this.bytes.subarray(this.at - long, this.at));
  }
}

/** bytes through a zipping or unzipping stream, giving up past `most`. */
async function through(stream, bytes, most = Infinity) {
  const writer = stream.writable.getWriter();
  writer.write(bytes).catch(() => {}); // a fault shows up on the reading side
  writer.close().catch(() => {});
  const reader = stream.readable.getReader();
  const parts = [];
  let long = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    long += value.length;
    if (long > most) {
      reader.cancel().catch(() => {});
      throw new Error('too long');
    }
    parts.push(value);
  }
  const out = new Uint8Array(long);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** What goes after the "#". run: the run's name. ghost: {total, splits, trace} as unpack() gives. board: whether it was on a snowboard. */
export async function toHash(run, { total, splits, trace }, board = false) {
  const w = new Writer();
  w.number(board ? ON_A_BOARD : VERSION);
  w.text(run);
  w.number(splits.length);
  let before = 0;
  for (const s of [...splits.slice(0, -1), total]) {
    const now = Math.round(s * 100);
    w.number(Math.max(0, now - before));
    before = now;
  }
  const last = trace.length - 1;
  w.number(last);
  // Each place as how far the skier strays from going straight on: small numbers, which zip well.
  let [at, going] = [[0, 0], [0, 0]];
  for (let i = 0; ; i = Math.min(last, i + THIN)) {
    const now = trace[i].map((v) => Math.round(v * 10));
    const step = now.map((v, k) => v - at[k]);
    step.forEach((v, k) => w.signed(v - going[k]));
    if (i) going = step;
    at = now;
    if (i === last) break;
  }
  const zipped = await through(new CompressionStream('deflate-raw'), Uint8Array.from(w.bytes));
  return KEY + btoa(String.fromCharCode(...zipped)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

/** Whether an address's hash says it holds a race. */
export const holdsRace = (hash) => hash.replace(/^#/, '').startsWith(KEY);

/** Back from toHash(): {run, total, splits, trace, board}, with a place each fifth of a second. null for anything else. */
export async function fromHash(hash) {
  try {
    const text = hash.replace(/^#/, '').slice(KEY.length);
    if (!holdsRace(hash) || text.length > LONGEST_LINK || !/^[\w-]+$/.test(text)) return null;
    const zipped = Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
    const r = new Reader(await through(new DecompressionStream('deflate-raw'), zipped, MOST_BYTES));
    const version = r.number();
    if (version !== VERSION && version !== ON_A_BOARD) return null;
    const run = r.text();
    const gates = r.number();
    if (gates < 2 || gates > 200) return null;
    const splits = [];
    for (let k = 0, now = 0; k < gates; k++) splits.push((now += r.number()) / 100);
    const last = r.number();
    const total = splits.at(-1);
    if (last < THIN || last * EVERY > LONGEST || !(total > 0) || total > LONGEST * 3) return null;
    const keys = [];
    let [at, going] = [[0, 0], [0, 0]];
    for (let i = 0; ; i = Math.min(last, i + THIN)) {
      const step = going.map((v) => v + r.signed());
      const to = at.map((v, k) => v + step[k]);
      if (i && Math.hypot(...step) > FARTHEST * 10) return null;
      keys.push([i, to]);
      if (i) going = step;
      at = to;
      if (i === last) break;
    }
    if (r.at !== r.bytes.length) return null;
    // A smooth line through the places kept.
    const trace = [keys[0][1].map((v) => v / 10)];
    for (let k = 1; k < keys.length; k++) {
      const [[i, a], [j, b]] = [keys[k - 1], keys[k]];
      // How fast it goes through each end, from the places to either side.
      const [[h, before], [m, after]] = [keys[k - 2] ?? keys[k - 1], keys[k + 1] ?? keys[k]];
      const [out, into] = [a.map((v, c) => ((b[c] - before[c]) / (j - h)) * (j - i)), b.map((_, c) => ((after[c] - a[c]) / (m - i)) * (j - i))];
      for (let n = i + 1; n <= j; n++) {
        const f = (n - i) / (j - i);
        const [f2, f3] = [f * f, f * f * f];
        trace.push(a.map((v, c) => (v * (2 * f3 - 3 * f2 + 1) + b[c] * (3 * f2 - 2 * f3) + out[c] * (f3 - 2 * f2 + f) + into[c] * (f3 - f2)) / 10));
      }
    }
    return trace.flat().every((v) => Math.abs(v) < 1e5) ? { run, total, splits, trace, board: version === ON_A_BOARD } : null;
  } catch {
    return null; // cut short, mistyped or something else entirely
  }
}
