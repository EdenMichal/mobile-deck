// The Daggerheart character record: shared fields the frame reads, and everything else under
// record.daggerheart as plain frozen data. Run: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeCharacter, fakeGame, fakeHomebrew } from "./fixtures/daggerheart-character.mjs";
import { createActorDirectoryRecord, createActorViewRecord } from "../src/foundry/systems/daggerheart/actor-view.mjs";

const actors = { directory: createActorDirectoryRecord, view: createActorViewRecord };
// The view passes on whatever the actions side says this user may do.
const capabilities = Object.freeze({ owner: true });

function viewOf(actor, game = fakeGame({ actors: [actor] })) {
  globalThis.game = game;
  return actors.view(actor, game.user, () => capabilities, []);
}

function isPlainFrozen(value) {
  if (value === null || typeof value !== "object") return typeof value !== "function";
  if (!Object.isFrozen(value)) return false;
  if (!Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype) return false;
  return Object.values(value).every(isPlainFrozen);
}

test("the directory record carries the shared chooser fields", () => {
  const actor = fakeCharacter();
  globalThis.game = fakeGame({ actors: [actor] });
  assert.deepEqual(actors.directory(actor), {
    id: "hero", sourceUuid: "Actor.hero", name: "Wren", img: "wren.webp", type: "character",
    themeClassKey: "daggerheart-ranger", themeClassKeys: ["daggerheart-ranger"],
    // Folders as { id, name, sort }: the chooser keys its tree on the id and sorts on the rest.
    sort: 100, folderPath: [{ id: "f-party", name: "Party", sort: 1 }, { id: "f-heroes", name: "Heroes", sort: 2 }],
    header: { customImage: "", labels: { level: "Level" } },
    level: 2, classes: [{ id: "class1", name: "Ranger", levels: 2 }], npc: null
  });
});

test("the chooser builds its folder tree from the directory record", async () => {
  const { buildCharacterMenuTree } = await import("../src/features/characters/character-menu.mjs");
  const actor = fakeCharacter();
  globalThis.game = fakeGame({ actors: [actor] });
  const tree = buildCharacterMenuTree([actors.directory(actor), { ...actors.directory(actor), id: "loose", folderPath: [] }]);
  const party = tree.folders.get("f-party");
  assert.deepEqual([tree.actors.map(entry => entry.id), party.folder.name, [...party.folders.keys()], party.folders.get("f-heroes").actors.map(entry => entry.id)],
    [["loose"], "Party", ["f-heroes"], ["hero"]]);
  // A folder with no id cannot be keyed, so the path stops there.
  actor.folder = { name: "Nameless", folder: null };
  assert.deepEqual(actors.directory(actor).folderPath, []);
});

test("a homebrew class and a character with no class both take the neutral theme", () => {
  const homebrew = fakeCharacter();
  homebrew.items.get("class1").name = "Stormcaller";
  homebrew.items.get("class1")._stats = {};
  assert.deepEqual(actors.directory(homebrew).themeClassKeys, ["neutral"]);
  const blank = fakeCharacter({ items: [] });
  const record = actors.directory(blank);
  assert.deepEqual([record.themeClassKeys, record.classes, record.level], [["neutral"], [], 2]);
});

test("a non-character has no Daggerheart record", () => {
  const actor = fakeCharacter();
  actor.type = "adversary";
  const record = viewOf(actor);
  assert.deepEqual([record.daggerheart, record.themeClassKeys, record.classes], [null, ["neutral"], []]);
});

test("the view keeps the shared fields and adds a frozen record.daggerheart", () => {
  const record = viewOf(fakeCharacter());
  assert.deepEqual(Object.keys(record), [
    "id", "sourceUuid", "name", "img", "type", "themeClassKey", "themeClassKeys", "sort", "folderPath", "header", "level", "classes", "npc",
    "hp", "capabilities", "inventory", "spells", "features", "items", "daggerheart"
  ]);
  // Hit Points are marks made out of the maximum.
  assert.deepEqual(record.hp, { value: 2, max: 6, temp: 0 });
  assert.equal(record.capabilities, capabilities);
  assert.deepEqual(record.spells, []);
  assert.deepEqual(record.inventory.map(item => `${item.id}>${item.containerId}`),
    ["bow>equipped", "dagger>", "axe>", "leather>equipped", "chain>", "potion>", "rope>"]);
  assert.deepEqual(record.features.filter(item => item.type === "domainCard").map(item => `${item.id}>${item.containerId}`),
    ["card1>loadout", "card2>loadout", "card3>vault"]);
  assert.ok(isPlainFrozen(record.daggerheart), "plain frozen data, no documents or functions");
  assert.doesNotThrow(() => structuredClone(record), "the record survives transport");
});

