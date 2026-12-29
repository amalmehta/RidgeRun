// Runs unpack.js in the background, and hands over what it made.
import { unpackTier } from './unpack.js';

self.onmessage = async ({ data }) => {
  try {
    const made = await unpackTier(data, (bytes) => self.postMessage({ bytes }));
    const { heights, light, sunny, slopes, bumpy } = made;
    self.postMessage({ made }, [heights, light, sunny, slopes, bumpy?.share].filter(Boolean).map((a) => a.buffer));
  } catch (error) {
    self.postMessage({ error: String(error?.message ?? error) });
  }
};
