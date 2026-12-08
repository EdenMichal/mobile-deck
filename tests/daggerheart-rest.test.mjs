// Daggerheart rests: the moves and counts the record publishes, the payload checks, the system's
// Downtime run with its short-rest fix, and each move's action run headless with its healing
// applied to the character itself. Run: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeCharacter, fakeGame, fakeHomebrew } from "./fixtures/daggerheart-character.mjs";
import { ACTOR_COMMANDS } from "../src/kernel/command-names.mjs";
import { daggerheartActorActions as actions } from "../src/foundry/systems/daggerheart/actor-actions.mjs";
import { restRecord } from "../src/foundry/systems/daggerheart/rest.mjs";

const heal = (name, applyTo, target) => ({ type: "healing", name, target: target ? { type: target } : {}, damage: { parts: { [applyTo]: { applyTo } } } });
const REST_MOVES = () => ({
  shortRest: { nrChoices: 2, moves: {
    tendToWounds: { name: "Tend to Wounds", img: "tend.webp", description: "<p>Clear 1d4+tier Hit Points.</p>", actions: [heal("Tend to Wounds", "hitPoints", "friendly")] },
    clearStress: { name: "Clear Stress", img: "stress.webp", description: "", actions: [heal("Clear Stress", "stress", "self")] },
    prepare: { name: "Prepare", img: "prepare.webp", description: "", actions: [heal("Prepare", "hope", "self"), heal("Prepare (together)", "hope", "self")] }
  } },
  longRest: { nrChoices: 2, moves: {
    workOnAProject: { name: "Work on a Project", img: "project.webp", description: "", actions: [] },
    clearStress: { name: "Clear All Stress", img: "stress.webp", description: "", actions: [heal("Clear All Stress", "stress", "self")] }
  } }
});

function setup({ version = "2.2.1", bonuses = null, activeGM = null, applyOnRoll = false, totals = { hitPoints: 3, stress: 2, hope: 1 } } = {}) {
  const log = [];
  const actor = fakeCharacter({ log });
  actor.system.resources.stress.value = 4;
  actor.system.bonuses = { rest: bonuses ?? { shortRest: { shortMoves: 0, longMoves: 0 }, longRest: { shortMoves: 0, longMoves: 0 } } };
  actor.items.get("card1").system.actions[0].uses = { value: 1, max: 1, recovery: "shortRest" };
  const ally = { id: "ally", uuid: "Actor.ally", name: "Ash", img: "ash.webp", type: "character", system: {}, testUserPermission: () => true };
  const stranger = { id: "npc", uuid: "Actor.npc", name: "Ogre", img: "", type: "adversary", testUserPermission: () => true };
  const game = fakeGame({ actors: [actor, ally, stranger], activeGM, homebrew: { ...fakeHomebrew(), restMoves: REST_MOVES() } });
  const settings = game.settings.get;
  game.settings.get = (scope, key) => key === "Automation" ? { ...settings(scope, key), roll: { ...settings(scope, key).roll, damageApply: { gm: false, players: applyOnRoll } } } : settings(scope, key);
  class Downtime {
    constructor(subject, shortrest) { this.actor = subject; this.shortrest = shortrest; this.moveData = REST_MOVES(); }
    static async takeDowntime() {
      const selected = Object.entries(this.moveData).flatMap(([category, list]) => Object.entries(list.moves).filter(([, move]) => move.selected).map(([key, move]) => `${category}.${key}x${move.selected}`));
      log.push({ downtime: { shortrest: this.shortrest, shortRest: this.shortRest, selected } });
    }
  }
  class Healing {
    constructor(data, { parent }) { this.data = data; this.parent = parent; }
    async use(event, options) {
      const applyTo = Object.keys(this.data.damage.parts)[0];
      const message = {
        system: { hasHealing: true, damage: { [applyTo]: { total: totals[applyTo], parts: [] } } },
        onApplyDamage: async () => { log.push({ gmApply: applyTo }); }
      };
      log.push({ use: this.data.name, on: this.parent === actor.system ? "self" : "ally", shift: event.shiftKey, options, originItem: this.data.originItem, targetUuid: this.data.targetUuid ?? null });
      return { hasHealing: true, message };
    }
  }
  game.system = { id: "daggerheart", version, api: { applications: { dialogs: { Downtime } }, models: { actions: { actionsTypes: { healing: Healing } } } } };
  globalThis.game = game;
  globalThis.fromUuid = async (uuid) => game.actors.contents.find((entry) => entry.uuid === uuid) ?? null;
  const take = (payload) => actions.handlers[ACTOR_COMMANDS.TAKE_DAGGERHEART_REST](actor, payload, { assertCurrent() {} });
  return { actor, log, game, take };
}

