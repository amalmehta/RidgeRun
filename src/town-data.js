// Unpacks the town's buildings and roads (tools/build_town.py).
import { gunzip } from './terrain-data.js';

const STEP = 0.5; // metres; as in tools/build_town.py

export function unpackTown(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const [left, top] = [view.getInt32(0, true), view.getInt32(4, true)];
  const [n, roadCount, points] = [8, 12, 16].map((k) => view.getUint32(k, true));
  if (bytes.length !== 20 + n * 8 + points * 4 + roadCount * 3) throw new Error('Town file is the wrong size');
  let at = 20;
  const wide = (count, start, step) => {
    const out = Float32Array.from({ length: count }, (_, i) => start + view.getUint16(at + i * 2, true) * step);
    at += count * 2;
    return out;
  };
  const small = (count, step) => Float32Array.from(bytes.subarray(at, (at += count)), (v) => v * step);
  const x = wide(n, left, STEP);
  const z = wide(n, top, STEP);
  const px = wide(points, left, STEP);
  const pz = wide(points, top, STEP);
  const lengths = wide(roadCount, 0, 1);
  const buildings = { count: n, x, z, long: small(n, 1), wide: small(n, 1), angle: small(n, Math.PI / 255), tall: small(n, 0.5) };
  const widths = small(roadCount, 1);
  let from = 0;
  const roads = Array.from(lengths, (count, r) => {
    const line = Array.from({ length: count }, (_, i) => [px[from + i], pz[from + i]]);
    from += count;
    return { width: widths[r], line };
  });
  return { left, top, buildings, roads };
}

export async function loadTown(url) {
  return unpackTown(await gunzip(url));
}
