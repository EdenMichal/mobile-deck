// The pure rules behind Daggerheart player item creation: a draft from the phone form becomes the
// changes merged over the system's default item source, or per-field error codes.
// Run: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CREATABLE_TYPES, LIMITS, descriptionHtml, emptyDraft, iconChoices, itemChangesFromDraft, itemCreateErrorMessage, weaponPreview
} from "../src/kernel/daggerheart-item-create-rules.mjs";

const OPTIONS = Object.freeze({
  types: [
    { value: "weapon", label: "Weapon", img: "systems/daggerheart/assets/icons/documents/items/battered-axe.svg" },
    { value: "armor", label: "Armor", img: "systems/daggerheart/assets/icons/documents/items/chest-armor.svg" },
    { value: "consumable", label: "Consumable", img: "systems/daggerheart/assets/icons/documents/items/round-potion.svg" },
    { value: "loot", label: "Loot", img: "systems/daggerheart/assets/icons/documents/items/open-treasure-chest.svg" }
  ],
  tiers: [1, 2, 3, 4],
  traits: [{ value: "agility", label: "Agility" }, { value: "finesse", label: "Finesse" }, { value: "knowledge", label: "Knowledge" }],
  ranges: [{ value: "melee", label: "Melee" }, { value: "veryClose", label: "Very Close" }, { value: "far", label: "Far" }],
  burdens: [{ value: "oneHanded", label: "One-Handed" }, { value: "twoHanded", label: "Two-Handed" }],
  damageTypes: [{ value: "physical", label: "Physical" }, { value: "magical", label: "Magical" }],
  dice: ["d4", "d6", "d8", "d10", "d12"],
  icons: {
    weapon: ["systems/daggerheart/assets/icons/documents/items/battered-axe.svg", "icons/weapons/bows/longbow-gold-pink.webp"],
    armor: ["systems/daggerheart/assets/icons/documents/items/chest-armor.svg"],
    consumable: ["systems/daggerheart/assets/icons/documents/items/round-potion.svg"],
    loot: ["systems/daggerheart/assets/icons/documents/items/open-treasure-chest.svg"]
  }
});

const weaponDraft = (change = {}) => ({ ...emptyDraft("weapon", OPTIONS), name: "Moon Bow", trait: "finesse", ...change });
const armorDraft = (change = {}) => ({ ...emptyDraft("armor", OPTIONS), name: "Scale Mail", armorScore: "4", major: "7", severe: "15", ...change });

test("players create weapons, armor, consumables and loot, nothing else", () => {
  assert.deepEqual([...CREATABLE_TYPES], ["weapon", "armor", "consumable", "loot"]);
  assert.ok(Object.isFrozen(CREATABLE_TYPES) && Object.isFrozen(LIMITS));
  for (const type of ["domainCard", "feature", "class", "beastform", "", undefined]) {
    assert.deepEqual(itemChangesFromDraft({ type, name: "X" }, OPTIONS), { ok: false, errors: { type: "choice" } }, String(type));
  }
  assert.deepEqual(itemChangesFromDraft(null, OPTIONS), { ok: false, errors: { type: "choice" } });
});

test("a new draft starts from the system's defaults, with the trait left for the player to choose", () => {
  assert.deepEqual(emptyDraft("weapon", OPTIONS), {
    type: "weapon", name: "", img: OPTIONS.icons.weapon[0], description: "",
    tier: 1, slot: "primary", burden: "oneHanded", trait: "", range: "melee", damageDie: "d8", damageBonus: 0, damageType: "physical",
    armorScore: "", major: "", severe: "", quantity: 1
  });
  assert.equal(emptyDraft("loot", OPTIONS).img, OPTIONS.icons.loot[0]);
});

test("a weapon becomes partial changes for the default source: tier, slot, burden and the attack's trait, range and damage", () => {
  const result = itemChangesFromDraft(weaponDraft({ tier: "2", slot: "secondary", burden: "twoHanded", range: "far",
    damageDie: "d6", damageBonus: "3", damageType: "magical", img: "icons/weapons/bows/longbow-gold-pink.webp", description: "Silver <string>\n\nSings at night." }), OPTIONS);
  assert.deepEqual(result, { ok: true, type: "weapon", changes: {
    name: "Moon Bow", img: "icons/weapons/bows/longbow-gold-pink.webp",
    system: {
      description: "<p>Silver &lt;string&gt;</p><p>Sings at night.</p>",
      tier: 2, secondary: true, burden: "twoHanded",
      attack: { range: "far", roll: { trait: "finesse" }, damage: { parts: { hitPoints: { type: ["magical"], value: { dice: "d6", bonus: 3 } } } } }
    }
  } });
});

