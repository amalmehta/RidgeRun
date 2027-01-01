// Ski lessons: short goals on the real slopes, which teach how this page is skied, not how a mountain is. What counts as done is invented.

/** Each: what it is called, what to do, what is counted, how much of it, and a tip to start with. groomed: on snow as the groomers leave it, whatever has fallen since. */
export const LESSONS = [
  { id: 'turns', name: 'Turning', aim: 'Link 8 turns, left and right in turn.', goal: 8, unit: 'turns', tip: 'Hold a turn until you point across the slope, then change sides.' },
  { id: 'stops', name: 'Stopping', aim: 'Reach 30 km/h, then stop within 25 m. Three times.', goal: 3, unit: 'stops', tip: 'Let it run to 30 km/h, then brake hard. Turning across the slope helps.' },
  { id: 'powder', name: 'Powder', aim: 'Ski 150 m through deep snow.', goal: 150, unit: 'm', tip: 'Stay off the groomed snow. Point downhill and turn gently, as turning slows you more here.' },
  { id: 'ice', name: 'Ice', aim: 'Cross 40 m of ice without skidding.', goal: 40, unit: 'm', groomed: true, tip: 'Ice is the smooth, bluish snow. Turn before it, then go over it nearly straight.' },
  { id: 'jump', name: 'A first jump', aim: 'Land 2 jumps on your feet.', goal: 2, unit: 'jumps', tip: 'Go straight at the jump between the orange flags, and do not steer in the air.' },
];
const LEANS = 0.3; // how far over one's edges count as turned
const HELD = 0.4; // seconds
const QUICK = 30 / 3.6; // metres per second
const SHORT = 25; // metres
const DEEP = 0.5;
const ICY = 0.35;
const SKIDS = 1.5; // metres per second sideways

export class Lesson {
  constructor(k) {
    Object.assign(this, { k, ...LESSONS[k], count: 0, says: '', over: 0, side: 0, held: 0, from: null, went: 0 });
  }

  get done() {
    return this.count >= this.goal;
  }

  /** How far one has got, in words. */
  get progress() {
    const so = Math.min(this.goal, Math.floor(this.count));
    return this.unit === 'm' ? `${so} of ${this.goal} m` : `${so} of ${this.goal} ${this.unit}`;
  }

  /** skier: a FreeSki that has just moved on by dt seconds. Returns true when something new counted. */
  step(dt, skier) {
    if (this.done) {
      this.over += dt;
      return false;
    }
    const before = this.count;
    const far = skier.speed * dt;
    const up = !skier.fallen;
    this[this.id](dt, skier, far, up);
    return Math.floor(this.count) > Math.floor(before) && (this.unit !== 'm' || this.done);
  }

  turns(dt, { edge, speed, air }, far, up) {
    const side = up && !air && speed > 3 && Math.abs(edge) > LEANS ? Math.sign(edge) : 0;
    if (!side || side === this.side) this.held = 0;
    else if ((this.held += dt) >= HELD) {
      [this.side, this.held] = [side, 0];
      this.count++;
      this.says = this.count < 3 ? `Good. Now the other way.` : '';
    }
  }

  stops(dt, { speed, hit }, far, up) {
    if (speed >= QUICK) this.from = 0;
    else if (this.from === null) return;
    else if (!up || hit > 1.5) this.from = null; // that isn't stopping
    else if ((this.from += far) >= 0 && speed < 0.6) {
      const took = Math.round(this.from);
      if (this.from <= SHORT) this.count++;
      this.says = this.from <= SHORT ? `Stopped in ${took} m.` : `That took ${took} m. Brake harder.`;
      this.from = null;
    }
  }

  powder(dt, { under, air, speed }, far, up) {
    if (up && !air && under.deep > DEEP) {
      this.count += far;
      this.says = speed < 3 ? 'Keep some speed, or you sink in and stop.' : '';
    } else if (this.count) this.says = up ? 'Back into the deep snow, beside the groomed run.' : '';
  }

  ice(dt, { under, skid, air }, far, up) {
    if (!up || air || under.ice < ICY) return;
    if (skid < SKIDS) this.count += far;
    this.says = skid < SKIDS ? 'That is it. Stay light on your edges.' : 'You are skidding. Steer less until you are past the ice.';
  }

  jump(dt, { landed }, far, up) {
    if (!landed?.built || landed.slide) return;
    if (up) this.count++;
    this.says = up ? (this.done ? '' : 'Landed! Straight on to the next.') : 'Let go of the steering before you take off.';
  }
}

/**
 * Where a lesson on powder or ice starts: the spot beside or on a run from which a straight way ahead has the most of it, and nothing in the way. line: the run's points, a metre or so
 * apart. snowAt(x, z): {deep, ice}. open(x, z): whether one can ski there. Returns {x, z, heading}, or null.
 */
export function bestStart(line, what, snowAt, open) {
  const asides = what === 'deep' ? [-44, -36, -28, 28, 36, 44] : [-6, -3, 0, 3, 6];
  const [ahead, room] = what === 'deep' ? [170, 2] : [130, 1.5];
  let [best, most] = [null, 0];
  for (let i = 0; i + ahead < line.length; i += 10)
    for (const aside of asides) {
      const [a, b] = [line[i], line[i + ahead]];
      const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const [dx, dz] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
      const [x, z] = [a[0] - dz * aside, a[1] + dx * aside];
      let sum = 0;
      for (let s = -4; s < long; s += 2) {
        const at = [x + dx * s, z + dz * s];
        if (![-room, 0, room].every((w) => open(at[0] - dz * w, at[1] + dx * w))) break; // one can turn off before it
        sum += Math.min(1, snowAt(...at)[what] * 1.6) * 2;
      }
      if (sum > most) [best, most] = [{ x, z, heading: Math.atan2(dx, -dz) }, sum];
    }
  return best;
}
