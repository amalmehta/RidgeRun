// What skis do to the snow, and one's own skis: fresh tracks behind everyone, snow thrown up in the turns, and the
// tips and poles in front of the camera. All of it is invented, but driven by how each skier is really moving.
import * as THREE from 'three/webgpu';
import {
  Fn, abs, attribute, cameraPosition, clamp, cross, dFdx, dFdy, dot, exp, float, max, mix, normalLocal, normalize, positionGeometry, smoothstep, uniform, varying,
  vec2, vec3, vec4,
} from 'three/tsl';
import { Shape, painted } from './painted.js';
import { wrap } from './path.js';
import { CROWD } from './skiers.js';
import { BROADSIDE } from './you.js';

const LAID = 1.3; // metres of track in one piece
const OTHERS = 150; // pieces kept behind each other skier, about 195 m
const OWN = 3000; // and behind the rider, about 3.9 km
const NEAR = 260; // metres from the eye within which others' tracks and spray are worth making
const PUFFS = 1800;
const LIFE = 0.95; // seconds a puff of snow hangs about
const [HALF_TRACK, HALF_STANCE] = [0.42, 0.15]; // metres: half the strip a track is drawn on, and from the middle to each ski
const HALF_BOARD = 0.02; // the same for a board, which leaves one line instead of two
const WIDEST = 0.62; // metres more on each side where skis were turned across the way they went, or sank in
const TRENCH = 0.38; // metres deep, in the deepest powder, where a turn presses hardest
const UNPRESSED = 0.7; // share of that when going straight
const BANK = 0.055; // metres of snow a hard scrape piles up along its outer side
const STEPS = 5; // looks toward the sun to find what lies in a trench's own shade
const SINK = 0.075; // metres one's own skis go down into the deepest powder, so that only their tips show
const BOARD_FORWARD = 0.5; // and a board a little more, as it has no long tips
const FORWARD = 2.9; // metres one's own skis are drawn ahead of the eye: further than real ones, or they would never be seen

/** Marks some entries of an attribute as changed, so only they are sent to the graphics card. */
class Column {
  constructor(count, size) {
    this.size = size;
    this.attribute = new THREE.InstancedBufferAttribute(new Float32Array(count * size), size).setUsage(THREE.DynamicDrawUsage);
  }

  /** Call once a frame before any put(). */
  begin() {
    this.attribute.clearUpdateRanges();
  }

  put(i, values) {
    this.attribute.array.set(values, i * this.size);
    this.attribute.addUpdateRange(i * this.size, this.size);
    this.attribute.needsUpdate = true;
  }
}

/** One ski, tip forward along -z and curling up, its underside at the origin. */
const ski = (shape, x) => {
  const [top, edge] = [[0.5, 0.1, 0.04], [0.75, 0.76, 0.78]];
  shape.box([x, 0.02, 0.35], [0.075, 0.022, 2.2], top).box([x, 0.008, 0.35], [0.083, 0.008, 2.2], edge);
  let [y, z] = [0.02, -0.75];
  [[0.1, 0.05, 0.083], [0.08, 0.14, 0.087], [0.07, 0.26, 0.087], [0.06, 0.4, 0.081], [0.05, 0.55, 0.07], [0.04, 0.7, 0.055], [0.025, 0.85, 0.034]].forEach(([long, tilt, wide]) => {
    const [dy, dz] = [Math.sin(tilt) * long, -Math.cos(tilt) * long];
    shape.box([x, y + dy / 2, z + dz / 2], [wide, 0.02, long + 0.01], top, new THREE.Matrix4().makeRotationX(tilt));
    y += dy;
    z += dz;
  });
  for (const at of [-0.35, -0.2]) shape.box([x, 0.034, at], [0.07, 0.006, 0.05], [0.85, 0.85, 0.82]);
};

