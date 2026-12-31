// The guide: names what is in view, once someone asks. Peaks, towns and lifts carry the names mapped for them; what is
// in view is worked out from the measured ground and trees, so nothing hidden is named.
import { wrap } from './path.js';

const EARTH = 2 * 6371000 * 1.15; // twice the radius, allowing for air bending light downward
const TREES = 2500; // metres within which trees can hide something
const LIFTS = 3000; // metres within which lifts are named
const MOST = 7; // names at once
const FEW = 4; // on a phone
const ROW = 21; // pixels between rows of names
const ROWS = 4; // rows a name may be raised by, to keep clear of others
const EVERY = 0.3; // seconds between choices of names
const AT_ONCE = 4; // places looked for in each frame, of those in the picture
const JUMP = 60; // metres moved between two frames that mean one is somewhere else now
const LINGERS = 2; // seconds a name stays after a tree passes in front
const FAR_IN_SNOW = 500; // metres one can make things out at in falling snow, or from within fog
const ASTRAY = 60; // metres between a peak's mapped height and the ground there; more, and its place on the map is doubtful
const LAKE_STEP = 2500; // metres between the spots on the lake that are looked for

/** Whether a spot at a height can be seen from an eye {x, y, z}: whether no ground or tree on the way stands above the line to it. */
export function inView(eye, x, y, z, heightAt, topAt = () => 0) {
  const [dx, dz] = [x - eye.x, z - eye.z];
  const away = Math.hypot(dx, dz);
  const slope = (y - (away * away) / EARTH - eye.y) / away;
  // The last stretch is the place's own slope, which the coarse far ground can put a little above it.
  for (let d = 4; d < away * 0.97 - 5; d += Math.max(4, d * 0.02)) {
    const [px, pz] = [eye.x + (dx / away) * d, eye.z + (dz / away) * d];
    const top = heightAt(px, pz) + (d < TREES && away - d > 40 ? topAt(px, pz) : 0);
    if ((top - (d * d) / EARTH - eye.y) / d > slope) return false;
  }
  return true;
}

/** Everything that can be named: {name, kind, x, y, z, tall}. listed: places.json. lifts: lifts.json. */
export function gather(listed, lifts, lake, heightAt) {
  const places = [];
  for (const [name, kind, x, z, tall] of listed) {
    // A summit falls between the points of the far ground, so the highest of those round it is taken.
    let y = -Infinity;
    for (const i of [-40, 0, 40]) for (const j of [-40, 0, 40]) y = Math.max(y, heightAt(x + i, z + j));
    if (tall && Math.abs(y - tall) > ASTRAY) continue;
    places.push({ name, kind, x, z, y: y + (kind === 'town' ? 12 : 4), tall });
  }
  for (const { name, ends } of lifts) for (const [x, z] of ends) places.push({ name, kind: 'lift', x, z, y: heightAt(x, z) + 9 });
  for (let x = lake.minX + LAKE_STEP / 2; x < lake.maxX; x += LAKE_STEP)
    for (let z = lake.minZ + LAKE_STEP / 2; z < lake.maxZ; z += LAKE_STEP)
      if (heightAt(x, z) < lake.level - 5) places.push({ name: 'Lake Tahoe', kind: 'lake', x, z, y: lake.level, tall: Math.round(lake.level) });
  return places;
}

/** How much a place is worth naming from `away` metres. */
export function worth(place, away) {
  if (place.kind === 'lake') return 100;
  if (place.kind === 'town') return 20 - away / 2000;
  if (place.kind === 'lift') return away < LIFTS ? 45 - (away / LIFTS) * 30 : 0;
  return Math.max(0, (place.tall - 2000) / 40 + 12 - away / 1500); // high ones, and near ones
}

/**
 * Finds room for names, the most worthwhile first. wanted: [{x, y, wide, worth}] in pixels, x the middle. Those that fit
 * get a `row`, and are returned.
 */
export function arrange(wanted, { width, most, top = 60 }) {
  const placed = [];
  for (const w of [...wanted].sort((a, b) => b.worth - a.worth)) {
    if (placed.length === most) break;
    if (w.x - w.wide / 2 < 8 || w.x + w.wide / 2 > width - 8) continue;
    for (let row = 0; row < ROWS; row++) {
      const y = w.y - row * ROW;
      if (y - 60 < top) break;
      // Each takes two lines of words above the end of its stem.
      const clash = placed.some((p) => Math.abs(p.x - w.x) < (p.wide + w.wide) / 2 + 10 && Math.abs(p.y - p.row * ROW - y) < 40);
      const crossed = placed.some((p) => (Math.abs(p.x - w.x) < p.wide / 2 + 3 && w.y > p.y - p.row * ROW - 56 && y < p.y - p.row * ROW) || (Math.abs(p.x - w.x) < w.wide / 2 + 3 && p.y > y - 56 && p.y - p.row * ROW < y));
      if (clash || crossed) continue;
      placed.push(Object.assign(w, { row }));
      break;
    }
  }
  return placed;
}

const metres = (v) => `${v.toLocaleString('en-US')} m`;
const off = (away) => (away < 950 ? `${metres(Math.round(away / 50) * 50)} away` : `${away < 9500 ? (away / 1000).toFixed(1) : Math.round(away / 1000)} km away`);
/** What is said under a name. */
export const about = ({ kind, tall }, away) => (kind === 'lift' ? `Lift, ${off(away)}` : kind === 'lake' ? `${metres(tall)} above the sea` : tall ? `${metres(tall)} high, ${off(away)}` : off(away));

