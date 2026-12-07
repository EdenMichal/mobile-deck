// Daggerheart command handlers: what each one writes, and every way it refuses.
// Run: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { FakeResourceUpdateMap, fakeCharacter, fakeDualityRoll, fakeGame, fakeHomebrew } from "./fixtures/daggerheart-character.mjs";
import { ACTOR_COMMANDS } from "../src/kernel/command-names.mjs";
import { daggerheartActorActions as actions } from "../src/foundry/systems/daggerheart/actor-actions.mjs";

const { handlers } = actions;

// A fresh character in a fresh world, with the write log and a context that counts its checks.
function setup({ homebrew, isGM = false, activeGM = null } = {}) {
  const log = [];
  const actor = fakeCharacter({ log });
  globalThis.game = fakeGame({ homebrew, isGM, activeGM, actors: [actor] });
  const context = { checks: 0, assertCurrent() { this.checks += 1; } };
  // Async, as the gateway awaits a handler: a refusal thrown before the first await rejects all the same.
  return { actor, log, context, run: async (name, payload) => handlers[name](actor, payload, context) };
}
const refuses = (code, message) => error => {
  assert.equal(error.name, "CommandError");
  assert.equal(error.code, code);
  if (message) assert.equal(error.message, message);
  return true;
};

test("the handler table is exactly this phase's commands, with no item use", () => {
  assert.deepEqual(Object.keys(handlers).sort(), [
    ACTOR_COMMANDS.ROLL_ABILITY, ACTOR_COMMANDS.SET_DAGGERHEART_RESOURCE, ACTOR_COMMANDS.SET_ITEM_EQUIPPED,
    ACTOR_COMMANDS.MOVE_DAGGERHEART_DOMAIN_CARD, ACTOR_COMMANDS.SET_DAGGERHEART_ITEM_QUANTITY, ACTOR_COMMANDS.DELETE_ITEM,
    ACTOR_COMMANDS.OPEN_ITEM_SHEET, ACTOR_COMMANDS.UPDATE_CURRENCY, ACTOR_COMMANDS.UPDATE_BIOGRAPHY_SECTION
  ].sort());
  assert.ok(Object.isFrozen(handlers) && Object.isFrozen(actions));
  assert.equal(Object.hasOwn(handlers, ACTOR_COMMANDS.USE_ITEM), false);
  const { actor } = setup();
  assert.throws(() => actions.assertActorCommand(actor, ACTOR_COMMANDS.USE_ITEM), refuses("CAPABILITY_UNAVAILABLE", "This Daggerheart action is unavailable."));
  assert.throws(() => actions.assertActorCommand(null, ACTOR_COMMANDS.ROLL_ABILITY), refuses("CAPABILITY_UNAVAILABLE"));
  assert.doesNotThrow(() => actions.assertActorCommand(actor, ACTOR_COMMANDS.ROLL_ABILITY));
});

test("capabilities say what the sheet may offer, and item use is off", () => {
  const { actor } = setup();
  assert.deepEqual(actions.capabilitiesForActor(actor, game.user), {
    owner: true, rollTrait: ["agility", "strength", "finesse", "instinct", "presence", "knowledge"],
    useItem: false, editHitPoints: false, editExperience: false,
    editResources: true, editArmorMarks: true, equipItem: true, moveDomainCard: true, editQuantity: true, deleteItem: true,
    openItemSheet: true, currency: true, editBiography: true, editExperiences: false, nativeEditor: true, rest: false
  });
  actor.testUserPermission = () => false;
  const observer = actions.capabilitiesForActor(actor, game.user);
  assert.deepEqual(Object.entries(observer).filter(([, value]) => value === true || (Array.isArray(value) && value.length)), []);
  assert.equal(Object.isFrozen(observer), true);
});

test("capabilities drop gold when every denomination is switched off", () => {
  const off = Object.fromEntries(["coins", "handfuls", "bags", "chests"].map(key => [key, { enabled: false, label: key }]));
  const { actor } = setup({ homebrew: fakeHomebrew({ currency: { title: "Gold", ...off } }) });
  assert.equal(actions.capabilitiesForActor(actor, game.user).currency, false);
});

