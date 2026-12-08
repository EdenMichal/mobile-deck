// Daggerheart's spotlight: the row and combat fields, a player's ask, and the GM's hand-over and
// clear, natively through the combat tracker where it is safe and with plain updates otherwise.
// Run: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { createFoundryCombatGateway } from "../src/foundry/combat-gateway.mjs";
import { daggerheartIntegration } from "../src/foundry/systems/daggerheart/integration.mjs";
import {
  clearSpotlight, giveSpotlight, requestSpotlight, spotlightCombatFields, spotlightCombatantFields, spotlightControlFields, spotlightRequests
} from "../src/foundry/systems/daggerheart/spotlight.mjs";

const player = { id: "player1", isGM: false };
const gm = { id: "gm1", isGM: true };

function combatant(id, { name = id, npc = false, owner = "player1", requesting = false, index = 0, tokens = 3, log } = {}) {
  return {
    id, name, isNPC: npc, visible: true, players: [],
    system: { spotlight: { requesting, requestOrderIndex: index }, actionTokens: tokens },
    testUserPermission: (user, level) => level === "OWNER" && (user.isGM || user.id === owner),
    async update(changes) { log?.push({ id, changes }); }
  };
}

// Characters sort before adversaries, each by name (documents/combat.mjs:10-18).
function fakeCombat({ turn = null, started = true, round = 4, entries } = {}) {
  const log = [];
  const list = entries?.(log) ?? [
    combatant("c-wren", { name: "Wren", log }),
    combatant("c-ash", { name: "Ash", owner: "player2", log }),
    combatant("c-wolf", { name: "Dire Wolf", npc: true, owner: "", log })
  ];
  const sort = (a, b) => Number(a.isNPC) - Number(b.isNPC) || a.name.localeCompare(b.name);
  const turns = [...list].sort(sort);
  const combat = {
    id: "combat1", active: true, started, round, turn, scene: { id: "sceneA" },
    combatants: new Map(list.map(entry => [entry.id, entry])), turns,
    get combatant() { return Number.isInteger(this.turn) ? this.turns[this.turn] : null; },
    log,
    canUserModify: (user) => user.isGM,
    _sortCombatants: sort,
    async update(changes) { log.push({ id: "combat1", changes }); }
  };
  return combat;
}

const settingsGame = ({ queue = false, tokens = null, version = "2.2.1", user = player } = {}) => ({
  user, system: { id: "daggerheart", version },
  settings: { get(scope, key) {
    if (scope !== "daggerheart") return undefined;
    if (key === "SpotlightRequestQueue") return queue;
    if (key === "VariantRules") return { actionTokens: { enabled: tokens !== null, tokens: tokens ?? 3 } };
    return undefined;
  } }
});

test("requests are numbered in the order they were made, unnumbered ones last", () => {
  const combat = fakeCombat({ entries: log => [
    combatant("c-a", { name: "A", requesting: true, index: 4, log }),
    combatant("c-b", { name: "B", requesting: true, index: 2, log }),
    combatant("c-c", { name: "C", requesting: true, index: 0, log }),
    combatant("c-d", { name: "D", log })
  ] });
  assert.deepEqual(spotlightRequests(combat).map(entry => entry.id), ["c-b", "c-a", "c-c"]);
  const game = settingsGame();
  assert.deepEqual(combat.turns.map(entry => spotlightCombatantFields(entry, player, combat, game).spotlightRequestOrder), [2, 1, 3, 0]);
});

test("a request writes both fields, one above the highest character's index, and a cancel clears both", async () => {
  const combat = fakeCombat({ entries: log => [
    combatant("c-wren", { name: "Wren", log }),
    combatant("c-ash", { name: "Ash", requesting: true, index: 3, owner: "player2", log }),
    // An adversary's stale index does not count; the native handler looks at characters only.
    combatant("c-wolf", { name: "Wolf", npc: true, index: 9, log })
  ] });
  const wren = combat.combatants.get("c-wren");
  assert.deepEqual(await requestSpotlight(combat, wren, true), { changed: true });
  assert.deepEqual(combat.log, [{ id: "c-wren", changes: { "system.spotlight": { requesting: true, requestOrderIndex: 4 } } }]);
  combat.log.length = 0;
  const ash = combat.combatants.get("c-ash");
  await requestSpotlight(combat, ash, false);
  assert.deepEqual(combat.log, [{ id: "c-ash", changes: { "system.spotlight": { requesting: false, requestOrderIndex: 0 } } }]);
});