export class Guide {
  /** box: the element names go in. forest: may be null until it has grown. */
  constructor(box, places, heightAt, small) {
    Object.assign(this, { box, places, heightAt, most: small ? FEW : MOST, next: 0, wait: 0, clock: 0, labels: new Map() });
    for (const p of places) p.seen = -1e9;
  }

  hide() {
    this.box.hidden = true;
    this.forget();
  }

  /** Drop every name, so that none is left over from where one was before. */
  forget() {
    for (const { element } of this.labels.values()) element.remove();
    this.labels.clear();
    for (const p of this.places) p.seen = -1e9;
    this.wait = 0;
  }

  /** eye: the camera. view: {matrix, width, height, curve, murk(y): 0 to 1, how foggy it is at a height, snowing}. */
  follow(dt, eye, view, topAt) {
    this.box.hidden = false;
    this.clock += dt;
    if (this.was && Math.hypot(eye.x - this.was[0], eye.z - this.was[1]) > JUMP) this.forget();
    this.was = [eye.x, eye.z];
    for (let k = 0, looked = 0; k < this.places.length && looked < AT_ONCE; k++) looked += this.look(eye, view, topAt);
    if ((this.wait -= dt) <= 0) {
      this.wait = EVERY;
      this.choose(eye, view);
    }
    for (const label of this.labels.values()) this.put(label, eye, view);
  }

  /** Look for the next place on the list. Returns 1 if that took any work, 0 if it couldn't be in the picture. */
  look(eye, view, topAt) {
    const p = this.places[this.next];
    this.next = (this.next + 1) % this.places.length;
    const away = Math.hypot(p.x - eye.x, p.z - eye.z);
    if (away < 60 || worth(p, away) <= 0) return 0;
    const near = view.snowing || view.murk(eye.y) > 0.4;
    if (near ? away > FAR_IN_SNOW : away > 1500 && view.murk(p.y) > 0.4) return 0;
    if (!this.onScreen(p, eye, view)) return 0;
    if (inView(eye, p.x, p.y, p.z, this.heightAt, topAt)) p.seen = this.clock;
    return 1;
  }

  /** Where a place is in the picture, in pixels, or null outside it. */
  onScreen(p, eye, { matrix: { elements: m }, width, height, curve }) {
    const y = p.y - ((p.x - eye.x) ** 2 + (p.z - eye.z) ** 2) * curve; // drawn lower with distance, as everything is
    const w = m[3] * p.x + m[7] * y + m[11] * p.z + m[15];
    if (w <= 0) return null;
    const [sx, sy] = [(m[0] * p.x + m[4] * y + m[8] * p.z + m[12]) / w, (m[1] * p.x + m[5] * y + m[9] * p.z + m[13]) / w];
    return Math.abs(sx) < 1 && Math.abs(sy) < 1 ? [(sx * 0.5 + 0.5) * width, (0.5 - sy * 0.5) * height] : null;
  }

  choose(eye, view) {
    const best = new Map();
    for (const p of this.places) {
      if (this.clock - p.seen > LINGERS) continue;
      const at = this.onScreen(p, eye, view);
      if (!at) continue;
      const away = Math.hypot(p.x - eye.x, p.z - eye.z);
      const shown = this.labels.get(p.name);
      const says = about(p, away);
      const w = { p, x: at[0], y: at[1], away, says, wide: Math.max(p.name.length * 9, says.length * 7), worth: worth(p, away) * (shown ? 1.35 : 1) };
      // The lake is many spots: the one it is named at stays until it is out of sight, or else the most central.
      if (p.kind === 'lake') w.worth += shown?.p === p ? 50 : -Math.abs(at[0] / view.width - 0.5) * 20 - Math.abs(wrap(Math.atan2(p.x - eye.x, eye.z - p.z)));
      if (!(best.get(p.name)?.worth >= w.worth)) best.set(p.name, w);
    }
    const kept = arrange(best.values(), { width: view.width, most: this.most });
    const names = new Set(kept.map((w) => w.p.name));
    for (const [name, label] of this.labels) {
      if (names.has(name)) continue;
      this.labels.delete(name);
      label.element.classList.remove('there');
      setTimeout(() => label.element.remove(), 400);
    }
    for (const w of kept) {
      let label = this.labels.get(w.p.name);
      if (!label) {
        const element = document.createElement('div');
        element.append(document.createElement('b'), document.createElement('span'));
        element.firstChild.textContent = w.p.name;
        this.box.append(element);
        this.labels.set(w.p.name, (label = { element }));
        requestAnimationFrame(() => element.classList.add('there'));
      }
      label.p = w.p;
      if (label.row !== w.row) label.element.style.setProperty('--stem', `${14 + (label.row = w.row) * ROW}px`);
      if (label.says !== w.says) label.element.lastChild.textContent = label.says = w.says;
    }
  }

  put({ element, p }, eye, view) {
    const at = this.onScreen(p, eye, view);
    element.style.visibility = at ? '' : 'hidden';
    if (at) element.style.transform = `translate(${at[0].toFixed(1)}px, ${at[1].toFixed(1)}px) translate(-50%, -100%)`;
  }
}
