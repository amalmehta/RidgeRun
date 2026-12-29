// Which mapped runs can be ridden: the named ones, from the top, as far as the detailed snow reaches.
import { curveThrough, resample } from './path.js';

export const INSIDE = 65; // metres in from the edge of the detailed snow, so that a skier is never stopped on the run
const WORTH_IT = 250; // metres; shorter pieces aren't offered
const CLOSE = 25; // metres between points kept
const CREST = 100; // metres from the mapped top in which to look for the highest spot, where the run then starts
export const DIFFICULTY = { novice: 'green', easy: 'green', intermediate: 'blue', advanced: 'black', expert: 'black' };

/** Every named run, once each: {name, colour, line, length, drop}. The run the page is about comes first, then green, blue and black. */
export function listRuns(trails, near, heightAt) {
  const found = new Map();
  const offer = (name, level, line) => {
    const { points } = resample(curveThrough(line), 5);
    if (heightAt(...points[0]) < heightAt(...points.at(-1))) points.reverse();
    let [from, to, start] = [0, 0, 0];
    for (let i = 0; i <= points.length; i++)
      if (i === points.length || near.inset(...points[i]) < INSIDE) {
        if (i - start > to - from) [from, to] = [start, i];
        start = i + 1;
      }
    // A line can be mapped from just below a crest, and nobody can pole up a steep bank from a standing start.
    let crest = from;
    for (let i = from; i < Math.min(to, from + CREST / 5); i++) if (heightAt(...points[i]) > heightAt(...points[crest])) crest = i;
    const inside = points.slice(crest, to);
    const length = (inside.length - 1) * 5;
    if (length < WORTH_IT || length <= (found.get(name)?.length ?? 0)) return;
    const every = Math.round(CLOSE / 5);
    const kept = inside.filter((_, i) => i % every === 0 && i < inside.length - 2);
    kept.push(inside.at(-1));
    found.set(name, { name, colour: DIFFICULTY[level] ?? 'black', line: kept, length, drop: heightAt(...inside[0]) - heightAt(...inside.at(-1)) });
  };
  for (const run of trails.runs) if (run.name && run.name !== 'Ridge Run' && run.level && run.line.length > 1) offer(run.name, run.level, run.line);
  const order = ['green', 'blue', 'black'];
  const rest = [...found.values()].filter((r) => r.drop > 20).sort((a, b) => order.indexOf(a.colour) - order.indexOf(b.colour) || a.name.localeCompare(b.name));
  // The page's own run is kept exactly as mapped.
  const { points, length } = resample(curveThrough(trails.ridgeRun), 5);
  return [{ name: 'Ridge Run', colour: 'blue', line: trails.ridgeRun, length, drop: heightAt(...points[0]) - heightAt(...points.at(-1)) }, ...rest];
}