test("the first request is index 1, and asking again or cancelling twice writes nothing", async () => {
  const combat = fakeCombat();
  const wren = combat.combatants.get("c-wren");
  await requestSpotlight(combat, wren, true);
  assert.deepEqual(combat.log.at(-1).changes, { "system.spotlight": { requesting: true, requestOrderIndex: 1 } });
  wren.system.spotlight = { requesting: true, requestOrderIndex: 1 };
  combat.log.length = 0;
  assert.deepEqual(await requestSpotlight(combat, wren, true), { changed: false });
  wren.system.spotlight = { requesting: false, requestOrderIndex: 0 };
  assert.deepEqual(await requestSpotlight(combat, wren, false), { changed: false });
  assert.deepEqual(combat.log, []);
  // An ask with index 0 never reaches the GM's queue, so asking again gives it a number.
  wren.system.spotlight = { requesting: true, requestOrderIndex: 0 };
  await requestSpotlight(combat, wren, true);
  assert.deepEqual(combat.log, [{ id: "c-wren", changes: { "system.spotlight": { requesting: true, requestOrderIndex: 1 } } }]);
  await assert.rejects(requestSpotlight(combat, wren, "yes"), { code: "INVALID_INPUT" });
});

test("the holder cannot ask for the spotlight but can withdraw a leftover ask", async () => {
  const combat = fakeCombat({ turn: 1 });
  const wren = combat.turns[1];
  assert.equal(wren.id, "c-wren");
  await assert.rejects(requestSpotlight(combat, wren, true), { code: "STALE_VALUE", message: "This character already has the spotlight." });
  const game = settingsGame();
  assert.equal(spotlightCombatantFields(wren, player, combat, game).canRequestSpotlight, false);
  wren.system.spotlight = { requesting: true, requestOrderIndex: 2 };
  assert.equal(spotlightCombatantFields(wren, player, combat, game).canRequestSpotlight, true);
  await requestSpotlight(combat, wren, false);
  assert.deepEqual(combat.log, [{ id: "c-wren", changes: { "system.spotlight": { requesting: false, requestOrderIndex: 0 } } }]);
});

test("only the owner may ask, never for an adversary, never the GM and only once combat has started", () => {
  const combat = fakeCombat();
  const game = settingsGame();
  const can = (id, user, target = combat) => spotlightCombatantFields(target.combatants.get(id), user, target, game).canRequestSpotlight;
  assert.equal(can("c-wren", player), true);
  assert.equal(can("c-ash", player), false, "someone else's character");
  assert.equal(can("c-wolf", player), false, "an adversary");
  assert.equal(can("c-wren", gm), false, "the GM gives the spotlight instead");
  assert.equal(can("c-wren", player, fakeCombat({ started: false })), false, "not started");
});

test("action tokens show only while the variant rule is on, and never for adversaries", () => {
  const combat = fakeCombat();
  const tokens = game => combat.turns.map(entry => spotlightCombatantFields(entry, player, combat, game).actionTokens);
  assert.deepEqual(tokens(settingsGame()), [null, null, null]);
  combat.combatants.get("c-ash").system.actionTokens = 1;
  combat.combatants.get("c-wren").system.actionTokens = 9;
  assert.deepEqual(tokens(settingsGame({ tokens: 3 })), [1, 3, null], "clamped to the allowance");
  assert.deepEqual(spotlightCombatFields(combat, settingsGame({ tokens: 3, queue: true })), { spotlight: { holderId: "", requestQueue: true, actionTokens: 3 } });
  assert.deepEqual(spotlightCombatFields(fakeCombat({ turn: 2 }), settingsGame()), { spotlight: { holderId: "c-wolf", requestQueue: false, actionTokens: null } });
  // Settings that cannot be read are left out, not thrown.
  const broken = { user: player, settings: { get() { throw new Error("not registered"); } } };
  assert.deepEqual(spotlightCombatFields(combat, broken), { spotlight: { holderId: "", requestQueue: false, actionTokens: null } });
});

test("the GM may give the spotlight once combat has started, and clear it while someone holds it", () => {
  assert.deepEqual(spotlightControlFields(fakeCombat(), settingsGame({ user: gm })), { canGiveSpotlight: true, canClearSpotlight: false });
  assert.deepEqual(spotlightControlFields(fakeCombat({ turn: 0 }), settingsGame({ user: gm })), { canGiveSpotlight: true, canClearSpotlight: true });
  assert.deepEqual(spotlightControlFields(fakeCombat({ started: false }), settingsGame({ user: gm })), { canGiveSpotlight: false, canClearSpotlight: false });
  assert.deepEqual(spotlightControlFields(fakeCombat({ turn: 0 }), settingsGame()), { canGiveSpotlight: false, canClearSpotlight: false });
  assert.deepEqual(spotlightControlFields(null, settingsGame({ user: gm })), { canGiveSpotlight: false, canClearSpotlight: false });
});

