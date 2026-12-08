// Daggerheart conditions: the three a player sets by hand, what locks one on, what turning one off
// deletes, and the automatic Vulnerable that Stress leaves behind. Run: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { FakeCollection, fakeCharacter, fakeGame } from "./fixtures/daggerheart-character.mjs";
import { ACTOR_COMMANDS } from "../src/kernel/command-names.mjs";
import { daggerheartActorActions as actions } from "../src/foundry/systems/daggerheart/actor-actions.mjs";
import { conditionChoices } from "../src/foundry/systems/daggerheart/conditions.mjs";

// A character whose statuses come from its effects, as Foundry prepares them.
function setup({ stress = 1, effects = [] } = {}) {
  const log = [];
  const actor = fakeCharacter({ log });
  actor.system.resources.stress.value = stress;
  globalThis.game = fakeGame({ actors: [actor] });
  actor.effects = new FakeCollection();
  const add = (data) => {
    const effect = { name: data.statuses?.[0] ?? "Effect", changes: [], origin: null, flags: {}, parent: actor, disabled: false, ...data, statuses: new Set(data.statuses ?? []) };
    actor.effects.set(effect.id, effect);
    return effect;
  };
  for (const data of effects) add(data);
  Object.defineProperty(actor, "statuses", { get: () => new Set([...actor.effects.values()].flatMap((effect) => [...effect.statuses])), configurable: true });
  actor.toggleStatusEffect = async (id, options) => { log.push({ toggle: id, ...options }); add({ id: `status-${id}`, statuses: [id] }); return true; };
  actor.deleteEmbeddedDocuments = async (type, ids) => { log.push({ delete: type, ids }); for (const id of ids) actor.effects.delete(id); };
  const context = { assertCurrent() {} };
  const run = (payload) => actions.handlers[ACTOR_COMMANDS.SET_DAGGERHEART_CONDITION](actor, payload, context);
  return { actor, log, add, run };
}

const AUTO = { flags: { daggerheart: { autoApplyFlagId: "auto-vulnerable" } }, name: "Vulnerable" };
const refuses = (code, message) => (error) => error.code === code && (!message || error.message === message);
const pick = (choices) => choices.map(({ id, active, locked, lock, lockedBy, leftover }) => [id, active, locked, lock, lockedBy, leftover]);

test("the three choices are always there, in the system's order, with their labels", () => {
  const { actor } = setup();
  const choices = conditionChoices(actor);
  assert.deepEqual(choices.map((choice) => [choice.id, choice.label]), [["vulnerable", "Vulnerable"], ["hidden", "Hidden"], ["restrained", "Restrained"]]);
  assert.deepEqual(pick(choices), [["vulnerable", false, false, "", "", false], ["hidden", false, false, "", "", false], ["restrained", false, false, "", "", false]]);
});

test("a plain toggle is active and unlocked; an effect with changes or another status locks it", () => {
  const { actor } = setup({ effects: [
    { id: "e1", statuses: ["hidden"] },
    { id: "e2", statuses: ["restrained"], name: "Entangle", changes: [{ key: "system.evasion", value: "-1" }] },
    { id: "e3", statuses: ["vulnerable", "prone"], name: "Knocked Down" }
  ] });
  assert.deepEqual(pick(conditionChoices(actor)), [
    ["vulnerable", true, true, "effect", "Knocked Down", false],
    ["hidden", true, false, "", "", false],
    ["restrained", true, true, "effect", "Entangle", false]
  ]);
});

test("the automatic Vulnerable is locked by Stress at its maximum and a removable leftover below it", () => {
  assert.deepEqual(pick(conditionChoices(setup({ stress: 6, effects: [{ id: "auto", statuses: ["vulnerable"], ...AUTO }] }).actor))[0],
    ["vulnerable", true, true, "stress", "", false]);
  assert.deepEqual(pick(conditionChoices(setup({ stress: 0, effects: [{ id: "auto", statuses: ["vulnerable"], ...AUTO }] }).actor))[0],
    ["vulnerable", true, false, "", "", true]);
});

test("the record carries the choices", async () => {
  const { createActorViewRecord } = await import("../src/foundry/systems/daggerheart/actor-view.mjs");
  const { actor } = setup({ effects: [{ id: "e1", statuses: ["hidden"] }] });
  const record = createActorViewRecord(actor, game.user, () => null, []);
  assert.deepEqual(record.daggerheart.conditionChoices.map((choice) => [choice.id, choice.active]), [["vulnerable", false], ["hidden", true], ["restrained", false]]);
  assert.ok(Object.isFrozen(record.daggerheart.conditionChoices[1]));
});

