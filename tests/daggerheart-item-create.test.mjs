// Daggerheart player item creation, Foundry side: the form's options from the system config, and the
// CREATE_ITEM handler against a fake Item document class that behaves like Foundryborne 2.2.1's.
// Run: node --test tests/*.test.mjs
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { fakeCharacter, fakeGame } from "./fixtures/daggerheart-character.mjs";
import { ACTOR_COMMANDS } from "../src/kernel/command-names.mjs";
import { daggerheartActorActions as actions } from "../src/foundry/systems/daggerheart/actor-actions.mjs";
import { canCreateItem, createItem, readItemCreatorOptions } from "../src/foundry/systems/daggerheart/item-create.mjs";

const ICONS = "systems/daggerheart/assets/icons/documents/items";
const DEFAULT_ATTACK_ID = "8UP6F6ApEFH5euNm";

// The system's default source for each type, as `new DHItem({ name, type }).toObject()` returns it.
function defaultSource({ name, type }) {
  const base = { _id: null, name, type, img: "", system: { description: null, attribution: { source: "", page: null, artist: "" } },
    effects: [], folder: null, sort: 0, ownership: { default: 0 }, flags: {} };
  if (type === "weapon") {
    Object.assign(base.system, { tier: 1, equipped: false, secondary: false, burden: "oneHanded", weaponFeatures: [], quantity: 1, actions: {},
      rules: { attack: { roll: { trait: null } } },
      attack: { name: "Attack", img: "icons/skills/melee/blood-slash-foam-red.webp", _id: DEFAULT_ATTACK_ID, baseAction: true, chatDisplay: false,
        systemPath: "attack", type: "attack", range: "melee", target: { type: "any", amount: 1 }, roll: { trait: "agility", type: "attack" },
        damage: { parts: { hitPoints: { type: ["physical"], value: { multiplier: "prof", flatMultiplier: 1, dice: "d8", bonus: null, custom: { enabled: false, formula: "" } } } } } } });
    base.img = `${ICONS}/battered-axe.svg`;
  }
  if (type === "armor") Object.assign(base.system, { tier: 1, equipped: false, armor: { current: 0, max: 0 }, baseThresholds: { major: 0, severe: 0 }, armorFeatures: [], quantity: 1, actions: {} });
  if (type === "consumable") Object.assign(base.system, { quantity: 1, consumeOnUse: true, actions: {} });
  if (type === "loot") Object.assign(base.system, { quantity: 1, actions: {} });
  return base;
}

class FakeItem {
  constructor(data) { this.data = data; }
  toObject() { return structuredClone(defaultSource(this.data)); }
}

const model = (file) => ({ DEFAULT_ICON: `${ICONS}/${file}` });

// Foundry's mergeObject as the handler uses it: objects merge, everything else (arrays included) replaces.
function mergeObject(target, source) {
  for (const [key, value] of Object.entries(source)) {
    if (value && typeof value === "object" && !Array.isArray(value) && target[key] && typeof target[key] === "object" && !Array.isArray(target[key])) mergeObject(target[key], value);
    else target[key] = value;
  }
  return target;
}

