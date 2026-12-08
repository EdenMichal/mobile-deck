// The Daggerheart character sheet, rendered from the gateway's own record for the fixture
// character: what each tab shows and which command each control sends. Run: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { all, createScope, fire } from "./fixtures/fake-dom.mjs";
import { fakeCharacter, fakeGame } from "./fixtures/daggerheart-character.mjs";

const { createActorViewRecord } = await import("../src/foundry/systems/daggerheart/actor-view.mjs");
const { daggerheartActorActions } = await import("../src/foundry/systems/daggerheart/actor-actions.mjs");
const { ACTOR_COMMANDS } = await import("../src/kernel/command-names.mjs");
const { renderDaggerheartCharacters } = await import("../src/features/characters/systems/daggerheart/presenter.mjs");
const routed = await import("../src/features/characters/presenter.mjs");

/** The record the gateway builds for the fixture character, as an editable copy. */
function wren(change = () => {}) {
  const actor = fakeCharacter();
  const game = fakeGame({ actors: [actor] });
  globalThis.game = game;
  const record = structuredClone(createActorViewRecord(actor, game.user, (subject, user) => daggerheartActorActions.capabilitiesForActor(subject, user), []));
  change(record, record.daggerheart);
  return record;
}

function sheet(actor, { tab = "overview", state = {}, commands = {}, execute = async () => ({}) } = {}) {
  const calls = [];
  const notices = [];
  const tabs = [];
  const rolls = [];
  const supplied = {
    locale: "en",
    localize: (_key, fallback) => fallback,
    execute: async (name, payload) => { calls.push({ name, payload }); return execute(name, payload); },
    selectCharacterTab: (key) => tabs.push(key),
    readCharacterPreferences: () => ({}),
    notifyCharacterStatus: (notice) => { notices.push(notice); return true; },
    showRollResult: (result) => { rolls.push(result); return rolls.length; },
    ...commands
  };
  // One list per record, as in a snapshot: the header is rebuilt only when the list or the record changes.
  const lists = new Map();
  const listOf = (record) => lists.get(record) ?? lists.set(record, [record]).get(record);
  const stateFor = (record, key) => ({ status: "ready", route: "characters", formFactor: "phone", characterTab: key,
    snapshot: { world: { systemId: "daggerheart" }, actors: listOf(record), selectedActor: record }, ...state });
  const scope = createScope();
  const screen = renderDaggerheartCharacters({ state: stateFor(actor, tab), commands: supplied, scope });
  return { screen, calls, notices, tabs, rolls, scope, commands: supplied,
    update: (record, key = tab) => screen.__veUpdateCharacter({ state: stateFor(record, key), commands: supplied }) };
}

const one = (root, selector) => { const found = all(root, selector); assert.equal(found.length, 1, `one ${selector}`); return found[0]; };
const texts = (root, selector) => all(root, selector).map((element) => element.textContent);
// A group's own heading: its rows have summaries too.
const heading = (section) => section.children.find((child) => child.tagName === "SUMMARY").textContent;
const tracker = (root, key) => all(root, ".ve-dh-resource").find((element) => element.dataset.resource === key);
const byItem = (root, selector, itemId) => all(root, selector).find((element) => element.dataset.itemId === itemId);
const refusal = (message) => Object.assign(new Error(message), { name: "CommandError", code: "INVALID_STATE" });
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

test("the header names the character, their class and heritage, level and tier, and the four vitals", () => {
  const { screen } = sheet(wren());
  assert.equal(screen.className, "ve-character-screen ve-character-shared-shell ve-daggerheart-character-screen");
  assert.equal(screen.dataset.characterTheme, "daggerheart-ranger");
  assert.equal(screen.dataset.sheetLayout, "standard");
  const header = one(screen, ".ve-sheet-identity");
  assert.equal(one(header, "h2").textContent, "Wren");
  assert.equal(one(header, ".ve-dh-class-line").textContent, "Ranger / Wayfinder");
  assert.equal(one(header, ".ve-character-origin-copy").textContent, "Elf · Wildborne");
  assert.equal(one(header, ".ve-character-level-badge").getAttribute("aria-label"), "Level 2, Tier 2");
  assert.equal(one(header, ".ve-character-header-hp-main").textContent, "Hit Points2/ 6");
  assert.equal(one(header, ".ve-character-header-temp-hp").textContent, "Stress1/ 6");
  assert.equal(one(header, ".ve-character-health-current").style.width, "67%");
  assert.deepEqual(all(header, ".ve-character-header-vital").map((vital) => [vital.dataset.vital, vital.textContent]),
    [["evasion", "Evasion12"], ["armor", "Armor1/3"], ["hope", "Hope3/5"], ["thresholds", "Thresholds8/15"]]);
  // The shared compact header structure the frame collapses on scroll.
  for (const part of [".ve-character-identity-band", ".ve-sheet-portrait-frame", ".ve-character-identity-controls", ".ve-character-compact-summary", ".ve-character-vitals-group"]) one(header, part);
});

test("six tabs, the selected one marked, each asking the kernel for its page", async () => {
  const { screen, tabs } = sheet(wren(), { tab: "cards" });
  const buttons = all(screen, ".ve-sheet-tabs button");
  assert.deepEqual(buttons.map((button) => button.dataset.characterTab), ["overview", "actions", "cards", "features", "inventory", "biography"]);
  assert.deepEqual(buttons.map((button) => button.getAttribute("aria-selected")), ["false", "false", "true", "false", "false", "false"]);
  assert.deepEqual(buttons.map((button) => button.textContent), ["Overview", "Actions", "Cards", "Features", "Inventory", "Biography"]);
  await fire(buttons[4], "click");
  assert.deepEqual(tabs, ["inventory"]);
  assert.equal(screen.dataset.daggerheartView, "cards");
});

test("an unknown tab shows the overview", () => {
  const { screen } = sheet(wren(), { tab: "spells" });
  assert.equal(screen.dataset.daggerheartView, "overview");
  one(screen, ".ve-dh-overview");
});

test("the overview shows trackers, defenses, traits, experiences and conditions", () => {
  const { screen } = sheet(wren());
  const panel = one(screen, ".ve-dh-overview");
  assert.deepEqual(all(panel, ".ve-dh-resource").map((element) => [element.dataset.resource, one(element, ".ve-dh-resource-value").textContent]),
    [["hitPoints", "2/6"], ["stress", "1/6"], ["hope", "3/5"], ["armor", "1/3"]]);
  assert.deepEqual(all(panel, ".ve-dh-stat").map((stat) => stat.textContent), ["Evasion12", "Proficiency1"]);
  const band = one(panel, ".ve-dh-thresholds");
  assert.equal(band.textContent, "Minor1 HP8Major2 HP15Severe3 HP");
  assert.equal(band.getAttribute("aria-label"), "Damage thresholds: Minor 1–7, Major 8–14, Severe 15+");
  assert.deepEqual(texts(panel, ".ve-dh-trait strong"), ["+2", "-1", "+1", "+1", "+0", "+0"]);
  assert.deepEqual(texts(panel, ".ve-dh-experiences li"), ["Royal Forester+2", "Never LostIn the wild.+2"]);
  // The fixture's Vulnerable has no effect behind it here, so it is shown on and locked.
  assert.deepEqual(all(panel, ".ve-dh-condition-chip").map((chip) => [chip.dataset.condition, chip.textContent, chip.getAttribute("aria-pressed")]),
    [["vulnerable", "VulnerableSet elsewhere", "true"], ["hidden", "Hidden", "false"], ["restrained", "Restrained", "false"]]);
  assert.deepEqual(texts(panel, ".ve-dh-conditions span"), []);
  assert.equal(all(screen, ".ve-dh-death-banner").length, 0);
  assert.equal(all(screen, ".ve-dh-notice").length, 0);
});

test("pips reflect reversed: Hit Points, Stress and Armor are marks, Hope is a pool", () => {
  const { screen } = sheet(wren());
  const on = (key) => all(tracker(screen, key), ".ve-dh-pip").map((pip) => pip.classList.contains("is-on"));
  assert.deepEqual([tracker(screen, "hitPoints").dataset.mode, tracker(screen, "stress").dataset.mode, tracker(screen, "armor").dataset.mode, tracker(screen, "hope").dataset.mode],
    ["marks", "marks", "marks", "pool"]);
  assert.deepEqual(on("hitPoints"), [true, true, false, false, false, false]);
  assert.deepEqual(on("hope"), [true, true, true, false, false]);
  assert.deepEqual(on("armor"), [true, false, false]);
  assert.equal(one(tracker(screen, "hitPoints"), ".ve-dh-pips").getAttribute("aria-label"), "Hit Points: 2 of 6 marked");
  assert.equal(one(tracker(screen, "hope"), ".ve-dh-pips").getAttribute("aria-label"), "Hope: 3 of 5");
  assert.deepEqual(all(tracker(screen, "hitPoints"), ".ve-dh-pip").map((pip) => pip.getAttribute("aria-pressed")), ["true", "true", "false", "false", "false", "false"]);
});