test("turning one on uses the system's toggle, and asking again writes nothing", async () => {
  const { run, log } = setup();
  assert.deepEqual(await run({ condition: "hidden", active: true }), { condition: "hidden", active: true, changed: true });
  assert.deepEqual(log, [{ toggle: "hidden", active: true }]);
  assert.deepEqual(await run({ condition: "hidden", active: true }), { condition: "hidden", active: true, changed: false });
  assert.deepEqual(await run({ condition: "restrained", active: false }), { condition: "restrained", active: false, changed: false });
  assert.equal(log.length, 1);
});

test("turning one off deletes only the plain toggles, and a leftover automatic Vulnerable", async () => {
  const hidden = setup({ effects: [{ id: "e1", statuses: ["hidden"] }, { id: "e2", statuses: ["hidden"] }] });
  assert.deepEqual(await hidden.run({ condition: "hidden", active: false }), { condition: "hidden", active: false, changed: true });
  assert.deepEqual(hidden.log, [{ delete: "ActiveEffect", ids: ["e1", "e2"] }]);
  const leftover = setup({ stress: 0, effects: [{ id: "auto", statuses: ["vulnerable"], ...AUTO }, { id: "manual", statuses: ["vulnerable"] }] });
  await leftover.run({ condition: "vulnerable", active: false });
  assert.deepEqual(leftover.log, [{ delete: "ActiveEffect", ids: ["auto", "manual"] }]);
});

test("a locked condition is refused with the reason and nothing is deleted", async () => {
  const full = setup({ stress: 6, effects: [{ id: "auto", statuses: ["vulnerable"], ...AUTO }, { id: "manual", statuses: ["vulnerable"] }] });
  await assert.rejects(full.run({ condition: "vulnerable", active: false }), refuses("INVALID_STATE", "Vulnerable comes from Stress and cannot be cleared here."));
  const feature = setup({ effects: [{ id: "e2", statuses: ["restrained"], name: "Entangle", origin: "Actor.x.Item.y" }] });
  await assert.rejects(feature.run({ condition: "restrained", active: false }), refuses("INVALID_STATE", "Restrained comes from Entangle and cannot be cleared here."));
  assert.deepEqual([...full.log, ...feature.log], []);
});

test("anything but the three conditions and a boolean is refused", async () => {
  const { run } = setup();
  for (const payload of [{ condition: "prone", active: true }, { condition: "dead", active: true }, { condition: "hidden", active: "yes" }, {}]) {
    await assert.rejects(run(payload), refuses("INVALID_INPUT"), JSON.stringify(payload));
  }
});

test("Stress from its maximum to 0 on the pips clears the automatic Vulnerable the system leaves", async () => {
  const { actor, log } = setup({ stress: 6, effects: [{ id: "auto", statuses: ["vulnerable"], ...AUTO }, { id: "manual", statuses: ["vulnerable"] }] });
  await actions.handlers[ACTOR_COMMANDS.SET_DAGGERHEART_RESOURCE](actor, { resource: "stress", value: 0, originalValue: 6 }, {});
  assert.deepEqual(log.filter((entry) => entry.delete), [{ delete: "ActiveEffect", ids: ["auto"] }]);
  assert.ok(actor.effects.has("manual"), "the manual Vulnerable stays");
});

test("Stress from its maximum to a lower value leaves the removal to the system, and keeps a manual Vulnerable", async () => {
  const { actor, log } = setup({ stress: 6, effects: [{ id: "auto", statuses: ["vulnerable"], ...AUTO }, { id: "manual", statuses: ["vulnerable"] }] });
  await actions.handlers[ACTOR_COMMANDS.SET_DAGGERHEART_RESOURCE](actor, { resource: "stress", value: 5, originalValue: 6 }, {});
  assert.deepEqual(log.filter((entry) => entry.delete), []);
  assert.ok(actor.effects.has("manual"));
  // From below the maximum to 0 there is nothing to clean up either.
  const low = setup({ stress: 3, effects: [{ id: "manual", statuses: ["vulnerable"] }] });
  await actions.handlers[ACTOR_COMMANDS.SET_DAGGERHEART_RESOURCE](low.actor, { resource: "stress", value: 0, originalValue: 3 }, {});
  assert.deepEqual(low.log.filter((entry) => entry.delete), []);
});
