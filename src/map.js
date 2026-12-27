// The map: shaded relief of the lidar with the real runs and lifts, where a path is clicked out once.

const DIFFICULTY = { novice: 'green', easy: 'green', intermediate: 'blue', advanced: 'black', expert: 'black' };
const EDGE = 60; // keep clicked points this far inside the detailed terrain
const HANDLE = 6;

function relief(tier, dark) {
  const skip = 2;
  const w = Math.floor(tier.width / skip);
  const h = Math.floor(tier.height / skip);
  const canvas = new OffscreenCanvas(w, h);
  const context = canvas.getContext('2d');
  const image = context.createImageData(w, h);
  const { heights, width } = tier;
  const low = dark ? [38, 50, 66] : [142, 160, 184];
  const high = dark ? [150, 164, 180] : [250, 251, 252];
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const x = Math.min(tier.width - 3, Math.max(2, i * skip));
      const z = Math.min(tier.height - 3, Math.max(2, j * skip));
      const k = z * width + x;
      const gx = (heights[k + 2] - heights[k - 2]) / 4;
      const gz = (heights[k + 2 * width] - heights[k - 2 * width]) / 4;
      // Lit from the north-west, as printed maps are, so ridges read as ridges.
      const shade = Math.min(1, Math.max(0, (0.72 + gx * 0.5 + gz * 0.5) / Math.sqrt(1 + gx * gx + gz * gz)));
      const line = Math.floor(heights[k] / 20) !== Math.floor(heights[k + 2] / 20) || Math.floor(heights[k] / 20) !== Math.floor(heights[k + 2 * width] / 20);
      const t = shade * (line ? 0.88 : 1);
      const o = (j * w + i) * 4;
      for (let c = 0; c < 3; c++) image.data[o + c] = low[c] + (high[c] - low[c]) * t;
      image.data[o + 3] = 255;
    }
  context.putImageData(image, 0, 0);
  return canvas;
}

export class TrailMap {
  constructor(canvas, terrain, trails, onChange) {
    this.canvas = canvas;
    this.context = canvas.getContext('2d');
    this.tier = terrain.near;
    this.trails = trails;
    this.onChange = onChange;
    this.points = [];
    this.tracing = false;
    this.hover = null;
    this.rider = null;
    this.images = {};
    this.scheme = matchMedia('(prefers-color-scheme: dark)');
    this.scheme.addEventListener('change', () => this.draw());
    this.listen();
  }

  /** Fit the given points, with room around them, in the canvas. */
  frame(points) {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    const xs = points.map((p) => p[0]);
    const zs = points.map((p) => p[1]);
    const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    this.left = this.top = 0;
    this.scale = Math.min(w / (x1 - x0 + 500), (h - 130) / (z1 - z0 + 260), 3);
    this.settle(); // may change the scale, which the centring below depends on
    this.left = (x0 + x1) / 2 - w / 2 / this.scale;
    this.top = (z0 + z1) / 2 - (h - 90) / 2 / this.scale;
    this.settle();
  }

  settle() {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    const { tier } = this;
    const least = Math.max(w / (tier.maxX - tier.x), h / (tier.maxZ - tier.z));
    this.scale = Math.min(6, Math.max(least, this.scale));
    this.left = Math.min(tier.maxX - w / this.scale, Math.max(tier.x, this.left));
    this.top = Math.min(tier.maxZ - h / this.scale, Math.max(tier.z, this.top));
  }

  toScreen = ([x, z]) => [(x - this.left) * this.scale, (z - this.top) * this.scale];
  toGround = (x, y) => [
    Math.min(this.tier.maxX - EDGE, Math.max(this.tier.x + EDGE, x / this.scale + this.left)),
    Math.min(this.tier.maxZ - EDGE, Math.max(this.tier.z + EDGE, y / this.scale + this.top)),
  ];