test("Hit Points, Stress and Hope are set on the actor and clamped to their range", async () => {
  const { actor, log, run, context } = setup();
  assert.deepEqual(await run(ACTOR_COMMANDS.SET_DAGGERHEART_RESOURCE, { resource: "hitPoints", value: 3, originalValue: 2 }),
    { resource: "hitPoints", value: 3, max: 6, previous: 2 });
  assert.deepEqual(await run(ACTOR_COMMANDS.SET_DAGGERHEART_RESOURCE, { resource: "stress", value: 99, originalValue: 1 }),
    { resource: "stress", value: 6, max: 6, previous: 1 });
  assert.deepEqual(await run(ACTOR_COMMANDS.SET_DAGGERHEART_RESOURCE, { resource: "hope", value: -4, originalValue: 3 }),
    { resource: "hope", value: 0, max: 5, previous: 3 });
  assert.deepEqual(log, [
    { id: "hero", changes: { "system.resources.hitPoints.value": 3 } },
    { id: "hero", changes: { "system.resources.stress.value": 6 } },
    { id: "hero", changes: { "system.resources.hope.value": 0 } }
  ]);
  assert.equal(context.checks, 3);
  assert.equal(actor.system.resources.hope.value, 0);
});

test("a resource already at the clamped value is not written again", async () => {
  const { log, run } = setup();
  assert.deepEqual(await run(ACTOR_COMMANDS.SET_DAGGERHEART_RESOURCE, { resource: "hope", value: 3, originalValue: 3 }),
    { resource: "hope", value: 3, max: 5, previous: 3 });
  assert.deepEqual(log, []);
});

test("armor marks go through the system's own method as a change", async () => {
  const { actor, log, run } = setup();
  assert.deepEqual(await run(ACTOR_COMMANDS.SET_DAGGERHEART_RESOURCE, { resource: "armor", value: 3, originalValue: 1 }),
    { resource: "armor", value: 3, max: 3, previous: 1 });
  assert.deepEqual(await run(ACTOR_COMMANDS.SET_DAGGERHEART_RESOURCE, { resource: "armor", value: 0, originalValue: 3 }),
    { resource: "armor", value: 0, max: 3, previous: 3 });
  assert.deepEqual(log, [{ id: "hero", armorChange: 2 }, { id: "hero", armorChange: -3 }]);
  assert.equal(actor.items.get("leather").system.armor.current, 0);
});

test("a resource edit refuses a stale value, a bad payload and a non-character", async () => {
  const { actor, log, run } = setup();
  const set = payload => run(ACTOR_COMMANDS.SET_DAGGERHEART_RESOURCE, payload);
  await assert.rejects(set({ resource: "hope", value: 4, originalValue: 2 }), refuses("STALE_VALUE", "This value changed. Refresh and try again."));
  for (const payload of [
    { resource: "fear", value: 1, originalValue: 0 }, { resource: "hope", value: 1.5, originalValue: 3 },
    { resource: "hope", value: "4", originalValue: 3 }, { resource: "hope", value: 4 }, { resource: "__proto__", value: 1, originalValue: 0 }, {}
  ]) await assert.rejects(set(payload), refuses("INVALID_INPUT"), JSON.stringify(payload));
  actor.type = "adversary";
  await assert.rejects(set({ resource: "hope", value: 4, originalValue: 3 }), refuses("CAPABILITY_UNAVAILABLE"));
  assert.deepEqual(log, []);
});

test("unequipping only clears the item", async () => {
  const { log, run } = setup();
  assert.deepEqual(await run(ACTOR_COMMANDS.SET_ITEM_EQUIPPED, { itemId: "bow", equipped: false }), { itemId: "bow", equipped: false, unequipped: [] });
  assert.deepEqual(log, [{ id: "bow", changes: { "system.equipped": false } }]);
  log.length = 0;
  assert.deepEqual(await run(ACTOR_COMMANDS.SET_ITEM_EQUIPPED, { itemId: "bow", equipped: false }), { itemId: "bow", equipped: false, unequipped: [] });
  assert.deepEqual(log, [], "already unequipped: nothing to write");
});

test("a second armor replaces the one worn", async () => {
  const { actor, log, run } = setup();
  assert.deepEqual(await run(ACTOR_COMMANDS.SET_ITEM_EQUIPPED, { itemId: "chain", equipped: true }), { itemId: "chain", equipped: true, unequipped: ["leather"] });
  assert.deepEqual(log, [{ id: "leather", changes: { "system.equipped": false } }, { id: "chain", changes: { "system.equipped": true } }]);
  assert.deepEqual(actor.items.contents.filter(item => item.type === "armor" && item.system.equipped).map(item => item.id), ["chain"]);
});