test("traits, resources and derived numbers read the prepared data", () => {
  const dh = viewOf(fakeCharacter()).daggerheart;
  assert.deepEqual([dh.level, dh.tier, dh.canLevelUp, dh.needsSetup], [2, 2, false, false]);
  assert.deepEqual(dh.traits.map(trait => [trait.key, trait.label, trait.short, trait.value, trait.tierMarked]), [
    ["agility", "Agility", "AGI", 2, false], ["strength", "Strength", "STR", -1, false], ["finesse", "Finesse", "FIN", 1, true],
    ["instinct", "Instinct", "INS", 1, false], ["presence", "Presence", "PRE", 0, false], ["knowledge", "Knowledge", "KNO", 0, false]
  ]);
  // Hit Points, Stress and armor count marks up; Hope is a pool that is spent.
  assert.deepEqual(dh.resources, {
    hitPoints: { value: 2, max: 6, reversed: true, label: "Hit Points" },
    stress: { value: 1, max: 6, reversed: true, label: "Stress" },
    hope: { value: 3, max: 5, reversed: false, label: "Hope" },
    armor: { value: 1, max: 3, reversed: true, label: "Armor", itemId: "leather" }
  });
  assert.deepEqual([dh.evasion, dh.proficiency, dh.scars], [12, 1, 1]);
  assert.deepEqual(dh.damageThresholds, { major: 8, severe: 15 });
  const { moves, ...death } = dh.death;
  assert.deepEqual(death, { state: "", allHitPointsMarked: false, moveAvailable: false, blazeOfGlory: false, riskToClear: 0 });
  assert.deepEqual(moves.map(move => [move.id, move.name, move.automated]), [["avoidDeath", "Avoid Death", true], ["riskItAll", "Risk It All", true], ["blazeOfGlory", "Blaze Of Glory", true]]);
  assert.deepEqual(dh.conditions, [{ id: "vulnerable", label: "Vulnerable" }]);
  assert.deepEqual(dh.biography, { pronouns: "she/her", age: "27", faith: "" });
});

test("armor falls back to the equipped armor when the prepared resource is missing", () => {
  const actor = fakeCharacter();
  delete actor.system.resources.armor;
  assert.deepEqual(viewOf(actor).daggerheart.resources.armor, { value: 1, max: 3, reversed: true, label: "Armor", itemId: "leather" });
  actor.items.get("leather").system.equipped = false;
  assert.deepEqual(viewOf(actor).daggerheart.resources.armor, { value: 0, max: 0, reversed: true, label: "Armor", itemId: "" });
});

test("a waiting level-up, a marked-out character and a throwing tier getter are all read safely", () => {
  const actor = fakeCharacter();
  actor.system.levelData.level.changed = 3;
  actor.system.resources.hitPoints.value = 9;
  actor.statuses = new Set(["deathMove"]);
  Object.defineProperty(actor.system, "tier", { get() { throw new Error("no tier covers this level"); } });
  const dh = viewOf(actor).daggerheart;
  assert.deepEqual([dh.canLevelUp, dh.tier], [true, 2]);
  assert.equal(dh.resources.hitPoints.value, 6, "a value past the maximum is clamped");
  assert.deepEqual({ ...dh.death, moves: [] }, { state: "deathMove", allHitPointsMarked: true, moveAvailable: true, moves: [], blazeOfGlory: false, riskToClear: 0 });
});

test("experiences are listed with their modifiers", () => {
  assert.deepEqual(viewOf(fakeCharacter()).daggerheart.experiences, [
    { id: "exp1", name: "Royal Forester", value: 2, description: "", core: true },
    { id: "exp2", name: "Never Lost", value: 2, description: "In the wild.", core: true }
  ]);
});

test("gold lists only the enabled denominations, with the world's own labels", () => {
  const dh = viewOf(fakeCharacter()).daggerheart;
  assert.deepEqual(dh.gold, { title: "Gold", denominations: [
    { key: "handfuls", label: "Handfuls", icon: "fa-solid fa-coins", value: 4 },
    { key: "bags", label: "Purses", icon: "fa-solid fa-sack", value: 1 },
    { key: "chests", label: "Chests", icon: "fa-solid fa-treasure-chest", value: 0 }
  ] });
});

test("class, subclass, heritage and domains name the character's origin", () => {
  const dh = viewOf(fakeCharacter()).daggerheart;
  assert.deepEqual(dh.class, { id: "class1", name: "Ranger", img: "ranger.webp", slug: "ranger", domains: ["bone", "sage"] });
  assert.deepEqual(dh.subclass, { id: "sub1", name: "Wayfinder", img: "wayfinder.webp", spellcastingTrait: "agility", featureState: 1 });
  assert.equal(dh.multiclass, null);
  assert.deepEqual([dh.ancestry.name, dh.community.name], ["Elf", "Wildborne"]);
  assert.deepEqual(dh.domains, [{ key: "bone", label: "Bone", img: "" }, { key: "sage", label: "Sage", img: "" }]);
});

