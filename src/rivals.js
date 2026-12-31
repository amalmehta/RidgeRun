// The others in a race: computer skiers and snowboarders who go through the same gates, on the same slope and snow, by
// the same rules as anyone else. Each trusts their edges differently, takes their own line, and now and then gets it wrong.
import { FEEL, FreeSki, GEAR } from './free.js';
import { PENALTY } from './gates.js';
import { Pilot } from './medals.js';

/** Who they are, by names nobody gave them but me. holds: as for Pilot. nerve: the share of the speed they dare. close: metres kept from a gate's inside pole. slips: mistakes in a minute. */
const WHO = [
  { name: 'Wren', holds: 5.4, nerve: 1.04, close: 1.2, slips: 0.2, board: false, own: 0.93 },
  { name: 'Ash', holds: 4.8, nerve: 1, close: 1.3, slips: 0.3, board: true, own: 0.31 },
  { name: 'Juno', holds: 4.5, nerve: 0.96, close: 1.6, slips: 0.4, board: false, own: 0.57 },
  { name: 'Moss', holds: 4.4, nerve: 0.88, close: 1.4, slips: 0.5, board: false, own: 0.74 },
  { name: 'Fern', holds: 4.3, nerve: 0.82, close: 1.9, slips: 0.6, board: true, own: 0.08 },
];
export const RIVALS = WHO.length;
export const NAMES = WHO.map((w) => w.name);
/** How good they all are: shares of the grip, the speed and the mistakes above. Set by trying them: near bronze, silver and gold. */
export const LEVELS = {
  easy: { holds: 0.8, nerve: 0.68, slips: 2 },
  medium: { holds: 0.8, nerve: 0.9, slips: 1 },
  hard: { holds: 1, nerve: 1.08, slips: 0.2 },
};
// Where they line up: metres down the run from the top, where the rider sets off, and to the right of the middle, which is
// left to the rider for as long as there is room. The last two are for a narrow run.
const PLACES = [[2, -3.2], [2, 3.2], [8, -3.4], [8, 3.4], [14, -3.2], [14, 3.2], [5, -5.6], [5, 5.6], [11, -5.8], [11, 5.8], [20, -2.6], [20, 2.6], [15, 0], [22, 0]];
const LANES = [0.75, 0.5, 0.62]; // shares of half the starting line's width at which they cross it, from the front row back
const ROOM = 1.1; // metres kept clear round each at the start
const FALLS = 0.3; // share of mistakes that end in the snow; the rest are turns begun too late
const LATE = [0.35, 0.9]; // seconds such a turn is late by
const WARY = 7; // metres behind someone at which they start to steer round them
const ASIDE = 1.5; // metres to the side at which someone is no longer in the way
const COAST = 2.5; // metres per second squared they brake with past the finish
const [STOPPED, OUT] = [1.2, 45]; // seconds of standing still before one walks back to the middle of the run, and of getting no nearer a gate before one gives up
const WALKS = 1.6; // metres per second
const BACK_ON = 14; // metres further down the run at which they may come out
const ALONG = 12; // metres per second, near enough for all, for working out who is ahead
const GONE = 14; // seconds after finishing at which one is out of the way

export class Rivals {
  /**
   * course: the gates. line: the middle of the run, first point at the top. mountain: {heightAt, touching, inset, snowAt}, as FreeSki
   * takes them. open(x, z): whether a spot is free. level: from LEVELS. random: 0 to 1.
   */
  constructor(course, line, { heightAt, touching, inset, snowAt }, open, level = 'medium', random = Math.random) {
    Object.assign(this, { line, open, level, random });
    this.clock = 0;
    this.mine = null; // when the rider finished, penalties and all
    const [start] = course;
    const places = PLACES.map(([down, across]) => {
      let [k, left] = [0, down];
      const far = () => Math.hypot(line[k + 1][0] - line[k][0], line[k + 1][1] - line[k][1]);
      while (k < line.length - 2 && left > far()) left -= far(), k++;
      const [dx, dz] = [(line[k + 1][0] - line[k][0]) / far(), (line[k + 1][1] - line[k][1]) / far()];
      return [line[k][0] + dx * left - dz * across, line[k][1] + dz * left + dx * across, Math.atan2(dx, -dz), Math.sign(across)];
    });
    const taken = [];
    this.people = [];
    WHO.forEach((person, i) => {
      const who = Object.fromEntries(Object.entries(person).map(([k, v]) => [k, v * LEVELS[level][k] || v]));
      const clear = places.findIndex((p) => open(p[0], p[1]) && [0, 1, 2, 3].every((k) => open(p[0] + ROOM * Math.cos((k * Math.PI) / 2), p[1] + ROOM * Math.sin((k * Math.PI) / 2))) && taken.every((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) > 2 * ROOM));
      if (clear < 0) return; // a narrow run has fewer
      const [[x, z, heading, side]] = places.splice(clear, 1);
      taken.push([x, z]);
      const skier = Object.assign(new FreeSki(heightAt, touching, inset, snowAt), { gear: GEAR[who.board ? 'board' : 'skis'], feel: FEEL.balanced });
      skier.start(x, z, heading, 2.5 + 0.5 * who.nerve);
      const pilot = new Pilot(skier, course, line, who.holds, who.close, open);
      // Over the starting line side by side, not all through its middle.
      const across = side * start.half * LANES[(i >> 1) % LANES.length];
      pilot.aims[0] = { x: start.x - start.dz * across, z: start.z + start.dx * across };
      this.people.push({ who, skier, pilot, late: 0, done: null, out: false, gate: -1, nearest: Infinity, waited: 0, still: 0, to: null, off: 0, brake: 0, own: who.own, board: who.board, i, room: 0.9, x, z, y: skier.y });
    });
  }