const refuses = (code) => (error) => error.code === code;
const uses = (log) => log.filter((entry) => entry.use);

test.afterEach(() => { delete globalThis.fromUuid; });

test("the record lists each rest's choices, moves, resets and allies", () => {
  const { actor } = setup();
  const rest = restRecord(actor);
  assert.deepEqual(rest.short.choices, { shortRest: 2, longRest: 0 });
  assert.deepEqual(rest.long.choices, { shortRest: 0, longRest: 2 });
  assert.deepEqual(rest.short.moves.map((move) => [move.category, move.key, move.name, move.actions.map((action) => [action.index, action.name, action.target])]), [
    ["shortRest", "tendToWounds", "Tend to Wounds", [[0, "Tend to Wounds", "friendly"]]],
    ["shortRest", "clearStress", "Clear Stress", [[0, "Clear Stress", "self"]]],
    ["shortRest", "prepare", "Prepare", [[0, "Prepare", "self"], [1, "Prepare (together)", "self"]]]
  ]);
  assert.deepEqual(rest.long.moves.map((move) => move.key), ["workOnAProject", "clearStress"]);
  // A short rest resets short-rest uses; a long rest resets both, and the long-rest tracker.
  assert.deepEqual(rest.short.refreshes, [{ item: "Gifted Tracker", name: "Track" }]);
  assert.deepEqual(rest.long.refreshes, [{ item: "Gifted Tracker", name: "Track" }, { item: "Vicious Entangle", name: "" }]);
  assert.deepEqual(rest.allies, [{ uuid: "Actor.ally", name: "Ash", img: "ash.webp" }]);
});

test("bonuses add moves, from the other list too", () => {
  const { actor } = setup({ bonuses: { shortRest: { shortMoves: 1, longMoves: 1 }, longRest: { shortMoves: 0, longMoves: 1 } } });
  const rest = restRecord(actor);
  assert.deepEqual(rest.short.choices, { shortRest: 3, longRest: 1 });
  assert.deepEqual(rest.short.moves.map((move) => `${move.category}.${move.key}`), [
    "shortRest.tendToWounds", "shortRest.clearStress", "shortRest.prepare", "longRest.workOnAProject", "longRest.clearStress"
  ]);
  assert.deepEqual(rest.long.choices, { shortRest: 0, longRest: 3 });
});

test("another system version publishes no rest and refuses one", async () => {
  const { actor, take, log } = setup({ version: "2.3.0" });
  assert.equal(restRecord(actor), null);
  assert.equal(actions.capabilitiesForActor(actor, game.user).rest, false);
  await assert.rejects(take({ type: "short", moves: [] }), (error) => error.code === "CAPABILITY_UNAVAILABLE" && error.message === "Rest from the Foundry sheet.");
  assert.deepEqual(log, []);
  const supported = setup();
  assert.equal(actions.capabilitiesForActor(supported.actor, game.user).rest, true);
});