test("tapping a pip sets that value, and the last pip that is on steps down by one", async () => {
  const actor = wren();
  const { screen, calls } = sheet(actor);
  const tap = (key, n) => fire(all(tracker(screen, key), ".ve-dh-pip")[n - 1], "click");
  await tap("hitPoints", 4);
  await tap("hitPoints", 2);
  await tap("hope", 3);
  await tap("stress", 6);
  await tap("armor", 1);
  assert.deepEqual(calls, [
    { name: ACTOR_COMMANDS.SET_DAGGERHEART_RESOURCE, payload: { actorSourceUuid: actor.sourceUuid, resource: "hitPoints", value: 4, originalValue: 2 } },
    { name: ACTOR_COMMANDS.SET_DAGGERHEART_RESOURCE, payload: { actorSourceUuid: actor.sourceUuid, resource: "hitPoints", value: 1, originalValue: 2 } },
    { name: ACTOR_COMMANDS.SET_DAGGERHEART_RESOURCE, payload: { actorSourceUuid: actor.sourceUuid, resource: "hope", value: 2, originalValue: 3 } },
    { name: ACTOR_COMMANDS.SET_DAGGERHEART_RESOURCE, payload: { actorSourceUuid: actor.sourceUuid, resource: "stress", value: 6, originalValue: 1 } },
    { name: ACTOR_COMMANDS.SET_DAGGERHEART_RESOURCE, payload: { actorSourceUuid: actor.sourceUuid, resource: "armor", value: 0, originalValue: 1 } }
  ]);
});

test("pips are read-only without the capability, and armor marks have their own", async () => {
  const { screen, calls } = sheet(wren((record) => { record.capabilities.editResources = false; }));
  const pips = (key) => all(tracker(screen, key), ".ve-dh-pip");
  assert.ok(pips("hitPoints").every((pip) => pip.disabled) && pips("hope").every((pip) => pip.disabled));
  assert.ok(pips("armor").every((pip) => !pip.disabled));
  await fire(pips("hitPoints")[3], "click");
  assert.deepEqual(calls, []);
  const observer = sheet(wren((record) => { record.capabilities.editArmorMarks = false; }));
  assert.ok(all(tracker(observer.screen, "armor"), ".ve-dh-pip").every((pip) => pip.disabled));
});

test("a refused resource change becomes the standard notification", async () => {
  const actor = wren();
  const { screen, notices } = sheet(actor, { execute: async () => { throw Object.assign(refusal("This value changed. Refresh and try again."), { code: "STALE_VALUE" }); } });
  const pip = all(tracker(screen, "stress"), ".ve-dh-pip")[2];
  await fire(pip, "click");
  assert.deepEqual(notices, [{ actorSourceUuid: actor.sourceUuid, message: "This value changed. Refresh and try again.", type: "error" }]);
  assert.equal(pip.disabled, false, "the pip can be tapped again");
});

test("with no armor equipped the tracker says so instead of showing empty pips", () => {
  const { screen } = sheet(wren((_record, daggerheart) => { daggerheart.resources.armor = { value: 0, max: 0, reversed: true, label: "Armor", itemId: "" }; }));
  const armor = tracker(screen, "armor");
  assert.ok(armor.classList.contains("is-empty"));
  assert.equal(armor.textContent, "ArmorNo armor equipped");
  assert.equal(all(armor, ".ve-dh-pip").length, 0);
  assert.equal(all(screen, ".ve-character-header-vital").find((vital) => vital.dataset.vital === "armor").textContent, "Armor—");
});

test("the six traits are buttons that open the roll sheet", async () => {
  const actor = wren();
  const { screen, calls } = sheet(actor);
  const buttons = all(screen, ".ve-dh-trait");
  assert.deepEqual(buttons.map((button) => button.dataset.trait), ["agility", "strength", "finesse", "instinct", "presence", "knowledge"]);
  assert.ok(buttons.every((button) => !button.disabled));
  assert.equal(buttons[0].getAttribute("aria-label"), "Roll Agility +2");
  assert.equal(buttons[2].getAttribute("aria-label"), "Roll Finesse +1, raised this tier");
  assert.deepEqual(buttons.map((button) => all(button, ".ve-dh-trait-mark").length), [0, 0, 1, 0, 0, 0]);
  await fire(buttons[0], "click");
  // Nothing is rolled until the roll sheet says so; tests/daggerheart-roll-sheet.test.mjs covers the sheet.
  assert.equal(one(one(screen, ".ve-dh-roll-sheet"), "h3").textContent, "Agility");
  assert.deepEqual(calls, []);
});

test("trait buttons are disabled without the capability, trait by trait", async () => {
  const none = sheet(wren((record) => { record.capabilities.rollTrait = []; }));
  const buttons = all(none.screen, ".ve-dh-trait");
  assert.equal(buttons.length, 6);
  assert.ok(buttons.every((button) => button.disabled));
  assert.equal(buttons[0].getAttribute("aria-label"), "Agility +2");
  await fire(buttons[0], "click");
  assert.deepEqual(none.calls, []);
  const some = sheet(wren((record) => { record.capabilities.rollTrait = ["agility", "presence"]; }));
  assert.deepEqual(all(some.screen, ".ve-dh-trait").map((button) => Boolean(button.disabled)), [false, true, true, true, false, true]);
});

test("condition chips toggle Vulnerable, Hidden and Restrained; a locked one is disabled with the reason", async () => {
  const choice = (id, label, extra = {}) => ({ id, label, description: `${label} text.`, img: "", active: false, locked: false, lock: "", lockedBy: "", leftover: false, ...extra });
  const actor = wren((record, daggerheart) => {
    record.capabilities.toggleCondition = true;
    daggerheart.conditionChoices = [choice("vulnerable", "Vulnerable", { active: true, locked: true, lock: "stress" }),
      choice("hidden", "Hidden", { active: true }), choice("restrained", "Restrained", { active: true, locked: true, lock: "effect", lockedBy: "Entangle" })];
    daggerheart.conditions = [{ id: "vulnerable", label: "Vulnerable" }, { id: "hidden", label: "Hidden" }, { id: "prone", label: "Prone" }];
  });
  const { screen, calls } = sheet(actor);
  const chips = all(screen, ".ve-dh-condition-chip");
  assert.deepEqual(chips.map((chip) => [chip.dataset.condition, chip.textContent, Boolean(chip.disabled)]),
    [["vulnerable", "VulnerableFrom max Stress", true], ["hidden", "Hidden", false], ["restrained", "RestrainedFrom Entangle", true]]);
  assert.equal(chips[2].getAttribute("aria-label"), "Restrained, locked: From Entangle");
  assert.deepEqual(texts(screen, ".ve-dh-conditions span"), ["Prone"], "other statuses stay read-only pills");
  await fire(chips[1], "click");
  assert.deepEqual(calls, [{ name: ACTOR_COMMANDS.SET_DAGGERHEART_CONDITION, payload: { actorSourceUuid: actor.sourceUuid, condition: "hidden", active: false } }]);
  const info = all(screen, ".ve-dh-condition-info")[1];
  await fire(info, "click");
  const about = one(screen, ".ve-dh-condition-about");
  assert.deepEqual([about.hidden, about.textContent], [false, "Hidden text."]);
  await fire(info, "click");
  assert.equal(about.hidden, true);

  const leftover = sheet(wren((record, daggerheart) => {
    record.capabilities.toggleCondition = true;
    daggerheart.conditionChoices = [choice("vulnerable", "Vulnerable", { active: true, leftover: true }), choice("hidden", "Hidden"), choice("restrained", "Restrained")];
  }));
  const chip = all(leftover.screen, ".ve-dh-condition-chip")[0];
  assert.deepEqual([chip.textContent, Boolean(chip.disabled)], ["VulnerableLeft over, tap to clear", false]);
  await fire(chip, "click");
  assert.deepEqual(leftover.calls[0].payload, { actorSourceUuid: actor.sourceUuid, condition: "vulnerable", active: false });

  const reader = sheet(wren((record, daggerheart) => {
    record.capabilities.toggleCondition = false;
    daggerheart.conditionChoices = [choice("vulnerable", "Vulnerable"), choice("hidden", "Hidden"), choice("restrained", "Restrained")];
  }));
  assert.ok(all(reader.screen, ".ve-dh-condition-chip").every((button) => button.disabled));
});

test("the death state shows as a banner on the overview", () => {
  const { screen } = sheet(wren((_record, daggerheart) => {
    daggerheart.death = { state: "unconscious", allHitPointsMarked: true };
    daggerheart.conditions.push({ id: "unconscious", label: "Unconscious" });
  }));
  const banner = one(screen, ".ve-dh-death-banner");
  assert.equal(banner.dataset.deathState, "unconscious");
  assert.equal(banner.getAttribute("role"), "status");
  assert.equal(banner.textContent, "UnconsciousAll Hit Points are marked.");
  assert.ok(one(screen, ".ve-sheet-portrait-frame").classList.contains("is-downed"));
  const move = sheet(wren((_record, daggerheart) => { daggerheart.death = { state: "deathMove", allHitPointsMarked: false }; }));
  assert.equal(one(move.screen, ".ve-dh-death-banner").textContent, "Death Move");
});

