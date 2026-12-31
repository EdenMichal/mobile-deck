// Add from compendiums: the list, the add command (stacking, containers, refusals) and the phone sheet's step.
// Run: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { all, createScope, element, fire } from "./fixtures/fake-dom.mjs";
import { ACTOR_COMMANDS } from "../src/kernel/command-names.mjs";
import { addLibraryItem, readItemLibrary, readLibraryItem } from "../src/foundry/systems/dnd5e/item-library.mjs";
import { filterLibrary } from "../src/features/characters/systems/dnd5e/item-library.mjs";

const { openItemCreator } = await import("../src/features/characters/systems/dnd5e/item-create.mjs");

const ENTRIES = [
  { uuid: "Compendium.ddb.items.Item.potion", name: "Potion of Healing", img: "p.webp", type: "consumable", system: { rarity: "common" }, book: "DMG 2024", packLabel: "DDB Items", tier: { label: "5.5e Core", tone: "core55" } },
  { uuid: "Compendium.home.items.Item.blade", name: "Ash Blade", img: "", type: "weapon", system: { rarity: "veryRare" }, book: "", packLabel: "Homebrew", tier: null },
  { uuid: "Compendium.ddb.items.Item.pack", name: "Explorer's Pack", img: "", type: "container", system: {}, book: "PHB", packLabel: "DDB Items", tier: null },
  { uuid: "Compendium.ddb.spells.Item.fire", name: "Fireball", img: "", type: "spell", system: {}, book: "PHB", packLabel: "Spells", tier: null }
];
const find = async filter => ENTRIES.filter(filter);

function world() {
  const sent = [];
  const docs = Object.fromEntries(ENTRIES.map(entry => [entry.uuid, { ...entry, id: entry.uuid.split(".").pop(), system: { quantity: 1, ...entry.system } }]));
  globalThis.fromUuid = async uuid => docs[uuid] ?? null;
  globalThis.CONFIG = { Item: { typeLabels: { weapon: "Weapon", consumable: "Consumable", container: "Container" },
    documentClass: { createWithContents: async ([doc], { transformFirst }) => [{ ...transformFirst(doc), _id: "new-pack" }, { _id: "rope", name: "Rope", type: "loot", system: { container: "new-pack", quantity: 1 } }] } },
  DND5E: { itemRarity: { common: "Common", veryRare: "very rare" } } };
  globalThis.game = { i18n: { localize: key => key }, user: { name: "Mira <b>" }, users: [{ id: "gm", isGM: true }, { id: "p", isGM: false }],
    items: { fromCompendium: doc => ({ name: doc.name, type: doc.type, img: doc.img, system: { ...doc.system, equipped: true }, _stats: { compendiumSource: doc.uuid } }) } };
  globalThis.ChatMessage = { create: async data => { sent.push(data); return data; } };
  return sent;
}
function hero(items = []) {
  const created = [];
  const map = new Map(items.map(item => [item.id, item]));
  return { created, id: "a", name: "Tamsin", type: "character", items: { get: id => map.get(id), [Symbol.iterator]: () => map.values() },
    createEmbeddedDocuments: async (_type, data, options) => { created.push({ data, options }); return data.map((entry, index) => ({ id: entry._id ?? `new${index}`, name: entry.name })); } };
}
const copies = async () => [];
const uuid = name => ENTRIES.find(entry => entry.name === name).uuid;

test("the list holds carried items only, with labels and where each comes from", async () => {
  world();
  const items = await readItemLibrary(hero(), { find });
  assert.deepEqual(items.map(item => item.name), ["Potion of Healing", "Ash Blade", "Explorer's Pack"]);
  assert.deepEqual([items[1].typeLabel, items[1].rarityLabel, items[1].source], ["Weapon", "Very rare", "Homebrew"]);
  await assert.rejects(readItemLibrary({ type: "npc" }, { find }), error => error.code === "CAPABILITY_UNAVAILABLE");
});

test("adding makes a loose, unequipped copy that remembers its source, and whispers the GM", async () => {
  const sent = world();
  const actor = hero();
  let checked = 0;
  const result = await addLibraryItem(actor, { uuid: uuid("Potion of Healing"), quantity: 3 }, { assertCurrent: () => { checked += 1; } }, { find, copies });
  assert.deepEqual(result, { itemId: "new0", itemName: "Potion of Healing", quantity: 3 });
  const [data] = actor.created[0].data;
  assert.equal(data.system.quantity, 3);
  assert.equal("equipped" in data.system, false);
  assert.equal(data._stats.compendiumSource, uuid("Potion of Healing"));
  assert.equal(checked, 1);
  assert.deepEqual(sent[0].whisper, ["gm"]);
  assert.match(sent[0].content, /Mira &lt;b&gt; added 3× Potion of Healing to Tamsin/u);
});

