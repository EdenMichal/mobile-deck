// Unit tests for the D&D5e Actions tab: grouping, row numbers, the turn tracker's state and its strings. Run: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { economyKindForActivation, nextTurnEconomy, ownTurnRound, readTurnEconomy } from "../src/kernel/turn-economy.mjs";
import { BASIC_ACTIONS, actionRowMetadata, actionSectionFor, actorCombatant, groupActions } from "../src/features/characters/systems/dnd5e/actions.mjs";
import { snapshotPresentationChangedForRoute } from "../src/ui/app-frame.mjs";

const activity = (id, activationType, extra = {}) => ({ id, activationType, details: [], damage: [], ...extra });
const ids = (section) => section.groups.flatMap((group) => group.items.map((item) => item.id));
const sectionOf = (sections, key) => sections.find((section) => section.key === key);

test("activation types map onto the turn resource they spend", () => {
  assert.equal(economyKindForActivation("action"), "action");
  assert.equal(economyKindForActivation("bonus"), "bonus");
  assert.equal(economyKindForActivation("reaction"), "reaction");
  assert.equal(economyKindForActivation("minute"), null);
  assert.equal(actionSectionFor("minute"), "other");
  assert.equal(actionSectionFor("special"), "other");
  assert.equal(actionSectionFor("none"), null);
  assert.equal(actionSectionFor(""), null);
});

test("a combatant's turn round follows the turn order", () => {
  const order = { started: true, round: 3, turn: 1, turnIds: ["a", "b", "c"] };
  assert.equal(ownTurnRound(order, "a"), 3, "a went earlier this round");
  assert.equal(ownTurnRound(order, "b"), 3, "b's turn is now");
  assert.equal(ownTurnRound(order, "c"), 2, "c hasn't gone yet, so its turn began last round");
  assert.equal(ownTurnRound({ ...order, started: false }, "a"), null);
  assert.equal(ownTurnRound({ ...order, round: 0 }, "a"), null);
  assert.equal(ownTurnRound(order, "missing"), null);
});

test("spent resources reset when the combatant's next turn starts", () => {
  const flag = nextTurnEconomy(null, 2, "action", true);
  assert.deepEqual(flag, { round: 2, used: { action: true, bonus: false, reaction: false } });
  assert.deepEqual({ ...readTurnEconomy(flag, 2) }, { action: true, bonus: false, reaction: false });
  assert.deepEqual({ ...readTurnEconomy(flag, 3) }, { action: false, bonus: false, reaction: false }, "a new turn reads as nothing spent");
  const next = nextTurnEconomy(flag, 3, "reaction", true);
  assert.deepEqual(next.used, { action: false, bonus: false, reaction: true }, "the old turn's Action doesn't carry over");
  assert.deepEqual(nextTurnEconomy(next, 3, "reaction", false).used.reaction, false, "a token can be marked ready again");
  assert.throws(() => nextTurnEconomy(flag, 2, "legendary", true));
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

test("the sheet finds its own combatant, matching the token for a token Actor", () => {
  const combat = { started: true, combatants: [
    { id: "c1", actorId: "hero", tokenId: "t1", turnEconomy: { used: {} } },
    { id: "c2", actorId: "goblin", tokenId: "t2", turnEconomy: { used: {} } },
    { id: "c3", actorId: "goblin", tokenId: "t3", turnEconomy: { used: {} } },
    { id: "c4", actorId: "npc", tokenId: "t4" }
  ] };
  assert.equal(actorCombatant(combat, { id: "hero", sourceUuid: "Actor.hero" })?.id, "c1");
  assert.equal(actorCombatant(combat, { id: "goblin", sourceUuid: "Scene.s.Token.t3.Actor.goblin" })?.id, "c3");
  assert.equal(actorCombatant(combat, { id: "npc", sourceUuid: "Actor.npc" }), null, "a combatant the user doesn't own has no tracker");
  assert.equal(actorCombatant({ ...combat, started: false }, { id: "hero" }), null);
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

test("the Actions tab redraws when the turn moves on, other tabs don't", () => {
  const combat = (round, used) => ({ id: "c", started: true, round, turn: 0, combatants: [{ id: "x", actorId: "hero", tokenId: "t", turnEconomy: { round, used } }] });
  const state = (characterTab, snapshotCombat) => ({ route: "characters", characterTab, snapshot: { selectedActor: { id: "hero" }, actors: [], combat: snapshotCombat } });
  const actor = { id: "hero" };
  const pair = (tab, before, after) => {
    const previous = state(tab, before);
    const current = state(tab, after);
    current.snapshot.selectedActor = previous.snapshot.selectedActor = actor;
    current.snapshot.actors = previous.snapshot.actors;
    return snapshotPresentationChangedForRoute(previous, current);
  };
  const spent = combat(2, { action: true, bonus: false, reaction: false });
  assert.equal(pair("actions", combat(2, { action: false, bonus: false, reaction: false }), spent), true);
  assert.equal(pair("actions", spent, { ...spent }), false, "a fresh snapshot with the same turn state is no change");
  assert.equal(pair("inventory", combat(2, {}), spent), false);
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
  used.set("VEMOBILE.Character.CommandGateway.UnknownTurnResource", null);
  used.set("VEMOBILE.Character.CommandGateway.NotInStartedCombat", null);
  assert.ok(used.size > 40, `found ${used.size} keys`);
  for (const [locale, dictionary] of Object.entries(dictionaries)) {
    for (const key of used.keys()) assert.equal(typeof lookup(dictionary, key), "string", `${locale} is missing ${key}`);
  }
  for (const [key, fallback] of used) if (fallback !== null) assert.equal(lookup(dictionaries.en, key), fallback, `en.json and the code disagree on ${key}`);
});