/** A snowboard, nose forward along -z, its underside at the origin. */
const plank = (shape) => {
  const [top, edge] = [[0.5, 0.1, 0.04], [0.75, 0.76, 0.78]];
  shape.box([0, 0.02, 0.1], [0.262, 0.02, 1.3], top).box([0, 0.007, 0.1], [0.272, 0.008, 1.3], edge);
  // The nose, in slices thin enough for its edge to look round.
  const [long, slices] = [0.34, 22];
  let [y, z] = [0.02, -0.55];
  for (let k = 0; k < slices; k++) {
    const on = (k + 0.5) / slices;
    const tilt = 0.62 * on;
    const [dy, dz] = [(Math.sin(tilt) * long) / slices, (-Math.cos(tilt) * long) / slices];
    shape.box([0, y + dy / 2, z + dz / 2], [0.272 * Math.sqrt(1 - on ** 2.6), 0.018, long / slices + 0.004], top, new THREE.Matrix4().makeRotationX(tilt));
    y += dy;
    z += dz;
  }
  for (const at of [-0.42, -0.34]) shape.box([0, 0.032, at], [0.2, 0.004, 0.035], [0.85, 0.85, 0.82]);
};

/** The leading arm of someone standing side on, reaching out over the nose of the board. */
const lead = (shape) => {
  const [glove, sleeve] = [[0.03, 0.03, 0.035], [0.03, 0.14, 0.38]];
  shape.bar([0.34, -0.66, -0.3], [0.36, -0.44, -0.86], 0.056, sleeve, 12, 0.043).bar([0.36, -0.443, -0.85], [0.362, -0.425, -0.91], 0.046, glove, 12, 0.036);
  shape.ball([0.363, -0.415, -0.965], 0.041, glove, [0.8, 0.72, 1.35]).ball([0.33, -0.4, -0.955], 0.02, glove, [1.1, 0.8, 1.5]);
};

/** A gloved hand on a pole, reaching forward along -z. The origin is the eye. Only the top of it shows. */
const hand = (shape, way) => {
  const [glove, sleeve, pole] = [[0.03, 0.03, 0.035], [0.03, 0.14, 0.38], [0.3, 0.31, 0.33]];
  const at = (x, y, z) => [way * (0.46 + x), -0.53 + y, -0.95 + z];
  shape.bar(at(0.06, -0.12, 0.42), at(0.01, -0.015, 0.09), 0.047, sleeve, 10, 0.038).bar(at(0.012, -0.02, 0.1), at(0.004, -0.004, 0.045), 0.04, glove, 10, 0.031);
  shape.ball(at(0, 0.002, 0), 0.038, glove, [0.85, 0.95, 1.15]).ball(at(-0.02, 0.018, -0.022), 0.022, glove, [1.3, 0.9, 1.2]);
  shape.bar(at(-0.004, 0.065, -0.01), at(0.0, -0.05, 0.004), 0.013, glove, 8, 0.014).ball(at(-0.004, 0.066, -0.01), 0.0145, glove);
  shape.bar(at(0, -0.05, 0.004), at(0.12, -1.05, 0.3), 0.009, pole, 6, 0.007);
};

export class Marks {
  /** crowd: how many other skiers there can be. */
  constructor(crowd, heightAt) {
    this.heightAt = heightAt;
    this.crowd = crowd;
    this.tracks = crowd * OTHERS + OWN;
    this.outside = false;
    this.clock = 1000; // so that everything unborn is long gone
    this.trails = Array.from({ length: crowd + 1 }, () => ({ next: 0 }));
    this.puff = 0;
    this.owed = new Float32Array(crowd + 1); // parts of a puff still to come from each skier
    this.now = uniform(this.clock);
    let seed = 31;
    this.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  }

  build(light) {
    const group = new THREE.Group();
    group.add(this.buildTracks(light), this.buildSpray(light), this.buildGear(light));
    for (const mesh of group.children) mesh.frustumCulled = false;
    return group;
  }

