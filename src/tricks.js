// What a trick was worth: time in the air, spins, grabs and slides, how cleanly it was landed, and whether it followed
// straight on from the last. The points and most of the names' meanings are invented.
const SPINS = [0, 120, 340, 640, 1000, 1500]; // points for each half turn
const [AIR, GRAB] = [100, 200]; // points for each second in the air, and for each second of holding a grab
const [STRAIGHT, SIDEWAYS] = [120, 280]; // and for each second along a box or a rail
const CLEAN = 0.3; // radians off straight that still counts as clean
const ROUGH = 0.55; // and from which it counts as rough
const AGAIN = 0.5; // share of the points for a trick already done on this run
const GRABBED = 0.15; // seconds; shorter than this isn't a grab
const LINKED = 7; // seconds from one landing to the next take-off that still make a combo
const [MORE, MOST] = [0.25, 3]; // what each trick in a combo adds to how many times its points count, and the most
/** The grabs, by what is held: brake, push, or both. */
export const GRABS = { skis: ['', 'Safety grab', 'Tail grab', 'Japan grab'], board: ['', 'Indy grab', 'Nose grab', 'Method grab'] };

/** What it is called, from how far one turned, the grab held longest, and the slide it came off. */
function call({ turned, held, holds = [0, held], slide, board }, half) {
  const longest = (list) => list.indexOf(Math.max(...list));
  const grab = held > GRABBED && GRABS[board ? 'board' : 'skis'][longest(holds) || 1];
  const air = [half ? `${half * 180}` : '', grab && (half ? grab.toLowerCase() : grab)].filter(Boolean).join(' ');
  if (!slide) return air || 'Straight air';
  const on = Math.min(SPINS.length - 1, Math.round(Math.abs(slide.on) / Math.PI));
  const kind = slide.sideways > slide.time * 0.4 ? (board ? 'Boardslide' : 'Rail slide') : '50-50';
  return [on ? `${on * 180} onto a ${kind.toLowerCase()}` : kind, air && `${air} off`].filter(Boolean).join(', ');
}

/** A landing from FreeSki, {time, turned, held, holds, askew, slide, board}, as {name, points, how}. fell: whether they stayed up. seen: names of the tricks done so far. */
export function judge(landing, fell, seen = new Set()) {
  const { time, turned, held, askew, slide } = landing;
  const spins = (by) => Math.min(SPINS.length - 1, Math.round(Math.abs(by) / Math.PI));
  const half = spins(turned);
  const name = call(landing, half);
  if (fell) return { name, points: 0, how: 'fell' };
  const how = askew < CLEAN ? 'clean' : askew < ROUGH ? 'landed' : 'rough';
  const slid = slide ? AIR * slide.air + SPINS[spins(slide.on)] + (slide.held > GRABBED ? GRAB * slide.held : 0) + STRAIGHT * (slide.time - slide.sideways) + SIDEWAYS * slide.sideways : 0;
  const worth = (AIR * time + SPINS[half] + (held > GRABBED ? GRAB * held : 0) + slid) * { clean: 1.2, landed: 1, rough: 0.6 }[how] * (seen.has(name) ? AGAIN : 1);
  return { name, points: Math.round(worth / 10) * 10, how };
}

/** Adds up one run's tricks. */
export class Tally {
  total = 0;
  count = 0;
  combo = 0; // tricks in a row, each soon after the last
  longest = 0;
  landed = -Infinity; // when the last one was
  seen = new Set();

  /** Whether the next trick would still count as following on. now: seconds on any clock that stops with the skier. */
  linked(now) {
    return this.combo > 0 && now - this.landed < LINKED;
  }

  /** Returns what to say about it. now: when it was landed. */
  add(landed, fell, now = Infinity) {
    const trick = judge(landed, fell, this.seen);
    this.count++;
    const left = now - landed.time - (landed.slide ? landed.slide.time + landed.slide.air : 0);
    this.combo = fell ? 0 : this.linked(left) ? this.combo + 1 : 1;
    this.longest = Math.max(this.longest, this.combo);
    this.landed = now;
    if (fell) return { ...trick, says: `${trick.name}, but not landed. No points.` };
    const again = this.seen.has(trick.name);
    this.seen.add(trick.name);
    const times = Math.min(MOST, 1 + MORE * (this.combo - 1));
    const points = Math.round((trick.points * times) / 10) * 10;
    this.total += points;
    const how = trick.how === 'clean' ? ', landed clean' : trick.how === 'rough' ? ', a rough landing' : '';
    return { ...trick, points, says: `${trick.name}${how}: ${points} points${times > 1 ? `, ×${times} for ${this.combo} in a row` : ''}${again ? ', half as you had done it already' : ''}` };
  }
}
