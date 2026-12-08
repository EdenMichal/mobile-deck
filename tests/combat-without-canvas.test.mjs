// Players run Mobile Deck with the canvas off, so Foundry's game.combat is null
// while the GM runs a scene-linked combat. Run: node --test tests/*.test.mjs
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { resolveActiveCombat } from "../src/foundry/active-combat.mjs";
import { createFoundryCombatGateway } from "../src/foundry/combat-gateway.mjs";
import { dnd5eActorActions } from "../src/foundry/systems/dnd5e/actor-actions.mjs";
import { ACTOR_COMMANDS } from "../src/kernel/command-names.mjs";

const rollInitiative = dnd5eActorActions.handlers[ACTOR_COMMANDS.ROLL_INITIATIVE];
const originalGame = globalThis.game;
afterEach(() => { globalThis.game = originalGame; });

/** A scene-linked combat with one actor-only PC combatant. */
function fakeCombat({ id = "combat1", active = true, started = true, combatants = [] } = {}) {
  const rolled = [];
  return {
    id, active, started, round: started ? 1 : 0, turn: 0, scene: { id: "sceneA" },
    combatants, turns: combatants, combatant: combatants[0] ?? null,
    rolled,
    async rollInitiative(ids) { rolled.push(...ids); return this; }
  };
}

test("resolveActiveCombat keeps Foundry's game.combat when it has one", () => {
  const viewed = fakeCombat({ id: "viewed" });
  assert.equal(resolveActiveCombat({ combat: viewed, combats: [fakeCombat()] }), viewed);
});

test("resolveActiveCombat passes over a stale combat when no scene is in view", () => {
  // With the canvas off Foundry lists only the combats without a scene and shows the first one,
  // even after it ended; the running combat is linked to the scene the GM views.
  const stale = fakeCombat({ id: "stale", active: false });
  const running = fakeCombat({ id: "running" });
  assert.equal(resolveActiveCombat({ combat: stale, combats: [running, stale], scenes: { current: null } }), running);
  assert.equal(resolveActiveCombat({ combat: stale, combats: [running, stale] }), running);
  // Nothing else is active: the viewed combat is still the one to show.
  assert.equal(resolveActiveCombat({ combat: stale, combats: [stale], scenes: { current: null } }), stale);
  // A client that views a scene keeps the combat its own tracker shows.
  assert.equal(resolveActiveCombat({ combat: stale, combats: [running, stale], scenes: { current: { id: "sceneA" } } }), stale);
});

test("resolveActiveCombat falls back to the active combat when game.combat is null", () => {
  const inactive = fakeCombat({ id: "old", active: false });
  const waiting = fakeCombat({ id: "waiting", started: false });
  const running = fakeCombat({ id: "running" });
  assert.equal(resolveActiveCombat({ combat: null, combats: [inactive, waiting, running] }), running);
  assert.equal(resolveActiveCombat({ combat: null, combats: [inactive, waiting] }), waiting);
  assert.equal(resolveActiveCombat({ combat: null, combats: [inactive] }), null);
  assert.equal(resolveActiveCombat(undefined), null);
});

test("the Combat tab shows the running combat for a player with no canvas", () => {
  const pc = { id: "c1", actorId: "hero", name: "Hero", initiative: null, isOwner: true, visible: true };
  const combat = fakeCombat({ combatants: [pc] });
  const game = { combat: null, combats: [combat], user: { isGM: false }, scenes: { current: undefined } };
  const gateway = createFoundryCombatGateway({
    getGame: () => game,
    getCanvas: () => ({ ready: false, scene: null }),
    systemIntegration: { initiativeDecimals: () => 0 }
  });
  const snapshot = gateway.snapshot();
  assert.equal(snapshot?.id, "combat1");
  assert.equal(snapshot.combatants.length, 1);
  assert.equal(snapshot.combatants[0].canRollInitiative, true);
});