  buildTracks({ toSun, sunlight, around, throughAir, lightAt, groundHeight, shade, snow, ice, rough, curve, clearness, settled, night }) {
    const g = new THREE.InstancedBufferGeometry();
    // Enough corners across for the widest to follow the ground.
    const columns = [-1, -0.5, 0, 0.5, 1];
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 1].flatMap((z) => columns.flatMap((x) => [x, 0, z])), 3));
    g.setIndex([0, 1, 2, 3].flatMap((k) => [k, k + 1, k + 5, k + 1, k + 6, k + 5]));
    g.instanceCount = this.crowd * OTHERS;
    this.from = new Column(this.tracks, 4); // x, z, heading, how deep the powder is
    this.to = new Column(this.tracks, 4);
    this.how = new Column(this.tracks, 4); // how hard the edges bit (below nought to the left) and how much they scraped, at each end
    this.when = new Column(this.tracks, 2); // when it was laid, and half the space between the skis
    for (const [name, column] of [['laidFrom', this.from], ['laidTo', this.to], ['laidHow', this.how], ['laidWhen', this.when]]) g.setAttribute(name, column.attribute);
    const [from, to, how, when] = [attribute('laidFrom', 'vec4'), attribute('laidTo', 'vec4'), attribute('laidHow', 'vec4'), attribute('laidWhen', 'vec2')];
    const end = mix(from, to, positionGeometry.z);
    const cuts = mix(how.xy, how.zw, positionGeometry.z);
    const side = vec2(end.z.cos(), end.z.sin());
    const exists = when.x.greaterThan(0).select(float(1), float(0));
    const half = max(end.w, cuts.y).mul(WIDEST).add(HALF_TRACK);
    const xz = end.xy.add(side.mul(positionGeometry.x.mul(half).mul(exists)));
    const flat = xz.sub(cameraPosition.xz);
    const far = flat.length();
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, forceSinglePass: true, transparent: true, depthWrite: false });
    m.positionNode = vec3(xz.x, groundHeight(xz).add(0.012).add(far.mul(0.0025)).sub(flat.dot(flat).mul(curve)), xz.y);
    const point = varying(m.positionNode, 'vTrack');
    const place = varying(vec4(positionGeometry.x.mul(half), half, when.y, end.w), 'vTrackPlace'); // metres across, of how many; half the space between the skis; powder
    const way = varying(side, 'vTrackSide');
    const shown = varying(smoothstep(110, 60, far).mul(exists), 'vTrackShown');
    const cut = varying(cuts, 'vTrackCut');
    // Falling snow fills them in, the older the sooner.
    const filled = varying(clamp(this.now.sub(when.x).div(150), 0, 1).mul(settled.mul(3).min(1)).oneMinus(), 'vTrackFilled');
    const share = varying(lightAt(end.xy), 'vTrackLight');
    const h = (x, z) => groundHeight(end.xy.add(vec2(x, z)));
    const slope = varying(vec2(h(0.8, 0).sub(h(-0.8, 0)), h(0, 0.8).sub(h(0, -0.8))).div(1.6), 'vTrackSlope');
    m.colorNode = Fn(() => {
      const [apart, deep] = [place.z, place.w];
      const bite = abs(cut.x);
      const scrape = cut.y.mul(deep.oneMinus()).toVar(); // in powder there is no hard snow to scrape
      const lumps = rough(point.xz.div(0.75)).toVar();
      const crumbs = rough(point.xz.div(0.21)).toVar();
      const pixel = abs(dFdx(place.x)).add(abs(dFdy(place.x))).toVar();
      const floorHalf = apart.add(0.09).toVar(); // the flat bottom of a trench
      const band = scrape.mul(WIDEST * 0.72).add(apart).add(0.06).toVar(); // how far to each side a scrape reaches
      const hump = (v) => exp(v.mul(v).negate());
      /** How high the snow lies, in metres, at a distance across the track. */
      const shape = (a) => {
        const away = abs(a).add(lumps.x.mul(0.02));
        const wall = smoothstep(floorHalf.add(0.17), floorHalf, away).mul(TRENCH).negate().add(hump(away.sub(floorHalf).sub(0.25).div(0.09)).mul(0.045)).mul(deep);
        // What was scraped off lies along the outer side of the turn.
        const outer = a.mul(cut.x.greaterThan(0).select(float(-1), float(1)));
        const ledge = hump(outer.sub(band).sub(lumps.y.mul(0.05)).div(0.085)).mul(BANK).mul(crumbs.x.mul(0.3).add(1)).mul(scrape).mul(smoothstep(0.05, 0.5, bite));
        return wall.add(ledge).sub(smoothstep(band, band.sub(0.12), away).mul(scrape).mul(0.012));
      };
      // Seen at a slant, what lies deeper shows further off.
      const eye = normalize(cameraPosition.sub(point)).toVar();
      const lean = clamp(dot(eye.xz, way).div(max(eye.y, 0.2)), -1.6, 1.6).toVar();
      const across = place.x.toVar();
      across.assign(place.x.add(lean.mul(shape(across))));
      across.assign(place.x.add(lean.mul(shape(across))));
      const here = shape(across).toVar();
      const rise = shape(across.add(0.015)).sub(shape(across.sub(0.015))).div(0.03);
      // The same two grooves as the old tracks in scene.js, cut deeper where the skis were on edge.
      const groove = abs(across).sub(apart).div(mix(float(0.05), float(0.085), bite)).toVar();
      const press = exp(groove.mul(groove).negate()).toVar();
      const push = groove.mul(press).mul(across.sign()).mul(mix(float(0.5), float(0.95), bite)).mul(smoothstep(0.12, 0.03, pixel)).mul(deep.mul(0.6).oneMinus());
      const tilt = slope.add(way.mul(push.add(rise.mul(smoothstep(0.25, 0.06, pixel))))).add(crumbs.mul(scrape.mul(0.06).add(deep.mul(0.1))));
      const n = normalize(vec3(tilt.x.negate(), 1, tilt.y.negate()));
      // Whether the trench's own wall stands between this spot and the sun.
      const sunward = dot(toSun.xz, way);
      const climb = toSun.y.div(max(abs(sunward), 0.05));
      const blocked = float(0).toVar();
      for (let k = 1; k <= STEPS; k++) {
        const on = 0.34 * (k / STEPS) ** 1.4;
        blocked.assign(max(blocked, shape(across.add(sunward.sign().mul(on))).sub(here).sub(climb.mul(on))));
      }
      const open = smoothstep(0.03, 0, blocked);
      const lying = clamp(here.div(-TRENCH), 0, 1); // the bottom of a trench sees less of the sky
      const white = mix(vec3(...snow), vec3(...ice), scrape.mul(smoothstep(band, band.sub(0.1), abs(across))).mul(0.75));
      const lit = white.mul(sunlight.mul(max(dot(n, toSun), 0)).mul(share.x).mul(shade.onSnow(point.xz).x).mul(open).add(max(around(n), 0).mul(share.y).mul(lying.mul(0.3).oneMinus())).add(night.lampsOn(point, n))).div(Math.PI);
      const depth = clearness.mul(0.045).add(0.045); // packed snow in the bottom is a little darker
      const rim = smoothstep(place.y, place.y.sub(0.14), abs(place.x).add(lumps.x.mul(0.03)));
      const drawn = max(smoothstep(2.3, 1.2, abs(groove)).mul(smoothstep(0.3, 0.08, pixel)), max(deep.mul(2.5).min(1), scrape.mul(1.6).min(1)).mul(smoothstep(0.7, 0.25, pixel)).mul(rim));
      return vec4(throughAir(lit.mul(press.mul(depth).oneMinus()), point), drawn.mul(shown).mul(filled));
    })();
    this.trackMesh = new THREE.Mesh(g, m);
    return this.trackMesh;
  }

  buildSpray({ sunlight, around, throughAir, lightAt, shade, snow, night }) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3));
    g.setIndex([0, 1, 2, 1, 3, 2]);
    g.instanceCount = PUFFS;
    this.start = new Column(PUFFS, 4); // x, y, z, when
    this.thrown = new Column(PUFFS, 4); // speed in x, y, z; size
    g.setAttribute('puffStart', this.start.attribute);
    g.setAttribute('puffThrown', this.thrown.attribute);
    const [start, thrown] = [attribute('puffStart', 'vec4'), attribute('puffThrown', 'vec4')];
    const age = this.now.sub(start.w);
    const life = clamp(age.div(LIFE), 0, 1);
    // Air stops light snow quickly, then it sinks.
    const middle = start.xyz.add(thrown.xyz.mul(exp(age.mul(-2.6)).oneMinus().div(2.6))).sub(vec3(0, age.mul(age).mul(1.5), 0));
    const away = middle.sub(cameraPosition);
    const right = normalize(cross(away, vec3(0, 1, 0)));
    const up = normalize(cross(right, away));
    const size = thrown.w.mul(life.mul(3).add(1)).mul(life.lessThan(1).select(float(1), float(0)));
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, forceSinglePass: true, transparent: true, depthWrite: false });
    m.positionNode = middle.add(right.mul(positionGeometry.x).add(up.mul(positionGeometry.y)).mul(size));
    const point = varying(m.positionNode, 'vPuff');
    const spot = varying(positionGeometry.xy, 'vPuffSpot');
    const strength = varying(smoothstep(0, 0.06, age).mul(life.oneMinus().pow(2)).mul(smoothstep(0.35, 1.1, away.length())), 'vPuffStrength');
    const share = varying(lightAt(start.xz), 'vPuffLight');
    const lamps = varying(night.lampsOn(middle, vec3(0, 1, 0)), 'vPuffLamps');
    m.colorNode = Fn(() => {
      const lit = vec3(...snow).mul(sunlight.mul(0.8).mul(share.x).mul(shade.onSnow(point.xz).x).add(max(around(vec3(0, 1, 0)), 0).mul(share.y)).add(lamps)).div(Math.PI);
      return vec4(throughAir(lit, point), smoothstep(1, 0.1, spot.length()).mul(strength).mul(0.6));
    })();
    this.sprayMesh = new THREE.Mesh(g, m);
    this.sprayMesh.renderOrder = 2;
    return this.sprayMesh;
  }

  /** One's own skis lie along the snow; the hands follow the eye. */
  buildGear(light) {
    const group = new THREE.Group();
    this.skiAt = uniform(new THREE.Vector4()); // x, y, z, heading
    this.skiPose = uniform(new THREE.Vector4()); // slope ahead, edge angle, slope across
    this.handAt = uniform(new THREE.Vector4());
    this.handPose = uniform(new THREE.Vector4()); // tip, swing, roll
    const level = (v, w) => vec3(v.x.mul(w.cos()).sub(v.z.mul(w.sin())), v.y, v.x.mul(w.sin()).add(v.z.mul(w.cos())));
    const tip = (v, a) => vec3(v.x, v.y.mul(a.cos()).sub(v.z.mul(a.sin())), v.y.mul(a.sin()).add(v.z.mul(a.cos())));
    const roll = (v, a) => vec3(v.x.mul(a.cos()).add(v.y.mul(a.sin())), v.y.mul(a.cos()).sub(v.x.mul(a.sin())), v.z);
    this.kit = { skis: new THREE.Group(), board: new THREE.Group() };
    group.add(...Object.values(this.kit));
    const mesh = (shape, name, place, facing, kit = 'skis') => {
      const paint = varying(attribute('paint', 'vec4'), `v${name}Paint`).rgb;
      const it = new THREE.Mesh(shape.geometry(THREE.BufferGeometry), painted(name, { place, facing, colour: paint, settles: 0 }, light));
      it.frustumCulled = false;
      this.kit[kit].add(it);
    };
    const { skiAt, skiPose, handAt, handPose } = this;
    const skis = new Shape();
    for (const x of [-HALF_STANCE - 0.02, HALF_STANCE + 0.02]) ski(skis, x);
    // Each ski rolls about its own middle, then both lie down on the slope.
    const centre = vec3(positionGeometry.x.sign().mul(HALF_STANCE + 0.02), 0, 0);
    const onSlope = (v) => level(tip(roll(v, skiPose.z), skiPose.x), skiAt.w);
    mesh(skis, 'OwnSki', onSlope(roll(positionGeometry.sub(centre), skiPose.y).add(centre)).add(skiAt.xyz), onSlope(roll(normalLocal, skiPose.y)));
    const hands = new Shape();
    for (const way of [-1, 1]) hand(hands, way);
    const swing = vec3(0, positionGeometry.x.sign().mul(handPose.y), 0);
    mesh(hands, 'OwnHand', level(tip(roll(positionGeometry.add(swing), handPose.z), handPose.x), handAt.w).add(handAt.xyz), level(tip(roll(normalLocal, handPose.z), handPose.x), handAt.w));
    const deck = new Shape();
    plank(deck);
    mesh(deck, 'OwnBoard', onSlope(roll(positionGeometry, skiPose.y)).add(skiAt.xyz), onSlope(roll(normalLocal, skiPose.y)), 'board');
    const arm = new Shape();
    lead(arm);
    const follow = (v) => level(tip(roll(v, handPose.z), handPose.x), handAt.w);
    mesh(arm, 'OwnArm', follow(positionGeometry.add(vec3(0, handPose.y, 0))).add(handAt.xyz), follow(normalLocal), 'board');
    this.gear = group;
    return group;
  }

  /** Forget a skier's last footing, so no track joins two places they didn't ski between. */
  lift(who) {
    this.trails[who].last = null;
  }

  /** The same for everyone in a race but the rider. */
  liftRacers() {
    for (let who = CROWD; who < this.crowd; who++) this.lift(who);
  }

  /** The groomers have been: every track is gone. */
  groom() {
    this.trails.forEach((_, who) => this.lift(who));
    if (!this.when) return;
    const { attribute: laid } = this.when;
    laid.array.fill(0);
    laid.clearUpdateRanges();
    laid.addUpdateRange(0, laid.array.length);
    laid.needsUpdate = true;
    this.wiped = true; // so that the next step() leaves this to be sent
  }

  /** Lay track behind a skier, and throw snow. who: their number; the rider is the last. */
  follow(who, { x, z, heading, speed, edge, skid = 0, brake = 0, air = 0, board = false, deep: lies = 0, ice = 0, set = Math.abs(edge) }, dt, thick = 1) {
    const deep = lies * (UNPRESSED + (1 - UNPRESSED) * set);
    const trail = this.trails[who];
    const own = who === this.crowd;
    // In the air, or turning on the spot, where the tips would sweep out an arc.
    if (air > 0.05 || speed < 0.5) {
      trail.last = null;
      return;
    }
    const { last } = trail;
    const moved = last ? Math.hypot(x - last[0], z - last[1]) : 0;
    // Turned across the way one goes, or braking, the skis scrape the snow instead of slicing it.
    const scraped = Math.min(1, Math.max(0, (skid - 0.35) / 2.2) + brake * 0.75 * Math.min(1, speed / 6)) * (1 - 0.7 * ice);
    const cuts = [Math.max(-1, Math.min(1, edge)) * (1 - 0.6 * ice), scraped];
    if (!last || moved > 8) [trail.last, trail.cuts] = [[x, z, heading, deep], cuts];
    else if (moved >= LAID) {
      const at = who * OTHERS + trail.next;
      trail.next = (trail.next + 1) % (own ? OWN : OTHERS);
      if (own && this.trackMesh) this.trackMesh.geometry.instanceCount = Math.max(this.trackMesh.geometry.instanceCount, at + 1);
      const turned = last[2] + wrap(heading - last[2]); // never the long way round
      this.from.put(at, last);
      const now = [x, z, turned, deep];
      this.to.put(at, now);
      this.how.put(at, [...trail.cuts, ...cuts]);
      this.when.put(at, [this.clock, board ? HALF_BOARD : HALF_STANCE]);
      [trail.last, trail.cuts] = [now, cuts];
    }
    // Snow flies off the outside of the turn, more the harder the edges bite, and a lot when they skid.
    const hard = Math.min(1.6, Math.abs(edge) * 0.45 + set * 0.2 + skid / 3) * Math.min(1, speed / 9) + Math.min(1, speed / 14) * (0.1 + 0.5 * deep);
    this.owed[who] = Math.min(12, this.owed[who] + hard * dt * 260 * thick * (1 + deep) * (1 - 0.8 * ice));
    const [dx, dz] = [Math.sin(heading), -Math.cos(heading)];
    const out = -Math.sign(edge || 1);
    while (this.owed[who] >= 1) {
      this.owed[who]--;
      const r = this.random;
      const along = r() * 1.7 - 0.7;
      const beside = (r() < 0.65 ? out : -out) * HALF_STANCE;
      const [px, pz] = [x + dx * along - dz * beside, z + dz * along + dx * beside];
      const [fly, back] = [(0.5 + r() * 2.6) * (0.35 + hard) * (1 + 0.35 * deep), 0.25 + r() * 0.3];
      this.start.put(this.puff, [px, this.heightAt(px, pz) + 0.04, pz, this.clock - r() * dt]);
      this.thrown.put(this.puff, [dx * speed * back - dz * out * fly, 0.6 + r() * 3 * (0.3 + hard) * (1 + 0.55 * deep), dz * speed * back + dx * out * fly, (0.05 + r() * r() * 0.16) * (1 + 0.7 * deep)]);
      this.puff = (this.puff + 1) % PUFFS;
    }
  }

  /**
   * Move everything on. people: from Skiers, and racers with a number of their own (who). rider: {x, z, heading, speed, edge, skid, air}, or null when there is nobody
   * to show. outside: true when the rider is seen from elsewhere, by a figure with skis of its own.
   */
  step(dt, eye, people, rider) {
    this.clock += dt;
    this.now.value = this.clock;
    for (const column of [this.from, this.to, this.how, this.start, this.thrown, ...(this.wiped ? [] : [this.when])]) column.begin();
    this.wiped = false;
    if (dt > 0)
      people.forEach((p, i) => {
        const away = Math.hypot(p.x - eye.x, p.z - eye.z);
        const who = p.who ?? i;
        if (away > NEAR || p.v < 0.5) return this.lift(who);
        this.follow(who, { x: p.x, z: p.z, heading: p.faces, speed: p.v, edge: p.edge, skid: p.skid ?? (p.manner?.wedge > 0.1 ? 0.7 : 0), air: p.air, board: p.board }, dt, away < 90 ? 0.3 : 0);
      });
    this.gear.visible = Boolean(rider && !rider.outside);
    if (Boolean(rider?.outside) !== this.outside) this.lift(this.crowd); // the tracks move to under the feet
    this.outside = Boolean(rider?.outside);
    if (!rider) return this.lift(this.crowd);
    if (this.outside) {
      if (dt > 0) this.follow(this.crowd, rider, dt);
      return;
    }
    const { x, z, heading, edge, speed, air = 0, deep = 0, brake = 0, board = false } = rider;
    if (this.kit) [this.kit.skis.visible, this.kit.board.visible] = [!board, board];
    this.slip = (this.slip ?? 0) + ((board ? brake * BROADSIDE : 0) - (this.slip ?? 0)) * Math.min(1, dt * 6);
    const [dx, dz] = [Math.sin(heading), -Math.cos(heading)];
    const forward = FORWARD + (board ? BOARD_FORWARD : 0);
    const [sx, sz] = [x + dx * forward, z + dz * forward];
    if (dt > 0) this.follow(this.crowd, { ...rider, x: sx, z: sz }, dt);
    const h = this.heightAt;
    const [front, tail] = [h(sx + dx, sz + dz), h(sx - dx, sz - dz)];
    const tilt = Math.atan2(h(sx - dz * 0.4, sz + dx * 0.4) - h(sx + dz * 0.4, sz - dx * 0.4), 0.8);
    const ground = Math.max((front + tail) / 2, h(sx, sz));
    // Eased, so the skis ride over small dents instead of rattling in them.
    const ease = this.skiY === undefined || dt === 0 || Math.abs(this.skiY - ground) > 2 ? 1 : 1 - Math.exp(-dt / 0.04);
    const want = Math.max(ground, rider.feet !== undefined && air > 0 ? ground + rider.feet - h(x, z) : ground);
    this.skiY = (this.skiY ?? want) + (want - (this.skiY ?? want)) * ease;
    const pitch = Math.atan2(front - tail, 2);
    this.skiTilt = ease === 1 ? pitch : this.skiTilt + (pitch - this.skiTilt) * ease;
    this.skiAt.value.set(sx, Math.max(this.skiY, ground) + 0.015 - SINK * deep * (air ? 0 : 1), sz, heading + edge * 0.1 + this.slip);
    this.skiPose.value.set(this.skiTilt, edge * (board ? 0.5 : 0.42), -tilt * 0.8);
    this.handAt.value.set(eye.x, eye.y, eye.z, rider.faces ?? heading);
    this.handPose.value.set(Math.max(-0.35, Math.min(0.2, this.skiTilt * 0.5)), edge * 0.05 + Math.sin(this.clock * 1.7) * 0.004 * Math.min(1, speed / 5), (eye.roll ?? 0) * 0.8, 0);
  }
}
