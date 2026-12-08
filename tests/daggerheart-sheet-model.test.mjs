// The Daggerheart sheet's rules as plain functions: pip maths, threshold band text, grouping,
// description text, the tablet column sections and the sheet's locale strings. Run: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  DAGGERHEART_TABS, actionGroups, classLine, featureGroups, heritageLine, hitPointsRemainingPercent, loadoutCountText, pipTapValue,
  plainTextBlocks, presentationTab, recallChoice, selectedSheetTab, resourcePips, resourceText, signed, steppedQuantity, thresholdBand, thresholdBandText, trackerSummary
} from "../src/features/characters/systems/daggerheart/sheet-model.mjs";
import {
  daggerheartOverviewSections, daggerheartRailPages, daggerheartRailTabs, daggerheartStatsRailSections
} from "../src/features/characters/systems/daggerheart/sheet-sections.mjs";

const marks = (value, max) => ({ value, max, reversed: true, label: "Hit Points" });
const pool = (value, max) => ({ value, max, reversed: false, label: "Hope" });

test("the sheet has six tabs and falls back to the overview for any other", () => {
  assert.deepEqual(DAGGERHEART_TABS.map(([key]) => key), ["overview", "actions", "cards", "features", "inventory", "biography"]);
  for (const [key] of DAGGERHEART_TABS) assert.equal(presentationTab(key), key);
  for (const tab of ["spells", "favourites", "", undefined, null, "constructor"]) assert.equal(presentationTab(tab), "overview", String(tab));
});

test("the party is a page of its own that keeps the Inventory tab highlighted", () => {
  assert.equal(presentationTab("party"), "party");
  assert.equal(selectedSheetTab("party"), "inventory");
  for (const [key] of DAGGERHEART_TABS) assert.equal(selectedSheetTab(key), key);
});

test("pips fill from the first; reversed resources count marks and the others are a pool", () => {
  const hp = resourcePips(marks(2, 6));
  assert.equal(hp.mode, "marks");
  assert.deepEqual(hp.pips.map((pip) => pip.on), [true, true, false, false, false, false]);
  assert.deepEqual(hp.pips.map((pip) => pip.n), [1, 2, 3, 4, 5, 6]);
  const hope = resourcePips(pool(3, 5));
  assert.equal(hope.mode, "pool");
  assert.deepEqual(hope.pips.map((pip) => pip.on), [true, true, true, false, false]);
  assert.equal(resourceText(marks(2, 6)), "2/6");
});

test("pips survive odd values: out of range, fractional, missing", () => {
  assert.deepEqual([resourcePips(marks(9, 6)).value, resourcePips(marks(-2, 6)).value, resourcePips(marks(2.9, 6.9)).value], [6, 0, 2]);
  assert.deepEqual(resourcePips(null), { mode: "pool", value: 0, max: 0, pips: [] });
  assert.equal(resourcePips({ value: "x", max: "y", reversed: true }).pips.length, 0);
  assert.equal(resourceText(undefined), "0/0");
});

test("a tap asks for the pip's number, or one less on the last pip that is on", () => {
  const hp = marks(2, 6);
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((n) => pipTapValue(hp, n)), [1, 1, 3, 4, 5, 6]);
  assert.equal(pipTapValue(marks(1, 6), 1), 0, "the only mark clears");
  assert.equal(pipTapValue(marks(0, 6), 1), 1);
  assert.equal(pipTapValue(marks(6, 6), 6), 5);
  assert.equal(pipTapValue(pool(3, 5), 3), 2, "Hope steps down the same way");
  assert.equal(pipTapValue(marks(2, 6), 99), 6, "never past the maximum");
  assert.equal(pipTapValue(marks(0, 6), 0), 0);
});

test("the header track shows the Hit Points that are left", () => {
  assert.deepEqual([marks(0, 6), marks(2, 6), marks(6, 6), marks(0, 0), null].map(hitPointsRemainingPercent), [100, 67, 0, 0, 0]);
});

test("the threshold band reads Minor, major, Major, severe, Severe with 1, 2 and 3 Hit Points", () => {
  assert.deepEqual(thresholdBand({ major: 8, severe: 15 }), [
    { kind: "band", key: "minor", marks: 1 },
    { kind: "threshold", key: "major", value: "8" },
    { kind: "band", key: "major", marks: 2 },
    { kind: "threshold", key: "severe", value: "15" },
    { kind: "band", key: "severe", marks: 3 }
  ]);
  assert.deepEqual(thresholdBand(null).filter((part) => part.kind === "threshold").map((part) => part.value), ["—", "—"]);
});