function world({ created = [], result = null, users = [{ id: "gm1", isGM: true }, { id: "user1", isGM: false }] } = {}) {
  const log = [];
  const actor = fakeCharacter({ log });
  actor.createEmbeddedDocuments = async (name, data) => {
    created.push({ name, data: structuredClone(data) });
    return result ?? data.map((entry, index) => ({ id: `new${index}`, name: entry.name, type: entry.type }));
  };
  const game = fakeGame({ actors: [actor] });
  game.user.name = "Mira <b>";
  game.users = Object.assign(users, { activeGM: users.find((user) => user.isGM) ?? null });
  globalThis.game = game;
  globalThis.CONFIG = {
    Item: { documentClass: FakeItem, dataModels: {
      weapon: model("battered-axe.svg"), armor: model("chest-armor.svg"), consumable: model("round-potion.svg"), loot: model("open-treasure-chest.svg"),
      domainCard: model("card-play.svg"), feature: model("stars-stack.svg")
    } },
    DH: { GENERAL: {
      range: { self: { label: "DAGGERHEART.CONFIG.Range.self.name" }, melee: { label: "DAGGERHEART.CONFIG.Range.melee.name" },
        veryClose: { label: "DAGGERHEART.CONFIG.Range.veryClose.name" }, close: { label: "DAGGERHEART.CONFIG.Range.close.name" },
        far: { label: "DAGGERHEART.CONFIG.Range.far.name" }, veryFar: { label: "DAGGERHEART.CONFIG.Range.veryFar.name" } },
      burden: { oneHanded: { value: "oneHanded", label: "DAGGERHEART.CONFIG.Burden.oneHanded" }, twoHanded: { value: "twoHanded", label: "DAGGERHEART.CONFIG.Burden.twoHanded" } },
      damageTypes: { physical: { id: "physical", label: "DAGGERHEART.CONFIG.DamageType.physical.name" }, magical: { id: "magical", label: "DAGGERHEART.CONFIG.DamageType.magical.name" } },
      diceTypes: { d4: "d4", d6: "d6", d8: "d8", d10: "d10", d12: "d12", d20: "d20" }
    } }
  };
  let ids = 0;
  globalThis.foundry = { utils: { mergeObject, randomID: () => `fresh${String(++ids).padStart(11, "0")}` } };
  const sent = [];
  globalThis.ChatMessage = { create: async (data) => { sent.push(data); return data; }, getSpeaker: ({ actor: speaker }) => ({ actor: speaker.id }) };
  const context = { checks: 0, assertCurrent() { this.checks += 1; } };
  return { actor, game, created, sent, log, context };
}

afterEach(() => { delete globalThis.CONFIG; delete globalThis.game; delete globalThis.foundry; delete globalThis.ChatMessage; });

const weapon = (change = {}) => ({ type: "weapon", name: "Moon Bow", img: "", tier: "2", slot: "secondary", burden: "twoHanded", trait: "finesse",
  range: "far", damageDie: "d6", damageBonus: "3", damageType: "physical", description: "", ...change });

test("options: the four inventory types with the system's default art, and its traits, ranges, burdens, damage types and dice", () => {
  world();
  const options = readItemCreatorOptions();
  assert.deepEqual(options.types, [
    { value: "weapon", label: "Weapon", img: `${ICONS}/battered-axe.svg` }, { value: "armor", label: "Armor", img: `${ICONS}/chest-armor.svg` },
    { value: "consumable", label: "Consumable", img: `${ICONS}/round-potion.svg` }, { value: "loot", label: "Loot", img: `${ICONS}/open-treasure-chest.svg` }
  ]);
  assert.deepEqual(options.traits.map((entry) => entry.value), ["agility", "strength", "finesse", "instinct", "presence", "knowledge"]);
  assert.equal(options.traits[2].label, "Finesse");
  assert.deepEqual(options.ranges, [{ value: "melee", label: "Melee" }, { value: "veryClose", label: "Very Close" }, { value: "close", label: "Close" },
    { value: "far", label: "Far" }, { value: "veryFar", label: "Very Far" }], "everything but self");
  assert.deepEqual(options.burdens, [{ value: "oneHanded", label: "One-Handed" }, { value: "twoHanded", label: "Two-Handed" }]);
  assert.deepEqual(options.damageTypes, [{ value: "physical", label: "Physical" }, { value: "magical", label: "Magical" }]);
  assert.deepEqual(options.dice, ["d4", "d6", "d8", "d10", "d12"], "d4 to d12 only");
  assert.deepEqual(options.tiers, [1, 2, 3, 4]);
  for (const type of ["weapon", "armor", "consumable", "loot"]) {
    assert.equal(options.icons[type][0], options.types.find((entry) => entry.value === type).img, `${type} default comes first`);
    assert.ok(options.icons[type].length >= 8, type);
    assert.ok(options.icons[type].slice(1).every((path) => path.startsWith("icons/")), `${type} presets are Foundry core icons`);
  }
});

