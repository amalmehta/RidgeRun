// Clothes in one piece: round limbs melted together, then wrapped in an even net of triangles.

const clamp = (v) => Math.min(1, Math.max(0, v));

/** How far (x, y, z) is outside a set of limbs, less than 0 inside. limbs: [from, to, radius, radius at the end]. melt: metres over which two blend. */
export function outside(limbs, melt, x, y, z) {
  let out = Infinity;
  for (const limb of limbs) {
    const a = limb[0];
    const b = limb[1];
    const r = limb[2];
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const px = x - a[0];
    const py = y - a[1];
    const pz = z - a[2];
    const t = clamp((px * ux + py * uy + pz * uz) / (ux * ux + uy * uy + uz * uz || 1));
    const dx = px - ux * t;
    const dy = py - uy * t;
    const dz = pz - uz * t;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz) - (r + ((limb[3] ?? r) - r) * t);
    const h = Math.max(melt - Math.abs(out - d), 0) / melt; // a smooth least of the two
    out = Math.min(out, d) - (out === Infinity ? 0 : (h * h * melt) / 4);
  }
  return out;
}

/**
 * The surface round some limbs, as separate triangles: {position, normal}. cell: metres between points. hem: nothing
 * hangs lower than this, and the edge there is level.
 */
export function wrapped(limbs, { cell = 0.034, melt = 0.05, hem = -Infinity } = {}) {
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  for (const [a, b, r, end = r] of limbs)
    for (const p of [a, b]) p.forEach((v, k) => {
      low[k] = Math.min(low[k], v - Math.max(r, end) - melt - cell);
      high[k] = Math.max(high[k], v + Math.max(r, end) + melt + cell);
    });
  low[1] = Math.max(low[1], hem - cell * 3);
  const [nx, ny, nz] = low.map((v, k) => Math.ceil((high[k] - v) / cell) + 1);
  const at = (i, j, k) => i + nx * (j + ny * k);
  const f = new Float32Array(nx * ny * nz);
  f.fill(1); // so it is shut at the bottom
  for (let k = 0; k < nz; k++) for (let j = 1; j < ny; j++) for (let i = 0; i < nx;) {
    const d = outside(limbs, melt, low[0] + i * cell, low[1] + j * cell, low[2] + k * cell);
    // Far from the surface, the next few points along are on the same side of it.
    for (let far = Math.max(1, Math.floor(Math.abs(d) / cell / 1.2)); far && i < nx; far--) f[at(i++, j, k)] = d;
  }

  // One point in each cell the surface passes through, in the middle of where it crosses the cell's edges.
  const points = new Map();
  const v = new Float32Array(8);
  const EDGES = [];
  for (let c = 0; c < 8; c++) for (const bit of [1, 2, 4]) if (!(c & bit)) EDGES.push([c, c | bit]);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let inside = 0;
    for (let c = 0; c < 8; c++) if ((v[c] = f[i + (c & 1) + nx * (j + ((c >> 1) & 1) + ny * (k + (c >> 2)))]) < 0) inside++;
    if (!inside || inside === 8) continue;
    const sum = [0, 0, 0];
    let n = 0;
    for (const [a, b] of EDGES) {
      if (v[a] < 0 === v[b] < 0) continue;
      const t = v[a] / (v[a] - v[b]);
      for (let q = 0; q < 3; q++) sum[q] += ((a >> q) & 1) + (((b >> q) & 1) - ((a >> q) & 1)) * t;
      n++;
    }
    let p = [i, j, k].map((o, q) => low[q] + (o + sum[q] / n) * cell);
    const slope = () => {
      const [e, [x, y, z]] = [0.004, p];
      const here = outside(limbs, melt, x, y, z);
      const g = [outside(limbs, melt, x + e, y, z) - here, outside(limbs, melt, x, y + e, z) - here, outside(limbs, melt, x, y, z + e) - here];
      const long = Math.hypot(...g) || 1;
      return g.map((s) => s / long);
    };
    let normal = slope();
    if (p[1] > hem) {
      const d = outside(limbs, melt, ...p); // onto the surface itself
      p = p.map((s, q) => s - normal[q] * d);
      normal = slope();
    }
    p[1] = Math.max(p[1], hem);
    points.set(at(i, j, k), { p, normal });
  }

  const [position, normal] = [[], []];
  const quad = (cells, flip) => {
    const c = cells.map((n) => points.get(n));
    if (c.some((v) => !v)) return;
    for (const n of flip ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]) {
      position.push(...c[n].p);
      normal.push(...c[n].normal);
    }
  };
  const step = [1, nx, nx * ny];
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const n = at(i, j, k);
    for (let q = 0; q < 3; q++) {
      const [here, there] = [f[n] < 0, f[n + step[q]] < 0];
      if (here === there) continue;
      const [u, v] = [step[(q + 1) % 3], step[(q + 2) % 3]];
      quad([n - u - v, n - v, n, n - u], there);
    }
  }
  return { position, normal };
}