test("the threshold band text gives each band its damage range", () => {
  assert.equal(thresholdBandText({ major: 8, severe: 15 }), "Minor 1–7, Major 8–14, Severe 15+");
  assert.equal(thresholdBandText({ major: 8, severe: 15 }, { minor: "Лёгкий", major: "Серьёзный", severe: "Тяжёлый" }), "Лёгкий 1–7, Серьёзный 8–14, Тяжёлый 15+");
  assert.equal(thresholdBandText({ major: 1, severe: 2 }), "Minor —, Major 1, Severe 2+");
  assert.equal(thresholdBandText({}), "Minor, Major, Severe");
});

test("modifiers always carry a sign", () => {
  assert.deepEqual([2, 0, -1, "3", null, undefined, "", "x"].map(signed), ["+2", "+0", "-1", "+3", "—", "—", "—", "—"]);
});

test("the identity lines join class with subclass, and ancestry with community", () => {
  const daggerheart = { class: { name: "Ranger" }, subclass: { name: "Wayfinder" }, ancestry: { name: "Elf" }, community: { name: "Wildborne" } };
  assert.equal(classLine(daggerheart), "Ranger / Wayfinder");
  assert.equal(heritageLine(daggerheart), "Elf · Wildborne");
  assert.equal(classLine({ ...daggerheart, multiclass: { name: "Bard", subclass: { name: "Troubadour" } } }), "Ranger / Wayfinder + Bard / Troubadour");
  assert.equal(classLine({ class: { name: "Ranger" }, subclass: null }), "Ranger");
  assert.deepEqual([classLine({}), heritageLine({}), classLine(null), heritageLine({ ancestry: { name: "Elf" } })], ["", "", "", "Elf"]);
});

test("feature groups keep the record's order and skip the empty ones", () => {
  const groups = [{ origin: "class", items: [{ id: "a" }] }, { origin: "subclass", items: [] }, { origin: "ancestry", items: [{ id: "b" }] }, { origin: "community" }, { origin: "other", items: [{ id: "c" }] }];
  assert.deepEqual(featureGroups({ features: groups }).map((group) => group.origin), ["class", "ancestry", "other"]);
  assert.deepEqual(featureGroups(null), []);
});

test("actions group by source and count only what is in play", () => {
  const act = (id) => ({ id, name: id, type: "effect" });
  const daggerheart = {
    weapons: [{ id: "bow", name: "Longbow", img: "bow.webp", equipped: true, actions: [act("bowAtk")] }, { id: "axe", name: "Axe", equipped: false, actions: [act("axeAtk")] }],
    armor: [{ id: "leather", name: "Leather", equipped: true, actions: [] }, { id: "plate", name: "Plate", equipped: false, actions: [act("plateAct")] }],
    domainCards: { loadout: [{ id: "card1", name: "Tracker", actions: [act("track")] }, { id: "card2", name: "Entangle", actions: [] }], vault: [{ id: "card3", name: "Brace", actions: [act("brace")] }] },
    features: [{ origin: "class", items: [{ id: "f1", name: "Hold", actions: [act("hold")] }] }, { origin: "other", items: [{ id: "f2", name: "Quiet", actions: [] }] }],
    inventory: { consumables: [{ id: "potion", name: "Potion", actions: [act("drink")] }], loot: [{ id: "rope", name: "Rope", actions: [act("tie")] }] }
  };
  const groups = actionGroups(daggerheart);
  assert.deepEqual(groups.map((group) => [group.key, group.items.map((item) => item.itemId)]), [
    ["weapons", ["bow"]], ["cards", ["card1"]], ["features", ["f1"]], ["consumables", ["potion"]]
  ]);
  assert.deepEqual(groups[0].items[0], { itemId: "bow", name: "Longbow", img: "bow.webp", actions: [act("bowAtk")] });
  assert.deepEqual(actionGroups({}), []);
  assert.deepEqual(actionGroups(null), []);
});