function fakeTracker(combat) {
  const calls = [];
  return { calls, viewed: combat, async setCombatantSpotlight(id) { calls.push(["setCombatantSpotlight", id]); }, async clearTurn() { calls.push(["clearTurn"]); } };
}

test("giving and clearing go through the system's tracker when it is supported and views this combat", async () => {
  const combat = fakeCombat({ turn: 0 });
  const tracker = fakeTracker(combat);
  const game = settingsGame({ user: gm });
  assert.deepEqual(await giveSpotlight(combat, combat.combatants.get("c-wren"), { game, ui: { combat: tracker } }), { native: true });
  assert.deepEqual(await clearSpotlight(combat, { game, ui: { combat: tracker } }), { native: true });
  assert.deepEqual(tracker.calls, [["setCombatantSpotlight", "c-wren"], ["clearTurn"]]);
  assert.deepEqual(combat.log, [], "the tracker writes, not us");
});

test("otherwise the spotlight moves with plain updates: the turn in the system's order, a new round, the ask reset", async () => {
  for (const [label, game, viewed] of [
    ["an unchecked system version", settingsGame({ user: gm, version: "2.3.0" }), "same"],
    ["a tracker viewing another combat", settingsGame({ user: gm }), "other"],
    ["no tracker", settingsGame({ user: gm }), "none"]
  ]) {
    const combat = fakeCombat({ entries: log => [
      combatant("c-wren", { name: "Wren", requesting: true, index: 2, log }),
      combatant("c-ash", { name: "Ash", log }),
      combatant("c-wolf", { name: "Dire Wolf", npc: true, log })
    ] });
    const tracker = viewed === "none" ? null : fakeTracker(viewed === "same" ? combat : fakeCombat());
    const ui = { combat: tracker };
    assert.deepEqual(await giveSpotlight(combat, combat.combatants.get("c-wren"), { game, ui }), { native: false }, label);
    assert.deepEqual(combat.log, [
      { id: "combat1", changes: { turn: 1, round: 5 } },
      { id: "c-wren", changes: { "system.spotlight": { requesting: false, requestOrderIndex: 0 } } }
    ], label);
    combat.turn = 1;
    combat.log.length = 0;
    assert.deepEqual(await clearSpotlight(combat, { game, ui }), { native: false }, label);
    assert.deepEqual(combat.log, [{ id: "combat1", changes: { turn: null, round: 5 } }], label);
    assert.deepEqual(tracker?.calls ?? [], [], label);
  }
});

test("giving the spotlight to its holder or clearing it from nobody is refused, since the native calls toggle", async () => {
  const combat = fakeCombat({ turn: 1 });
  const tracker = fakeTracker(combat);
  const ui = { combat: tracker };
  const game = settingsGame({ user: gm });
  await assert.rejects(giveSpotlight(combat, combat.combatants.get("c-wren"), { game, ui }), { code: "STALE_VALUE" });
  await assert.rejects(clearSpotlight(fakeCombat(), { game, ui }), { code: "STALE_VALUE", message: "Nobody has the spotlight." });
  assert.deepEqual(tracker.calls, []);
});

// ---- Through the combat gateway ----

function gatewayFor(combat, user, { mobile = true } = {}) {
  const game = { ...settingsGame({ user }), combat: null, combats: [combat], world: { id: "world1" }, scenes: { current: undefined } };
  const tracker = fakeTracker(combat);
  const gateway = createFoundryCombatGateway({
    getGame: () => game, getCanvas: () => ({ ready: false, scene: null }), getUi: () => ({ combat: tracker }),
    isMobileActive: () => mobile, getLifecycleToken: () => "life1", systemIntegration: daggerheartIntegration
  });
  return { gateway, game, tracker };
}
const session = (user) => ({ worldId: "world1", userId: user.id, connectionGeneration: 0 });
const gmRequest = (controls, extra = {}) => ({
  ...session(gm), lifecycleToken: "life1", combatId: controls.combatId, combatInstanceRevision: controls.combatInstanceRevision,
  round: controls.round, turn: controls.turn, currentCombatantId: controls.currentCombatantId, ...extra
});