test("a character that needs setup or a level-up points to the Foundry sheet", async () => {
  const opened = [];
  const commands = { openNativeActorEditor: async (request) => { opened.push(request); } };
  const actor = wren((_record, daggerheart) => { daggerheart.needsSetup = true; });
  const setup = sheet(actor, { commands, tab: "inventory" });
  const notice = one(setup.screen, ".ve-dh-notice");
  assert.equal(notice.dataset.notice, "setup");
  assert.match(notice.textContent, /^Finish this character on the Foundry sheet/u);
  await fire(one(notice, "button"), "click");
  assert.deepEqual(opened, [{ actorSourceUuid: actor.sourceUuid }]);

  const level = sheet(wren((_record, daggerheart) => { daggerheart.canLevelUp = true; }), { commands });
  assert.equal(one(level.screen, ".ve-dh-notice").dataset.notice, "levelup");
  assert.match(one(level.screen, ".ve-dh-notice").textContent, /^A level-up is waiting/u);

  const observer = sheet(wren((record, daggerheart) => { daggerheart.needsSetup = true; record.capabilities.nativeEditor = false; }), { commands });
  assert.equal(all(one(observer.screen, ".ve-dh-notice"), "button").length, 0);
});

test("the actions tab shows equipped weapons as cards and every action in play", () => {
  const { screen } = sheet(wren(), { tab: "actions" });
  const panel = one(screen, ".ve-dh-actions");
  const weapon = one(panel, ".ve-dh-weapon");
  assert.equal(weapon.dataset.itemId, "bow");
  assert.equal(one(weapon, "header").textContent, "LongbowPrimary");
  assert.deepEqual(texts(weapon, "dt"), ["Trait", "Range", "Damage", "Burden"]);
  assert.deepEqual(texts(weapon, "dd"), ["Agility", "Very Far", "1d8 + 3 · Physical", "Two-Handed"]);
  assert.deepEqual(all(panel, ".ve-sheet-collection-section").map((section) => [section.dataset.section, heading(section)]),
    [["actions-cards", "Domain cards1"], ["actions-features", "Features1"], ["actions-consumables", "Consumables1"]]);
  assert.deepEqual(all(panel, ".ve-dh-action-button").map((button) => [button.dataset.itemId, button.dataset.actionId, button.textContent]),
    [["bow", "bowAtk", "Attack"], ["card1", "trackAct", "Track"], ["f-hope", "holdAct", "Hold Them Off"], ["potion", "drinkAct", "Drink"]]);
});

test("action buttons are disabled for a user who may not use items, on every tab", async () => {
  const observer = () => wren((record) => { record.capabilities.useItem = false; });
  const { screen, calls } = sheet(observer(), { tab: "actions" });
  const buttons = all(screen, ".ve-dh-action-button");
  assert.ok(buttons.length === 4 && buttons.every((button) => button.disabled));
  await fire(buttons[0], "click");
  assert.deepEqual(calls, []);
  assert.deepEqual(all(sheet(observer(), { tab: "features" }).screen, ".ve-dh-action-button").map((button) => [button.dataset.actionId, Boolean(button.disabled)]), [["holdAct", true]]);
  const listed = sheet(wren((record) => { record.capabilities.useItem = ["card1"]; }), { tab: "actions" });
  assert.deepEqual(all(listed.screen, ".ve-dh-action-button").map((button) => Boolean(button.disabled)), [true, false, true, true]);
});

test("a spent or unaffordable action is disabled with the reason, and limited uses show what is left", async () => {
  const actor = wren((_record, daggerheart) => {
    const hold = daggerheart.features[0].items[0].actions[0];
    Object.assign(hold, { blocked: "uses", uses: { value: 1, max: 1 } });
    Object.assign(daggerheart.inventory.consumables[0].actions[0], { blocked: "quantity" });
    Object.assign(daggerheart.domainCards.loadout[0].actions[0], { uses: { value: 1, max: 3 } });
  });
  const { screen, calls } = sheet(actor, { tab: "actions" });
  const button = (id) => all(screen, ".ve-dh-action-button").find((entry) => entry.dataset.actionId === id);
  assert.deepEqual([button("holdAct").disabled, button("holdAct").textContent, button("holdAct").dataset.blocked], [true, "Hold Them OffNo uses left", "uses"]);
  assert.equal(button("holdAct").getAttribute("aria-label"), "Use Hold Them Off (Hold Them Off). No uses left");
  assert.deepEqual([button("drinkAct").disabled, button("drinkAct").textContent], [true, "DrinkNone left"]);
  assert.deepEqual([Boolean(button("trackAct").disabled), button("trackAct").textContent], [false, "Track2 left"]);
  await fire(button("holdAct"), "click");
  assert.deepEqual(calls, []);
});

test("the cards tab lists the loadout with its limit and the vault", () => {
  const { screen } = sheet(wren(), { tab: "cards" });
  const sections = all(one(screen, ".ve-dh-cards"), ".ve-sheet-collection-section");
  assert.deepEqual(sections.map((section) => [section.dataset.section, heading(section)]), [["cards-loadout", "Loadout2 / 5"], ["cards-vault", "Vault1"]]);
  const rows = all(screen, ".ve-dh-item");
  assert.deepEqual(rows.map((row) => row.dataset.itemId), ["card1", "card2", "card3"]);
  assert.equal(one(rows[0], ".ve-sheet-item-copy").textContent, "Gifted TrackerSage · Level 1 · Ability");
  assert.deepEqual(texts(rows[1], ".ve-sheet-item-inline-tags span"), ["Sage", "Level 1", "Spell", "Recall 1"]);
  assert.equal(one(rows[1], ".ve-dh-tracker").getAttribute("aria-label"), "Resource: 1/1");
  assert.equal(one(rows[0], ".ve-dh-description").textContent, "Track.");
  assert.equal(one(rows[2], ".ve-dh-recall-cost").textContent, "2");
  assert.deepEqual(all(screen, ".ve-dh-card-move").map((button) => [button.dataset.itemId, button.dataset.move]), [["card1", "vault"], ["card2", "vault"], ["card3", "loadout"]]);
});

test("a loadout card moves to the vault in one tap", async () => {
  const actor = wren();
  const { screen, calls } = sheet(actor, { tab: "cards" });
  await fire(byItem(screen, ".ve-dh-card-move", "card2"), "click");
  assert.deepEqual(calls, [{ name: ACTOR_COMMANDS.MOVE_DAGGERHEART_DOMAIN_CARD, payload: { actorSourceUuid: actor.sourceUuid, itemId: "card2", inVault: true } }]);
});

test("a vault card asks how to move: recall for its Stress cost, or without cost", async () => {
  const actor = wren();
  const { screen, calls } = sheet(actor, { tab: "cards" });
  await fire(byItem(screen, ".ve-dh-card-move", "card3"), "click");
  const dialog = one(screen, ".ve-dh-recall-sheet");
  assert.equal(one(dialog, "h3").textContent, "Move Brace to your loadout?");
  assert.equal(one(dialog, "p").textContent, "Loadout: 2 / 5");
  const buttons = all(dialog, "button");
  assert.deepEqual(buttons.map((button) => [button.dataset.recall, button.textContent, Boolean(button.disabled)]),
    [["pay", "Recall (mark 2 Stress)", false], ["free", "Move without cost", false], ["cancel", "Cancel", false]]);
  await fire(buttons[0], "click");
  assert.deepEqual(calls, [{ name: ACTOR_COMMANDS.MOVE_DAGGERHEART_DOMAIN_CARD, payload: { actorSourceUuid: actor.sourceUuid, itemId: "card3", inVault: false, payRecallCost: true } }]);
  assert.equal(all(screen, ".ve-dh-recall-sheet").length, 0, "the sheet closes once the card has moved");

  await fire(byItem(screen, ".ve-dh-card-move", "card3"), "click");
  await fire(all(one(screen, ".ve-dh-recall-sheet"), "button")[1], "click");
  assert.deepEqual(calls[1].payload, { actorSourceUuid: actor.sourceUuid, itemId: "card3", inVault: false, payRecallCost: false });
});

test("at full Stress the recall cannot be paid, and the free move stays", async () => {
  const actor = wren((_record, daggerheart) => { daggerheart.resources.stress.value = 5; });
  const { screen, calls } = sheet(actor, { tab: "cards" });
  await fire(byItem(screen, ".ve-dh-card-move", "card3"), "click");
  const dialog = one(screen, ".ve-dh-recall-sheet");
  assert.deepEqual(texts(dialog, "p"), ["Loadout: 2 / 5", "Not enough Stress to recall. Move it without cost at a rest."]);
  const buttons = all(dialog, "button");
  assert.deepEqual(buttons.map((button) => [button.dataset.recall, Boolean(button.disabled)]), [["pay", true], ["free", false], ["cancel", false]]);
  await fire(buttons[0], "click");
  assert.deepEqual(calls, []);
  await fire(buttons[1], "click");
  assert.equal(calls[0].payload.payRecallCost, false);
});

test("a card with no recall cost offers one free move", async () => {
  const actor = wren((_record, daggerheart) => { daggerheart.domainCards.vault[0].recallCost = 0; });
  const { screen, calls } = sheet(actor, { tab: "cards" });
  await fire(byItem(screen, ".ve-dh-card-move", "card3"), "click");
  const buttons = all(one(screen, ".ve-dh-recall-sheet"), "button");
  assert.deepEqual(buttons.map((button) => [button.dataset.recall, button.textContent]), [["free", "Move to loadout"], ["cancel", "Cancel"]]);
  await fire(buttons[0], "click");
  assert.equal(calls[0].payload.payRecallCost, false);
});

