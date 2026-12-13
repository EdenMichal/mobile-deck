// Unit tests for Equip and Attune from the mobile sheet (dnd5e): the attunement limit, the commands
// against fake documents, the actor record and the strings. Run: node --test tests/*.test.mjs
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { ACTOR_COMMANDS } from "../src/kernel/command-names.mjs";
import { attunementFull, attunementSlots } from "../src/foundry/systems/dnd5e/attunement.mjs";
import { dnd5eActorActions } from "../src/foundry/systems/dnd5e/actor-actions.mjs";

afterEach(() => { delete globalThis.game; });

// A character with a sword, a plain cloak, and three rings that need attunement, two of them attuned.
// dnd5e 5.3.2 counts attuned items into system.attributes.attunement.value while preparing data.
function world({ max = 3 } = {}) {
  const updates = [];
  const actor = { id: "a1", name: "Tamsin", type: "character", items: null, system: { attributes: { attunement: { value: 0, max } } } };
  const make = (id, type, system) => ({ id, name: id, type, parent: actor, isOwner: true, system,
    async update(data) {
      updates.push([id, data]);
      if ("system.attuned" in data) { system.attuned = data["system.attuned"]; recount(); }
      if ("system.equipped" in data) system.equipped = data["system.equipped"];
      return this;
    } });
  const all = [
    make("sword", "weapon", { equipped: false, attunement: "", attuned: false }),
    make("cloak", "equipment", { equipped: true, attunement: "", attuned: false }),
    make("ring1", "equipment", { equipped: true, attunement: "required", attuned: true }),
    make("ring2", "equipment", { equipped: true, attunement: "required", attuned: true }),
    make("ring3", "equipment", { equipped: false, attunement: "required", attuned: false })
  ];
  const recount = () => { actor.system.attributes.attunement.value = all.filter(item => item.system.attuned).length; };
  recount();
  actor.items = { get: id => all.find(item => item.id === id), contents: all, [Symbol.iterator]: () => all[Symbol.iterator]() };
  return { actor, updates, all };
}

const equip = (actor, itemId, equipped) => dnd5eActorActions.handlers[ACTOR_COMMANDS.SET_ITEM_EQUIPPED](actor, { itemId, equipped });
const attune = (actor, itemId, attuned) => dnd5eActorActions.handlers[ACTOR_COMMANDS.SET_ITEM_ATTUNED](actor, { itemId, attuned });

test("attunement slots come from dnd5e's derived count and the actor's limit", () => {
  const { actor } = world();
  assert.deepEqual(attunementSlots(actor), { value: 2, max: 3 });
  assert.equal(attunementFull(actor), false);
  actor.system.attributes.attunement.value = 3;
  assert.equal(attunementFull(actor), true);
  // Without a derived value, count the attuned items that can be attuned.
  delete actor.system.attributes.attunement.value;
  assert.deepEqual(attunementSlots(actor), { value: 2, max: 3 });
  // Actors that don't track attunement have no slots.
  assert.equal(attunementSlots({ system: { attributes: {} } }), null);
  assert.equal(attunementSlots({ system: { attributes: { attunement: { max: "x" } } } }), null);
  assert.equal(attunementFull({ system: {} }), false);
});

test("equip and unequip update system.equipped on the actor's own item", async () => {
  const { actor, updates } = world();
  assert.deepEqual(await equip(actor, "sword", true), { itemId: "sword", equipped: true });
  assert.deepEqual(await equip(actor, "cloak", false), { itemId: "cloak", equipped: false });
  assert.deepEqual(updates, [["sword", { "system.equipped": true }], ["cloak", { "system.equipped": false }]]);
  await assert.rejects(equip(actor, "sword", true), error => error.code === "STALE_STATE");
});

test("attune works under the limit, and ending attunement frees a slot", async () => {
  const { actor, updates } = world();
  assert.deepEqual(await attune(actor, "ring3", true), { itemId: "ring3", attuned: true });
  assert.deepEqual(attunementSlots(actor), { value: 3, max: 3 });
  assert.deepEqual(await attune(actor, "ring1", false), { itemId: "ring1", attuned: false });
  assert.deepEqual(attunementSlots(actor), { value: 2, max: 3 });
  assert.deepEqual(updates, [["ring3", { "system.attuned": true }], ["ring1", { "system.attuned": false }]]);
});