test("weapons come equipped primary first, then equipped secondary, then the rest by name", () => {
  const actor = fakeCharacter();
  assert.deepEqual(viewOf(actor).daggerheart.weapons.map(weapon => weapon.id), ["bow", "axe", "dagger"]);
  // Swap to the axe and dagger: the primary still leads and the unequipped bow drops to the end.
  actor.items.get("bow").system.equipped = false;
  actor.items.get("axe").system.equipped = true;
  actor.items.get("dagger").system.equipped = true;
  const weapons = viewOf(actor).daggerheart.weapons;
  assert.deepEqual(weapons.map(weapon => weapon.id), ["axe", "dagger", "bow"]);
  assert.deepEqual(weapons[2], {
    id: "bow", name: "Longbow", img: "bow.webp", equipped: false, secondary: false,
    burden: "twoHanded", burdenLabel: "Two-Handed", trait: "agility", traitLabel: "Agility",
    range: "veryFar", rangeLabel: "Very Far", damage: "1d8 + 3", damageTypes: ["physical"], tier: 1,
    actions: [{ id: "bowAtk", name: "Attack", type: "attack", unavailable: false, blocked: "", uses: null }]
  });
  assert.deepEqual(weapons[1].actions.map(action => action.id), ["dagAtk", "dagAct"], "the attack leads the weapon's own actions");
});

test("weapon damage counts dice by proficiency", () => {
  const actor = fakeCharacter();
  actor.system.proficiency = 2;
  assert.equal(viewOf(actor).daggerheart.weapons[0].damage, "2d8 + 3");
});

test("armor lists the equipped piece first with its score and marks", () => {
  assert.deepEqual(viewOf(fakeCharacter()).daggerheart.armor, [
    { id: "leather", name: "Leather Armor", img: "leather.webp", equipped: true, tier: 1, score: 3, marks: 1, baseThresholds: { major: 6, severe: 13 }, actions: [] },
    { id: "chain", name: "Chainmail Armor", img: "chain.webp", equipped: false, tier: 1, score: 4, marks: 0, baseThresholds: { major: 7, severe: 15 }, actions: [] }
  ]);
});

test("domain cards split into loadout and vault with the loadout limit", () => {
  const cards = viewOf(fakeCharacter()).daggerheart.domainCards;
  assert.deepEqual(cards.loadout.map(card => card.id), ["card1", "card2"]);
  assert.deepEqual(cards.vault.map(card => [card.id, card.recallCost, card.inVault]), [["card3", 2, true]]);
  assert.deepEqual([cards.loadoutLimit, cards.loadoutCount, cards.loadoutFull], [5, 2, false]);
  assert.deepEqual(cards.loadout[1].resource, {
    type: "simple", value: 1, max: 1, maxFormula: "@system.proficiency", icon: "fa-leaf",
    recovery: "longRest", progression: "decreasing", dieFaces: "d4", dice: []
  });
  assert.deepEqual([cards.loadout[0].domainLabel, cards.loadout[0].typeLabel, cards.loadout[1].typeLabel], ["Sage", "Ability", "Spell"]);
});

test("the loadout is full at the world's limit and unlimited when the limit is zero", () => {
  const actor = fakeCharacter();
  const full = viewOf(actor, fakeGame({ homebrew: fakeHomebrew({ maxLoadout: 2 }) })).daggerheart.domainCards;
  assert.deepEqual([full.loadoutLimit, full.loadoutCount, full.loadoutFull], [2, 2, true]);
  // The system stores 0 for no limit and turns it into Infinity at init (Homebrew.mjs:199-203).
  for (const maxLoadout of [0, Infinity]) {
    const open = viewOf(actor, fakeGame({ homebrew: fakeHomebrew({ maxLoadout }) })).daggerheart.domainCards;
    assert.deepEqual([open.loadoutLimit, open.loadoutFull], [null, false]);
  }
});

test("features are grouped by origin, and a subclass feature waits for its tier", () => {
  const actor = fakeCharacter();
  const groups = viewOf(actor).daggerheart.features;
  assert.deepEqual(groups.map(group => [group.origin, group.label, group.sourceName, group.items.map(item => item.id)]), [
    ["class", "Class", "Ranger", ["f-hope"]],
    ["subclass", "Subclass", "Wayfinder", ["f-found"]],
    ["ancestry", "Ancestry", "Elf", ["f-anc"]],
    ["community", "Community", "Wildborne", ["f-com"]],
    ["other", "Features", "", ["f-other"]]
  ]);
  assert.deepEqual(groups[0].items[0], {
    id: "f-hope", name: "Hold Them Off", img: "hope.webp", description: "<p>Spend 3 Hope.</p>", form: "action", identifier: "hope",
    multiclass: false, actions: [{ id: "holdAct", name: "Hold Them Off", type: "effect", unavailable: false, blocked: "", uses: null }], resource: null
  });
  assert.deepEqual(groups[4].items[0].resource.dice, [{ index: "0", value: 4, used: false }, { index: "1", value: 2, used: true }]);
  actor.items.get("sub1").system.featureState = 2;
  assert.deepEqual(viewOf(actor).daggerheart.features[1].items.map(item => item.id), ["f-found", "f-spec"]);
});