test("a second potion joins the stack; another weapon doesn't", async () => {
  world();
  const own = (id, name, type, quantity) => ({ id, name, type, system: { quantity }, _stats: { compendiumSource: uuid(name) },
    updates: [], async update(change) { this.updates.push(change); } });
  const potion = own("p1", "Potion of Healing", "consumable", 2);
  const blade = own("b1", "Ash Blade", "weapon", 1);
  const actor = hero([potion, blade]);
  assert.equal((await addLibraryItem(actor, { uuid: uuid("Potion of Healing"), quantity: 2 }, {}, { find, copies })).itemId, "p1");
  assert.deepEqual(potion.updates, [{ "system.quantity": 4 }]);
  assert.equal(actor.created.length, 0);
  await addLibraryItem(actor, { uuid: uuid("Ash Blade") }, {}, { find, copies });
  assert.equal(blade.updates.length, 0);
  assert.equal(actor.created.length, 1);
});

test("a container comes with its contents, one at a time", async () => {
  world();
  const actor = hero();
  const result = await addLibraryItem(actor, { uuid: uuid("Explorer's Pack"), quantity: 5 }, {}, { find, copies });
  assert.equal(result.quantity, 1);
  assert.deepEqual(actor.created[0].options, { keepId: true });
  assert.deepEqual(actor.created[0].data.map(entry => entry.name), ["Explorer's Pack", "Rope"]);
  assert.equal(actor.created[0].data[1].system.container, "new-pack");
});

test("anything the list doesn't offer, and a bad quantity, is refused without a write", async () => {
  const sent = world();
  const actor = hero();
  for (const bad of [uuid("Fireball"), "Compendium.secret.items.Item.x", "Actor.boss.Item.y", null, { uuid: 1 }]) {
    await assert.rejects(addLibraryItem(actor, { uuid: bad }, {}, { find, copies }), error => error.code === "TARGET_MISSING");
  }
  for (const quantity of [0, -1, 1.5, 10000, "3", NaN]) {
    await assert.rejects(addLibraryItem(actor, { uuid: uuid("Ash Blade"), quantity }, {}, { find, copies }), error => error.code === "INVALID_INPUT");
  }
  await assert.rejects(addLibraryItem(actor, { uuid: uuid("Ash Blade") }, { assertCurrent: () => { throw new Error("stale"); } }, { find, copies }), /stale/u);
  assert.equal(actor.created.length, 0);
  assert.equal(sent.length, 0);
});

test("monster attacks, stored items and lesser copies stay out of the list", async () => {
  world();
  const entry = (name, more) => ({ uuid: `x.${name}.${more.pack}`, name, img: "", type: "weapon", system: {}, rules: "2024", priority: 10, ...more });
  const list = [entry("Bite", { system: { type: { value: "natural" } } }), entry("Chain", { pack: "dnd5e.monsterfeatures24" }),
    entry("Bedroll", { type: "loot", system: { container: "pack" } }),
    entry("Crowbar", { type: "equipment", pack: "world.ddb", priority: 30 }), entry("crowbar", { type: "loot", pack: "dnd5e.equipment24" }),
    entry("Torch", { type: "consumable", pack: "world.ddb", rules: "2014", priority: 30 }), entry("Torch", { type: "consumable", pack: "dnd5e.equipment24" })];
  const items = await readItemLibrary(hero(), { find: async filter => list.filter(filter) });
  assert.deepEqual(items.map(item => item.uuid), ["x.Crowbar.world.ddb", "x.Torch.world.ddb", "x.Torch.dnd5e.equipment24"], "both editions of the torch stay");
});