test("options: the system's built-in lists stand in when its config cannot be read, and an undefined type is left out", () => {
  world();
  globalThis.CONFIG = { Item: { documentClass: FakeItem, dataModels: { weapon: model("battered-axe.svg"), loot: model("open-treasure-chest.svg") } } };
  const options = readItemCreatorOptions();
  assert.deepEqual(options.types.map((entry) => entry.value), ["weapon", "loot"]);
  assert.deepEqual(options.ranges.map((entry) => entry.value), ["melee", "veryClose", "close", "far", "veryFar"]);
  assert.deepEqual(options.dice, ["d4", "d6", "d8", "d10", "d12"]);
  assert.deepEqual(options.damageTypes.map((entry) => entry.value), ["physical", "magical"]);
});

test("only an owned character that can hold items may create them", () => {
  const { actor } = world();
  assert.equal(canCreateItem(actor), true);
  assert.equal(canCreateItem({ ...actor, type: "party" }), false);
  assert.equal(canCreateItem({ ...actor, type: "adversary" }), false);
  assert.equal(canCreateItem({ type: "character" }), false);
  assert.equal(actions.capabilitiesForActor(actor, globalThis.game.user).createItem, true);
  actor.testUserPermission = () => false;
  assert.equal(actions.capabilitiesForActor(actor, globalThis.game.user).createItem, false);
  assert.deepEqual(actions.readItemCreator(actor), readItemCreatorOptions());
  assert.throws(() => actions.readItemCreator({ type: "party" }), (error) => error.code === "CAPABILITY_UNAVAILABLE");
});

test("a weapon is built from the system's default source with the form's values merged in and a fresh attack id", async () => {
  const { actor, created, context } = world();
  const output = await actions.handlers[ACTOR_COMMANDS.CREATE_ITEM](actor, { draft: weapon() }, context);
  assert.deepEqual(output, { itemId: "new0", itemName: "Moon Bow", type: "weapon" });
  assert.equal(context.checks, 1, "the session is rechecked right before the write");
  assert.equal(created.length, 1);
  assert.equal(created[0].name, "Item");
  const [source] = created[0].data;
  const expected = defaultSource({ name: "Moon Bow", type: "weapon" });
  delete expected._id;
  Object.assign(expected.system, { tier: 2, secondary: true, burden: "twoHanded", description: "" });
  Object.assign(expected.system.attack, { _id: "fresh00000000001", range: "far", roll: { trait: "finesse", type: "attack" } });
  expected.system.attack.damage.parts.hitPoints.value = { ...expected.system.attack.damage.parts.hitPoints.value, dice: "d6", bonus: 3 };
  assert.deepEqual(source, expected);
  assert.equal(Object.hasOwn(source, "_id"), false);
  assert.equal(source.system.attack.damage.parts.hitPoints.value.multiplier, "prof", "the default multiplier stays");
});

test("armor, consumables and loot start from the default source too", async () => {
  const { actor, created, context } = world();
  const run = (draft) => actions.handlers[ACTOR_COMMANDS.CREATE_ITEM](actor, { draft }, context);
  await run({ type: "armor", name: "Scale Mail", tier: 2, armorScore: "4", major: "7", severe: "15", description: "Heavy." });
  await run({ type: "consumable", name: "Tonic", quantity: "3" });
  await run({ type: "loot", name: "Gem", img: "icons/commodities/gems/pearl-beige-smooth.webp" });
  const [armor, tonic, gem] = created.map((call) => call.data[0]);
  assert.deepEqual(armor.system.armor, { current: 0, max: 4 });
  assert.deepEqual(armor.system.baseThresholds, { major: 7, severe: 15 });
  assert.equal(armor.system.tier, 2);
  assert.equal(armor.system.description, "<p>Heavy.</p>");
  assert.equal(armor.img, `${ICONS}/chest-armor.svg`, "the default picture");
  assert.equal(tonic.system.quantity, 3);
  assert.equal(tonic.system.consumeOnUse, true, "the default's own fields stay");
  assert.equal(gem.system.quantity, 1);
  assert.equal(gem.img, "icons/commodities/gems/pearl-beige-smooth.webp");
});