test("every choice must be used, from a list this rest offers, with a real action and target", async () => {
  const { take, log } = setup();
  const short = (...moves) => take({ type: "short", moves });
  await assert.rejects(short({ category: "shortRest", key: "clearStress" }), refuses("INVALID_INPUT"), "one of two");
  await assert.rejects(short({ category: "shortRest", key: "clearStress" }, { category: "shortRest", key: "clearStress" }, { category: "shortRest", key: "clearStress" }), refuses("INVALID_INPUT"), "three of two");
  await assert.rejects(short({ category: "shortRest", key: "nap" }, { category: "shortRest", key: "clearStress" }), refuses("INVALID_INPUT"), "unknown move");
  await assert.rejects(short({ category: "longRest", key: "clearStress" }, { category: "shortRest", key: "clearStress" }), refuses("INVALID_INPUT"), "long list on a short rest");
  await assert.rejects(short({ category: "shortRest", key: "prepare" }, { category: "shortRest", key: "clearStress" }), refuses("INVALID_INPUT"), "Prepare has two actions");
  await assert.rejects(short({ category: "shortRest", key: "prepare", actionIndex: 2 }, { category: "shortRest", key: "clearStress" }), refuses("INVALID_INPUT"));
  await assert.rejects(short({ category: "shortRest", key: "tendToWounds", targetUuid: "Actor.npc" }, { category: "shortRest", key: "clearStress" }), refuses("INVALID_INPUT"), "not an ally");
  await assert.rejects(short({ category: "shortRest", key: "clearStress", targetUuid: "Actor.ally" }, { category: "shortRest", key: "prepare", actionIndex: 0 }), refuses("INVALID_INPUT"), "a self move takes no target");
  await assert.rejects(take({ type: "nap", moves: [] }), refuses("INVALID_INPUT"));
  assert.deepEqual(log, []);
});

test("a short rest runs the system's Downtime with the short-rest fix, then each move's action", async () => {
  const { take, log, actor } = setup();
  const output = await take({ type: "short", moves: [{ category: "shortRest", key: "clearStress" }, { category: "shortRest", key: "clearStress" }] });
  assert.deepEqual(log.find((entry) => entry.downtime).downtime, { shortrest: true, shortRest: true, selected: ["shortRest.clearStressx2"] });
  assert.deepEqual(uses(log).map((entry) => [entry.use, entry.on, entry.shift, entry.options, entry.originItem]), [
    ["Clear Stress", "self", true, {}, { type: "restMove", itemPath: "shortRest.moves.clearStress", actionIndex: 0 }],
    ["Clear Stress", "self", true, {}, { type: "restMove", itemPath: "shortRest.moves.clearStress", actionIndex: 0 }]
  ]);
  // No GM: each healing roll lands on the character's own Stress, directly.
  assert.deepEqual(log.filter((entry) => entry.changes).map((entry) => entry.changes), [{ "system.resources.stress.value": 2 }, { "system.resources.stress.value": 0 }]);
  assert.equal(actor.system.resources.stress.value, 0);
  assert.deepEqual(output, { type: "short", moves: [
    { name: "Clear Stress", action: "Clear Stress", target: "self", rolled: [{ resource: "stress", total: 2, amount: 2 }], applied: true },
    { name: "Clear Stress", action: "Clear Stress", target: "self", rolled: [{ resource: "stress", total: 2, amount: 2 }], applied: true }
  ] });
});

test("each healing roll on yourself reports what it really changed, after the moves before it", async () => {
  // Stress 4 marked, two rolls of 5: the first clears 4, the second has nothing left. Hope gains up to its maximum.
  const { take, actor } = setup({ activeGM: { id: "gm" }, totals: { hitPoints: 3, stress: 5, hope: 4 } });
  actor.system.resources.hope.value = actor.system.resources.hope.max - 1;
  const output = await take({ type: "short", moves: [{ category: "shortRest", key: "clearStress" }, { category: "shortRest", key: "clearStress" }] });
  assert.deepEqual(output.moves.map((move) => move.rolled), [[{ resource: "stress", total: 5, amount: 4 }], [{ resource: "stress", total: 5, amount: 0 }]]);
  const hope = await setup({ totals: { hitPoints: 3, stress: 2, hope: 4 } });
  hope.actor.system.resources.hope.value = hope.actor.system.resources.hope.max - 1;
  const gained = await hope.take({ type: "short", moves: [{ category: "shortRest", key: "prepare", actionIndex: 0 }, { category: "shortRest", key: "clearStress" }] });
  assert.deepEqual(gained.moves.map((move) => move.rolled), [[{ resource: "hope", total: 4, amount: 1 }], [{ resource: "stress", total: 2, amount: 2 }]]);
});