test("a secondary weapon cannot sit beside a two-handed primary", async () => {
  // Foundryborne 2.2.1 leaves both equipped (character.mjs:678 reads primary.burden); the bow has to go.
  const { actor, run } = setup();
  assert.deepEqual(await run(ACTOR_COMMANDS.SET_ITEM_EQUIPPED, { itemId: "dagger", equipped: true }), { itemId: "dagger", equipped: true, unequipped: ["bow"] });
  assert.deepEqual(actor.items.contents.filter(item => item.type === "weapon" && item.system.equipped).map(item => item.id), ["dagger"]);
});

test("a two-handed primary clears both weapon slots, a one-handed primary keeps the secondary", async () => {
  const { actor, run } = setup();
  const equipped = () => actor.items.contents.filter(item => item.type === "weapon" && item.system.equipped).map(item => item.id);
  await run(ACTOR_COMMANDS.SET_ITEM_EQUIPPED, { itemId: "dagger", equipped: true });
  assert.deepEqual(await run(ACTOR_COMMANDS.SET_ITEM_EQUIPPED, { itemId: "axe", equipped: true }), { itemId: "axe", equipped: true, unequipped: [] });
  assert.deepEqual(equipped(), ["dagger", "axe"]);
  assert.deepEqual(await run(ACTOR_COMMANDS.SET_ITEM_EQUIPPED, { itemId: "bow", equipped: true }), { itemId: "bow", equipped: true, unequipped: ["axe", "dagger"] });
  assert.deepEqual(equipped(), ["bow"]);
});

test("equipping refuses a weapon in Beastform, a bad payload and anything that is not gear", async () => {
  const { actor, log, run } = setup();
  const equip = payload => run(ACTOR_COMMANDS.SET_ITEM_EQUIPPED, payload);
  await assert.rejects(equip({ itemId: "dagger", equipped: "yes" }), refuses("INVALID_INPUT"));
  await assert.rejects(equip({ itemId: "missing", equipped: true }), refuses("TARGET_MISSING", "This item is no longer available."));
  await assert.rejects(equip({ itemId: "", equipped: true }), refuses("INVALID_INPUT"));
  await assert.rejects(equip({ itemId: "card1", equipped: true }), refuses("CAPABILITY_UNAVAILABLE"));
  actor.effects.set("beast", { id: "beast", type: "beastform", disabled: false });
  await assert.rejects(equip({ itemId: "dagger", equipped: true }), refuses("INVALID_STATE", "You cannot use weapons while in a Beastform."));
  assert.deepEqual(log, []);
  // Armor is not a weapon, and a disabled Beastform effect no longer blocks one.
  assert.equal((await equip({ itemId: "chain", equipped: true })).equipped, true);
  actor.effects.get("beast").disabled = true;
  assert.equal((await equip({ itemId: "dagger", equipped: true })).equipped, true);
});

test("an item that belongs to another actor is never resolved", async () => {
  const { actor, run } = setup();
  actor.items.get("dagger").parent = fakeCharacter();
  await assert.rejects(run(ACTOR_COMMANDS.SET_ITEM_EQUIPPED, { itemId: "dagger", equipped: true }), refuses("TARGET_MISSING"));
});

test("a card goes to the vault for free", async () => {
  const { log, run } = setup();
  assert.deepEqual(await run(ACTOR_COMMANDS.MOVE_DAGGERHEART_DOMAIN_CARD, { itemId: "card1", inVault: true }), { itemId: "card1", inVault: true, stressMarked: 0 });
  assert.deepEqual(log, [{ id: "card1", changes: { "system.inVault": true } }]);
});

