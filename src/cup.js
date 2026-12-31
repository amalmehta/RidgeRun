// A cup: a few races against the same people, with points for each place. Most points at the end wins it.
import { NAMES } from './rivals.js';

export const POINTS = [10, 7, 5, 3, 2, 1]; // for first, second and so on
export const RUNS = ['Powderbowl Run', 'Mombo', "Maggie's"]; // short ones with room for everyone, each longer than the last

export class Cup {
  /** level: how good the others are, from LEVELS. */
  constructor(level) {
    this.level = level;
    this.at = 0; // which race is next, or being raced
    this.scores = [-1, ...NAMES.keys()].map((i) => ({ i, name: i < 0 ? 'You' : NAMES[i], points: 0, places: [] }));
  }

  get run() {
    return RUNS[this.at];
  }

  /** Whether every race has been run. */
  get over() {
    return this.at >= RUNS.length;
  }

  /** The race is settled: from Rivals.standings(). Whoever gave up, or had no room to start, gets nothing. */
  award(standings) {
    if (this.over) return;
    for (const s of this.scores) {
      const place = standings.findIndex((p) => p.i === s.i && !p.out);
      s.places.push(place < 0 ? null : place + 1);
      s.points += place < 0 ? 0 : (POINTS[place] ?? 0);
    }
    this.at++;
  }

  /** Everyone, most points first. Level on points, the better places count, and then the last race. */
  table() {
    const count = (s, place) => s.places.filter((p) => p === place).length;
    return [...this.scores].sort((a, b) => {
      if (a.points !== b.points) return b.points - a.points;
      for (let place = 1; place <= POINTS.length; place++) if (count(a, place) !== count(b, place)) return count(b, place) - count(a, place);
      return (a.places.at(-1) ?? 99) - (b.places.at(-1) ?? 99) || a.i - b.i;
    });
  }

  /** Your place in it so far, 1 for first. */
  get place() {
    return 1 + this.table().findIndex((s) => s.i < 0);
  }
}