test("attune is refused at the limit, and nothing changes", async () => {
  const { actor, updates } = world({ max: 2 });
  await assert.rejects(attune(actor, "ring3", true), error => error.code === "CAPABILITY_UNAVAILABLE" && /All 2 attunement slots are in use/u.test(error.message));
  assert.deepEqual(updates, []);
  // Over the limit (the GM lowered it), ending attunement still works.
  const over = world({ max: 1 });
  assert.deepEqual(await attune(over.actor, "ring2", false), { itemId: "ring2", attuned: false });
});

test("items without attunement, and other actors' items, are refused", async () => {
  const { actor } = world();
  await assert.rejects(attune(actor, "sword", true), error => error.code === "CAPABILITY_UNAVAILABLE");
  const stranger = world().all[0];
  actor.items.get = id => (id === "foreign" ? { ...stranger, id: "foreign", parent: { id: "other" } } : undefined);
  await assert.rejects(equip(actor, "foreign", true), error => error.code === "CAPABILITY_UNAVAILABLE");
});

test("the actor record carries the attunement slots for the Inventory tab", () => {
  const source = fs.readFileSync(new URL("../src/foundry/systems/dnd5e/actor-view.mjs", import.meta.url), "utf8");
  assert.match(source, /attunement: attunementSlots\(actor\),/u);
});

test("the item row turns the shield and sun badges into toggles", () => {
  const source = fs.readFileSync(new URL("../src/features/characters/systems/dnd5e/presenter.mjs", import.meta.url), "utf8");
  assert.match(source, /withItemStateToggles\(withPrepareToggle\(itemStatusCluster\(/u);
  assert.match(source, /attunementMeter\(actor\.attunement, actor\.inventory/u);
});

// Localization: every key the feature reads exists in en, en-AU and ru, and the code's English fallback matches en.json.
test("every equip and attune string is in all three locales, with matching English fallbacks", () => {
  const read = path => fs.readFileSync(new URL(path, import.meta.url), "utf8");
  const toggles = read("../src/features/characters/systems/dnd5e/item-state-toggles.mjs");
  const presenter = read("../src/features/characters/systems/dnd5e/presenter.mjs");
  const actions = read("../src/foundry/systems/dnd5e/actor-actions.mjs");
  const used = new Map();
  for (const [, key, fallback] of toggles.matchAll(/t\("([A-Za-z]+)", "((?:[^"\\]|\\.)*)"/gu)) used.set(`VEMOBILE.Character.ItemToggles.${key}`, fallback);
  for (const [, key, fallback] of (presenter + actions).matchAll(/"(VEMOBILE\.Character\.(?:ItemToggles|CommandGateway)\.Attunement[A-Za-z]*)",\s*"((?:[^"\\]|\\.)*)"/gu)) used.set(key, fallback);
  assert.ok(used.size >= 9, `found ${used.size} keys`);
  const lookup = (dictionary, key) => key.split(".").reduce((node, part) => node?.[part], dictionary);
  const dictionaries = Object.fromEntries(["en", "en-AU", "ru"].map(locale => [locale, JSON.parse(read(`../locales/${locale}.json`))]));
  for (const [locale, dictionary] of Object.entries(dictionaries)) {
    for (const key of used.keys()) assert.equal(typeof lookup(dictionary, key), "string", `${locale} is missing ${key}`);
  }
  for (const [key, fallback] of used) assert.equal(lookup(dictionaries.en, key), fallback, `en.json and the code disagree on ${key}`);
  const keys = record => Object.keys(record ?? {}).sort();
  for (const locale of ["en-AU", "ru"]) assert.deepEqual(keys(dictionaries[locale].VEMOBILE.Character.ItemToggles), keys(dictionaries.en.VEMOBILE.Character.ItemToggles), `${locale} ItemToggles keys`);
});
