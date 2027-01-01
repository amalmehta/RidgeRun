// The map: shaded relief of the lidar with the real runs and lifts, where a path is clicked out once.

import { DIFFICULTY } from './runs.js';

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

const pairs = (points) => Array.from({ length: points.length / 2 }, (_, i) => [points[i * 2], points[i * 2 + 1]]);

/** One line of a day: solid where skied, dotted on a lift. */
function dayLine({ lift }, stroke, halo, dark) {
  if (!lift) stroke(5, halo);
  stroke(lift ? 3 : 2.5, lift ? (dark ? '#e8b26a' : '#a8601a') : dark ? '#8db8ea' : '#1f5fae', lift ? [1, 6] : []);
}

/** A picture of a day to keep: the map where one went, and words beside it. lines: from log.js. facts: [name, value] pairs. rows: what was skied, as text. names: the runs and lifts to name on the map. */
export function dayPicture(tier, trails, lines, { title, facts, rows, names }) {
  const [W, H, SIDE] = [1600, 1000, 440];
  const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H });
  const c = canvas.getContext('2d');
  const all = lines.flatMap((l) => pairs(l.points));
  const [xs, zs] = [all.map((p) => p[0]), all.map((p) => p[1])];
  const least = (list) => list.reduce((a, b) => Math.min(a, b));
  const most = (list) => list.reduce((a, b) => Math.max(a, b));
  const [x0, x1, z0, z1] = [least(xs), most(xs), least(zs), most(zs)];
  const [across, down] = [tier.maxX - tier.x, tier.maxZ - tier.z];
  const scale = Math.max((W - SIDE) / across, H / down, Math.min((W - SIDE) / (x1 - x0 + 300), H / (z1 - z0 + 300), 2));
  const within = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const left = within((x0 + x1) / 2 - (W - SIDE) / 2 / scale, tier.x, tier.maxX - (W - SIDE) / scale);
  const top = within((z0 + z1) / 2 - H / 2 / scale, tier.z, tier.maxZ - H / scale);
  const at = ([x, z]) => [SIDE + (x - left) * scale, (z - top) * scale];
  c.save();
  c.beginPath();
  c.rect(SIDE, 0, W - SIDE, H);
  c.clip();
  c.imageSmoothingQuality = 'high';
  c.drawImage(relief(tier, false), ...at([tier.x, tier.z]), across * scale, down * scale);
  c.lineJoin = c.lineCap = 'round';
  const stroke = (line, width, colour, dash = []) => {
    c.beginPath();
    line.forEach((p, i) => c[i ? 'lineTo' : 'moveTo'](...at(p)));
    Object.assign(c, { lineWidth: width, strokeStyle: colour });
    c.setLineDash(dash);
    c.stroke();
  };
  const inks = { green: '#2f7d52', blue: '#2b66a8', black: '#39424c' };
  c.globalAlpha = 0.55;
  for (const run of trails.runs) stroke(run.line, 1.5, inks[DIFFICULTY[run.level] ?? 'black']);
  for (const lift of trails.lifts) stroke(lift.line, 1.5, '#1b2733', [7, 5]);
  c.globalAlpha = 1;
  for (const line of lines) dayLine(line, (width, colour, dash) => stroke(pairs(line.points), width * 1.4, colour, dash), 'rgba(255,255,255,.9)', false);
  c.setLineDash([]);
  Object.assign(c, { textAlign: 'center', textBaseline: 'middle', font: '600 19px "Overpass Variable", sans-serif', lineWidth: 5, strokeStyle: 'rgba(255,255,255,.9)', fillStyle: '#1b2733' });
  const taken = [];
  for (const { name, line } of [...trails.runs, ...trails.lifts].filter((o) => names.has(o.name))) {
    const [x, y] = at(line[line.length >> 1]);
    const wide = c.measureText(name).width / 2 + 8;
    if (x < SIDE + wide || x > W - wide || y < 20 || y > H - 20 || taken.some((t) => Math.abs(t[0] - x) < t[2] + wide && Math.abs(t[1] - y) < 26)) continue;
    taken.push([x, y, wide]);
    c.strokeText(name, x, y);
    c.fillText(name, x, y);
  }
  c.restore();
  c.fillStyle = '#fff';
  c.fillRect(0, 0, SIDE, H);
  c.textBaseline = 'alphabetic';
  const say = (words, x, y, size, weight, colour) => {
    c.font = `${weight} ${size}px "Overpass Variable", sans-serif`;
    c.fillStyle = colour;
    c.fillText(words, x, y, SIDE - x - 30);
  };
  title.forEach((words, i) => say(words, 44, 84 + i * 36, i ? 22 : 34, i ? 400 : 700, i ? '#5a6775' : '#1b2733'));
  facts.forEach(([name, value], i) => {
    const [x, y] = [44 + (i % 2) * 190, 210 + Math.floor(i / 2) * 92];
    say(name, x, y, 18, 400, '#5a6775');
    say(value, x, y + 34, 30, 650, '#1b2733');
  });
  const from = 210 + Math.ceil(facts.length / 2) * 92 + 24;
  const fit = Math.floor((H - 90 - from) / 32);
  const shown = rows.length > fit ? [...rows.slice(0, fit - 1), `and ${rows.length - fit + 1} more`] : rows;
  shown.forEach((words, i) => say(words, 44, from + i * 32, 19, 400, '#1b2733'));
  say('Map: USGS lidar, © OpenStreetMap contributors', 44, H - 36, 15, 400, '#5a6775');
  return canvas;
}