test("recalling a card marks its recall cost in Stress, and the free move marks nothing", async () => {
  const paid = setup();
  assert.deepEqual(await paid.run(ACTOR_COMMANDS.MOVE_DAGGERHEART_DOMAIN_CARD, { itemId: "card3", inVault: false, payRecallCost: true }),
    { itemId: "card3", inVault: false, stressMarked: 2 });
  assert.deepEqual(paid.log, [
    { id: "hero", changes: { "system.resources.stress.value": 3 } },
    { id: "card3", changes: { "system.inVault": false } }
  ]);
  const free = setup();
  assert.deepEqual(await free.run(ACTOR_COMMANDS.MOVE_DAGGERHEART_DOMAIN_CARD, { itemId: "card3", inVault: false, payRecallCost: false }),
    { itemId: "card3", inVault: false, stressMarked: 0 });
  assert.deepEqual(free.log, [{ id: "card3", changes: { "system.inVault": false } }]);
});

test("a recall is refused without enough unmarked Stress, and nothing is written", async () => {
  const { actor, log, run } = setup();
  actor.system.resources.stress.value = 5;
  await assert.rejects(run(ACTOR_COMMANDS.MOVE_DAGGERHEART_DOMAIN_CARD, { itemId: "card3", inVault: false, payRecallCost: true }),
    refuses("INVALID_STATE", "Not enough unmarked Stress to recall this card."));
  assert.deepEqual(log, []);
  // Exactly enough is allowed, as the native cost check is (value + cost <= max).
  actor.system.resources.stress.value = 4;
  assert.equal((await run(ACTOR_COMMANDS.MOVE_DAGGERHEART_DOMAIN_CARD, { itemId: "card3", inVault: false, payRecallCost: true })).stressMarked, 2);
  assert.equal(actor.system.resources.stress.value, 6);
});

test("a full loadout refuses another card, paid or free, unless the card ignores the limit", async () => {
  const { actor, log, run } = setup({ homebrew: fakeHomebrew({ maxLoadout: 2 }) });
  for (const payRecallCost of [true, false]) {
    await assert.rejects(run(ACTOR_COMMANDS.MOVE_DAGGERHEART_DOMAIN_CARD, { itemId: "card3", inVault: false, payRecallCost }),
      refuses("INVALID_STATE", "You already have the maximum number of domain cards in your loadout. Move one to the vault first."));
  }
  assert.deepEqual(log, []);
  actor.items.get("card3").system.loadoutIgnore = true;
  assert.equal((await run(ACTOR_COMMANDS.MOVE_DAGGERHEART_DOMAIN_CARD, { itemId: "card3", inVault: false, payRecallCost: false })).inVault, false);
});

test("a card move refuses a missing choice, a non-card and a card already where it is asked to go", async () => {
  const { log, run } = setup();
  const move = payload => run(ACTOR_COMMANDS.MOVE_DAGGERHEART_DOMAIN_CARD, payload);
  await assert.rejects(move({ itemId: "card3", inVault: false }), refuses("INVALID_INPUT"), "payRecallCost must be stated");
  await assert.rejects(move({ itemId: "card3" }), refuses("INVALID_INPUT"));
  await assert.rejects(move({ itemId: "bow", inVault: true }), refuses("CAPABILITY_UNAVAILABLE"));
  assert.deepEqual(await move({ itemId: "card3", inVault: true }), { itemId: "card3", inVault: true, stressMarked: 0 });
  assert.deepEqual(await move({ itemId: "card1", inVault: false, payRecallCost: true }), { itemId: "card1", inVault: false, stressMarked: 0 });
  assert.deepEqual(log, []);
});

test("a consumable or loot quantity is set after a stale check", async () => {
  const { log, run } = setup();
  const set = payload => run(ACTOR_COMMANDS.SET_DAGGERHEART_ITEM_QUANTITY, payload);
  assert.deepEqual(await set({ itemId: "potion", quantity: 2, originalQuantity: 3 }), { itemId: "potion", quantity: 2 });
  assert.deepEqual(await set({ itemId: "rope", quantity: 0, originalQuantity: 1 }), { itemId: "rope", quantity: 0 });
  assert.deepEqual(log, [{ id: "potion", changes: { "system.quantity": 2 } }, { id: "rope", changes: { "system.quantity": 0 } }]);
  log.length = 0;
  await assert.rejects(set({ itemId: "potion", quantity: 5, originalQuantity: 3 }), refuses("STALE_VALUE"));
  for (const quantity of [-1, 1.5, 10000, "2", null]) await assert.rejects(set({ itemId: "potion", quantity, originalQuantity: 2 }), refuses("INVALID_INPUT"), String(quantity));
  await assert.rejects(set({ itemId: "bow", quantity: 2, originalQuantity: 1 }), refuses("CAPABILITY_UNAVAILABLE"));
  assert.deepEqual(log, []);
});

