// Data files, from public/early.js if it already asked for them, or else from the network.

const early = (url) => {
  const { base, pieces } = globalThis.early ?? {};
  return base && url.startsWith(base) ? pieces[url.slice(base.length)] : undefined;
};

/** What has been asked for early of these files, once it is all here, in the form the background worker takes. onBytes: told of every piece that arrives. */
export async function gathered(base, names, onBytes) {
  const pieces = {};
  await Promise.all(names.map(async (name) => {
    const piece = early(base + name);
    if (!piece) return;
    if (piece.got) onBytes?.(piece.got);
    piece.onBytes = onBytes;
    // If it failed, the worker tries again.
    await piece.bytes.then((bytes) => (pieces[name] = { bytes }), () => {});
  }));
  return { base, pieces, counted: true };
}

/** Whether gathered() has already told of this file's pieces. */
export const counted = (url) => Boolean(globalThis.early?.counted && early(url));

/** A file as a Response. */
export async function fetched(url) {
  const bytes = await Promise.resolve(early(url)?.bytes).catch(() => null);
  return bytes ? new Response(bytes) : fetch(url);
}

/** The early files are all in use; let the memory go. */
export const letGo = () => globalThis.early && (globalThis.early.pieces = {});