export class TrailMap {
  /** runs: from listRuns(); onRun(name) is called when one is clicked. */
  constructor(canvas, terrain, trails, onChange, runs = [], onRun = () => {}) {
    Object.assign(this, { runs, onRun, pointed: null });
    this.canvas = canvas;
    this.context = canvas.getContext('2d');
    this.tier = terrain.near;
    this.trails = trails;
    this.onChange = onChange;
    this.points = [];
    this.ends = []; // where on the runs a trip's two points really are
    this.tracing = this.planning = false;
    this.trip = null; // from planTrip(), when one is being planned or ridden
    this.hover = null;
    this.rider = null;
    this.before = null; // the view to go back to after it
    this.day = null; // lines from log.js, shown in place of the path
    this.images = {};
    this.scheme = matchMedia('(prefers-color-scheme: dark)');
    this.scheme.addEventListener('change', () => this.draw());
    this.listen();
  }

  /** Fit the given points, with room around them, in the canvas. */
  frame(points) {
    const { clientHeight: h } = this.canvas;
    const { room } = this;
    const w = this.canvas.clientWidth - (room?.beside ?? 0);
    const xs = points.map((p) => p[0]);
    const zs = points.map((p) => p[1]);
    const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    this.left = this.top = 0;
    this.scale = Math.min(w / (x1 - x0 + (w < h || room ? 160 : 500)), (room ? h - room.above - room.below : h - 130) / (z1 - z0 + (room ? 80 : 260)), 3);
    this.settle(); // may change the scale, which the centring below depends on
    this.left = (x0 + x1) / 2 - w / 2 / this.scale;
    // Beside a panel, no more bare paper than it takes to keep the points clear of it.
    if (room?.beside) this.left = Math.min(this.left, Math.max(x1 - (w - 60) / this.scale, this.tier.maxX - (w + room.beside) / this.scale));
    this.top = (z0 + z1) / 2 - (room ? h + room.above - room.below : h - 90) / 2 / this.scale;
    this.settle();
  }

  /** A trip may end at the map's very edge, so with one the map can slide clear of the buttons above and the bar below. */
  get room() {
    const { canvas } = this;
    return this.day || this.planning || this.trip ? { above: canvas.clientWidth < 640 ? 170 : 80, below: canvas.parentElement.querySelector(this.day && canvas.clientWidth <= 640 ? '#log' : '#map-bar').offsetHeight + 40, beside: this.day && canvas.clientWidth > 900 ? 430 : 0 } : null; // beside: for the day's panel
  }

  /** Show the lines of a day in place of the path, all in view, or with null what was there before. */
  showDay(lines) {
    if (lines) this.before ??= { scale: this.scale, left: this.left, top: this.top };
    this.day = lines;
    if (lines) this.frame(lines.flatMap((l) => pairs(l.points)));
    else if (this.before) {
      Object.assign(this, this.before, { before: null });
      this.settle();
    }
    this.draw();
  }

  settle() {
    const { clientHeight: h } = this.canvas;
    const { tier, room } = this;
    const { above, below, beside: taken } = room ?? { above: 0, below: 0, beside: 0 };
    const w = this.canvas.clientWidth - taken;
    const [across, down] = [tier.maxX - tier.x, tier.maxZ - tier.z];
    // The map fills the screen, except on one held upright, where it may shrink until its full width shows, and with a trip, until all of it does.
    const least = room ? Math.min(w / across, (h - above - below) / down) : w < h ? w / across : Math.max(w / across, h / down);
    this.scale = Math.min(6, Math.max(least, this.scale));
    const beside = w / this.scale - across;
    this.left = beside > 0 ? tier.x - beside / 2 : Math.min(tier.maxX - w / this.scale, Math.max(tier.x, this.left));
    const spare = (h - above - below) / this.scale - down;
    const highest = tier.z - above / this.scale;
    this.top = spare > 0 ? highest - spare * 0.4 : Math.min(tier.maxZ - (h - below) / this.scale, Math.max(highest, this.top));
  }