test("delete removes inventory items only", async () => {
  const { actor, log, run } = setup();
  assert.deepEqual(await run(ACTOR_COMMANDS.DELETE_ITEM, { itemId: "rope" }), { itemId: "rope", itemName: "50ft of Rope", contentsDeleted: 0 });
  assert.deepEqual(log, [{ id: "rope", deleted: true }]);
  assert.equal(actor.items.has("rope"), false);
  for (const itemId of ["class1", "sub1", "anc1", "card1", "f-hope"]) {
    await assert.rejects(run(ACTOR_COMMANDS.DELETE_ITEM, { itemId }), refuses("CAPABILITY_UNAVAILABLE", "This item can't be deleted here. Use Foundry instead."), itemId);
  }
  actor.items.get("potion").isOwner = false;
  await assert.rejects(run(ACTOR_COMMANDS.DELETE_ITEM, { itemId: "potion" }), refuses("CAPABILITY_UNAVAILABLE"));
  await assert.rejects(run(ACTOR_COMMANDS.DELETE_ITEM, { itemId: "rope" }), refuses("TARGET_MISSING"));
  assert.equal(log.length, 1);
});

test("the native item sheet opens for the exact embedded item", async () => {
  const { actor, run } = setup();
  await run(ACTOR_COMMANDS.OPEN_ITEM_SHEET, { itemId: "card1" });
  assert.deepEqual(actor.items.get("card1").sheet.rendered, [{ force: true }]);
  actor.items.get("bow").sheet = null;
  await assert.rejects(run(ACTOR_COMMANDS.OPEN_ITEM_SHEET, { itemId: "bow" }), refuses("CAPABILITY_UNAVAILABLE"));
  await assert.rejects(run(ACTOR_COMMANDS.OPEN_ITEM_SHEET, { itemId: "nope" }), refuses("TARGET_MISSING"));
});

test("gold updates the enabled denominations only", async () => {
  const { actor, log, run } = setup();
  const original = { handfuls: 4, bags: 1, chests: 0 };
  assert.deepEqual(await run(ACTOR_COMMANDS.UPDATE_CURRENCY, { values: { handfuls: 9, bags: 1, chests: 2 }, originalValues: original }),
    { changed: true, currency: { handfuls: 9, bags: 1, chests: 2 } });
  assert.deepEqual(log, [{ id: "hero", changes: { "system.gold.handfuls": 9, "system.gold.chests": 2 } }]);
  assert.equal(actor.system.gold.coins, 9, "the disabled denomination is left alone");
  log.length = 0;
  assert.deepEqual(await run(ACTOR_COMMANDS.UPDATE_CURRENCY, { values: { handfuls: 9, bags: 1, chests: 2 }, originalValues: { handfuls: 9, bags: 1, chests: 2 } }),
    { changed: false, currency: { handfuls: 9, bags: 1, chests: 2 } });
  assert.deepEqual(log, []);
});

test("gold refuses a disabled denomination, a negative or fractional amount and a stale value", async () => {
  const { log, run } = setup();
  const original = { handfuls: 4, bags: 1, chests: 0 };
  const update = (values, originalValues = original) => run(ACTOR_COMMANDS.UPDATE_CURRENCY, { values, originalValues });
  await assert.rejects(update({ coins: 1, handfuls: 4, bags: 1, chests: 0 }, { coins: 9, ...original }), refuses("INVALID_INPUT"), "coins are switched off");
  await assert.rejects(update({ handfuls: 4, bags: 1 }), refuses("INVALID_INPUT"), "every enabled denomination is required");
  for (const handfuls of [-1, 2.5, "3", 1_000_000]) await assert.rejects(update({ ...original, handfuls }), refuses("INVALID_INPUT"), String(handfuls));
  await assert.rejects(update({ ...original, handfuls: 5 }, { ...original, handfuls: 3 }), refuses("STALE_VALUE"));
  await assert.rejects(run(ACTOR_COMMANDS.UPDATE_CURRENCY, { denomination: "bags", value: 2, originalValue: 1 }), refuses("INVALID_INPUT"));
  assert.deepEqual(log, []);
});