test("a full loadout disables the recall and says why, unless the card ignores the limit", async () => {
  const full = (_record, daggerheart) => { Object.assign(daggerheart.domainCards, { loadoutCount: 5, loadoutFull: true }); };
  const { screen, calls } = sheet(wren(full), { tab: "cards" });
  assert.equal(heading(all(screen, ".ve-sheet-collection-section")[0]), "Loadout5 / 5");
  await fire(byItem(screen, ".ve-dh-card-move", "card3"), "click");
  const dialog = one(screen, ".ve-dh-recall-sheet");
  assert.equal(dialog.dataset.blocked, "true");
  assert.equal(one(dialog, "p").textContent, "Your loadout is full (5 / 5). Move a card to the vault first.");
  const buttons = all(dialog, "button");
  assert.deepEqual(buttons.map((button) => [button.dataset.recall, Boolean(button.disabled)]), [["pay", true], ["free", true], ["cancel", false]]);
  await fire(buttons[0], "click");
  await fire(buttons[1], "click");
  assert.deepEqual(calls, []);
  await fire(buttons[2], "click");
  assert.equal(all(screen, ".ve-dh-recall-sheet").length, 0);

  const ignoring = sheet(wren((record, daggerheart) => { full(record, daggerheart); daggerheart.domainCards.vault[0].loadoutIgnore = true; }), { tab: "cards" });
  await fire(byItem(ignoring.screen, ".ve-dh-card-move", "card3"), "click");
  assert.ok(all(one(ignoring.screen, ".ve-dh-recall-sheet"), "button").every((button) => !button.disabled));
});

test("a recall the gateway refuses is notified and can be tried again", async () => {
  const actor = wren();
  const { screen, notices } = sheet(actor, { tab: "cards", execute: async () => { throw refusal("Not enough unmarked Stress to recall this card."); } });
  await fire(byItem(screen, ".ve-dh-card-move", "card3"), "click");
  const buttons = all(one(screen, ".ve-dh-recall-sheet"), "button");
  await fire(buttons[0], "click");
  assert.deepEqual(notices, [{ actorSourceUuid: actor.sourceUuid, message: "Not enough unmarked Stress to recall this card.", type: "error" }]);
  one(screen, ".ve-dh-recall-sheet");
  assert.ok(buttons.every((button) => !button.disabled));
});

test("cards cannot be moved without the capability", () => {
  const { screen } = sheet(wren((record) => { record.capabilities.moveDomainCard = false; }), { tab: "cards" });
  assert.equal(all(screen, ".ve-dh-card-move").length, 0);
});

test("the features tab shows the five groups in order, with descriptions and read-only trackers", () => {
  const { screen } = sheet(wren(), { tab: "features" });
  const sections = all(one(screen, ".ve-dh-features"), ".ve-sheet-collection-section");
  assert.deepEqual(sections.map((section) => heading(section)),
    ["Class · Ranger1", "Subclass · Wayfinder1", "Ancestry · Elf1", "Community · Wildborne1", "Features1"]);
  const rows = all(screen, ".ve-dh-item");
  assert.deepEqual(rows.map((row) => one(row, ".ve-sheet-item-copy").textContent),
    ["Hold Them OffAction", "Ruthless PredatorPassive", "Quick ReactionsReaction", "LightfootPassive", "Blessing of the GrovePassive"]);
  assert.equal(one(rows[0], ".ve-dh-description").textContent, "Spend 3 Hope.");
  assert.equal(one(rows[1], ".ve-dh-description").textContent, "No description is available for this item.");
  const dice = one(rows[4], ".ve-dh-tracker");
  assert.ok(dice.classList.contains("is-dice"));
  assert.deepEqual(all(dice, "b").map((die) => [die.textContent, die.classList.contains("is-used")]), [["4", false], ["2", true]]);
  assert.equal(all(dice, "button").length, 0, "the tracker is read-only");
});

test("empty feature groups are skipped", () => {
  const { screen } = sheet(wren((_record, daggerheart) => { daggerheart.features[1].items = []; daggerheart.features[4].items = []; }), { tab: "features" });
  assert.deepEqual(all(screen, ".ve-sheet-collection-section").map((section) => section.dataset.section), ["features-class", "features-ancestry", "features-community"]);
  const none = sheet(wren((_record, daggerheart) => { for (const group of daggerheart.features) group.items = []; }), { tab: "features" });
  assert.equal(one(none.screen, ".ve-sheet-empty").textContent, "No features yet.");
});

test("descriptions from the record are shown as text and never parsed as HTML", () => {
  const hostile = "<p>Hello <img src=x onerror=\"alert(1)\"> <b>world</b></p><script>bad()</script>";
  const actor = wren((_record, daggerheart) => {
    daggerheart.features[0].items[0].description = hostile;
    daggerheart.domainCards.loadout[0].description = hostile;
    daggerheart.inventory.consumables[0].description = hostile;
    daggerheart.experiences[0].description = hostile;
  });
  for (const tab of ["overview", "actions", "cards", "features", "inventory", "biography"]) {
    const { screen } = sheet(actor, { tab });
    for (const element of all(screen, "*")) assert.equal(Object.hasOwn(element, "innerHTML"), false, `${tab} sets no HTML`);
    assert.deepEqual(all(screen, "script").length + all(screen, ".ve-dh-description img").length, 0);
  }
  const description = one(byItem(sheet(actor, { tab: "features" }).screen, ".ve-dh-item", "f-hope"), ".ve-dh-description");
  assert.deepEqual(description.children.map((child) => [child.tagName, child.textContent, child.children.length]), [["P", "Hello world", 0]]);
});

test("the inventory tab lists weapons, armor, consumables, loot and gold", () => {
  const { screen } = sheet(wren(), { tab: "inventory" });
  const panel = one(screen, ".ve-dh-inventory");
  assert.deepEqual(all(panel, ".ve-sheet-collection-section").map((section) => heading(section)), ["Weapons3", "Armor2", "Consumables1", "Loot1"]);
  assert.deepEqual(all(panel, ".ve-dh-item").map((row) => row.dataset.itemId), ["bow", "axe", "dagger", "leather", "chain", "potion", "rope"]);
  assert.equal(one(byItem(panel, ".ve-dh-item", "bow"), ".ve-sheet-item-copy").textContent, "LongbowAgility · Very Far · 1d8 + 3");
  assert.equal(one(byItem(panel, ".ve-dh-item", "leather"), ".ve-sheet-item-copy").textContent, "Leather ArmorScore 3 · Thresholds 6 / 13");
  assert.deepEqual(all(panel, ".ve-dh-equip").map((button) => [button.dataset.itemId, button.getAttribute("aria-pressed"), button.textContent]),
    [["bow", "true", "Equipped"], ["axe", "false", "Equip"], ["dagger", "false", "Equip"], ["leather", "true", "Equipped"], ["chain", "false", "Equip"]]);
  assert.deepEqual(all(panel, ".ve-dh-quantity").map((stepper) => one(stepper, "b").textContent), ["3", "1"]);
  const gold = one(panel, ".ve-dh-gold");
  assert.equal(gold.dataset.count, "3");
  assert.deepEqual(all(gold, "span").filter((coin) => coin.dataset.coin).map((coin) => [coin.dataset.coin, coin.textContent]), [["handfuls", "Handfuls4"], ["bags", "Purses1"], ["chests", "Chests0"]]);
  one(gold, ".ve-currency-edit");
});

test("the equip toggle asks for the opposite state and leaves the row closed", async () => {
  const actor = wren();
  const { screen, calls } = sheet(actor, { tab: "inventory" });
  const event = await fire(byItem(screen, ".ve-dh-equip", "axe"), "click");
  assert.equal(event.defaultPrevented, true, "the tap does not also toggle the row");
  await fire(byItem(screen, ".ve-dh-equip", "leather"), "click");
  assert.deepEqual(calls, [
    { name: ACTOR_COMMANDS.SET_ITEM_EQUIPPED, payload: { actorSourceUuid: actor.sourceUuid, itemId: "axe", equipped: true } },
    { name: ACTOR_COMMANDS.SET_ITEM_EQUIPPED, payload: { actorSourceUuid: actor.sourceUuid, itemId: "leather", equipped: false } }
  ]);
  // The gateway swaps conflicting items: the bow still reads equipped until the next snapshot says otherwise.
  assert.equal(byItem(screen, ".ve-dh-equip", "bow").getAttribute("aria-pressed"), "true");
});

test("quantity steppers send the new and the original quantity", async () => {
  const actor = wren();
  const { screen, calls } = sheet(actor, { tab: "inventory" });
  const step = (itemId, delta) => all(screen, ".ve-dh-quantity button").find((button) => button.dataset.itemId === itemId && button.dataset.step === String(delta));
  await fire(step("potion", 1), "click");
  await fire(step("rope", -1), "click");
  assert.deepEqual(calls, [
    { name: ACTOR_COMMANDS.SET_DAGGERHEART_ITEM_QUANTITY, payload: { actorSourceUuid: actor.sourceUuid, itemId: "potion", quantity: 4, originalQuantity: 3 } },
    { name: ACTOR_COMMANDS.SET_DAGGERHEART_ITEM_QUANTITY, payload: { actorSourceUuid: actor.sourceUuid, itemId: "rope", quantity: 0, originalQuantity: 1 } }
  ]);
  const empty = sheet(wren((_record, daggerheart) => { daggerheart.inventory.loot[0].quantity = 0; }), { tab: "inventory" });
  assert.equal(all(empty.screen, ".ve-dh-quantity button").find((button) => button.dataset.itemId === "rope" && button.dataset.step === "-1").disabled, true);
});

