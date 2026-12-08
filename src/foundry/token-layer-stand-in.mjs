// With the map off, Foundry never builds the canvas layers, so canvas.tokens is undefined.
// Modules that wrap Combat#nextTurn (Monk's Combat Details, for one) read canvas.tokens before
// they hand over to Foundry, and that throws on a phone: the turn never ends.
//
// While a turn action runs, give the canvas an empty token layer to read: no tokens, none
// controlled. It is taken away again when the action settles. A client with the map on already
// has its real layer and is left alone.
const STAND_IN = Object.freeze({
  placeables: Object.freeze([]),
  controlled: Object.freeze([]),
  ownedTokens: Object.freeze([]),
  objects: null,
  active: false,
  get() { return undefined; },
  releaseAll() { return 0; }
});

const holders = new WeakMap();

/** Run `action` with an empty token layer on a canvas that has none, then remove it. */
export async function withTokenLayerStandIn(canvas, action) {
  if (!canvas || typeof canvas !== "object") return action();
  const held = holders.get(canvas) ?? 0;
  if (!held) {
    if (canvas.tokens !== undefined && canvas.tokens !== null) return action();
    try { Object.defineProperty(canvas, "tokens", { value: STAND_IN, configurable: true, enumerable: false, writable: false }); }
    catch { return action(); }
  }
  holders.set(canvas, held + 1);
  try {
    return await action();
  } finally {
    const left = (holders.get(canvas) ?? 1) - 1;
    if (left > 0) holders.set(canvas, left);
    else {
      holders.delete(canvas);
      // Foundry may have built its real layer meanwhile; only the stand-in is removed.
      try { if (Object.getOwnPropertyDescriptor(canvas, "tokens")?.value === STAND_IN) delete canvas.tokens; }
      catch { /* a sealed canvas keeps the empty layer, which reads the same as none */ }
    }
  }
}
