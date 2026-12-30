// Fetches the mountain in two goes: first what the far view needs, then the fine ground, trees and town round the
// run. So the first picture comes after a little over half of the download.
import { bumpiness } from './moguls.js';
import { Terrain, Tier } from './terrain-data.js';
import { fetched, gathered } from './fetched.js';
import { made, needs } from './unpack.js';

/** Does a job in the background, or here if the browser won't allow that. */
function unpack(job, onBytes) {
  const here = (onBytes) => made(job, onBytes);
  let worker;
  try {
    worker = new Worker(new URL('./unpack-worker.js', import.meta.url), { type: 'module' });
  } catch {
    return here(onBytes);
  }
  return new Promise((done, fail) => {
    worker.onmessage = ({ data: { bytes, made, error } }) => {
      if (bytes) return onBytes?.(bytes);
      worker.terminate();
      if (made) done(made);
      else if (job.forest) here().then(done, fail); // short of memory, perhaps; the page may have more
      else fail(new Error(error));
    };
    // The worker itself couldn't start.
    worker.onerror = () => {
      worker.terminate();
      here().then(done, fail);
    };
    // It starts up while its files are still arriving.
    gathered(job.base, needs(job), onBytes).then((early) => worker.postMessage({ ...job, early }));
  });
}

/**
 * Starts loading the ground. `blank` is the terrain with nothing in it yet but its sizes. `terrain` is the same one, once it is as good as
 * the two coarser tiers make it; `arrived` settles when all their bytes are in. `refine()` then fetches the fine tier, and gives back a function that puts it in place.
 */
export async function loadGround(base, onProgress) {
  const response = await fetched(`${base}terrain.json`);
  if (!response.ok) throw new Error('Could not load the terrain description');
  const meta = await response.json();
  const [near, ...wide] = meta.tiers;
  const total = wide.reduce((sum, t) => sum + t.bytes, 0);
  let got = 0;
  let all;
  const arrived = new Promise((done) => (all = done));
  const count = (n) => {
    got += n;
    onProgress?.(Math.min(1, got / total));
    if (got >= total) all();
  };
  const fill = (tier, { bumpy, ...made }) => {
    Object.assign(tier, made);
    if (bumpy) {
      tier.bumpy = bumpy;
      tier.bumpyAt = bumpiness(tier);
    }
    return tier;
  };
  const tiers = meta.tiers.map((info) => new Tier(info));
  const [fine] = tiers;
  const blank = new Terrain(meta, tiers);
  const terrain = Promise.all(wide.map(async (info, k) => fill(tiers[k + 1], await unpack({ base, info }, count)))).then(() => blank);
  terrain.then(all, all); // in case the sizes listed are ever wrong
  return {
    blank,
    arrived,
    terrain,
    refine: async () => {
      const made = await unpack({ base, info: near, moguls: true });
      return () => fill(fine, made);
    },
    /** The forest, all but its heights. cover: the unzipped tree-cover map. */
    sow: (cover, lifts) => unpack({ base, forest: { cover, lifts, near, far: wide.at(-1) } }),
  };
}
