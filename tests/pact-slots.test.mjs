// A Warlock's Pact Magic slots in the Spells tab, shown and edited like every other spell slot. Run: node --test tests/*.test.mjs
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { groupSpells } from "../src/features/characters/systems/dnd5e/collections.mjs";
import { dnd5eActorActions } from "../src/foundry/systems/dnd5e/actor-actions.mjs";
import { ACTOR_COMMANDS } from "../src/kernel/command-names.mjs";
import { initialAppState, reduceAppState } from "../src/kernel/app-state.mjs";

const originalGame = globalThis.game;
afterEach(() => { globalThis.game = originalGame; });

const pact = (id, level) => ({ id, name: id, level, spellcastingMethod: { key: "pact", label: "Pact Magic", order: 2 }, sourceItem: { id: "w", type: "class", name: "Warlock" } });
const spell = (id, level) => ({ id, name: id, level, spellcastingMethod: { key: "spell", label: "Spellcasting", order: 1 }, sourceItem: { id: "c", type: "class", name: "Cleric" } });
const pool = { id: "spell-slot:pact", kind: "spell-slot", value: 1, max: 2, slotLevel: 3 };
const shape = sections => sections.map(s => [s.label, s.group, s.slotId, s.spells.map(x => x.id)]);

test("Warlock: cantrips with the cantrips, then one Pact Magic section at the slots' level, in level order", () => {
  const spells = [pact("Fly", 3), pact("Hex", 1), pact("Eldritch Blast", 0)];
  assert.deepEqual(shape(groupSpells(spells, "manual", null, [pool])), [
    ["Cantrips", "spellcasting", "", ["Eldritch Blast"]],
    ["Pact Magic · Level 3", "spellcasting", "spell-slot:pact", ["Hex", "Fly"]]
  ]);
});

test("multiclass: ordinary levels keep their own slots and Pact Magic follows them", () => {
  const spells = [pact("Hex", 1), pact("Eldritch Blast", 0), spell("Guidance", 0), spell("Bless", 1), spell("Aid", 2)];
  assert.deepEqual(shape(groupSpells(spells, "manual", null, [pool])), [
    ["Cantrips", "spellcasting", "", ["Eldritch Blast", "Guidance"]],
    ["Level 1", "spellcasting", "spell-slot:spell1", ["Bless"]],
    ["Level 2", "spellcasting", "spell-slot:spell2", ["Aid"]],
    ["Pact Magic · Level 3", "spellcasting", "spell-slot:pact", ["Hex"]]
  ]);
});

test("pact slots show even when an import stored the Warlock's spells as ordinary ones; no slots, no extra section", () => {
  assert.deepEqual(shape(groupSpells([spell("Hex", 1)], "manual", null, [pool])).at(-1), ["Pact Magic · Level 3", "spellcasting", "spell-slot:pact", []]);
  assert.deepEqual(groupSpells([spell("Bless", 1)], "manual", null, []).map(s => s.key), ["method:spell:level:1"]);
  assert.deepEqual(groupSpells([], "manual", null, [pool]), []);
});

test("the pact pool is editable, within its maximum, and other keys are still refused", async () => {
  const updates = [];
  const actor = { id: "a", type: "character", isOwner: true, testUserPermission: () => true, items: [], update: async data => { updates.push(data); }, system: { spells: { pact: { value: 1, max: 2, level: 3 }, spell1: { value: 0, max: 0 } } } };
  assert.deepEqual([...dnd5eActorActions.capabilitiesForActor(actor, { isGM: true }).editSpellSlots], ["pact"]);
  const set = dnd5eActorActions.handlers[ACTOR_COMMANDS.SET_SPELL_SLOT_VALUE];
  assert.deepEqual(await set(actor, { slotKey: "pact", value: 2 }), { slotKey: "pact", value: 2, max: 2, changed: true });
  assert.deepEqual(updates, [{ "system.spells.pact.value": 2 }]);
  await assert.rejects(async () => set(actor, { slotKey: "pact", value: 3 }));
  await assert.rejects(async () => set(actor, { slotKey: "constructor", value: 0 }));
});

test("tapping the pact slots opens their editor", () => {
  const open = resourceId => reduceAppState(initialAppState, { type: "open-spell-slot-editor", resourceId, actorSourceUuid: "Actor.a", connectionGeneration: 1 }).spellSlotEditor;
  assert.equal(open("spell-slot:pact")?.resourceId, "spell-slot:pact");
  assert.equal(open("spell-slot:spell9")?.resourceId, "spell-slot:spell9");
  assert.equal(open("spell-slot:pactful"), null);
});
