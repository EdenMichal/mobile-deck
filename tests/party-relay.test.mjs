// The system-neutral GM relay (src/foundry/party-relay.mjs): registration, the GM answering itself,
// no GM online with and without an offline path, a GM that never answers, and errors that travel
// back as locale keys. Run: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { answerSafely, registerRelay, relay, relayError } from "../src/foundry/party-relay.mjs";

const gm = { id: "gm", isGM: true };
const player = { id: "p1", isGM: false };
const offlineError = () => relayError("VEMOBILE.Test", "GM_OFFLINE", "NoGm", "A GM needs to be online.");
const failedError = cause => relayError("VEMOBILE.Test", "RELAY_FAILED", "Relay", "The GM's client did not answer.", {}, cause);

test("every client registers the query, and the handler receives the asking user", async () => {
  const config = { queries: {} };
  const seen = [];
  assert.equal(registerRelay("mobile-deck.test", (data, user) => { seen.push([data, user]); return { ok: true, result: 1 }; }, { config }), true);
  assert.deepEqual(await config.queries["mobile-deck.test"]({ a: 1 }, { user: player }), { ok: true, result: 1 });
  assert.deepEqual(seen, [[{ a: 1 }, player]]);
  assert.equal(registerRelay("x", () => {}, { config: {} }), false, "no CONFIG.queries");
});

test("the GM's own client answers itself without a query", async () => {
  const asked = [];
  const game = { user: gm, users: { activeGM: { ...gm, isSelf: true, query: async () => asked.push("query") } } };
  const result = await relay("q", { n: 1 }, { game, answerHere: async data => ({ ok: true, result: { doubled: data.n * 2 } }), errors: { offline: offlineError, failed: failedError } });
  assert.deepEqual(result, { doubled: 2 });
  assert.ok(Object.isFrozen(result));
  assert.deepEqual(asked, []);
});

test("a player's client asks the active GM, with a timeout", async () => {
  const calls = [];
  const game = { user: player, users: { activeGM: { ...gm, isSelf: false, query: async (name, data, options) => { calls.push([name, data, options]); return { ok: true, result: { moved: 2 } }; } } } };
  assert.deepEqual(await relay("q", { n: 1 }, { game, answerHere: () => assert.fail("not the GM"), errors: { offline: offlineError, failed: failedError } }), { moved: 2 });
  assert.deepEqual(calls, [["q", { n: 1 }, { timeout: 30000 }]]);
});

test("no GM online: refuse before asking, or run the offline path when there is one", async () => {
  const game = { user: player, users: { activeGM: null } };
  await assert.rejects(relay("q", {}, { game, errors: { offline: offlineError, failed: failedError } }), error => error.code === "GM_OFFLINE" && /GM needs/.test(error.message));
  assert.deepEqual(await relay("q", {}, { game, offline: async () => ({ ok: true, result: { local: true } }), errors: { offline: offlineError, failed: failedError } }), { local: true });
});

test("a GM that does not answer, or answers with nothing, is a relay failure", async () => {
  const timeout = { user: player, users: { activeGM: { ...gm, isSelf: false, query: async () => { throw new Error("timed out"); } } } };
  await assert.rejects(relay("q", {}, { game: timeout, errors: { offline: offlineError, failed: failedError } }), error => error.code === "RELAY_FAILED" && error.cause?.message === "timed out");
  const empty = { user: player, users: { activeGM: { ...gm, isSelf: false, query: async () => undefined } } };
  await assert.rejects(relay("q", {}, { game: empty, errors: { offline: offlineError, failed: failedError } }), error => error.code === "RELAY_FAILED");
});

test("an error from the GM comes back as its key, fallback and data, and is localized here", async () => {
  const previous = globalThis.game;
  const answer = await answerSafely(async () => { throw relayError("VEMOBILE.Test", "STALE_STATE", "Gone", "{item} is gone.", { item: "Rope", count: 2 }); });
  assert.deepEqual(answer, { ok: false, code: "STALE_STATE", key: "VEMOBILE.Test.Gone", fallback: "{item} is gone.", data: { item: "Rope", count: 2 } });
  const game = { user: player, users: { activeGM: { ...gm, isSelf: false, query: async () => structuredClone(answer) } } };
  await assert.rejects(relay("q", {}, { game, errors: { offline: offlineError, failed: failedError } }), error => error.code === "STALE_STATE" && error.message === "Rope is gone." && error.name === "CommandError");
  globalThis.game = previous;
});

test("an unexpected error keeps its reason under the caller's failure key", async () => {
  const quiet = console.error;
  console.error = () => {};
  try {
    const answer = await answerSafely(async () => { throw new Error("database locked"); }, { key: "VEMOBILE.Test.MoveFailed", fallback: "The move could not be finished: {reason}" });
    assert.deepEqual(answer, { ok: false, code: "COMMAND_FAILED", key: "VEMOBILE.Test.MoveFailed", fallback: "The move could not be finished: {reason}", data: { reason: "database locked" } });
    assert.deepEqual(await answerSafely(async () => ({ moved: 1 })), { ok: true, result: { moved: 1 } });
  } finally { console.error = quiet; }
});