test("a weapon never carries a whole attack: no id, no multiplier, nothing the default would lose", () => {
  const { changes } = itemChangesFromDraft(weaponDraft(), OPTIONS);
  const attack = changes.system.attack;
  assert.deepEqual(Object.keys(attack).sort(), ["damage", "range", "roll"]);
  assert.equal(Object.hasOwn(attack, "_id"), false);
  assert.deepEqual(attack.damage.parts.hitPoints.value, { dice: "d8", bonus: null }, "no bonus is stored as the system's null, and the multiplier stays the default's");
  assert.equal(changes.system.secondary, false);
  assert.equal(Object.hasOwn(changes.system, "quantity"), false);
});

test("armor writes its tier, score and base thresholds", () => {
  assert.deepEqual(itemChangesFromDraft(armorDraft({ tier: 3 }), OPTIONS), { ok: true, type: "armor", changes: {
    name: "Scale Mail", img: OPTIONS.icons.armor[0],
    system: { description: "", tier: 3, armor: { max: 4 }, baseThresholds: { major: 7, severe: 15 } }
  } });
});

test("consumables and loot write a quantity", () => {
  assert.deepEqual(itemChangesFromDraft({ ...emptyDraft("consumable", OPTIONS), name: " Tonic ", quantity: "3" }, OPTIONS), { ok: true, type: "consumable", changes: {
    name: "Tonic", img: OPTIONS.icons.consumable[0], system: { description: "", quantity: 3 }
  } });
  assert.equal(itemChangesFromDraft({ ...emptyDraft("loot", OPTIONS), name: "Gem", quantity: "" }, OPTIONS).changes.system.quantity, 1, "blank is one");
});

test("the name is required and short", () => {
  assert.deepEqual(itemChangesFromDraft(weaponDraft({ name: "   " }), OPTIONS).errors, { name: "required" });
  assert.deepEqual(itemChangesFromDraft(weaponDraft({ name: "x".repeat(LIMITS.name + 1) }), OPTIONS).errors, { name: "tooLong" });
  assert.deepEqual(itemChangesFromDraft(weaponDraft({ description: "x".repeat(LIMITS.description + 1) }), OPTIONS).errors, { description: "tooLong" });
});

test("only a preset picture for the type is accepted", () => {
  assert.deepEqual(itemChangesFromDraft(weaponDraft({ img: "worlds/secret/map.webp" }), OPTIONS).errors, { img: "choice" });
  assert.deepEqual(itemChangesFromDraft(armorDraft({ img: OPTIONS.icons.weapon[1] }), OPTIONS).errors, { img: "choice" });
  assert.equal(itemChangesFromDraft(weaponDraft({ img: "" }), OPTIONS).changes.img, OPTIONS.icons.weapon[0]);
  assert.deepEqual(iconChoices("armor", OPTIONS), OPTIONS.icons.armor);
  assert.deepEqual(iconChoices("armor", { ...OPTIONS, icons: {} }), [OPTIONS.types[1].img], "the type's default when no presets");
});

test("weapon choices come from the system's lists, and numbers are whole and in range", () => {
  const errors = (change) => itemChangesFromDraft(weaponDraft(change), OPTIONS).errors;
  assert.deepEqual(errors({ trait: "" }), { trait: "required" });
  assert.deepEqual(errors({ trait: "luck" }), { trait: "choice" });
  assert.deepEqual(errors({ range: "self" }), { range: "choice" });
  assert.deepEqual(errors({ burden: "threeHanded" }), { burden: "choice" });
  assert.deepEqual(errors({ slot: "tertiary" }), { slot: "choice" });
  assert.deepEqual(errors({ damageDie: "d20" }), { damageDie: "choice" });
  assert.deepEqual(errors({ damageDie: "2d6" }), { damageDie: "choice" });
  assert.deepEqual(errors({ damageType: "direct" }), { damageType: "choice" });
  for (const tier of [0, 5, "1.5", "two", -1]) assert.deepEqual(errors({ tier }), { tier: "wholeNumber" }, String(tier));
  for (const damageBonus of [-1, 100, "2.5", "lots"]) assert.deepEqual(errors({ damageBonus }), { damageBonus: "wholeNumber" }, String(damageBonus));
  assert.equal(itemChangesFromDraft(weaponDraft({ damageBonus: "" }), OPTIONS).ok, true, "blank bonus is none");
  assert.equal(itemChangesFromDraft(weaponDraft({ damageBonus: LIMITS.bonus }), OPTIONS).ok, true);
});

