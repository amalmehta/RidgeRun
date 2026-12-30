// Asks for the mountain at once, while the program that draws it is still on its way. load.js picks the pieces up from
// `early`, and fetches for itself whatever isn't here.
(() => {
  const base = new URL('data/', document.baseURI).href;
  const pieces = {}; // name: { got, bytes, onBytes }
  /** after: what to wait for before asking. */
  const ask = (name, priority, after = Promise.resolve()) => {
    const piece = (pieces[name] = { got: 0 });
    piece.bytes = after.then(() => fetch(`${base}${name}?v=2`, { priority })).then(async (r) => {
      if (!r.ok) throw new Error(`Could not load ${name} (${r.status})`);
      const parts = [];
      for (const from = r.body.getReader(); ; ) {
        const { done, value } = await from.read();
        if (done) return new Blob(parts).arrayBuffer();
        parts.push(value);
        piece.got += value.length;
        piece.onBytes?.(value.length);
      }
    });
    piece.bytes.catch(() => {}); // dealt with where it is waited for
    return piece.bytes;
  };
  window.early = { base, pieces };
  ask('terrain.json', 'high');
  const first = ['trails.json', 'lifts.json', 'sky.bin', 'far.height.bin', 'far.light.bin', 'mid.height.bin', 'mid.light.bin', 'cover.bin'];
  const second = ['trees.bin', 'town.bin', 'near.height.bin', 'near.light.bin'];
  const firsts = Promise.all(first.map((name) => ask(name, 'low')));
  // Listed now, though asked for later, so that nobody else asks for them meanwhile.
  for (const name of second) ask(name, 'low', firsts);
})();