test("sheet initiative rolls through the active combat when game.combat is null", async () => {
  const actor = { id: "hero", isToken: false, rollInitiative: () => { throw new TypeError("dnd5e reads null game.combat"); } };
  const mine = { id: "c1", actorId: "hero", actor, initiative: null };
  const rolledAlready = { id: "c2", actorId: "hero", actor, initiative: 14 };
  const other = { id: "c3", actorId: "goblin", actor: {}, initiative: null };
  const combat = fakeCombat({ combatants: [mine, rolledAlready, other] });
  globalThis.game = { combat: null, combats: [combat] };
  await rollInitiative(actor);
  assert.deepEqual(combat.rolled, ["c1"]);
});

test("sheet initiative still uses dnd5e's own roll when game.combat is set", async () => {
  let called = false;
  const actor = { id: "hero", isToken: false, rollInitiative: () => { called = true; } };
  globalThis.game = { combat: fakeCombat({ combatants: [{ id: "c1", actorId: "hero", initiative: null }] }), combats: [] };
  await rollInitiative(actor);
  assert.equal(called, true);
});

test("sheet initiative explains there is no combat instead of crashing", () => {
  const actor = { id: "hero", isToken: false, rollInitiative: () => { throw new TypeError("should not be called"); } };
  globalThis.game = { combat: null, combats: [] };
  assert.throws(() => rollInitiative(actor), { name: "CommandError", code: "NO_COMBAT" });
});

test("sheet initiative says so when the character isn't in the combat", () => {
  const actor = { id: "hero", name: "Kara", isToken: false, rollInitiative: () => { throw new TypeError("should not be called"); } };
  const combat = fakeCombat({ combatants: [{ id: "c3", actorId: "goblin", actor: {}, initiative: null }] });
  for (const game of [{ combat: null, combats: [combat] }, { combat, combats: [combat] }]) {
    globalThis.game = game;
    assert.throws(() => rollInitiative(actor), (error) => error.code === "NOT_IN_COMBAT" && error.message.includes("Kara"));
  }
  assert.deepEqual(combat.rolled, []);
});

test("sheet initiative says so when the character has already rolled", () => {
  const actor = { id: "hero", name: "Kara", isToken: false, rollInitiative: () => { throw new TypeError("should not be called"); } };
  const combat = fakeCombat({ combatants: [{ id: "c1", actorId: "hero", initiative: 14 }] });
  globalThis.game = { combat: null, combats: [combat] };
  assert.throws(() => rollInitiative(actor), { name: "CommandError", code: "ALREADY_ROLLED" });
});

test("a spotlight request goes to the running combat, not the stale one game.combat names", async () => {
  const writes = [];
  const pc = { id: "c1", name: "Hero", isNPC: false, visible: true, players: [], system: { spotlight: { requesting: false, requestOrderIndex: 0 } },
    testUserPermission: () => true, async update(changes) { writes.push(changes); } };
  const running = { ...fakeCombat({ id: "running", combatants: [pc] }), turn: null, combatant: null };
  const stale = fakeCombat({ id: "stale", active: false, combatants: [] });
  const game = { combat: stale, combats: [stale, running], user: { id: "user1", isGM: false }, world: { id: "world1" }, scenes: { current: null } };
  const actions = { async requestSpotlight(combat, combatant, requesting) { writes.push({ combat: combat.id, combatant: combatant.id, requesting }); } };
  const gateway = createFoundryCombatGateway({
    getGame: () => game,
    getCanvas: () => ({ ready: false, scene: null }),
    systemIntegration: { initiativeDecimals: () => 0, combat: { usesInitiative: false, turnControls: "spotlight", showsRound: false, actions } }
  });
  await gateway.requestSpotlight({ combatId: "running", combatantId: "c1", requesting: true }, { worldId: "world1", userId: "user1", connectionGeneration: 0 });
  assert.deepEqual(writes, [{ combat: "running", combatant: "c1", requesting: true }]);
  await assert.rejects(gateway.requestSpotlight({ combatId: "stale", combatantId: "c1", requesting: true }, { worldId: "world1", userId: "user1", connectionGeneration: 0 }), { code: "STALE_COMBAT" });
});
