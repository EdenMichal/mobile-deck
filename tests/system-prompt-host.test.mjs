// The frame's system prompt host: one prompt at a time, first in first out, no Back or Escape
// close, and every prompt answered (undefined when nobody answers). Run: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { createScope, element, fire } from "./fixtures/fake-dom.mjs";

const { createSystemPromptHost } = await import("../src/ui/system-prompt-host.mjs");
const { createVeBackDispatcher } = await import("../src/ui/ve-back-dispatcher.mjs");
const { veCloseWatcherLayers } = await import("../src/ui/ve-close-watcher-back.mjs");

function host({ now = () => 1000, renderers = {} } = {}) {
  const scope = createScope();
  const drawn = [];
  const changes = [];
  const prompts = createSystemPromptHost({
    scope,
    commands: { localize: key => key },
    now,
    onChange: () => changes.push(prompts.element.hidden),
    resolveRenderer: kind => renderers[kind] ?? (kind === "plain" ? ({ request, resolve, layer }) => {
      drawn.push({ request, resolve, layer });
      return element("section");
    } : null)
  });
  return { scope, prompts, drawn, changes };
}

test("a prompt shows above the routes and resolves with its answer", async () => {
  const { prompts, drawn, changes } = host();
  assert.equal(prompts.element.hidden, true);
  const answer = prompts.show({ kind: "plain", id: 1 });
  assert.equal(prompts.element.hidden, false);
  assert.equal(drawn.length, 1);
  const layer = prompts.element.childNodes[0];
  assert.ok(layer.classList.contains("ve-system-prompt-layer"));
  assert.equal(layer.dataset.promptKind, "plain");
  drawn[0].resolve({ ok: true });
  assert.deepEqual(await answer, { ok: true });
  assert.equal(prompts.element.hidden, true);
  assert.equal(prompts.element.childNodes.length, 0, "the layer is removed");
  assert.deepEqual(changes, [false, true]);
});

test("prompts wait their turn, first in first out", async () => {
  const { prompts, drawn } = host();
  const first = prompts.show({ kind: "plain", id: 1 });
  const second = prompts.show({ kind: "plain", id: 2 });
  assert.equal(drawn.length, 1);
  assert.equal(prompts.size, 2);
  drawn[0].resolve("one");
  assert.equal(await first, "one");
  assert.equal(drawn.length, 2);
  assert.equal(drawn[1].request.id, 2);
  drawn[1].resolve("two");
  assert.equal(await second, "two");
  assert.equal(prompts.size, 0);
});

test("a prompt whose deadline passed while it waited is never shown", async () => {
  let clock = 1000;
  const { prompts, drawn } = host({ now: () => clock });
  const first = prompts.show({ kind: "plain", id: 1 });
  const late = prompts.show({ kind: "plain", id: 2, deadline: 5000 });
  const third = prompts.show({ kind: "plain", id: 3, deadline: 90000 });
  clock = 6000;
  drawn[0].resolve("one");
  await first;
  assert.equal(await late, undefined);
  assert.equal(drawn.length, 2);
  assert.equal(drawn[1].request.id, 3);
  drawn[1].resolve("three");
  assert.equal(await third, "three");
});

test("an aborted signal closes the open prompt or drops a waiting one", async () => {
  const { prompts, drawn } = host();
  const open = new AbortController();
  const waiting = new AbortController();
  const first = prompts.show({ kind: "plain", id: 1 }, { signal: open.signal });
  const second = prompts.show({ kind: "plain", id: 2 }, { signal: waiting.signal });
  waiting.abort();
  assert.equal(await second, undefined);
  open.abort();
  assert.equal(await first, undefined);
  assert.equal(drawn.length, 1, "the dropped prompt is never drawn");
  assert.equal(prompts.element.hidden, true);
  const already = new AbortController();
  already.abort();
  assert.equal(await prompts.show({ kind: "plain" }, { signal: already.signal }), undefined);
});

test("an unknown kind, a failing renderer or a closed frame answers undefined", async () => {
  const { scope, prompts, drawn } = host({ renderers: { broken: () => { throw new Error("boom"); } } });
  const error = console.error;
  console.error = () => {};
  try {
    assert.equal(await prompts.show({ kind: "nothing" }), undefined);
    assert.equal(await prompts.show({ kind: "broken" }), undefined);
  } finally { console.error = error; }
  const open = prompts.show({ kind: "plain" });
  const waiting = prompts.show({ kind: "plain" });
  scope.dispose();
  assert.equal(await open, undefined);
  assert.equal(await waiting, undefined);
  assert.equal(drawn.length, 1);
  assert.equal(await prompts.show({ kind: "plain" }), undefined, "nothing opens once the frame is gone");
});

test("Escape does not close a prompt, and Back is held while one is open", async () => {
  const { prompts, drawn } = host();
  const answer = prompts.show({ kind: "plain" });
  const event = await fire(prompts.element.childNodes[0], "keydown", { key: "Escape" });
  assert.equal(event.defaultPrevented, true);
  const calls = [];
  const dispatcher = createVeBackDispatcher({
    getState: () => ({ route: "combat" }),
    commands: { returnToCharacter: () => calls.push("home") },
    blocked: () => !prompts.element.hidden
  });
  assert.equal(dispatcher.back(), "blocked");
  assert.deepEqual(calls, []);
  drawn[0].resolve("done");
  await answer;
  assert.equal(dispatcher.back(), "character-home");
  // Without the option the dispatcher behaves as before.
  assert.equal(createVeBackDispatcher({ getState: () => ({ route: "combat" }), commands: { returnToCharacter() {} } }).peek(), "character-home");
  assert.deepEqual(veCloseWatcherLayers({ route: "combat" }, { nativeLayers: ["system-prompt"] }), ["route:combat", "system-prompt"]);
});