test("a full loadout blocks a recall unless the card ignores the limit", () => {
  assert.deepEqual(recallChoice({ recallCost: 2 }, { loadoutFull: false }), { cost: 2, blocked: false, canPay: true });
  assert.deepEqual(recallChoice({ recallCost: 2 }, { loadoutFull: true }), { cost: 2, blocked: true, canPay: true });
  assert.deepEqual(recallChoice({ recallCost: 2, loadoutIgnore: true }, { loadoutFull: true }), { cost: 2, blocked: false, canPay: true });
  assert.deepEqual(recallChoice({ recallCost: 0 }, {}), { cost: 0, blocked: false, canPay: true });
  assert.deepEqual(recallChoice({ recallCost: -3 }, null), { cost: 0, blocked: false, canPay: true });
  // Stress has to take the whole cost.
  assert.equal(recallChoice({ recallCost: 2 }, {}, { value: 4, max: 6 }).canPay, true);
  assert.equal(recallChoice({ recallCost: 2 }, {}, { value: 5, max: 6 }).canPay, false);
  assert.equal(recallChoice({ recallCost: 0 }, {}, { value: 6, max: 6 }).canPay, true);
});

test("the loadout count shows its limit when the world sets one", () => {
  assert.equal(loadoutCountText({ loadoutCount: 2, loadoutLimit: 5 }), "2 / 5");
  assert.equal(loadoutCountText({ loadoutCount: 7, loadoutLimit: null }), "7");
  assert.equal(loadoutCountText(undefined), "0");
});

test("quantity steps stay inside what the gateway accepts", () => {
  assert.deepEqual([steppedQuantity(3, 1), steppedQuantity(3, -1), steppedQuantity(0, -1), steppedQuantity(9999, 1), steppedQuantity("x", 1)], [4, 2, 0, 9999, 1]);
});

test("trackers read as a count, a row of dice or one die", () => {
  assert.deepEqual(trackerSummary({ type: "simple", value: 1, max: 3 }), { kind: "count", value: 1, max: 3, text: "1/3" });
  assert.deepEqual(trackerSummary({ type: "simple", value: 2, max: null }), { kind: "count", value: 2, max: null, text: "2" });
  assert.deepEqual(trackerSummary({ type: "diceValue", value: 0, dieFaces: "d6", dice: [{ index: "0", value: 4, used: false }, { index: "1", value: 2, used: true }] }),
    { kind: "dice", faces: "d6", dice: [{ value: 4, used: false }, { value: 2, used: true }] });
  assert.deepEqual(trackerSummary({ type: "die", value: 3, dieFaces: "d8" }), { kind: "die", faces: "d8", value: 3, text: "3" });
  assert.equal(trackerSummary({ type: "die", value: 0, dieFaces: "d8" }).text, "—");
  assert.equal(trackerSummary(null), null);
});

test("stored description HTML becomes plain paragraphs", () => {
  assert.deepEqual(plainTextBlocks("<p>Spend <strong>3 Hope</strong>.</p><p>Then rest.</p>"), ["Spend 3 Hope.", "Then rest."]);
  assert.deepEqual(plainTextBlocks("<ul><li>One</li><li>Two &amp; three</li></ul>"), ["• One\n• Two & three"]);
  assert.deepEqual(plainTextBlocks("Line one<br>Line two"), ["Line one\nLine two"]);
  assert.deepEqual(plainTextBlocks("plain text"), ["plain text"]);
  assert.deepEqual(plainTextBlocks("<p>&nbsp;</p>  "), []);
  assert.deepEqual([plainTextBlocks(""), plainTextBlocks(null), plainTextBlocks(undefined)], [[], [], []]);
});

test("description text never carries markup, scripts or handlers", () => {
  const hostile = "<p>Hello <img src=x onerror=\"alert(1)\"> <b onclick='x()'>world</b></p><script>bad()</script><style>p{}</style><!-- note --><iframe src='x'>inner</iframe>";
  assert.deepEqual(plainTextBlocks(hostile), ["Hello world"]);
  // Entities are decoded after the tags are gone: an escaped tag stays text and is only ever set as text.
  assert.deepEqual(plainTextBlocks("<p>&lt;script&gt;x&lt;/script&gt; &#60;b&#62; &#x41;</p>"), ["<script>x</script> <b> A"]);
  for (const block of plainTextBlocks(hostile)) assert.doesNotMatch(block, /<|>|onerror|script/u);
});

test("Foundry enrichers keep their label", () => {
  assert.deepEqual(plainTextBlocks("<p>Use @UUID[Compendium.daggerheart.items.Item.abc]{a Rope} and roll [[/r 1d6]].</p>"), ["Use a Rope and roll 1d6."]);
  assert.deepEqual(plainTextBlocks("<p>Deal [[/r 2d8 + 1]]{heavy damage}. @Template[type:cone]</p>"), ["Deal heavy damage."]);
});