test("a roll on an ally reports no amount: the GM applies it", async () => {
  const { take } = setup();
  const output = await take({ type: "short", moves: [{ category: "shortRest", key: "tendToWounds", targetUuid: "Actor.ally" }, { category: "shortRest", key: "clearStress" }] });
  assert.deepEqual(output.moves[0].rolled, [{ resource: "hitPoints", total: 3 }]);
});

test("a friendly move on an ally is rolled and left for the GM; on yourself it goes through the GM when one is online", async () => {
  const { take, log } = setup({ activeGM: { id: "gm" } });
  const output = await take({ type: "short", moves: [
    { category: "shortRest", key: "tendToWounds", targetUuid: "Actor.ally" },
    { category: "shortRest", key: "tendToWounds" }
  ] });
  assert.deepEqual(uses(log).map((entry) => [entry.on, entry.options, entry.targetUuid]), [
    ["ally", { targetUuid: "Actor.ally" }, "Actor.ally"],
    ["self", { targetUuid: "Actor.hero" }, "Actor.hero"]
  ]);
  assert.deepEqual(log.filter((entry) => entry.gmApply), [{ gmApply: "hitPoints" }]);
  assert.deepEqual(log.filter((entry) => entry.changes), []);
  assert.deepEqual(output.moves.map((move) => [move.target, move.applied]), [["Ash", false], ["self", true]]);
});

test("a long rest with a move that has no action runs nothing for it, and Hope is added", async () => {
  const { take, log, actor } = setup({ bonuses: { shortRest: { shortMoves: 0, longMoves: 0 }, longRest: { shortMoves: 1, longMoves: 0 } } });
  const output = await take({ type: "long", moves: [
    { category: "longRest", key: "workOnAProject" }, { category: "longRest", key: "workOnAProject" },
    { category: "shortRest", key: "prepare", actionIndex: 1 }
  ] });
  assert.deepEqual(log.find((entry) => entry.downtime).downtime, { shortrest: false, shortRest: false, selected: ["shortRest.preparex1", "longRest.workOnAProjectx2"] });
  assert.deepEqual(uses(log).map((entry) => entry.use), ["Prepare (together)"]);
  assert.equal(actor.system.resources.hope.value, 4);
  assert.deepEqual(output.moves.map((move) => [move.name, move.action, move.rolled.length, move.applied]), [
    ["Work on a Project", "", 0, false], ["Work on a Project", "", 0, false], ["Prepare", "Prepare (together)", 1, true]
  ]);
});

test("when the world applies healing as it is rolled, nothing is applied twice", async () => {
  const { take, log } = setup({ activeGM: { id: "gm" }, applyOnRoll: true });
  const output = await take({ type: "short", moves: [{ category: "shortRest", key: "clearStress" }, { category: "shortRest", key: "prepare", actionIndex: 0 }] });
  assert.deepEqual([log.filter((entry) => entry.gmApply), log.filter((entry) => entry.changes)], [[], []]);
  assert.deepEqual(output.moves.map((move) => move.applied), [true, true]);
});

test("one rest at a time per character", async () => {
  const { take, game } = setup();
  const Downtime = game.system.api.applications.dialogs.Downtime;
  let release;
  const original = Downtime.takeDowntime;
  Downtime.takeDowntime = function () { return new Promise((resolve) => { release = () => resolve(original.call(this)); }); };
  const payload = { type: "short", moves: [{ category: "shortRest", key: "clearStress" }, { category: "shortRest", key: "clearStress" }] };
  const first = take(payload);
  await assert.rejects(take(payload), refuses("INVALID_STATE"));
  release();
  await first;
  Downtime.takeDowntime = original;
  await take(payload);
});