  /** Move everyone on. rider: {x, z, y}, to keep clear of. */
  step(dt, rider) {
    this.clock += dt;
    for (const p of this.people) {
      const { skier, pilot, who } = p;
      const { race } = pilot;
      let wants;
      if (race.state !== 'finished') {
        const g = race.gates[race.next];
        const far = Math.hypot(g.x - skier.x, g.z - skier.z);
        if (p.gate !== race.next || far < p.nearest - 2) [p.gate, p.nearest, p.waited] = [race.next, far, 0];
        else p.waited += dt;
        p.out ||= p.waited > OUT;
        p.still = skier.speed < 1 && !skier.fallen && this.clock > 2 ? p.still + dt : 0;
        if (p.still > STOPPED && !p.to) p.to = this.wayBack(p);
        if (p.to && !p.out) {
          this.walk(p, dt);
          continue;
        }
      }
      if (p.out) wants = { steer: 0, brake: 1, push: false };
      else if (race.state === 'finished') {
        // On past the line and to a stop, off to one side.
        wants = { steer: this.clock - p.done < 1.4 ? (p.i % 2 ? 0.35 : -0.35) : 0, brake: Math.min(1, COAST / 4), push: false };
        if (skier.speed < 1) wants = { steer: 0, brake: 1, push: false };
      } else {
        wants = pilot.think(dt);
        const dares = wants.most * who.nerve;
        Object.assign(wants, { brake: skier.speed > dares ? 1 : 0, push: skier.speed < dares - 2 });
        if (p.late > 0) {
          p.late -= dt;
          wants.steer *= 0.1;
        } else if (race.state === 'racing' && skier.speed > 6 && this.random() < (who.slips / 60) * dt) {
          if (this.random() < FALLS) skier.fall();
          else p.late = LATE[0] + (LATE[1] - LATE[0]) * this.random();
        }
        this.keepClear(p, wants, rider);
      }
      const [x, z] = [skier.x, skier.z];
      skier.step(dt, wants, [rider, ...this.people.filter((o) => o !== p && !this.gone(o))]);
      race.step(dt, x, z, skier.x, skier.z);
      if (race.state === 'finished') p.done ??= this.clock;
      p.brake += ((skier.fallen || skier.air ? 0 : wants.brake) - p.brake) * Math.min(1, dt * 6);
      Object.assign(p, { x: skier.x, z: skier.z, y: skier.y });
    }
  }

  /** Where to come back to the run from among the trees: the nearest point of its middle, or a little below, with a clear way there. */
  wayBack({ skier, pilot }) {
    const { line, open } = this;
    const away = (k) => Math.hypot(line[k][0] - skier.x, line[k][1] - skier.z);
    let near = pilot.along;
    for (let k = Math.max(0, near - 60); k < Math.min(line.length, near + 60); k++) if (away(k) < away(near)) near = k;
    let [best, fewest] = [near, Infinity];
    for (let k = near, gone = 0; k + 1 < line.length && gone < BACK_ON; k++) {
      gone += Math.hypot(line[k + 1][0] - line[k][0], line[k + 1][1] - line[k][1]);
      const far = Math.max(1, away(k));
      let shut = 0;
      for (let d = 1; d < far; d++) if (!open(skier.x + ((line[k][0] - skier.x) * d) / far, skier.z + ((line[k][1] - skier.z) * d) / far)) shut++;
      if (shut < fewest) [best, fewest] = [k, shut];
    }
    return best;
  }

  /** One step of the walk there, then off again down the run. */
  walk(p, dt) {
    const { skier, pilot } = p;
    const { line } = this;
    const [x, z] = [line[p.to][0] - skier.x, line[p.to][1] - skier.z];
    const far = Math.hypot(x, z);
    const [fromX, fromZ] = [skier.x, skier.z];
    if (far > 0.5) skier.start(skier.x + (x / far) * WALKS * dt, skier.z + (z / far) * WALKS * dt, Math.atan2(x, -z), 0);
    else {
      const [a, b] = [line[p.to], line[Math.min(line.length - 1, p.to + 4)]];
      skier.start(skier.x, skier.z, Math.atan2(b[0] - a[0], -(b[1] - a[1])), 2);
      Object.assign(pilot, { along: p.to, stuck: 0, round: 0 });
      [p.to, p.still] = [null, 0];
    }
    pilot.race.step(dt, fromX, fromZ, skier.x, skier.z);
    p.brake = 0;
    Object.assign(p, { x: skier.x, z: skier.z, y: skier.y });
  }