test("a biography section is saved after checking the text the editor opened with", async () => {
  const { log, run } = setup();
  const save = payload => run(ACTOR_COMMANDS.UPDATE_BIOGRAPHY_SECTION, payload);
  const characteristics = { pronouns: "she/her", age: "27", faith: "" };
  await save({ section: "characteristics", values: { pronouns: " they/them ", age: "28", faith: "The Old Wood" }, originalValues: characteristics });
  await save({ section: "background", values: { background: "<p>New.</p>" }, originalValues: { background: "<p>Raised in the wood.</p>" } });
  assert.deepEqual(log, [
    { id: "hero", changes: { "system.biography.characteristics.pronouns": "they/them", "system.biography.characteristics.age": "28", "system.biography.characteristics.faith": "The Old Wood" } },
    { id: "hero", changes: { "system.biography.background": "<p>New.</p>" } }
  ]);
  log.length = 0;
  await assert.rejects(save({ section: "connections", values: { connections: "x" }, originalValues: { connections: "someone else's edit" } }), refuses("STALE_VALUE"));
  await assert.rejects(save({ section: "secrets", values: {}, originalValues: {} }), refuses("INVALID_INPUT"));
  await assert.rejects(save({ section: "background", values: { background: "x", extra: "y" }, originalValues: { background: "<p>New.</p>" } }), refuses("INVALID_INPUT"));
  await assert.rejects(save({ section: "background", values: { background: 5 }, originalValues: { background: "<p>New.</p>" } }), refuses("INVALID_INPUT"));
  assert.deepEqual(log, []);
});

// What the system's diceRoll resolves with: the roll, the costs ticked in the dialog and the queued changes.
function rolled(log, { costs = [], queued = [] } = {}) {
  const resourceUpdates = new FakeResourceUpdateMap(log);
  resourceUpdates.addResources(queued);
  return { roll: fakeDualityRoll({ hope: 9, fear: 4 }), costs, resourceUpdates, message: { id: "msg9" } };
}

test("a trait roll calls the system's roll and settles through the GM when one is connected", async () => {
  const { actor, log, run, context } = setup({ activeGM: { id: "gm1" } });
  const traits = [];
  actor.rollTrait = async trait => { traits.push(trait); return rolled(log, {
    queued: [{ key: "hope", value: 1, total: 1 }],
    costs: [{ key: "hope", value: 1, total: 1, enabled: true }, { key: "stress", value: 1, total: 1, enabled: false }]
  }); };
  const output = await run(ACTOR_COMMANDS.ROLL_ABILITY, { ability: "agility" });
  assert.deepEqual(traits, ["agility"]);
  assert.deepEqual(output, { message: { id: "msg9" } });
  // The Hope gained and the Hope spent cancel out; the unticked Stress cost is dropped.
  assert.deepEqual(log, [{ proxied: [{ key: "hope", value: 0, total: 0 }] }]);
  assert.equal(context.checks, 1);
});

test("with no GM connected the owner writes the actor's own resources, clamped", async () => {
  const { actor, log, run } = setup();
  // A critical success: gain a Hope and clear a Stress, with one Hope spent on an experience in the dialog.
  // Fear belongs to the GM and an item's own resource needs the system's cost fields, so both are left out.
  actor.rollTrait = async () => rolled(log, {
    queued: [{ key: "hope", value: 1, total: 1 }, { key: "stress", value: -1, total: -1 }, { key: "fear", value: 1, total: 1 },
      { key: "armor", value: 1, total: 1 }, { key: "resource", itemId: "card2", value: -1, total: -1 }],
    costs: [{ key: "hope", value: 2, total: 2, enabled: true }]
  });
  await run(ACTOR_COMMANDS.ROLL_ABILITY, { ability: "presence" });
  assert.deepEqual(log, [
    { id: "hero", changes: { "system.resources.hope.value": 2, "system.resources.stress.value": 0 } },
    { id: "hero", armorChange: 1 }
  ]);
  log.length = 0;
  actor.system.resources.hope.value = 5;
  actor.rollTrait = async () => rolled(log, { queued: [{ key: "hope", value: 1, total: 1 }] });
  await run(ACTOR_COMMANDS.ROLL_ABILITY, { ability: "presence" });
  assert.deepEqual(log, [{ id: "hero", changes: { "system.resources.hope.value": 5 } }], "Hope stops at its maximum");
});