  listen() {
    const { canvas } = this;
    let press = null;
    const spot = (e) => [e.offsetX, e.offsetY];
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      canvas.setPointerCapture(e.pointerId);
      const [x, y] = spot(e);
      const grabbed = this.tracing ? this.points.findIndex((p) => {
        const [px, py] = this.toScreen(p);
        return Math.hypot(px - x, py - y) < HANDLE + 5;
      }) : -1;
      press = { x, y, left: this.left, top: this.top, grabbed, moved: false };
    });
    canvas.addEventListener('pointermove', (e) => {
      const [x, y] = spot(e);
      if (!press) {
        this.hover = this.tracing ? this.toGround(x, y) : null;
        this.draw();
        return;
      }
      if (Math.hypot(x - press.x, y - press.y) > 4) press.moved = true;
      if (!press.moved) return;
      this.hover = null;
      if (press.grabbed >= 0) {
        this.points[press.grabbed] = this.toGround(x, y);
        this.changed();
      } else {
        this.left = press.left - (x - press.x) / this.scale;
        this.top = press.top - (y - press.y) / this.scale;
        this.settle();
        this.draw();
      }
    });
    canvas.addEventListener('pointerup', () => {
      if (press && !press.moved && press.grabbed < 0 && this.tracing) {
        this.points.push(this.toGround(press.x, press.y));
        this.changed();
      }
      press = null;
    });
    canvas.addEventListener('pointercancel', () => (press = null));
    canvas.addEventListener('pointerleave', () => {
      this.hover = null;
      this.draw();
    });
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const [x, y] = spot(e);
      const gx = x / this.scale + this.left;
      const gz = y / this.scale + this.top;
      if (e.ctrlKey || Math.abs(e.deltaY) > 40 || e.deltaMode) this.scale *= Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015));
      else {
        this.left += e.deltaX / this.scale;
        this.top += e.deltaY / this.scale;
        this.settle();
        return this.draw();
      }
      this.settle();
      this.left = gx - x / this.scale;
      this.top = gz - y / this.scale;
      this.settle();
      this.draw();
    }, { passive: false });
    new ResizeObserver(() => {
      if (!canvas.clientWidth) return;
      const ratio = Math.min(2, devicePixelRatio);
      canvas.width = canvas.clientWidth * ratio;
      canvas.height = canvas.clientHeight * ratio;
      this.frame(this.points.length > 1 ? this.points : this.trails.ridgeRun);
      this.draw(true);
    }).observe(canvas);
  }

  startTracing() {
    this.tracing = true;
    this.points = [];
    this.changed();
  }

  undo() {
    if (!this.tracing || !this.points.length) return;
    this.points.pop();
    this.changed();
  }

  setPath(points, line) {
    this.tracing = false;
    this.points = points.map((p) => [...p]);
    this.line = line;
    this.draw();
  }

  changed() {
    this.line = this.onChange(this.points);
    this.draw();
  }

  draw(now = false) {
    if (now) return this.paint();
    this.pending ??= requestAnimationFrame(() => {
      this.pending = null;
      if (this.canvas.clientWidth) this.paint();
    });
  }

  paint() {
    const { context: c, canvas, tier, scale } = this;
    if (!scale) return;
    const dark = this.scheme.matches;
    const image = (this.images[dark] ??= relief(tier, dark));
    const ink = dark ? '#eef2f6' : '#1b2733';
    const halo = dark ? 'rgba(24,32,42,.85)' : 'rgba(255,255,255,.9)';
    const colours = dark
      ? { green: '#7cc49a', blue: '#8db8ea', black: '#c9d1d9' }
      : { green: '#2f7d52', blue: '#2b66a8', black: '#39424c' };
    const ratio = canvas.width / canvas.clientWidth;
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    const [ox, oy] = this.toScreen([tier.x, tier.z]);
    c.imageSmoothingQuality = 'high';
    c.drawImage(image, ox, oy, (tier.maxX - tier.x) * scale, (tier.maxZ - tier.z) * scale);
    c.lineJoin = c.lineCap = 'round';

    const stroke = (line, width, colour, dash = []) => {
      c.beginPath();
      line.forEach((p, i) => c[i ? 'lineTo' : 'moveTo'](...this.toScreen(p)));
      c.lineWidth = width;
      c.strokeStyle = colour;
      c.setLineDash(dash);
      c.stroke();
      c.setLineDash([]);
    };
    for (const lift of this.trails.lifts) stroke(lift.line, 1.5, ink, [7, 5]);
    for (const run of this.trails.runs) stroke(run.line, 1.5, colours[DIFFICULTY[run.level] ?? 'black']);

    const taken = [];
    const name = (text, line, colour, weight = 500) => {
      const inView = line.map(this.toScreen).filter(([x, y]) => x > 60 && y > 90 && x < canvas.clientWidth - 60 && y < canvas.clientHeight - 130);
      if (!text || !inView.length) return;
      const [x, y] = inView[inView.length >> 1];
      c.font = `${weight} 13px "Overpass Variable", sans-serif`;
      const w = c.measureText(text).width / 2 + 6;
      if (taken.some((b) => Math.abs(b[0] - x) < b[2] + w && Math.abs(b[1] - y) < 18)) return;
      taken.push([x, y, w]);
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.lineWidth = 4;
      c.strokeStyle = halo;
      c.strokeText(text, x, y);
      c.fillStyle = colour;
      c.fillText(text, x, y);
    };

    const path = this.line ?? [];
    if (path.length > 1) {
      stroke(path, 8, halo);
      stroke(path, 4.5, dark ? '#8db8ea' : '#1f5fae');
    }
    if (!this.tracing) name('Ridge Run', this.trails.ridgeRun, ink, 700);
    const seen = new Set(['Ridge Run']);
    for (const lift of this.trails.lifts) if (!seen.has(lift.name) && seen.add(lift.name)) name(lift.name, lift.line, ink, 650);
    if (scale > 0.45)
      for (const run of this.trails.runs)
        if (!seen.has(run.name) && seen.add(run.name)) name(run.name, run.line, colours[DIFFICULTY[run.level] ?? 'black']);

    if (this.tracing) {
      if (this.hover && this.points.length) stroke([this.points.at(-1), this.hover], 2, ink, [2, 6]);
      this.points.forEach((p) => this.dot(p, HANDLE, dark ? '#18202a' : '#fff', ink));
    } else if (path.length) {
      this.dot(path[0], 6, '#fff', '#1f5fae');
      if (this.rider) this.dot(this.rider, 7, '#c2512f', '#fff');
    }
  }

  dot(p, radius, fill, edge) {
    const { context: c } = this;
    c.beginPath();
    c.arc(...this.toScreen(p), radius, 0, 7);
    c.fillStyle = fill;
    c.fill();
    c.lineWidth = 2.5;
    c.strokeStyle = edge;
    c.stroke();
  }
}