test("an action record says when it is spent or cannot be paid, by the gateway's own rule", () => {
  const actor = fakeCharacter();
  const hold = actor.items.get("f-hope").system.actions[0];
  const drink = actor.items.get("potion").system.actions[0];
  const action = (record, group, id) => record.daggerheart[group].flatMap(entry => entry.items ?? [entry]).find(item => item.id === id).actions[0];
  Object.assign(hold, { cost: [], uses: { value: 1, max: "1" } });
  drink.cost = [{ key: "quantity", value: 1, itemId: "potion" }];
  actor.items.get("potion").system.quantity = 0;
  let record = viewOf(actor);
  assert.deepEqual(action(record, "features", "f-hope"), { id: "holdAct", name: "Hold Them Off", type: "effect", unavailable: false, blocked: "uses", uses: { value: 1, max: 1 } });
  assert.equal(record.daggerheart.inventory.consumables[0].actions[0].blocked, "quantity");
  // Hope 3 of 5, Stress 1 of 6: a cost one past either is blocked, exactly enough is not.
  Object.assign(hold, { cost: [{ key: "hope", value: 4 }], uses: { value: 0, max: "2" } });
  assert.deepEqual(action(viewOf(actor), "features", "f-hope").blocked, "hope");
  hold.cost = [{ key: "stress", value: 6 }];
  assert.equal(action(viewOf(actor), "features", "f-hope").blocked, "stress");
  hold.cost = [{ key: "stress", value: 5 }, { key: "hope", value: 3 }];
  assert.deepEqual(action(viewOf(actor), "features", "f-hope"), { id: "holdAct", name: "Hold Them Off", type: "effect", unavailable: false, blocked: "", uses: { value: 0, max: 2 } });
  // An item tracker cost is the system's to check.
  hold.cost = [{ key: "resource", value: 9, itemId: "f-hope" }];
  assert.equal(action(viewOf(actor), "features", "f-hope").blocked, "");
});

test("consumables and loot carry their quantities", () => {
  const inventory = viewOf(fakeCharacter()).daggerheart.inventory;
  assert.deepEqual(inventory.consumables.map(item => [item.id, item.quantity, item.actions.length]), [["potion", 3, 1]]);
  assert.deepEqual(inventory.loot.map(item => [item.id, item.quantity]), [["rope", 1]]);
});

test("effects name the item they come from", () => {
  const actor = fakeCharacter();
  actor.effects.set("e1", { id: "e1", name: "Vulnerable", img: "v.webp", disabled: false, isSuppressed: false, parent: actor, statuses: new Set(["vulnerable"]) });
  actor.effects.set("e2", { id: "e2", name: "Brace", img: "b.webp", disabled: false, isSuppressed: true, parent: actor.items.get("card3"), statuses: new Set() });
  assert.deepEqual(viewOf(actor).daggerheart.effects, [
    { id: "e1", name: "Vulnerable", img: "v.webp", disabled: false, suppressed: false, sourceItemId: "", statuses: ["vulnerable"] },
    { id: "e2", name: "Brace", img: "b.webp", disabled: false, suppressed: true, sourceItemId: "card3", statuses: [] }
  ]);
});

test("an empty new character is flagged for setup and still builds a whole record", () => {
  const dh = viewOf(fakeCharacter({ items: [] })).daggerheart;
  assert.equal(dh.needsSetup, true);
  assert.deepEqual([dh.class, dh.subclass, dh.ancestry, dh.community, dh.domains, dh.weapons, dh.armor], [null, null, null, null, [], [], []]);
  assert.deepEqual(dh.features.map(group => group.items.length), [0, 0, 0, 0, 0]);
  assert.deepEqual([dh.domainCards.loadout, dh.domainCards.vault, dh.domainCards.loadoutCount], [[], [], 0]);
});

test("a record with no readable Homebrew setting keeps the system defaults", () => {
  const dh = viewOf(fakeCharacter(), { ...fakeGame(), settings: { get() { throw new Error("not registered"); } } }).daggerheart;
  assert.equal(dh.domainCards.loadoutLimit, 5);
  assert.deepEqual(dh.gold.denominations.map(coin => [coin.key, coin.label, coin.value]),
    [["coins", "Coins", 9], ["handfuls", "Handfuls", 4], ["bags", "Bags", 1], ["chests", "Chests", 0]]);
});
