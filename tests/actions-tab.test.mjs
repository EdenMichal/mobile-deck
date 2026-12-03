// Unit tests for the D&D5e Actions tab: grouping, row numbers, the turn tracker's state and its strings. Run: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { BASIC_ACTIONS, actionRowMetadata, actionSectionFor, groupActions } from "../src/features/characters/systems/dnd5e/actions.mjs";

const activity = (id, activationType, extra = {}) => ({ id, activationType, details: [], damage: [], ...extra });
const ids = (section) => section.groups.flatMap((group) => group.items.map((item) => item.id));
const sectionOf = (sections, key) => sections.find((section) => section.key === key);

test("activation types map onto the section they belong in", () => {
  assert.equal(actionSectionFor("action"), "action");
  assert.equal(actionSectionFor("Bonus"), "bonus");
  assert.equal(actionSectionFor("reaction"), "reaction");
  assert.equal(actionSectionFor("minute"), "other");
  assert.equal(actionSectionFor("special"), "other");
  assert.equal(actionSectionFor("none"), null);
  assert.equal(actionSectionFor(""), null);
});

test("rows are grouped by what they spend, from the character's usable items", () => {
  const actor = {
    inventory: [
      { id: "sword", name: "Longsword", type: "weapon", equipped: true, activities: [activity("swing", "action")] },
      { id: "spare", name: "Spare Dagger", type: "weapon", equipped: false, activities: [activity("stab", "action")] },
      { id: "potion", name: "Potion of Healing", type: "consumable", subtype: "potion", activities: [activity("drink", "bonus")] },
      { id: "scroll", name: "Scroll", type: "consumable", subtype: "scroll", activities: [activity("read", "action")] },
      { id: "rope", name: "Rope", type: "loot", activities: [] }
    ],
    spells: [
      { id: "bolt", name: "Fire Bolt", type: "spell", level: 0, activities: [activity("cast", "action")] },
      { id: "shield", name: "Shield", type: "spell", level: 1, preparationEligible: true, preparationState: 1, activities: [activity("ward", "reaction")] },
      { id: "sleep", name: "Sleep", type: "spell", level: 1, preparationEligible: true, preparationState: 0, activities: [activity("nap", "action")] },
      { id: "identify", name: "Identify", type: "spell", level: 1, activities: [activity("look", "minute")] }
    ],
    features: [
      { id: "class", name: "Fighter", type: "class", activities: [activity("x", "action")] },
      { id: "wind", name: "Second Wind", type: "feat", uses: { value: 2, max: 3 }, activities: [activity("heal", "bonus")] },
      { id: "style", name: "Defense", type: "feat", activities: [] },
      { id: "both", name: "Two-way Feature", type: "feat", activities: [activity("a1", "action"), activity("b1", "bonus"), activity("a2", "action")] }
    ]
  };
  const sections = groupActions(actor);
  assert.deepEqual(sections.map((section) => section.key), ["action", "bonus", "reaction", "other"]);
  assert.deepEqual(ids(sectionOf(sections, "action")), ["sword", "bolt", "both"], "equipped weapons, castable spells, then features");
  assert.deepEqual(sectionOf(sections, "action").groups.map((group) => group.key), ["attacks", "spells", "features"]);
  assert.deepEqual(ids(sectionOf(sections, "bonus")), ["wind", "both", "potion"]);
  assert.deepEqual(ids(sectionOf(sections, "reaction")), ["shield"]);
  assert.deepEqual(ids(sectionOf(sections, "other")), ["identify"]);
  const both = sectionOf(sections, "action").groups.at(-1).items[0];
  assert.equal(both.activityId, "a1", "a row uses the first Activity that spends its section's resource");
  assert.equal(sectionOf(sections, "bonus").groups[0].items.find((item) => item.id === "both").activityId, "b1");
  assert.equal(sectionOf(sections, "action").count, 3);
});

test("legacy items without Activities still use their own activation", () => {
  const sections = groupActions({ features: [{ id: "old", name: "Old Feature", type: "feat", activationType: "reaction" }] });
  assert.deepEqual(ids(sectionOf(sections, "reaction")), ["old"]);
  assert.equal(sectionOf(sections, "reaction").groups[0].items[0].activityId, undefined);
});