test("a player asks for the spotlight through the gateway, for their own character only", async () => {
  const combat = fakeCombat();
  const { gateway } = gatewayFor(combat, player);
  const snapshot = gateway.snapshot();
  assert.deepEqual(snapshot.spotlight, { holderId: "", requestQueue: false, actionTokens: null });
  assert.deepEqual(snapshot.combatants.map(entry => [entry.id, entry.canRequestSpotlight]), [["c-ash", false], ["c-wren", true], ["c-wolf", false]]);
  const result = await gateway.requestSpotlight({ combatId: "combat1", combatantId: "c-wren", requesting: true }, session(player));
  assert.deepEqual(result, { ok: true, combatId: "combat1", combatantId: "c-wren", requesting: true, changed: true });
  assert.deepEqual(combat.log, [{ id: "c-wren", changes: { "system.spotlight": { requesting: true, requestOrderIndex: 1 } } }]);
  await assert.rejects(gateway.requestSpotlight({ combatId: "combat1", combatantId: "c-ash", requesting: true }, session(player)), { name: "CombatError", code: "FORBIDDEN" });
  await assert.rejects(gateway.requestSpotlight({ combatId: "combat1", combatantId: "c-wren", requesting: "on" }, session(player)), { code: "INVALID_INPUT" });
  await assert.rejects(gateway.requestSpotlight({ combatId: "other", combatantId: "c-wren", requesting: true }, session(player)), { code: "STALE_COMBAT" });
  await assert.rejects(gateway.requestSpotlight({ combatId: "combat1", combatantId: "c-gone", requesting: true }, session(player)), { code: "TARGET_MISSING" });
  const waiting = gatewayFor(fakeCombat({ started: false }), player).gateway;
  await assert.rejects(waiting.requestSpotlight({ combatId: "combat1", combatantId: "c-wren", requesting: true }, session(player)), { code: "STALE_COMBAT" });
});

test("a player's ask needs no GM and no mobile combat controls", async () => {
  const combat = fakeCombat();
  const { gateway } = gatewayFor(combat, player, { mobile: false });
  await gateway.requestSpotlight({ combatId: "combat1", combatantId: "c-wren", requesting: true }, session(player));
  assert.equal(combat.log.length, 1);
});

test("the GM gives and clears the spotlight through the guarded GM path", async () => {
  const combat = fakeCombat();
  const { gateway, tracker } = gatewayFor(combat, gm);
  const controls = gateway.controlsSnapshot();
  assert.deepEqual([controls.canGiveSpotlight, controls.canClearSpotlight], [true, false]);
  await gateway.giveSpotlight(gmRequest(controls, { combatantId: "c-wren" }));
  assert.deepEqual(tracker.calls, [["setCombatantSpotlight", "c-wren"]]);
  combat.turn = 1;
  await gateway.clearSpotlight(gmRequest(gateway.controlsSnapshot()));
  assert.deepEqual(tracker.calls.at(-1), ["clearTurn"]);
  // A captured state that no longer matches is stale, as for the other GM controls.
  await assert.rejects(gateway.giveSpotlight(gmRequest(controls, { combatantId: "c-ash" })), { code: "STALE_COMBAT" });
  await assert.rejects(gateway.giveSpotlight(gmRequest(gateway.controlsSnapshot(), { combatantId: "" })), { code: "INVALID_INPUT" });
  // A player cannot reach the GM path.
  const asPlayer = gatewayFor(fakeCombat(), player).gateway;
  await assert.rejects(asPlayer.giveSpotlight({ ...gmRequest(asPlayer.controlsSnapshot(), { combatantId: "c-wren" }), userId: "player1", combatId: "combat1", combatInstanceRevision: 1, round: 4 }), { code: "FORBIDDEN" });
});

test("systems without spotlight actions refuse the spotlight commands", async () => {
  const combat = fakeCombat();
  const game = { ...settingsGame({ user: gm }), combat: null, combats: [combat], world: { id: "world1" }, scenes: { current: undefined } };
  const gateway = createFoundryCombatGateway({
    getGame: () => game, getCanvas: () => ({ ready: false, scene: null }), isMobileActive: () => true, getLifecycleToken: () => "life1",
    systemIntegration: { initiativeDecimals: () => 0 }
  });
  const unavailable = { name: "CombatError", code: "CAPABILITY_UNAVAILABLE" };
  await assert.rejects(gateway.requestSpotlight({ combatId: "combat1", combatantId: "c-wren", requesting: true }, session(gm)), unavailable);
  await assert.rejects(gateway.giveSpotlight(gmRequest(gateway.controlsSnapshot(), { combatantId: "c-wren" })), unavailable);
  await assert.rejects(gateway.clearSpotlight(gmRequest(gateway.controlsSnapshot())), unavailable);
  assert.deepEqual(combat.log, []);
});
