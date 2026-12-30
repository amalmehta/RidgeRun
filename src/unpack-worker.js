// Runs unpack.js in the background, and hands over what it made.
import { made as make } from './unpack.js';

/** The memory of every list in it, to hand over rather than copy. */
function buffers(thing, found = new Set()) {
  if (ArrayBuffer.isView(thing)) found.add(thing.buffer);
  else if (thing && typeof thing === 'object') for (const part of Object.values(thing)) buffers(part, found);
  return found;
}

self.onmessage = async ({ data: { early, ...job } }) => {
  self.early = early; // see fetched.js
  try {
    const made = await make(job, (bytes) => self.postMessage({ bytes }));
    self.postMessage({ made }, [...buffers(made)]);
  } catch (error) {
    self.postMessage({ error: String(error?.message ?? error) });
  }
};