test("the stats column holds the trackers and the defenses", () => {
  const actor = { type: "character", daggerheart: { resources: { hitPoints: marks(0, 6) }, traits: [{ key: "agility" }] } };
  assert.deepEqual(daggerheartStatsRailSections(actor), ["resources", "defenses"]);
  assert.deepEqual(daggerheartStatsRailSections({ type: "character", daggerheart: { traits: [] } }), ["defenses"]);
  assert.deepEqual(daggerheartStatsRailSections({ type: "adversary", daggerheart: null }), []);
  assert.deepEqual(daggerheartStatsRailSections({ type: "party", collective: {}, daggerheart: actor.daggerheart }), []);
  assert.deepEqual(daggerheartStatsRailSections(null), []);
});

test("the wide Overview leaves out what the stats column shows and no tab is hidden", () => {
  assert.deepEqual(daggerheartOverviewSections("standard"), ["death", "traits", "resources", "party", "defenses", "experiences", "conditions"]);
  assert.deepEqual(daggerheartOverviewSections("wide"), ["death", "traits", "party", "experiences", "conditions"]);
  assert.deepEqual(daggerheartRailPages(), {});
  assert.deepEqual(daggerheartRailTabs(), []);
});

test("every sheet string is in all three locales, and en.json matches the code", () => {
  const read = (path) => fs.readFileSync(new URL(path, import.meta.url), "utf8");
  const directory = new URL("../src/features/characters/systems/daggerheart/", import.meta.url);
  const source = fs.readdirSync(directory).map((file) => fs.readFileSync(new URL(file, directory), "utf8")).join("\n");
  const used = new Map(Array.from(source.matchAll(/\bt\(commands, "([A-Za-z.]+)", "((?:[^"\\]|\\.)*)"/gu), (match) => [match[1], match[2]]));
  assert.ok(used.size > 70, `found ${used.size} keys`);
  // Keys the code builds from a record value or a lookup table.
  const built = {
    "Tabs.Cards": "Cards",
    "Resources.hitPoints": "Hit Points", "Resources.stress": "Stress", "Resources.hope": "Hope", "Resources.armor": "Armor",
    "Death.deathMove": "Death Move", "Death.unconscious": "Unconscious", "Death.dead": "Dead", "Death.defeated": "Defeated",
    "DamageTypes.physical": "Physical", "DamageTypes.magical": "Magical",
    "Forms.passive": "Passive", "Forms.action": "Action", "Forms.reaction": "Reaction",
    "ActionGroups.armor": "Armor", "ActionGroups.cards": "Domain cards", "ActionGroups.features": "Features", "ActionGroups.consumables": "Consumables",
    "Biography.characteristics": "Characteristics", "Biography.background": "Background", "Biography.connections": "Connections",
    "Biography.pronouns": "Pronouns", "Biography.age": "Age", "Biography.faith": "Faith"
  };
  for (const [key, fallback] of Object.entries(built)) {
    assert.ok(source.includes(`"${fallback}"`), `the code carries the fallback for ${key}`);
    used.set(key, fallback);
  }
  const flatten = (value, prefix = "") => Object.entries(value).flatMap(([key, entry]) => typeof entry === "string" ? [[`${prefix}${key}`, entry]] : flatten(entry, `${prefix}${key}.`));
  const sheet = (locale) => new Map(flatten(JSON.parse(read(`../locales/${locale}.json`)).VEMOBILE.DAGGERHEART.Sheet));
  const english = sheet("en");
  assert.deepEqual([...english.keys()].sort(), [...used.keys()].sort(), "en.json has exactly the keys the sheet uses");
  for (const [key, fallback] of used) assert.equal(english.get(key), fallback, `en.json and the code disagree on ${key}`);
  for (const locale of ["en-AU", "ru"]) {
    const strings = sheet(locale);
    assert.deepEqual([...strings.keys()], [...english.keys()], locale);
    for (const [key, value] of strings) {
      assert.ok(value.trim(), `${locale} ${key}`);
      assert.deepEqual((value.match(/\{\w+\}/gu) ?? []).sort(), (english.get(key).match(/\{\w+\}/gu) ?? []).sort(), `${locale} keeps the placeholders of ${key}`);
    }
  }
  // Tab labels and shared strings come from keys other parts of Mobile Deck own.
  const whole = JSON.parse(read("../locales/en.json"));
  const lookup = (key) => key.split(".").reduce((value, part) => value?.[part], whole);
  for (const [, , fallback, key] of DAGGERHEART_TABS) assert.equal(lookup(key), fallback, key);
  for (const [, key, fallback] of source.matchAll(/shared\(commands, "([A-Za-z0-9.]+)", "((?:[^"\\]|\\.)*)"/gu)) assert.equal(lookup(key), fallback, key);
});