test("the gold editor sends every enabled denomination with the values it opened on", async () => {
  const actor = wren();
  const { screen, calls } = sheet(actor, { tab: "inventory" });
  await fire(one(screen, ".ve-currency-edit"), "click");
  const form = one(screen, ".ve-dh-gold-editor");
  const inputs = all(form, "input");
  assert.deepEqual(inputs.map((input) => [input.dataset.coin, input.value]), [["handfuls", "4"], ["bags", "1"], ["chests", "0"]]);
  assert.deepEqual(texts(form, ".ve-currency-editor-row strong"), ["Handfuls", "Purses", "Chests"]);
  inputs[0].value = "6";
  await fire(all(form, ".ve-currency-editor-row button")[3], "click");
  assert.equal(inputs[1].value, "2", "the plus button steps the draft");
  await fire(form, "submit");
  assert.deepEqual(calls, [{ name: ACTOR_COMMANDS.UPDATE_CURRENCY, payload: { actorSourceUuid: actor.sourceUuid,
    values: { handfuls: 6, bags: 2, chests: 0 }, originalValues: { handfuls: 4, bags: 1, chests: 0 } } }]);
  assert.equal(all(screen, ".ve-dh-gold-editor").length, 0);
});

test("the gold editor refuses a value that is not a whole number and saves nothing when unchanged", async () => {
  const { screen, calls, notices } = sheet(wren(), { tab: "inventory" });
  await fire(one(screen, ".ve-currency-edit"), "click");
  const form = one(screen, ".ve-dh-gold-editor");
  all(form, "input")[1].value = "1.5";
  await fire(form, "submit");
  assert.deepEqual(calls, []);
  assert.equal(notices[0].message, "Purses must be a non-negative whole number.");
  all(form, "input")[1].value = "1";
  await fire(form, "submit");
  assert.deepEqual(calls, []);
  assert.equal(all(screen, ".ve-dh-gold-editor").length, 0);
});

test("inventory edits follow their capabilities", () => {
  const { screen } = sheet(wren((record) => {
    Object.assign(record.capabilities, { equipItem: false, editQuantity: false, currency: false, deleteItem: false, openItemSheet: false });
  }), { tab: "inventory" });
  assert.ok(all(screen, ".ve-dh-equip").every((button) => button.disabled));
  assert.ok(all(screen, ".ve-dh-quantity button").every((button) => button.disabled));
  assert.equal(all(screen, ".ve-currency-edit").length + all(screen, ".ve-dh-delete").length + all(screen, ".ve-dh-open-sheet").length, 0);
});

test("an item opens its Foundry sheet and deletes through the shared confirm", async () => {
  const actor = wren();
  const { screen, calls } = sheet(actor, { tab: "inventory" });
  await fire(byItem(screen, ".ve-dh-open-sheet", "axe"), "click");
  assert.deepEqual(calls, [{ name: ACTOR_COMMANDS.OPEN_ITEM_SHEET, payload: { actorSourceUuid: actor.sourceUuid, itemId: "axe" } }]);
  await fire(byItem(screen, ".ve-dh-delete", "potion"), "click");
  const confirm = one(screen, ".ve-item-delete-confirm");
  assert.equal(one(confirm, "h3").textContent, "Delete Minor Health Potion?");
  assert.equal(one(confirm, "p").textContent, "All 3 are removed from your inventory. This can't be undone.");
  await fire(one(confirm, ".ve-item-delete-confirm-button"), "click");
  assert.deepEqual(calls[1], { name: ACTOR_COMMANDS.DELETE_ITEM, payload: { actorSourceUuid: actor.sourceUuid, itemId: "potion", contents: 0 } });
});

test("the biography tab shows the record's facts at once, then the service's sections", async () => {
  const actor = wren();
  const biography = { actorSourceUuid: actor.sourceUuid, owner: true, editable: true, inlineRollsInteractive: false, html: "", sections: [
    { id: "characteristics", fields: [{ key: "pronouns", text: "she/her" }, { key: "age", text: "27" }, { key: "faith", text: "" }],
      editorFields: [{ key: "pronouns", kind: "text", value: "she/her" }, { key: "age", kind: "text", value: "27" }, { key: "faith", kind: "text", value: "" }] },
    { id: "background", fields: [{ key: "background", html: "<p>Raised in the <em>Greenwood</em>.</p><script>bad()</script>" }], editorFields: [{ key: "background", kind: "rich", value: "<p>Raised in the Greenwood.</p>" }] },
    { id: "connections", fields: [{ key: "connections", html: "" }], editorFields: [{ key: "connections", kind: "rich", value: "" }] }
  ] };
  const requested = [];
  const { screen, calls } = sheet(actor, { tab: "biography", commands: { readCharacterBiography: async (source) => { requested.push(source); return biography; } } });
  const panel = one(screen, ".ve-dh-biography");
  assert.deepEqual(all(panel, ".ve-dh-biography-section").map((section) => section.dataset.section), ["characteristics"]);
  assert.deepEqual(texts(panel, "dd"), ["she/her", "27", "—"]);
  assert.equal(all(panel, ".ve-biography-edit").length, 0, "nothing is editable before the service says so");
  await settle();
  assert.deepEqual(requested, [actor.sourceUuid]);
  const sections = all(panel, ".ve-dh-biography-section");
  assert.deepEqual(sections.map((section) => [section.dataset.section, one(section, "h3").textContent]), [["characteristics", "Characteristics"], ["background", "Background"], ["connections", "Connections"]]);
  assert.deepEqual(texts(sections[0], "dt"), ["Pronouns", "Age", "Faith"]);
  assert.equal(one(sections[1], ".ve-dh-biography-prose").textContent, "Raised in the Greenwood.");
  assert.equal(one(sections[2], ".ve-sheet-empty").textContent, "Nothing written yet.");
  assert.equal(all(panel, ".ve-biography-edit").length, 3);

  await fire(one(sections[0], ".ve-biography-edit"), "click");
  const form = one(screen, ".ve-dh-biography-editor");
  const inputs = all(form, "input");
  assert.deepEqual(inputs.map((input) => [input.dataset.biographyField, input.value]), [["pronouns", "she/her"], ["age", "27"], ["faith", ""]]);
  inputs[2].value = "The Old Grove";
  await fire(form, "submit");
  assert.deepEqual(calls, [{ name: ACTOR_COMMANDS.UPDATE_BIOGRAPHY_SECTION, payload: { actorSourceUuid: actor.sourceUuid, section: "characteristics",
    values: { pronouns: "she/her", age: "27", faith: "The Old Grove" }, originalValues: { pronouns: "she/her", age: "27", faith: "" } } }]);
  assert.equal(all(screen, ".ve-dh-biography-editor").length, 0);
});

test("a rich biography section is saved against the stored text it opened on", async () => {
  const actor = wren();
  const stored = "<p>Raised in the Greenwood.</p>";
  const biography = { actorSourceUuid: actor.sourceUuid, editable: true, sections: [{ id: "background", fields: [{ key: "background", html: stored }], editorFields: [{ key: "background", kind: "rich", value: stored }] }] };
  const { screen, calls } = sheet(actor, { tab: "biography", commands: { readCharacterBiography: async () => biography } });
  await settle();
  await fire(one(screen, ".ve-biography-edit"), "click");
  const form = one(screen, ".ve-dh-biography-editor");
  assert.equal(form.dataset.section, "background");
  const composer = all(form, "*").find((element) => element.dataset.biographyField === "background");
  composer.value = "<p>Raised in the Greenwood, then the city.</p>";
  await fire(form, "submit");
  assert.deepEqual(calls[0].payload, { actorSourceUuid: actor.sourceUuid, section: "background",
    values: { background: "<p>Raised in the Greenwood, then the city.</p>" }, originalValues: { background: stored } });
});

test("a reader sees the biography without edit controls, and a failed read is reported", async () => {
  const actor = wren((record) => { record.capabilities.editBiography = false; });
  const biography = { actorSourceUuid: actor.sourceUuid, editable: false, sections: [{ id: "background", fields: [{ key: "background", html: "<p>Known to few.</p>" }] }] };
  const reader = sheet(actor, { tab: "biography", commands: { readCharacterBiography: async () => biography } });
  await settle();
  assert.equal(all(reader.screen, ".ve-biography-edit").length, 0);
  assert.equal(one(reader.screen, ".ve-dh-biography-prose").textContent, "Known to few.");

  const failed = sheet(wren(), { tab: "biography", commands: { readCharacterBiography: async () => { throw refusal("Use the native Daggerheart sheet for this operation."); } } });
  await settle();
  assert.equal(failed.notices[0].message, "Use the native Daggerheart sheet for this operation.");
  assert.deepEqual(texts(failed.screen, "dd"), ["she/her", "27", "—"], "the record's facts stay");
});