test("the GMs get one whisper naming the player, item, type and character", async () => {
  const { actor, sent, context } = world({ users: [{ id: "gm1", isGM: true }, { id: "user1", isGM: false }, { id: "gm2", isGM: true }] });
  await actions.handlers[ACTOR_COMMANDS.CREATE_ITEM](actor, { draft: { type: "consumable", name: "Tonic & Ale" } }, context);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].whisper, ["gm1", "gm2"]);
  assert.deepEqual(sent[0].speaker, { actor: "hero" });
  assert.equal(sent[0].content, '<p class="ve-item-created-note">Mira &lt;b&gt; created Tonic &amp; Ale (Consumable) on Wren.</p>');
});

test("with no GM in the world the item is still created and nothing is sent", async () => {
  const { actor, sent, created, context } = world({ users: [{ id: "user1", isGM: false }] });
  const output = await actions.handlers[ACTOR_COMMANDS.CREATE_ITEM](actor, { draft: { type: "loot", name: "Gem" } }, context);
  assert.equal(output.itemId, "new0");
  assert.equal(created.length, 1);
  assert.equal(sent.length, 0);
});

test("a failed chat note does not fail the creation", async () => {
  const { actor, context } = world();
  globalThis.ChatMessage.create = async () => { throw new Error("socket down"); };
  const warn = console.warn;
  console.warn = () => {};
  try {
    assert.equal((await actions.handlers[ACTOR_COMMANDS.CREATE_ITEM](actor, { draft: { type: "loot", name: "Gem" } }, context)).itemId, "new0");
  } finally { console.warn = warn; }
});

test("an empty create result is a failure, and no whisper goes out", async () => {
  const { actor, sent, context } = world({ result: [] });
  await assert.rejects(actions.handlers[ACTOR_COMMANDS.CREATE_ITEM](actor, { draft: weapon() }, context),
    (error) => error.code === "COMMAND_FAILED" && error.message === "The item could not be created.");
  assert.equal(sent.length, 0);
});

test("a bad draft is refused with its field's message, before anything is written", async () => {
  const { actor, created, sent, context } = world();
  const refused = (draft, message) => assert.rejects(actions.handlers[ACTOR_COMMANDS.CREATE_ITEM](actor, { draft }, context),
    (error) => error.code === "INVALID_INPUT" && error.message === message);
  await refused(weapon({ name: " " }), "Give it a name.");
  await refused({ type: "armor", name: "Mail", armorScore: "3", major: "9", severe: "9" }, "Major must be below severe.");
  await refused(weapon({ damageBonus: "120" }), "Damage bonus is a whole number from 0 to 99.");
  await refused(weapon({ img: "worlds/secret/map.webp" }), "Pick one of the pictures shown.");
  await refused({ type: "domainCard", name: "Fireball" }, "Pick one of the listed options.");
  await refused(null, "Pick one of the listed options.");
  assert.equal(created.length, 0);
  assert.equal(sent.length, 0);
  assert.equal(context.checks, 0);
});

test("only a character may create, and a missing document class is refused", async () => {
  const { actor, created, context } = world();
  const party = { ...actor, type: "party" };
  await assert.rejects(createItem(party, { draft: weapon() }, context), (error) => error.code === "CAPABILITY_UNAVAILABLE");
  globalThis.CONFIG.Item.documentClass = undefined;
  await assert.rejects(createItem(actor, { draft: weapon() }, context), (error) => error.code === "CAPABILITY_UNAVAILABLE");
  assert.equal(created.length, 0);
});

test("the command is busy per type and name, and returns the new item's id and name", () => {
  const draft = weapon({ name: "  Moon Bow " });
  assert.equal(actions.fingerprint(ACTOR_COMMANDS.CREATE_ITEM, "Actor.hero", { draft }), `Actor.hero:${ACTOR_COMMANDS.CREATE_ITEM}:weapon:Moon Bow`);
  assert.deepEqual(actions.resultFields(ACTOR_COMMANDS.CREATE_ITEM, { itemId: "i1", itemName: "Moon Bow", type: "weapon", extra: 1 }),
    { itemId: "i1", itemName: "Moon Bow", type: "weapon" });
});
