// Ending a turn with the map off, in a world where another module wraps Combat#nextTurn and
// reads the token layer first (Monk's Combat Details does: canvas.tokens.get(...)).
import test from "node:test";
import assert from "node:assert/strict";
import { createFoundryCombatGateway } from "../src/foundry/combat-gateway.mjs";
import { withTokenLayerStandIn } from "../src/foundry/token-layer-stand-in.mjs";

const session = { worldId: "world1", userId: "user1", connectionGeneration: 0 };

function wrappedCombat(canvas) {
  const combatants = [
    { id: "c1", actorId: "hero", tokenId: "t1", name: "Hero", initiative: 17, isOwner: true, visible: true, players: [] },
    { id: "c2", actorId: "goblin", tokenId: "t2", name: "Goblin", initiative: 9, isOwner: true, isNPC: true, visible: true, players: [] }
  ];
  const calls = [];
  // The other module's wrapper: look the current token up, then hand over to Foundry.
  const turn = (name) => async () => { calls.push([name, canvas.tokens.get("t1") ?? null]); };
  return {
    id: "combat1", active: true, started: true, round: 1, turn: 0, scene: { id: "sceneA" },
    combatants, turns: combatants, combatant: combatants[0], calls,
    canUserModify: () => true,
    nextTurn: turn("nextTurn"), previousTurn: turn("previousTurn")
  };
}

function gatewayFor(combat, canvas) {
  const game = { combat: null, combats: [combat], user: { id: "user1", isGM: true }, world: { id: "world1" }, scenes: { current: undefined } };
  return createFoundryCombatGateway({
    getGame: () => game, getCanvas: () => canvas, isMobileActive: () => true, getLifecycleToken: () => "life1",
    systemIntegration: { initiativeDecimals: () => 0 }
  });
}

const gmExpectation = (controls) => ({
  ...session, lifecycleToken: "life1", combatId: controls.combatId, combatInstanceRevision: controls.combatInstanceRevision,
  round: controls.round, turn: controls.turn, currentCombatantId: controls.currentCombatantId
});

test("End Turn works with the map off when a module reads the token layer first", async () => {
  const canvas = { ready: false, scene: null };
  const combat = wrappedCombat(canvas);
  await assert.rejects(combat.nextTurn(), TypeError, "the wrapper alone throws on a map-off client");

  const gateway = gatewayFor(combat, canvas);
  assert.deepEqual(await gateway.endTurn({ combatId: "combat1", ...session }), { ok: true, combatId: "combat1" });
  assert.deepEqual(combat.calls, [["nextTurn", null]]);
  assert.equal(Object.hasOwn(canvas, "tokens"), false, "the empty layer is gone once the turn has ended");
});

test("the GM's Next and Previous turn work the same way", async () => {
  const canvas = { ready: false, scene: null };
  const combat = wrappedCombat(canvas);
  const gateway = gatewayFor(combat, canvas);
  await gateway.nextTurn(gmExpectation(gateway.controlsSnapshot()));
  await gateway.previousTurn(gmExpectation(gateway.controlsSnapshot()));
  assert.deepEqual(combat.calls, [["nextTurn", null], ["previousTurn", null]]);
  assert.equal(Object.hasOwn(canvas, "tokens"), false);
});

test("a client with the map on keeps its own token layer", async () => {
  const token = { id: "t1" };
  const tokens = { get: (id) => (id === "t1" ? token : undefined) };
  const canvas = { ready: true, scene: { id: "sceneA" }, tokens };
  const combat = wrappedCombat(canvas);
  await gatewayFor(combat, canvas).endTurn({ combatId: "combat1", ...session });
  assert.deepEqual(combat.calls, [["nextTurn", token]]);
  assert.equal(canvas.tokens, tokens);
});

test("a failed turn still takes the empty layer away, and the error reaches the player", async () => {
  const canvas = {};
  const combat = wrappedCombat(canvas);
  combat.nextTurn = async () => { canvas.tokens.get("t1"); throw new Error("Foundry said no"); };
  await assert.rejects(gatewayFor(combat, canvas).endTurn({ combatId: "combat1", ...session }), { name: "CombatError", code: "COMBAT_FAILED", message: "Foundry said no" });
  assert.equal(Object.hasOwn(canvas, "tokens"), false);
});

test("the stand-in is an empty layer, shared by overlapping actions and left alone when Foundry builds the real one", async () => {
  const canvas = {};
  let release;
  const first = withTokenLayerStandIn(canvas, () => new Promise((resolve) => { release = resolve; }));
  assert.deepEqual([canvas.tokens.get("x"), canvas.tokens.placeables.length, canvas.tokens.controlled.length, canvas.tokens.releaseAll()], [undefined, 0, 0, 0]);
  await withTokenLayerStandIn(canvas, async () => {});
  assert.ok(canvas.tokens, "the first action still has its layer");
  release();
  await first;
  assert.equal(Object.hasOwn(canvas, "tokens"), false);

  // Foundry replaces the stand-in with its real layer while an action runs: that layer stays.
  const real = { get: () => "real" };
  await withTokenLayerStandIn(canvas, async () => { Object.defineProperty(canvas, "tokens", { value: real, writable: false, configurable: true }); });
  assert.equal(canvas.tokens, real);

  // No canvas at all: the action simply runs.
  assert.equal(await withTokenLayerStandIn(undefined, async () => "ran"), "ran");
});