test("an update redraws the pane on the same screen and keeps open rows open", () => {
  const actor = wren();
  const { screen, update } = sheet(actor, { tab: "features" });
  const selector = one(screen, ".ve-character-selector");
  const scroller = one(screen, ".ve-character-content-scroller");
  byItem(screen, ".ve-dh-item", "f-hope").open = true;
  all(screen, ".ve-sheet-collection-section")[2].open = false;

  assert.equal(update(actor), screen);
  assert.equal(one(screen, ".ve-character-selector"), selector, "the same record keeps its header");
  assert.equal(byItem(screen, ".ve-dh-item", "f-hope").open, true);
  assert.equal(all(screen, ".ve-sheet-collection-section")[2].open, false);

  const next = structuredClone(actor);
  next.daggerheart.resources.hope.value = 4;
  assert.equal(update(next), screen);
  assert.notEqual(one(screen, ".ve-character-selector"), selector, "a new record rebuilds the header");
  assert.equal(all(screen, ".ve-character-header-vital").find((vital) => vital.dataset.vital === "hope").textContent, "Hope4/5");
  assert.equal(one(screen, ".ve-character-content-scroller"), scroller);
  assert.equal(byItem(screen, ".ve-dh-item", "f-hope").open, true);

  update(next, "inventory");
  assert.equal(screen.dataset.daggerheartView, "inventory");
  assert.deepEqual(all(screen, ".ve-sheet-tabs button").filter((button) => button.classList.contains("is-active")).map((button) => button.dataset.characterTab), ["inventory"]);
  one(screen, ".ve-dh-inventory");
  assert.equal(all(screen, ".ve-dh-features").length, 0);
});

test("a roll sheet closes when its card leaves the loadout, and the recall sheet when its card leaves the vault", async () => {
  const facts = { unavailable: false, roll: "duality", advantage: 0, targeted: false, friendly: false, costs: [], uses: null };
  const actor = wren();
  const view = sheet(actor, { tab: "actions", commands: { readCharacterItemMenu: () => ({ action: facts, targets: [] }) } });
  await fire(all(view.screen, ".ve-dh-action-button").find((button) => button.dataset.actionId === "trackAct"), "click");
  assert.equal(all(view.screen, ".ve-dh-roll-sheet").length, 1);
  // Another change to the character leaves it open.
  view.update(wren((_record, daggerheart) => { daggerheart.resources.hope.value = 2; }));
  assert.equal(all(view.screen, ".ve-dh-roll-sheet").length, 1);
  view.update(wren((_record, daggerheart) => {
    const [card] = daggerheart.domainCards.loadout.splice(0, 1);
    daggerheart.domainCards.vault.push({ ...card, inVault: true });
  }));
  assert.equal(all(view.screen, ".ve-dh-roll-sheet").length, 0);

  const cards = sheet(wren(), { tab: "cards" });
  await fire(byItem(cards.screen, ".ve-dh-card-move", "card3"), "click");
  assert.equal(all(cards.screen, ".ve-dh-recall-sheet").length, 1);
  cards.update(wren((_record, daggerheart) => {
    const [card] = daggerheart.domainCards.vault.splice(0, 1);
    daggerheart.domainCards.loadout.push({ ...card, inVault: false });
  }));
  assert.equal(all(cards.screen, ".ve-dh-recall-sheet").length, 0);
});

test("an editor closes when another character takes the sheet", async () => {
  const actor = wren();
  const { screen, update } = sheet(actor, { tab: "inventory" });
  await fire(one(screen, ".ve-currency-edit"), "click");
  one(screen, ".ve-dh-gold-editor");
  update(structuredClone(actor));
  one(screen, ".ve-dh-gold-editor");
  const other = structuredClone(actor);
  Object.assign(other, { id: "other", sourceUuid: "Actor.other", name: "Ash" });
  update(other);
  assert.equal(all(screen, ".ve-dh-gold-editor").length, 0);
});

test("the wide tablet layout moves the header, trackers and defenses into the stats column", async () => {
  const landscape = { formFactor: "tablet", orientation: "landscape", splitScreen: false };
  Object.assign(globalThis, { innerWidth: 1194, innerHeight: 834 });
  const actor = wren();
  const { screen, calls, update } = sheet(actor, { state: landscape });
  assert.equal(screen.dataset.sheetLayout, "wide");
  assert.ok(screen.classList.contains("ve-sheet-wide"));
  const [rail, main] = screen.children;
  assert.deepEqual([rail.className, main.className], ["ve-sheet-stats-rail", "ve-sheet-wide-main"]);
  assert.deepEqual(rail.children.map((child) => child.className), ["ve-character-selector ve-dh-character-selector", "ve-sheet-stats-rail-body"]);
  assert.deepEqual(rail.children[1].children.map((card) => card.className),
    ["ve-sheet-card ve-dh-resources-card", "ve-sheet-card ve-dh-defenses-card"]);
  assert.deepEqual(main.children.map((child) => child.className), ["ve-sheet-tabs ve-dh-tabs", "ve-character-content-scroller"]);
  const overview = one(main, ".ve-dh-overview");
  assert.deepEqual(overview.children.map((card) => card.className),
    ["ve-sheet-card ve-dh-traits-card", "ve-sheet-card ve-dh-experiences-card", "ve-sheet-card ve-dh-conditions-card"]);
  assert.equal(all(screen, ".ve-dh-resource").length, 4, "the trackers appear once");

  await fire(all(tracker(rail, "hope"), ".ve-dh-pip")[4], "click");
  assert.deepEqual(calls, [{ name: ACTOR_COMMANDS.SET_DAGGERHEART_RESOURCE, payload: { actorSourceUuid: actor.sourceUuid, resource: "hope", value: 5, originalValue: 3 } }]);

  const next = structuredClone(actor);
  next.daggerheart.resources.hope.value = 5;
  update(next);
  assert.equal(one(tracker(screen.children[0], "hope"), ".ve-dh-resource-value").textContent, "5/5", "the column follows the record");

  // The window narrows below the wide threshold: the same screen goes back to the standard sheet.
  Object.assign(globalThis, { innerWidth: 700, innerHeight: 834 });
  update(next);
  assert.equal(screen.dataset.sheetLayout, "standard");
  assert.deepEqual(screen.children.map((child) => child.className), ["ve-character-heading", "ve-character-content-scroller"]);
  assert.equal(one(one(screen, ".ve-dh-overview"), ".ve-dh-resources-card").parentElement.className, "ve-sheet-stack ve-dh-overview");
  assert.equal(all(screen, ".ve-dh-resource").length, 4);
});

test("with no character selected the shared chooser is shown, through the router too", () => {
  const scope = createScope();
  const commands = { localize: (_key, fallback) => fallback };
  const none = renderDaggerheartCharacters({ state: { snapshot: { actors: [], selectedActor: null } }, commands, scope });
  assert.equal(none.className, "ve-character-screen ve-character-unselected");
  assert.equal(none.children[1].textContent, "No supported characters are available to this user.");
  assert.equal(none.__veUpdateCharacter, undefined);
  const actor = wren();
  const state = { status: "ready", route: "characters", formFactor: "phone", characterTab: "overview", snapshot: { world: { systemId: "daggerheart" }, actors: [actor], selectedActor: actor } };
  const screen = routed.renderCharacters({ state, commands: { ...commands, readCharacterPreferences: () => ({}) }, scope });
  assert.ok(screen.classList.contains("ve-daggerheart-character-screen"));
});

const dying = (change = () => {}) => wren((record, daggerheart) => {
  daggerheart.death = { ...daggerheart.death, state: "deathMove", allHitPointsMarked: true, moveAvailable: true };
  daggerheart.resources.hitPoints.value = 6;
  daggerheart.resources.stress.value = 3;
  change(record, daggerheart);
});
const step = (screen, name) => all(screen, "button").find((button) => button.dataset.deathStep === name);

test("the death banner offers the move, and the sheet chooses, confirms and shows the outcome", async () => {
  const actor = dying();
  const outputs = { [ACTOR_COMMANDS.TAKE_DAGGERHEART_DEATH_MOVE]: { move: "avoidDeath", outcome: "scar", die: 2, fear: null, critical: false, clear: 0, result: "You gained a scar." } };
  const view = sheet(actor, { execute: async (name) => outputs[name] ?? {} });
  const open = one(one(view.screen, ".ve-dh-death-banner"), ".ve-dh-death-move-open");
  assert.equal(open.textContent, "Make your death move");
  await fire(open, "click");
  const panel = one(view.screen, ".ve-dh-death-sheet");
  assert.equal(panel.dataset.step, "choose");
  assert.deepEqual(all(panel, ".ve-dh-death-option").map((row) => [row.dataset.move, row.getAttribute("aria-checked")]),
    [["avoidDeath", "true"], ["riskItAll", "false"], ["blazeOfGlory", "false"]]);
  await fire(step(panel, "next"), "click");
  assert.equal(panel.dataset.step, "confirm");
  assert.equal(one(panel, ".ve-dh-death-warning").textContent, "Take this move. It cannot be undone.");
  assert.equal(step(panel, "take").textContent, "Take Avoid Death");
  await fire(step(panel, "take"), "click");
  await settle();
  assert.deepEqual(view.calls, [{ name: ACTOR_COMMANDS.TAKE_DAGGERHEART_DEATH_MOVE, payload: { actorSourceUuid: actor.sourceUuid, move: "avoidDeath" } }]);
  assert.equal(panel.dataset.step, "result");
  assert.equal(one(panel, ".ve-dh-death-dice").textContent, "Hope die 2");
  assert.equal(one(panel, ".ve-dh-death-outcome").textContent, "You gained a scar.");
  // The character is now Unconscious: the sheet stays to show what happened.
  view.update(wren((_record, daggerheart) => { daggerheart.death = { ...daggerheart.death, state: "unconscious", moveAvailable: false }; }));
  assert.equal(all(view.screen, ".ve-dh-death-sheet").length, 1);
  await fire(step(panel, "close"), "click");
  assert.equal(all(view.screen, ".ve-dh-death-sheet").length, 0);
});

