// One modal prompt at a time that a game system raises from outside any route: Daggerheart's
// armor and reaction prompts, answered on whatever tab the player has open. The frame mounts the
// host above every route and below the reconnect and mode-transition blockers. Prompts wait their
// turn first in, first out; one whose deadline passes while it waits resolves as "no answer"
// (undefined). Back and Escape do not close a prompt: it has explicit buttons.
import { node } from "./dom.mjs";

/**
 * @param {object} options
 * @param {object} options.scope                 The frame's scope; disposing it answers every prompt with undefined.
 * @param {object} options.commands              Passed to the renderers (localize, locale and so on).
 * @param {(kind: string) => Function | null} options.resolveRenderer
 *   The renderer for a prompt kind: `({ request, commands, scope, resolve, layer }) => Element`.
 * @param {() => void} [options.onChange]       Called when the host shows or hides (the Back layers follow it).
 * @param {() => number} [options.now]
 */
export function createSystemPromptHost({ scope, commands, resolveRenderer, onChange = () => {}, now = () => Date.now() }) {
  const element = node("div", { className: "ve-system-prompt-host", attrs: { hidden: true } });
  const waiting = [];
  let active = null;

  const sync = () => {
    const hidden = !active;
    if (element.hidden === hidden) return;
    element.hidden = hidden;
    try { onChange(); } catch (error) { console.error("Mobile Deck | System prompt visibility", error); }
  };

  const next = () => {
    while (!active && waiting.length) {
      const entry = waiting.shift();
      if (entry.settled) continue;
      const deadline = Number(entry.request?.deadline);
      if (Number.isFinite(deadline) && deadline <= now()) { entry.settle(undefined); continue; }
      mount(entry);
    }
    sync();
  };

  const mount = (entry) => {
    const render = resolveRenderer(entry.request?.kind);
    if (typeof render !== "function" || scope.disposed) { entry.settle(undefined); return; }
    active = entry;
    const promptScope = scope.child(`system-prompt:${entry.request.kind}`);
    entry.scope = promptScope;
    const layer = node("div", {
      className: "ve-currency-editor-layer ve-item-delete-layer ve-system-prompt-layer",
      attrs: { role: "presentation" },
      dataset: { promptKind: String(entry.request.kind) }
    });
    promptScope.listen(layer, "keydown", (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation?.();
    });
    promptScope.own(() => layer.remove());
    try {
      layer.append(render({ request: entry.request, commands, scope: promptScope, resolve: entry.settle, layer }));
    } catch (error) {
      console.error("Mobile Deck | A system prompt could not be drawn", error);
      entry.settle(undefined);
      return;
    }
    if (!entry.settled) element.append(layer);
  };

  /**
   * Show a prompt and resolve with its answer, or undefined when it is not answered: the deadline
   * passed while it waited, `signal` aborted, no renderer knows its kind, or the frame closed.
   * @param {{ kind: string, deadline?: number }} request
   * @param {{ signal?: AbortSignal }} [options]
   */
  const show = (request, { signal } = {}) => new Promise((resolve) => {
    const entry = { request, settled: false, scope: null, settle: null };
    entry.settle = (value) => {
      if (entry.settled) return;
      entry.settled = true;
      signal?.removeEventListener?.("abort", abort);
      resolve(value);
      if (active === entry) {
        active = null;
        entry.scope?.dispose();
        next();
      } else {
        const index = waiting.indexOf(entry);
        if (index >= 0) waiting.splice(index, 1);
      }
    };
    const abort = () => entry.settle(undefined);
    if (scope.disposed || signal?.aborted) { entry.settle(undefined); return; }
    signal?.addEventListener?.("abort", abort, { once: true });
    waiting.push(entry);
    next();
  });

  scope.own(() => {
    for (const entry of [...waiting, ...(active ? [active] : [])]) entry.settle(undefined);
    element.remove();
  });

  return Object.freeze({
    element,
    show,
    /** How many prompts are open or waiting. */
    get size() { return waiting.length + (active ? 1 : 0); }
  });
}