test("a cancelled roll dialog changes nothing, and a bad trait is refused before the system is called", async () => {
  const { actor, log, run } = setup();
  let calls = 0;
  actor.rollTrait = async () => { calls += 1; return null; };
  assert.equal(await run(ACTOR_COMMANDS.ROLL_ABILITY, { ability: "finesse" }), null);
  for (const ability of ["dexterity", "", undefined, "constructor", 3]) {
    await assert.rejects(run(ACTOR_COMMANDS.ROLL_ABILITY, { ability }), refuses("INVALID_INPUT"), String(ability));
  }
  delete actor.rollTrait;
  await assert.rejects(run(ACTOR_COMMANDS.ROLL_ABILITY, { ability: "finesse" }), refuses("CAPABILITY_UNAVAILABLE"));
  assert.deepEqual([calls, log], [1, []]);
});

test("the item menu reports what an item is and which edits apply", () => {
  const { actor } = setup();
  assert.deepEqual(actions.readItemMenu(actor, { itemId: "bow" }), {
    itemId: "bow", name: "Longbow", type: "weapon", activities: [],
    canEquip: true, equipped: true, canMove: false, inVault: false, canDelete: true, canOpenSheet: true
  });
  assert.deepEqual(actions.readItemMenu(actor, { itemId: "card3" }), {
    itemId: "card3", name: "Brace", type: "domainCard", activities: [],
    canEquip: false, equipped: false, canMove: true, inVault: true, canDelete: false, canOpenSheet: true
  });
  assert.throws(() => actions.readItemMenu(actor, { itemId: "gone" }), refuses("TARGET_MISSING"));
  assert.equal(actions.resolveItem(actor, "bow"), actor.items.get("bow"));
});

test("fingerprints keep unrelated commands apart and repeat taps together", () => {
  const print = (name, payload) => actions.fingerprint(name, "Actor.hero", payload);
  assert.notEqual(print(ACTOR_COMMANDS.ROLL_ABILITY, { ability: "agility" }), print(ACTOR_COMMANDS.ROLL_ABILITY, { ability: "finesse" }));
  assert.equal(print(ACTOR_COMMANDS.SET_DAGGERHEART_RESOURCE, { resource: "hope", value: 1 }), print(ACTOR_COMMANDS.SET_DAGGERHEART_RESOURCE, { resource: "hope", value: 2 }));
  assert.notEqual(print(ACTOR_COMMANDS.SET_DAGGERHEART_RESOURCE, { resource: "hope" }), print(ACTOR_COMMANDS.SET_DAGGERHEART_RESOURCE, { resource: "stress" }));
  // Equipping one weapon can unequip another, so every equip on the actor shares one lock.
  assert.equal(print(ACTOR_COMMANDS.SET_ITEM_EQUIPPED, { itemId: "bow" }), print(ACTOR_COMMANDS.SET_ITEM_EQUIPPED, { itemId: "dagger" }));
  assert.notEqual(print(ACTOR_COMMANDS.DELETE_ITEM, { itemId: "rope" }), print(ACTOR_COMMANDS.DELETE_ITEM, { itemId: "potion" }));
  assert.notEqual(print(ACTOR_COMMANDS.UPDATE_CURRENCY, {}), actions.fingerprint(ACTOR_COMMANDS.UPDATE_CURRENCY, "Actor.other", {}));
});

test("result fields pass each handler's outcome to the renderer and nothing else", () => {
  assert.deepEqual(actions.resultFields(ACTOR_COMMANDS.SET_ITEM_EQUIPPED, { itemId: "bow", equipped: true, unequipped: ["axe"], extra: 1 }),
    { itemId: "bow", equipped: true, unequipped: ["axe"] });
  assert.deepEqual(actions.resultFields(ACTOR_COMMANDS.MOVE_DAGGERHEART_DOMAIN_CARD, { itemId: "card3", inVault: false, stressMarked: 2 }),
    { itemId: "card3", inVault: false, stressMarked: 2 });
  assert.deepEqual(actions.resultFields(ACTOR_COMMANDS.ROLL_ABILITY, { message: { id: "msg9" } }), {});
  assert.deepEqual(actions.resultFields(ACTOR_COMMANDS.OPEN_ITEM_SHEET, null), {});
});