test("the death move sheet stays open when the character changes while the move runs", async () => {
  // Live, the outcome (Unconscious, Dead) reaches the sheet before the command resolves.
  let view = null;
  const output = { move: "avoidDeath", outcome: "noScar", die: 7, fear: null, critical: false, clear: 0, result: "You have avoided a new scar." };
  view = sheet(dying(), { execute: async () => {
    view.update(wren((_record, daggerheart) => { daggerheart.death = { ...daggerheart.death, state: "unconscious", moveAvailable: false }; }));
    return output;
  } });
  await fire(one(view.screen, ".ve-dh-death-move-open"), "click");
  const panel = one(view.screen, ".ve-dh-death-sheet");
  await fire(step(panel, "next"), "click");
  await fire(step(panel, "take"), "click");
  await settle();
  assert.equal(all(view.screen, ".ve-dh-death-sheet").length, 1);
  assert.equal(panel.dataset.step, "result");
  assert.equal(one(panel, ".ve-dh-death-outcome").textContent, "You have avoided a new scar.");
});

test("a long death move description is clamped behind a More toggle that keeps its state", async () => {
  const long = "Your character avoids death and faces the consequences. ".repeat(4);
  const view = sheet(dying((_record, daggerheart) => {
    daggerheart.death.moves[0].description = `<p>${long}</p>`;
    daggerheart.death.moves[1].description = "<p>Roll your Duality Dice.</p>";
  }));
  await fire(one(view.screen, ".ve-dh-death-move-open"), "click");
  const panel = one(view.screen, ".ve-dh-death-sheet");
  const more = () => all(panel, ".ve-dh-death-more");
  assert.deepEqual(more().map((button) => button.dataset.more), ["avoidDeath"], "only the long description gets a toggle");
  const toggle = more()[0];
  const about = one(panel, ".ve-dh-death-choice[data-move=avoidDeath] .ve-dh-death-about");
  assert.equal(toggle.getAttribute("aria-controls"), about.getAttribute("id"));
  assert.equal(toggle.getAttribute("aria-expanded"), "false");
  assert.equal(toggle.textContent, "More");
  assert.equal(toggle.getAttribute("aria-label"), "Full text of Avoid Death");
  assert.equal(all(panel, ".ve-dh-death-option .ve-dh-death-more").length, 0, "the toggle is not nested in the radio button");
  await fire(toggle, "click");
  assert.equal(toggle.getAttribute("aria-expanded"), "true");
  assert.equal(toggle.textContent, "Less");
  assert.ok(one(panel, ".ve-dh-death-choice[data-move=avoidDeath]").classList.contains("is-expanded"));
  // Choosing another move redraws the list: the opened text stays open.
  await fire(one(panel, ".ve-dh-death-option[data-move=riskItAll]"), "click");
  assert.equal(more()[0].getAttribute("aria-expanded"), "true");
  assert.equal(one(panel, ".ve-dh-death-option[data-move=riskItAll]").getAttribute("aria-checked"), "true");
  await fire(more()[0], "click");
  assert.equal(more()[0].getAttribute("aria-expanded"), "false");
  assert.equal(one(panel, ".ve-dh-death-choice[data-move=avoidDeath]").classList.contains("is-expanded"), false);
});

test("a death move not yet taken closes with the chance, and a move the world does not automate says so", async () => {
  const view = sheet(dying((_record, daggerheart) => { daggerheart.death.moves[2].automated = false; }));
  await fire(one(view.screen, ".ve-dh-death-move-open"), "click");
  const panel = one(view.screen, ".ve-dh-death-sheet");
  assert.deepEqual(texts(panel, ".ve-dh-death-manual"), ["This world resolves it by hand. Only the roll is made."]);
  assert.equal(all(panel, ".ve-dh-death-option")[2].querySelector(".ve-dh-death-manual") !== null, true);
  await fire(all(panel, ".ve-dh-death-option")[2], "click");
  assert.equal(all(panel, ".ve-dh-death-option")[2].getAttribute("aria-checked"), "true");
  view.update(wren());
  assert.equal(all(view.screen, ".ve-dh-death-sheet").length, 0);
  assert.equal(all(view.screen, ".ve-dh-death-move-open").length, 0, "no move to make while Hit Points are left");
  const readOnly = sheet(dying((record) => { record.capabilities.deathMove = false; }));
  assert.equal(all(readOnly.screen, ".ve-dh-death-move-open").length, 0);
});

test("a dismissed roll goes back to the confirm step, and a refusal says so", async () => {
  let output = null;
  const view = sheet(dying(), { execute: async () => { if (output === "fail") throw refusal("There is no death move to make now."); return output; } });
  await fire(one(view.screen, ".ve-dh-death-move-open"), "click");
  const panel = one(view.screen, ".ve-dh-death-sheet");
  await fire(step(panel, "next"), "click");
  await fire(step(panel, "take"), "click");
  await settle();
  assert.equal(panel.dataset.step, "confirm");
  assert.equal(Boolean(step(panel, "take").disabled), false);
  output = "fail";
  await fire(step(panel, "take"), "click");
  await settle();
  assert.deepEqual(view.notices.map((notice) => notice.message), ["There is no death move to make now."]);
  assert.equal(panel.dataset.step, "confirm");
});

test("Risk It All with a Hope die to split clears Hit Points and Stress within the die and the marks", async () => {
  const actor = dying();
  const outputs = { [ACTOR_COMMANDS.TAKE_DAGGERHEART_DEATH_MOVE]: { move: "riskItAll", outcome: "choose", die: 5, fear: 2, critical: false, clear: 5, result: "The hope die rolled higher, clear up to 5 Stress And Hit Points." } };
  const view = sheet(actor, { execute: async (name) => outputs[name] ?? {} });
  await fire(one(view.screen, ".ve-dh-death-move-open"), "click");
  const panel = one(view.screen, ".ve-dh-death-sheet");
  await fire(all(panel, ".ve-dh-death-option")[1], "click");
  await fire(step(panel, "next"), "click");
  await fire(step(panel, "take"), "click");
  await settle();
  assert.equal(panel.dataset.step, "clear");
  assert.equal(one(panel, "h3").textContent, "Clear up to 5 marks");
  assert.deepEqual(texts(panel, ".ve-dh-death-outcome"), ["Hope 5, Fear 2", "The hope die rolled higher, clear up to 5 Stress And Hit Points."]);
  const stepper = (key, delta) => all(panel, "button").find((button) => button.dataset.clear === key && button.dataset.step === delta);
  assert.equal(Boolean(step(panel, "clear").disabled), true);
  for (let n = 0; n < 4; n += 1) await fire(stepper("stress", "1"), "click");
  assert.equal(Boolean(stepper("stress", "1").disabled), true, "only 3 Stress are marked");
  await fire(stepper("hitPoints", "1"), "click");
  await fire(stepper("hitPoints", "1"), "click");
  assert.equal(one(panel, ".ve-dh-death-left").textContent, "0 left to clear");
  assert.equal(Boolean(stepper("hitPoints", "1").disabled), true, "the die is used up");
  await fire(step(panel, "clear"), "click");
  await settle();
  assert.deepEqual(view.calls.at(-1), { name: ACTOR_COMMANDS.SETTLE_DAGGERHEART_RISK, payload: { actorSourceUuid: actor.sourceUuid, hitPoints: 2, stress: 3 } });
  assert.equal(all(view.screen, ".ve-dh-death-sheet").length, 0);
});

test("a split left for later reopens from the banner, and scars show next to Hope", async () => {
  const view = sheet(dying((_record, daggerheart) => { daggerheart.death.riskToClear = 4; }));
  const open = one(view.screen, ".ve-dh-death-move-open");
  assert.deepEqual([open.dataset.deathMove, open.textContent], ["clear", "Clear your marks"]);
  await fire(open, "click");
  assert.equal(one(view.screen, ".ve-dh-death-sheet").dataset.step, "clear");
  assert.equal(one(tracker(view.screen, "hope"), ".ve-dh-scars").textContent, "Scars 1");
  const unscarred = sheet(wren((_record, daggerheart) => { daggerheart.scars = 0; }));
  assert.equal(all(tracker(unscarred.screen, "hope"), ".ve-dh-scars").length, 0);
});