test("an imported pack with nothing inside is swapped for a filled copy of the same edition", async () => {
  world();
  const docs = { old: 5, full: 7 };
  const fromPacks = globalThis.fromUuid;
  globalThis.fromUuid = async id => (id in docs ? { uuid: id, name: "Explorer's Pack", type: "container", system: { quantity: 1, contents: { size: docs[id] } } } : fromPacks(id));
  const packs = async () => [{ uuid: uuid("Explorer's Pack") }, { uuid: "old", rules: "2014" }, { uuid: "full", rules: undefined }];
  const actor = hero();
  await addLibraryItem(actor, { uuid: uuid("Explorer's Pack") }, {}, { find, copies: packs });
  assert.equal(actor.created[0].data[0]._stats.compendiumSource, "full");
});

test("details show a readable description, without roll buttons or links to tap", async () => {
  world();
  const saved = globalThis.foundry;
  const doc = { id: "potion", uuid: uuid("Potion of Healing"), name: "Potion of Healing", type: "consumable", effects: [], labels: {},
    system: { quantity: 1, identified: true, equipped: false, description: { value: "Regain [[/heal 2d4 + 2]]." }, equippableItemCardProperties: ["DND5E.Unequipped"] } };
  globalThis.fromUuid = async () => doc;
  globalThis.foundry = { applications: { ux: { TextEditor: { implementation: { enrichHTML: async (html, options) => {
    assert.equal(options.secrets, false);
    return html.replace("[[/heal 2d4 + 2]]", '<span class="roll-link-group" data-type="heal"><a class="roll-link" data-action="roll">2d4 + 2</a></span>');
  } } } } } };
  try {
    const record = await readLibraryItem(hero(), doc.uuid, { find });
    assert.equal(record.descriptionHtml, "Regain <span><span>2d4 + 2</span></span>.");
    assert.deepEqual([record.startQuantity, record.single, record.properties], [1, false, []]);
    assert.equal(record.details.some(row => row.key === "Equipped"), false);
  } finally { globalThis.foundry = saved; }
});

test("search matches every word in any order, with the type and rarity filters", () => {
  const names = filter => filterLibrary(ENTRIES.map(entry => ({ ...entry, rarity: entry.system.rarity ?? "" })), filter).map(entry => entry.name);
  assert.deepEqual(names({ query: "healing  POT" }), ["Potion of Healing"]);
  assert.deepEqual(names({ type: "weapon" }), ["Ash Blade"]);
  assert.deepEqual(names({ rarity: "veryRare", query: "potion" }), []);
});

function sheet(items, execute = async () => ({ itemName: "Potion of Healing", quantity: 2 })) {
  const screen = element("div");
  screen.className = "ve-character-screen";
  const anchor = element("button");
  screen.append(anchor);
  const calls = [];
  openItemCreator(anchor, { sourceUuid: "Actor.mira", name: "Mira" }, {
    localize: (_key, fallback) => fallback,
    readCharacterItemCreator: () => ({ types: [{ value: "loot", label: "Loot", img: "" }, { value: "weapon", label: "Weapon", img: "" }], currencies: [], icons: {} }),
    readCharacterItemLibrary: async () => items, readCharacterLibraryItem: async () => null,
    notifyCharacterStatus: () => true, execute: async (...args) => { calls.push(args); return execute(...args); }
  }, createScope());
  return { screen, calls };
}
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

test("the sheet opens the list, draws it in pages, and Escape steps back to the types", async () => {
  const items = Array.from({ length: 70 }, (_, index) => ({ uuid: `u${index}`, name: `Gem ${index}`, img: "", type: "loot", typeLabel: "Loot", rarity: "", rarityLabel: "", source: "", tier: null }));
  const { screen } = sheet(items);
  await fire(all(screen, ".ve-item-library-open")[0], "click");
  await settle();
  assert.equal(all(screen, ".ve-item-library-row").length, 60);
  await fire(all(screen, ".ve-item-library-more")[0], "click");
  assert.equal(all(screen, ".ve-item-library-row").length, 70);
  await fire(all(screen, ".ve-item-create-chip").find(chip => chip.dataset.type === "weapon"), "click");
  assert.equal(all(screen, ".ve-item-library-row").length, 0);
  assert.equal(all(screen, ".ve-item-library-message")[0].textContent, "No items match.");
  await fire(all(screen, ".ve-item-create-layer")[0], "keydown", { key: "Escape", stopPropagation() {} });
  assert.equal(all(screen, ".ve-item-library").length, 0);
  assert.equal(all(screen, ".ve-item-create-type").length, 2);
});

test("the command name is stable", () => assert.equal(ACTOR_COMMANDS.ADD_LIBRARY_ITEM, "actor.add-library-item"));