  /** Round whoever is just ahead and slower, on the side there is more room. */
  keepClear(p, wants, rider) {
    const { skier } = p;
    const [dx, dz] = [Math.sin(skier.going), -Math.cos(skier.going)];
    for (const o of [rider, ...this.people.filter((q) => !this.gone(q)).map((q) => q.skier)]) {
      if (o === skier) continue;
      const [x, z] = [o.x - skier.x, o.z - skier.z];
      const [ahead, right] = [x * dx + z * dz, z * dx - x * dz];
      if (ahead < 0.3 || ahead > WARY || Math.abs(right) > ASIDE) continue;
      if ((o.vx ?? 0) * dx + (o.vz ?? 0) * dz > skier.speed + 0.5) continue; // getting away anyway
      wants.steer = Math.max(-1, Math.min(1, wants.steer + (right > 0 ? -0.7 : 0.7) * (1 - ahead / WARY)));
      if (ahead < 2.5) wants.brake = Math.max(wants.brake, 0.6);
    }
  }

  /** Whether someone has finished and left, or given up. */
  gone(p) {
    return p.out || (p.done !== null && this.clock - p.done > GONE);
  }

  /** The rider crossed the finish, having missed so many gates. */
  finish(missed) {
    this.mine = this.clock + missed * PENALTY;
  }

  /** The clock when someone comes to the finish, penalties and all. Whoever is still on the way counts by how far they have to go. */
  comes({ x, z }, race, done) {
    let far = 0;
    if (done === null)
      for (let k = race.next; k < race.gates.length; k++) {
        const g = race.gates[k];
        far += Math.hypot(g.x - x, g.z - z);
        [x, z] = [g.x, g.z];
      }
    return (done ?? this.clock + far / ALONG) + race.missed * PENALTY;
  }

  /**
   * Everyone in the race, first one first: {name, i (which of NAMES, or -1 for the rider), time (theirs on their own clock, penalties
   * and all; null while on the way), out}. race: the rider's. Everyone set off together, so what counts is when each comes to the finish.
   */
  standings(race, rider) {
    const all = this.people.map((p) => ({ name: p.who.name, i: p.i, out: p.out, time: p.pilot.race.state === 'finished' ? p.pilot.race.total : null, comes: p.out ? Infinity : this.comes(p.skier, p.pilot.race, p.done) }));
    all.push({ name: 'You', i: -1, out: false, time: race.state === 'finished' ? race.total : null, comes: this.mine ?? this.comes(rider, race, null) });
    return all.sort((a, b) => a.comes - b.comes || a.i - b.i);
  }

  /** The rider's place, 1 for first. */
  place(race, rider) {
    return 1 + this.standings(race, rider).findIndex((p) => p.i < 0);
  }

  /** How each stands, for Skiers to draw: place, stance and style as people.js has them. */
  bodies(heightAt, dt) {
    return this.people.filter((p) => !this.gone(p)).map((p) => {
      const { skier: s, board } = p;
      const [dx, dz] = [Math.sin(s.heading) * 0.8, -Math.cos(s.heading) * 0.8];
      const [front, back] = [heightAt(s.x + dx, s.z + dz), heightAt(s.x - dx, s.z - dz)];
      const moving = Math.min(1, s.speed / 8);
      const lying = s.lying * s.side;
      const upright = 1 - s.lying;
      const aloft = s.air > 0.15;
      const bank = Math.atan(s.edge * 0.75) * moving * (aloft ? 0.25 : 1);
      p.off += (bank * 1.6 - p.off) * Math.min(1, dt * 3);
      p.nose = aloft ? (p.nose ?? 0) * Math.exp(-dt * 1.5) : Math.atan2(front - back, 1.6);
      return {
        who: p.i, own: p.own, board, x: s.x, z: s.z, v: s.speed, faces: s.heading, edge: s.edge, set: s.set, skid: s.skid, air: s.air,
        body: {
          place: [s.x, (s.air > 0 ? Math.max(s.y, (front + back) / 2) : (front + back) / 2) - 0.1 * s.lying, s.z, s.heading + (board ? p.brake * 1.15 * moving : 0)],
          stance: [p.nose, bank * upright + (lying * Math.PI) / 2, p.own, 1],
          style: [(0.24 + 0.3 * moving + Math.abs(bank) * 0.7 + p.brake * 0.25 + (aloft ? 0.3 : 0)) * upright, board ? 0 : p.brake * 0.12 * upright, p.off * 0.55 * upright, board ? 0 : moving * Math.max(-1, Math.min(1, p.off * 2.2)) * upright],
        },
      };
    });
  }
}