  toScreen = ([x, z]) => [(x - this.left) * this.scale, (z - this.top) * this.scale];
  toGround = (x, y) => [
    Math.min(this.tier.maxX - EDGE, Math.max(this.tier.x + EDGE, x / this.scale + this.left)),
    Math.min(this.tier.maxZ - EDGE, Math.max(this.tier.z + EDGE, y / this.scale + this.top)),
  ];

  /** Whether a click puts down a point. */
  get placing() {
    return this.tracing || this.planning;
  }

  /** The run that can be ridden nearest a spot on the screen, if one is within `reach` pixels. */
  runAt(x, y, reach) {
    let [found, closest] = [null, reach];
    for (const run of this.runs)
      for (let i = 1; i < run.line.length; i++) {
        const [a, b] = [this.toScreen(run.line[i - 1]), this.toScreen(run.line[i])];
        const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
        const t = Math.min(1, Math.max(0, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
        const off = Math.hypot(a[0] + dx * t - x, a[1] + dy * t - y);
        if (off < closest) [found, closest] = [run, off];
      }
    return found;
  }

  listen() {
    const { canvas } = this;
    let press = null;
    const fingers = new Map();
    let pinch = null; // two fingers: how far apart they were, and the ground between them
    const between = () => {
      const [a, b] = [...fingers.values()];
      return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, apart: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1 };
    };
    /** Start a pinch afresh from the two fingers now down. */
    const hold = () => {
      press = null;
      const now = between();
      pinch = { apart: now.apart, scale: this.scale, ground: [now.x / this.scale + this.left, now.y / this.scale + this.top] };
    };
    this.letGo = () => {
      fingers.clear();
      pinch = press = null;
    };
    const spot = (e) => [e.offsetX, e.offsetY];
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      canvas.setPointerCapture(e.pointerId);
      const [x, y] = spot(e);
      fingers.set(e.pointerId, [x, y]);
      if (fingers.size === 2) hold();
      if (fingers.size > 1) return;
      const near = e.pointerType === 'touch' ? 22 : HANDLE + 5; // a fingertip covers more than a pointer
      let [grabbed, closest] = [-1, near];
      if (this.placing) (this.planning ? this.ends : this.points).forEach((p, i) => {
        const [px, py] = this.toScreen(p);
        const off = Math.hypot(px - x, py - y);
        if (off < closest) [grabbed, closest] = [i, off];
      });
      press = { x, y, left: this.left, top: this.top, grabbed, moved: false, slack: e.pointerType === 'touch' ? 10 : 4 };
    });
    canvas.addEventListener('pointermove', (e) => {
      const [x, y] = spot(e);
      if (fingers.has(e.pointerId)) fingers.set(e.pointerId, [x, y]);
      if (pinch) {
        if (fingers.size !== 2) return;
        const now = between();
        this.scale = (pinch.scale * now.apart) / pinch.apart;
        this.settle();
        this.left = pinch.ground[0] - now.x / this.scale;
        this.top = pinch.ground[1] - now.y / this.scale;
        this.settle();
        this.draw();
        return;
      }
      if (!press) {
        const mouse = e.pointerType !== 'touch';
        this.hover = this.tracing && mouse ? this.toGround(x, y) : null;
        this.pointed = !this.placing && mouse ? this.runAt(x, y, 10) : null;
        canvas.style.cursor = this.pointed ? 'pointer' : '';
        this.draw();
        return;
      }
      if (Math.hypot(x - press.x, y - press.y) > press.slack) press.moved = true;
      if (!press.moved) return;
      this.hover = null;
      if (press.grabbed >= 0) {
        this.points[press.grabbed] = this.toGround(x, y);
        // Finding a trip takes a moment, so once a picture is often enough.
        if (!this.planning) this.changed();
        else this.due ??= requestAnimationFrame(() => {
          this.due = null;
          if (this.planning) this.changed();
        });
      } else {
        this.left = press.left - (x - press.x) / this.scale;
        this.top = press.top - (y - press.y) / this.scale;
        this.settle();
        this.draw();
      }
    });
    /** One finger lifted. A pinch ends only when both are, so the last one doesn't drag or place a point. */
    const lift = (e) => {
      if (!fingers.delete(e.pointerId)) return;
      if (!fingers.size) pinch = null;
      else if (fingers.size === 2) hold();
    };
    canvas.addEventListener('pointerup', (e) => {
      lift(e);
      if (press && !press.moved && press.grabbed < 0 && this.placing) {
        const spot = this.toGround(press.x, press.y);
        if (this.planning && this.points.length > 1) this.points[1] = spot; // a trip has only a start and a finish
        else this.points.push(spot);
        this.changed();
      } else if (press && !press.moved && !this.placing) {
        const run = this.runAt(press.x, press.y, e.pointerType === 'touch' ? 22 : 10);
        if (run) this.onRun(run.name);
      }
      press = null;
    });
    for (const end of ['pointercancel', 'lostpointercapture'])
      canvas.addEventListener(end, (e) => {
        if (!fingers.has(e.pointerId)) return; // already lifted
        lift(e);
        press = null;
      });
    canvas.addEventListener('pointerleave', () => {
      this.hover = this.pointed = null;
      this.draw();
    });
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const [x, y] = spot(e);
      const gx = x / this.scale + this.left;
      const gz = y / this.scale + this.top;
      const strength = e.ctrlKey ? 0.01 : e.deltaMode ? 0.05 : 0.002; // pinch, line-stepped wheel, trackpad or wheel
      this.scale *= Math.exp(-e.deltaY * strength);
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
      this.fit();
      this.draw(true);
    }).observe(canvas);
  }

  startTracing() {
    this.place('tracing');
  }

  /** Click a start and a finish. */
  /** Moves the map so all of the trip or path shows. */
  fit() {
    if (this.day) return this.frame(this.day.flatMap((l) => pairs(l.points)));
    const { trip, points, trails } = this;
    this.frame(trip ? trip.parts.flatMap((p) => p.points ?? []).concat([[trip.from.x, trip.from.z], [trip.to.x, trip.to.z]]) : points.length > 1 ? points : trails.ridgeRun);
  }

  startPlanning() {
    this.place('planning');
  }

  place(what) {
    this.tracing = this.planning = false;
    this[what] = true;
    this.trip = null;
    this.ends = [];
    this.pointed = null;
    this.canvas.style.cursor = '';
    this.points = [];
    this.changed();
  }

  undo() {
    if (!this.placing || !this.points.length) return;
    this.points.pop();
    this.changed();
  }

  /** trip, optional: the one the path is part of. */
  setPath(points, line, trip = null) {
    this.letGo();
    this.tracing = this.planning = false;
    this.trip = trip;
    this.points = points.map((p) => [...p]);
    this.line = line;
    this.settle();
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
    c.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);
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

    if (this.pointed) stroke(this.pointed.line, 5, colours[this.pointed.colour]);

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

    const path = this.day || this.trip || this.planning ? [] : this.line ?? [];
    for (const line of this.day ?? []) dayLine(line, (width, colour, dash) => stroke(pairs(line.points), width, colour, dash), halo, dark);
    for (const [width, colour] of this.trip && !this.day ? [[8, halo], [4.5, dark ? '#8db8ea' : '#1f5fae']] : [])
      for (const part of this.trip.parts) {
        const lift = part.lift && this.trails.lifts.find((l) => l.name === part.lift);
        stroke(lift ? lift.line : part.points, width, colour, lift && width < 8 ? [2, 8] : []);
      }
    if (path.length > 1) {
      stroke(path, 8, halo);
      stroke(path, 4.5, dark ? '#8db8ea' : '#1f5fae');
    }
    if (this.pointed) name(this.pointed.name, this.pointed.line, ink, 700);
    if (!this.placing) name('Ridge Run', this.trails.ridgeRun, ink, 700);
    const seen = new Set(['Ridge Run', this.pointed?.name]);
    for (const lift of this.trails.lifts) if (!seen.has(lift.name) && seen.add(lift.name)) name(lift.name, lift.line, ink, 650);
    if (scale > 0.45)
      for (const run of this.trails.runs)
        if (!seen.has(run.name) && seen.add(run.name)) name(run.name, run.line, colours[DIFFICULTY[run.level] ?? 'black']);

    if (this.tracing) {
      if (this.hover && this.points.length) stroke([this.points.at(-1), this.hover], 2, ink, [2, 6]);
      this.points.forEach((p) => this.dot(p, HANDLE, dark ? '#18202a' : '#fff', ink));
    } else if (this.day) {
      if (this.rider) this.dot(this.rider, 7, '#c2512f', '#fff');
    } else if (this.trip || this.planning) {
      const [from, to] = this.planning ? this.ends : [this.trip.from, this.trip.to].map(({ x, z }) => [x, z]);
      if (from) this.dot(from, HANDLE + 1, '#fff', '#1f5fae');
      if (to) this.dot(to, HANDLE + 1, '#1f5fae', '#fff');
      if (this.rider && !this.planning) this.dot(this.rider, 7, '#c2512f', '#fff');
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