test("a row shows to-hit or save DC, and damage split into dice and type", () => {
  const attack = actionRowMetadata({ activityId: "swing", activities: [activity("swing", "action", {
    range: "5 ft", details: [{ key: "Attack", value: "+7" }], damage: ["1d8 + 4 Slashing"] })] });
  assert.deepEqual({ hit: { ...attack.hit }, damage: { ...attack.damage }, range: attack.range },
    { hit: { value: "+7", note: "" }, damage: { value: "1d8+4", note: "Slashing" }, range: "5 ft" });
  const save = actionRowMetadata({ activities: [activity("wave", "action", { details: [{ key: "Save", value: "DC 13 Constitution" }], damage: ["2d8 Thunder"] })] });
  assert.deepEqual({ ...save.hit }, { value: "DC 13", note: "CON" });
  assert.deepEqual({ ...save.damage }, { value: "2d8", note: "Thunder" });
  const plain = actionRowMetadata({ range: "Self", activities: [] });
  assert.equal(plain.hit, null);
  assert.equal(plain.damage, null);
  assert.equal(plain.range, "Self");
});

test("basic actions include the 2024 actions, Opportunity Attack and Sprint", () => {
  const byId = Object.fromEntries(BASIC_ACTIONS.map((entry) => [entry.id, entry]));
  for (const id of ["attack", "dash", "disengage", "dodge", "help", "hide", "influence", "magic", "ready", "search", "study", "utilize"]) assert.equal(byId[id]?.kind, "action", id);
  assert.equal(byId.opportunity.kind, "reaction");
  assert.equal(byId.offhand.kind, "bonus");
  assert.equal(byId.sprint.chase, true);
  assert.match(byId.sprint.text, /3 times your Speed/u);
});

test("the Actions tab sits to the right of Overview", () => {
  const source = fs.readFileSync(new URL("../src/features/characters/systems/dnd5e/presenter.mjs", import.meta.url), "utf8");
  const tabs = source.match(/const SHEET_TABS = Object\.freeze\(\[([\s\S]*?)\]\);/u)[1];
  const order = [...tabs.matchAll(/\["(\w+)"/gu)].map((match) => match[1]);
  assert.deepEqual(order, ["favourites", "overview", "actions", "inventory", "spells", "features", "biography"]);
});

test("every Actions string is in all three locales, with matching English fallbacks", () => {
  const read = (path) => fs.readFileSync(new URL(path, import.meta.url), "utf8");
  const whole = read("../src/features/characters/systems/dnd5e/presenter.mjs");
  const presenter = whole.slice(whole.indexOf("function actionSectionLabel"), whole.indexOf("// Present the summary cards"));
  assert.ok(presenter.length > 1000, "found the Actions panel code");
  const lookup = (dictionary, key) => key.split(".").reduce((node, part) => node?.[part], dictionary);
  const dictionaries = Object.fromEntries(["en", "en-AU", "ru"].map((locale) => [locale, JSON.parse(read(`../locales/${locale}.json`))]));
  const used = new Map();
  for (const [, key, fallback] of presenter.matchAll(/\bt\("([A-Za-z.]+)", "((?:[^"\\]|\\.)*)"/gu)) used.set(`VEMOBILE.Character.Actions.${key}`, fallback);
  for (const entry of BASIC_ACTIONS) {
    const key = entry.id.charAt(0).toUpperCase() + entry.id.slice(1);
    used.set(`VEMOBILE.Character.Actions.Basic.${key}`, entry.name);
    used.set(`VEMOBILE.Character.Actions.Basic.${key}Text`, entry.text);
  }
  for (const key of ["action", "bonus", "bonusShort", "reaction", "other", "chase"]) used.set(`VEMOBILE.Character.Actions.Section.${key}`, null);
  for (const key of ["attacks", "spells", "features", "items"]) used.set(`VEMOBILE.Character.Actions.Group.${key}`, null);
  used.set("VEMOBILE.Character.Tabs.Actions", "Actions");
  used.set("VEMOBILE.Character.CommandGateway.NotInThisCombat", "{name} isn't in this combat. Ask your GM to add them.");
  used.set("VEMOBILE.Character.CommandGateway.InitiativeAlreadyRolled", "{name} has already rolled initiative.");
  assert.ok(used.size > 40, `found ${used.size} keys`);
  for (const [locale, dictionary] of Object.entries(dictionaries)) {
    for (const key of used.keys()) assert.equal(typeof lookup(dictionary, key), "string", `${locale} is missing ${key}`);
  }
  for (const [key, fallback] of used) if (fallback !== null) assert.equal(lookup(dictionaries.en, key), fallback, `en.json and the code disagree on ${key}`);
});