const REST = () => ({
  short: { choices: { shortRest: 2, longRest: 0 }, refreshes: [{ item: "Gifted Tracker", name: "Track" }], moves: [
    { category: "shortRest", key: "tendToWounds", name: "Tend to Wounds", description: "<p>Clear Hit Points.</p>", img: "", actions: [{ index: 0, name: "Tend to Wounds", target: "friendly" }] },
    { category: "shortRest", key: "prepare", name: "Prepare", description: "", img: "", actions: [{ index: 0, name: "Prepare", target: "self" }, { index: 1, name: "Prepare (together)", target: "self" }] },
    { category: "shortRest", key: "project", name: "Work on a Project", description: "", img: "", actions: [] }
  ] },
  long: { choices: { shortRest: 0, longRest: 2 }, refreshes: [], moves: [
    { category: "longRest", key: "project", name: "Work on a Project", description: "", img: "", actions: [] }
  ] },
  allies: [{ uuid: "Actor.ally", name: "Ash", img: "" }]
});
const resting = () => wren((record, daggerheart) => { record.capabilities.rest = true; daggerheart.rest = REST(); });
const restStep = (root, move, delta) => all(root, "button").find((button) => button.dataset.restMove === move && button.dataset.step === delta);

test("Short rest and Long rest open the rest sheet only when the character can rest here", async () => {
  assert.equal(all(sheet(wren()).screen, ".ve-dh-rest-open").length, 0);
  const view = sheet(resting());
  assert.deepEqual(all(view.screen, ".ve-dh-rest-open").map((button) => [button.dataset.restOpen, button.textContent]), [["short", "Short rest"], ["long", "Long rest"]]);
  await fire(all(view.screen, ".ve-dh-rest-open")[1], "click");
  const panel = one(view.screen, ".ve-dh-rest-sheet");
  assert.equal(panel.dataset.restType, "long");
  assert.deepEqual(all(panel, ".ve-dh-rest-move").map((move) => move.dataset.restMove), ["longRest.project"]);
  assert.equal(one(panel, ".ve-dh-rest-resets").textContent, "This rest resets nothing.");
});

test("the rest sheet counts picks, asks for the action and target, and rests when every choice is used", async () => {
  const actor = resting();
  const output = { type: "short", moves: [
    { name: "Tend to Wounds", action: "Tend to Wounds", target: "Ash", rolled: [{ resource: "hitPoints", total: 3 }], applied: false },
    { name: "Prepare", action: "Prepare (together)", target: "self", rolled: [{ resource: "hope", total: 2 }], applied: true }
  ] };
  const view = sheet(actor, { execute: async () => output });
  await fire(all(view.screen, ".ve-dh-rest-open")[0], "click");
  const panel = one(view.screen, ".ve-dh-rest-sheet");
  const rest = () => all(panel, "button").find((button) => button.dataset.rest === "take");
  assert.equal(one(panel, ".ve-dh-rest-resets").textContent, "This rest resets: Track (Gifted Tracker)");
  assert.equal(one(panel, ".ve-dh-rest-count").textContent, "0 of 2 chosen");
  assert.equal(Boolean(rest().disabled), true);
  await fire(restStep(panel, "shortRest.tendToWounds", "1"), "click");
  const target = one(panel, "select");
  assert.deepEqual(target.children.map((option) => [option.getAttribute("value"), option.textContent]), [["", "Yourself"], ["Actor.ally", "Ash"]]);
  target.value = "Actor.ally";
  await fire(target, "change");
  await fire(restStep(panel, "shortRest.prepare", "1"), "click");
  assert.equal(one(panel, ".ve-dh-rest-count").textContent, "2 of 2 chosen");
  assert.equal(Boolean(restStep(panel, "shortRest.project", "1").disabled), true, "no choices left");
  const action = all(panel, "select").find((select) => select.dataset.restAction === "shortRest.prepare");
  action.value = "1";
  await fire(action, "change");
  assert.equal(Boolean(rest().disabled), false);
  await fire(rest(), "click");
  await settle();
  assert.deepEqual(view.calls, [{ name: ACTOR_COMMANDS.TAKE_DAGGERHEART_REST, payload: { actorSourceUuid: actor.sourceUuid, type: "short", moves: [
    { category: "shortRest", key: "tendToWounds", actionIndex: 0, targetUuid: "Actor.ally" },
    { category: "shortRest", key: "prepare", actionIndex: 1 }
  ] } }]);
  assert.deepEqual(texts(panel, ".ve-dh-rest-summary li"), [
    "Tend to Wounds on Ash: rolled 3 Hit Points. The GM applies it.",
    "Prepare (together): gained 2 Hope."
  ]);
  await fire(all(panel, "button").find((button) => button.dataset.rest === "done"), "click");
  assert.equal(all(view.screen, ".ve-dh-rest-sheet").length, 0);
});

test("the rest summary says what each move really changed, with the roll when the marks held it back", async () => {
  const { restSummary } = await import("../src/features/characters/systems/daggerheart/rest-sheet.mjs");
  const commands = { locale: "en", localize: (_key, fallback) => fallback };
  const self = (name, rolled) => ({ name, action: name, target: "self", rolled, applied: true });
  assert.deepEqual(restSummary({ moves: [
    self("Clear Stress", [{ resource: "stress", total: 5, amount: 3 }]),
    self("Tend to Wounds", [{ resource: "hitPoints", total: 4, amount: 4 }]),
    self("Clear Stress", [{ resource: "stress", total: 2, amount: 0 }]),
    self("Prepare", [{ resource: "hope", total: 2, amount: 1 }]),
    self("Repair Armor", [{ resource: "armor", total: 3 }]),
    { name: "Tend to Wounds", action: "Tend to Wounds", target: "Ash", rolled: [{ resource: "hitPoints", total: 3 }], applied: false }
  ] }, commands), [
    "Clear Stress: cleared 3 Stress (rolled 5).",
    "Tend to Wounds: cleared 4 Hit Points.",
    "Clear Stress: cleared 0 Stress (rolled 2).",
    "Prepare: gained 1 Hope (rolled 2).",
    "Repair Armor: cleared 3 Armor.",
    "Tend to Wounds on Ash: rolled 3 Hit Points. The GM applies it."
  ]);
});

test("the rest sheet drops its instructions once the summary shows", async () => {
  const output = { type: "short", moves: [{ name: "Project", action: "", target: "self", rolled: [], applied: false }, { name: "Project", action: "", target: "self", rolled: [], applied: false }] };
  const view = sheet(resting(), { execute: async () => output });
  await fire(all(view.screen, ".ve-dh-rest-open")[0], "click");
  const panel = one(view.screen, ".ve-dh-rest-sheet");
  assert.equal(one(panel, ".ve-dh-rest-head p").textContent, "Choose your rest moves.");
  await fire(restStep(panel, "shortRest.project", "1"), "click");
  await fire(restStep(panel, "shortRest.project", "1"), "click");
  await fire(all(panel, "button").find((button) => button.dataset.rest === "take"), "click");
  await settle();
  assert.equal(all(panel, ".ve-dh-rest-summary").length, 1);
  assert.equal(all(panel, ".ve-dh-rest-head p").length, 0);
  assert.equal(one(panel, ".ve-dh-rest-head h3").textContent, "Short rest");
});

test("a move picked twice can be taken back, and a refused rest says why in the sheet", async () => {
  const view = sheet(resting(), { execute: async () => { throw refusal("Choose every rest move before you rest."); } });
  await fire(all(view.screen, ".ve-dh-rest-open")[0], "click");
  const panel = one(view.screen, ".ve-dh-rest-sheet");
  await fire(restStep(panel, "shortRest.project", "1"), "click");
  await fire(restStep(panel, "shortRest.project", "1"), "click");
  assert.equal(one(all(panel, ".ve-dh-rest-move")[2], "output").textContent, "2");
  await fire(restStep(panel, "shortRest.project", "-1"), "click");
  assert.equal(one(panel, ".ve-dh-rest-count").textContent, "1 of 2 chosen");
  await fire(restStep(panel, "shortRest.project", "1"), "click");
  await fire(all(panel, "button").find((button) => button.dataset.rest === "take"), "click");
  await settle();
  const error = one(panel, ".ve-dh-rest-error");
  assert.deepEqual([error.hidden, error.textContent], [false, "Choose every rest move before you rest."]);
  assert.equal(Boolean(all(panel, "button").find((button) => button.dataset.rest === "take").disabled), false);
});

test("the party rest prompt runs the rest through the request and resolves when done", async () => {
  const { renderRestPrompt } = await import("../src/features/characters/systems/daggerheart/rest-sheet.mjs");
  const answers = [];
  const taken = [];
  const scope = createScope();
  const prompt = renderRestPrompt({
    request: { kind: "daggerheart-rest", type: "long", actorName: "Wren", rest: REST(), take: async (payload) => { taken.push(payload); return { type: "long", moves: [] }; } },
    commands: { locale: "en", localize: (_key, fallback) => fallback }, scope, resolve: (value) => answers.push(value), layer: null
  });
  assert.equal(one(prompt, ".ve-dh-rest-head small").textContent, "Wren");
  await fire(restStep(prompt, "longRest.project", "1"), "click");
  await fire(restStep(prompt, "longRest.project", "1"), "click");
  await fire(all(prompt, "button").find((button) => button.dataset.rest === "take"), "click");
  await settle();
  assert.deepEqual(taken, [{ type: "long", moves: [{ category: "longRest", key: "project" }, { category: "longRest", key: "project" }] }]);
  assert.equal(one(prompt, ".ve-dh-rest-summary p").textContent, "No move had anything to roll.");
  await fire(all(prompt, "button").find((button) => button.dataset.rest === "done"), "click");
  assert.deepEqual(answers, [true]);
});