test("armor needs a score and thresholds, with major below severe", () => {
  const errors = (change) => itemChangesFromDraft(armorDraft(change), OPTIONS).errors;
  assert.deepEqual(errors({ armorScore: "", major: "", severe: "" }), { armorScore: "required", major: "required", severe: "required" });
  assert.deepEqual(errors({ armorScore: "13" }), { armorScore: "wholeNumber" });
  assert.deepEqual(errors({ armorScore: "-1" }), { armorScore: "wholeNumber" });
  assert.deepEqual(errors({ major: "0" }), { major: "wholeNumber" });
  assert.deepEqual(errors({ severe: "100" }), { severe: "wholeNumber" });
  assert.deepEqual(errors({ major: "15", severe: "15" }), { major: "order" });
  assert.deepEqual(errors({ major: "16", severe: "15" }), { major: "order" });
  assert.equal(itemChangesFromDraft(armorDraft({ armorScore: "0" }), OPTIONS).ok, true, "a score of 0 is allowed");
  assert.deepEqual(errors({ tier: "9" }), { tier: "wholeNumber" });
});

test("quantity is a whole number from 1 to the limit", () => {
  for (const quantity of [0, -2, 10000, "1.5", "many"]) {
    assert.deepEqual(itemChangesFromDraft({ ...emptyDraft("loot", OPTIONS), name: "Gem", quantity }, OPTIONS).errors, { quantity: "wholeNumber" }, String(quantity));
  }
  assert.equal(itemChangesFromDraft({ ...emptyDraft("loot", OPTIONS), name: "Gem", quantity: 9999 }, OPTIONS).ok, true);
});

test("the form's other fields do not leak into another type's changes", () => {
  const { changes } = itemChangesFromDraft({ ...weaponDraft(), type: "loot", img: "", quantity: 2, armorScore: "x", major: "y" }, OPTIONS);
  assert.deepEqual(changes.system, { description: "", quantity: 2 });
});

test("the weapon preview reads like the sheet: trait, range, die and bonus, damage type", () => {
  assert.equal(weaponPreview(weaponDraft({ range: "far", damageDie: "d6", damageBonus: "3" }), OPTIONS), "Finesse · Far · d6+3 · Physical");
  assert.equal(weaponPreview(weaponDraft({ trait: "", damageBonus: "" }), OPTIONS), "Melee · d8 · Physical");
});

test("descriptions are escaped HTML paragraphs", () => {
  assert.equal(descriptionHtml(""), "");
  assert.equal(descriptionHtml("  one\ntwo\r\n\r\nthree & <b>four</b> "), "<p>one<br>two</p><p>three &amp; &lt;b&gt;four&lt;/b&gt;</p>");
});

test("each error has one plain sentence under VEMOBILE.DAGGERHEART.ItemCreate.Errors", () => {
  const message = (field, code) => itemCreateErrorMessage(field, code);
  assert.deepEqual(message("name", "required"), { key: "VEMOBILE.DAGGERHEART.ItemCreate.Errors.NameRequired", fallback: "Give it a name." });
  assert.deepEqual(message("trait", "required"), { key: "VEMOBILE.DAGGERHEART.ItemCreate.Errors.Trait", fallback: "Choose a trait." });
  assert.deepEqual(message("major", "order"), { key: "VEMOBILE.DAGGERHEART.ItemCreate.Errors.Order", fallback: "Major must be below severe." });
  assert.equal(message("damageBonus", "wholeNumber").fallback, "Damage bonus is a whole number from 0 to 99.");
  assert.equal(message("range", "choice").fallback, "Pick one of the listed options.");
  for (const [field, code] of [["name", "tooLong"], ["description", "tooLong"], ["img", "choice"], ["tier", "wholeNumber"], ["armorScore", "required"],
    ["major", "wholeNumber"], ["severe", "required"], ["quantity", "wholeNumber"]]) {
    assert.doesNotMatch(message(field, code).fallback, /[–—]/u);
    assert.match(message(field, code).key, /^VEMOBILE\.DAGGERHEART\.ItemCreate\.Errors\.\w+$/u);
  }
});
