// The Daggerheart party on the phone sheet: the entry rows on the Overview and Inventory tabs, the
// party page (members, gold, stash, what this character can send), the quantity and gold sheets, and
// the GM-online gate. Rendered from the gateway's record for the fixture character with a party record
// set on it. Run: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { all, createScope, fire } from "./fixtures/fake-dom.mjs";
import { fakeCharacter, fakeGame } from "./fixtures/daggerheart-character.mjs";

const { createActorViewRecord } = await import("../src/foundry/systems/daggerheart/actor-view.mjs");
const { daggerheartActorActions } = await import("../src/foundry/systems/daggerheart/actor-actions.mjs");
const { ACTOR_COMMANDS } = await import("../src/kernel/command-names.mjs");
const { renderDaggerheartCharacters } = await import("../src/features/characters/systems/daggerheart/presenter.mjs");

const PARTY = "Actor.party";

function member(sourceUuid, name, change = {}) {
  return {
    sourceUuid, name, img: `${name.toLowerCase()}.webp`, type: "character", yours: false, current: false, selectable: false,
    subtitle: "Ranger", level: 2,
    resources: { hitPoints: { value: 2, max: 6 }, stress: { value: 1, max: 6 }, hope: { value: 3, max: 5 }, armor: { value: 0, max: 3 } },
    evasion: 12, thresholds: { major: 8, severe: 15 }, state: "", conditions: [], ...change
  };
}

/** A ready party record: Wren and Ash (both this user's) and Bryn (another player's). */
function readyParty(change = {}) {
  return {
    status: "ready", sourceUuid: PARTY, name: "Harbor Crew", img: "party.webp",
    access: "member", canMove: true, partyOwner: false, needsGm: true, gmOnline: true,
    gold: { title: "Gold", denominations: [
      { key: "handfuls", label: "Handfuls", icon: "fa-solid fa-coins", value: 7 },
      { key: "bags", label: "Purses", icon: "fa-solid fa-sack", value: 2 },
      { key: "chests", label: "Chests", icon: "fa-solid fa-treasure-chest", value: 0 }
    ] },
    items: [
      { id: "rations", name: "Rations", img: "rations.webp", type: "consumable", typeLabel: "Consumable", quantity: 5, summary: "" },
      { id: "lantern", name: "Lantern", img: "", type: "loot", typeLabel: "Loot", quantity: 1, summary: "" }
    ],
    members: [
      member("Actor.hero", "Wren", { yours: true, current: true, selectable: true }),
      member("Actor.ash", "Ash", { yours: true, selectable: true, state: "unconscious", conditions: ["Vulnerable"] }),
      member("Actor.bryn", "Bryn", { subtitle: "Bard", level: 3, evasion: null, thresholds: null })
    ],
    ...change
  };
}

/** The gateway's record for Wren with `party` as its party. */
function wren(party) {
  const actor = fakeCharacter();
  const game = fakeGame({ actors: [actor] });
  globalThis.game = game;
  const record = structuredClone(createActorViewRecord(actor, game.user, (subject, user) => daggerheartActorActions.capabilitiesForActor(subject, user), []));
  record.daggerheart.party = party;
  return record;
}

function sheet(actor, { tab = "overview", partySheet = null, execute = async () => ({}), commands = {} } = {}) {
  const calls = [];
  const notices = [];
  const tabs = [];
  const opened = [];
  const switched = [];
  const watchers = [];
  let closed = 0;
  const supplied = {
    locale: "en",
    localize: (_key, fallback) => fallback,
    execute: async (name, payload) => { calls.push({ name, payload }); return execute(name, payload); },
    selectCharacterTab: (key) => tabs.push(key),
    readCharacterPreferences: () => ({}),
    notifyCharacterStatus: (notice) => { notices.push(notice); return true; },
    showRollResult: () => 1,
    openPartySheet: (request) => opened.push(request),
    closePartySheet: () => { closed += 1; },
    openReferencedActor: (request) => switched.push(request),
    watchSessionStatus: (_scope, listener) => watchers.push(listener),
    ...commands
  };
  const scope = createScope();
  const screen = renderDaggerheartCharacters({ scope, commands: supplied, state: {
    status: "ready", route: "characters", formFactor: "phone", characterTab: tab, partySheet,
    snapshot: { world: { systemId: "daggerheart" }, actors: [actor], selectedActor: actor }
  } });
  return { screen, calls, notices, tabs, opened, switched, watchers, get closed() { return closed; } };
}

const one = (root, selector) => { const found = all(root, selector); assert.equal(found.length, 1, `one ${selector}`); return found[0]; };
const texts = (root, selector) => all(root, selector).map((element) => element.textContent);
const byItem = (root, selector, itemId) => all(root, selector).find((element) => element.dataset.itemId === itemId);
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

test("the Overview has a party card that names the party and its size, and opens the party page", async () => {
  const { screen, tabs } = sheet(wren(readyParty()));
  const entry = one(screen, ".ve-dh-overview .ve-dh-party-entry");
  assert.equal(entry.dataset.partyEntry, "overview");
  assert.equal(entry.textContent, "PartyHarbor Crew · 3 members");
  await fire(entry, "click");
  assert.deepEqual(tabs, ["party"]);
});

test("a world with no party leaves the Overview card out; the Inventory row says so", () => {
  const record = wren({ status: "none", reason: "noParty" });
  assert.equal(all(sheet(record).screen, ".ve-dh-party-entry").length, 0);
  const inventory = sheet(record, { tab: "inventory" }).screen;
  assert.equal(one(inventory, ".ve-dh-party-entry").textContent, "Party stashNo party yet");
  assert.equal(all(inventory, ".ve-dh-send-party").length, 0);
});

test("a character outside the party still sees the Overview card", () => {
  const { screen } = sheet(wren({ status: "none", reason: "notMember" }));
  assert.equal(one(screen, ".ve-dh-party-entry").textContent, "PartyNot in a party yet");
});

test("the Inventory tab shows the stash row and Send to party on every item", async () => {
  const { screen, calls, opened } = sheet(wren(readyParty()), { tab: "inventory" });
  const entry = one(screen, ".ve-dh-party-entry");
  assert.equal(entry.dataset.partyEntry, "inventory");
  assert.equal(entry.textContent, "Party stashHarbor Crew · 2 items");
  assert.deepEqual(all(screen, ".ve-dh-send-party").map((button) => button.dataset.itemId).sort(),
    ["axe", "bow", "chain", "dagger", "leather", "potion", "rope"]);
  assert.equal(one(screen, ".ve-dh-party-needs-gm").hidden, true);
  // A single unequipped item goes at once.
  await fire(byItem(screen, ".ve-dh-send-party", "dagger"), "click");
  assert.deepEqual(calls, [{ name: ACTOR_COMMANDS.TRANSFER_PARTY_ITEM,
    payload: { actorSourceUuid: "Actor.hero", partySourceUuid: PARTY, direction: "send", itemId: "dagger", quantity: 1 } }]);
  // An equipped item or a stack opens the sheet instead.
  await fire(byItem(screen, ".ve-dh-send-party", "bow"), "click");
  await fire(byItem(screen, ".ve-dh-send-party", "potion"), "click");
  assert.deepEqual(opened, [{ kind: "item", direction: "send", itemId: "bow" }, { kind: "item", direction: "send", itemId: "potion" }]);
  assert.equal(calls.length, 1);
});

test("the party page lists members with their trackers, defenses and state, and marks yours", async () => {
  const { screen, switched, tabs } = sheet(wren(readyParty()), { tab: "party" });
  assert.equal(screen.dataset.daggerheartView, "party");
  const members = all(screen, ".ve-dh-party-member");
  assert.deepEqual(members.map((card) => card.dataset.memberUuid), ["Actor.hero", "Actor.ash", "Actor.bryn"]);
  assert.deepEqual(members.map((card) => card.classList.contains("is-current")), [true, false, false]);
  assert.deepEqual(members.map((card) => all(card, ".ve-dh-party-you").length), [1, 1, 0]);
  assert.equal(one(members[0], "small").textContent, "Level 2 · Ranger");
  assert.deepEqual(all(members[0], ".ve-dh-party-tracker").map((tracker) => [tracker.dataset.resource, tracker.getAttribute("aria-label")]), [
    ["hitPoints", "Hit Points: 2 of 6 marked"], ["stress", "Stress: 1 of 6 marked"], ["hope", "Hope: 3 of 5"], ["armor", "Armor: 0 of 3 marked"]]);
  assert.equal(one(members[0], ".ve-dh-party-defenses").textContent, "Evasion 12 · Thresholds 8 / 15");
  assert.equal(all(members[2], ".ve-dh-party-defenses").length, 0);
  assert.equal(one(members[1], ".ve-dh-party-state").dataset.deathState, "unconscious");
  assert.deepEqual(texts(members[1], ".ve-dh-party-conditions span"), ["Vulnerable"]);
  // Only another character of yours can be switched to.
  assert.deepEqual(members.map((card) => all(card, ".ve-dh-party-switch").length), [0, 1, 0]);
  await fire(one(members[1], ".ve-dh-party-switch"), "click");
  assert.deepEqual(switched, [{ originSourceUuid: "Actor.hero", targetSourceUuid: "Actor.ash" }]);
  await fire(one(screen, ".ve-sheet-back"), "click");
  assert.deepEqual(tabs, ["inventory"]);
});

test("the party page shows the gold and opens the deposit and withdraw sheets", async () => {
  const { screen, opened } = sheet(wren(readyParty()), { tab: "party" });
  const gold = one(screen, ".ve-dh-party-gold");
  assert.deepEqual(all(gold, ".ve-party-coins > span").map((coin) => [coin.dataset.coin, coin.textContent]),
    [["handfuls", "Handfuls7"], ["bags", "Purses2"], ["chests", "Chests0"]]);
  await fire(one(gold, "[data-party-gold=deposit]"), "click");
  await fire(one(gold, "[data-party-gold=withdraw]"), "click");
  assert.deepEqual(opened, [{ kind: "coins", direction: "deposit" }, { kind: "coins", direction: "withdraw" }]);
});

test("the stash takes a single item at once and opens the sheet for a stack", async () => {
  const { screen, calls, opened } = sheet(wren(readyParty()), { tab: "party" });
  const stash = one(screen, ".ve-dh-party-stash");
  assert.deepEqual(all(stash, ".ve-party-row").map((row) => row.textContent), ["Rations×5ConsumableTake", "LanternLootTake"]);
  await fire(byItem(stash, ".ve-party-move", "lantern"), "click");
  assert.deepEqual(calls.map((call) => call.payload), [{ actorSourceUuid: "Actor.hero", partySourceUuid: PARTY, direction: "take", itemId: "lantern", quantity: 1 }]);
  await fire(byItem(stash, ".ve-party-move", "rations"), "click");
  assert.deepEqual(opened, [{ kind: "item", direction: "take", itemId: "rations" }]);
  // The send list carries the character's things, equipped ones tagged.
  const mine = one(screen, "[data-party-mine]");
  assert.equal(all(mine, ".ve-party-row").length, 7);
  assert.match(byItem(mine, ".ve-party-row", "bow").textContent, /Equipped/u);
});

test("a party member with no GM online sees the moves disabled until a GM connects", async () => {
  const { screen, watchers } = sheet(wren(readyParty({ gmOnline: false })), { tab: "party" });
  const notice = one(screen, ".ve-dh-party-needs-gm");
  assert.equal(notice.hidden, false);
  assert.equal(notice.textContent, "Moving things needs a GM online.");
  const moves = all(screen, ".ve-party-move, [data-party-gold]");
  assert.equal(moves.length, 2 + 7 + 2);
  assert.ok(moves.every((button) => button.disabled && button.getAttribute("title") === "Moving things needs a GM online."));
  assert.equal(watchers.length, 1);
  watchers[0]({ users: [{ isGM: false }, { isGM: true }] });
  assert.equal(notice.hidden, true);
  assert.ok(moves.every((button) => !button.disabled && button.getAttribute("title") === null));
  watchers[0]({ users: [{ isGM: false }] });
  assert.ok(moves.every((button) => button.disabled));
});

test("the party Owner moves things with no GM online", () => {
  const { screen } = sheet(wren(readyParty({ gmOnline: false, partyOwner: true })), { tab: "party" });
  assert.equal(one(screen, ".ve-dh-party-needs-gm").hidden, true);
  assert.ok(all(screen, ".ve-party-move").every((button) => !button.disabled));
});

test("a character who cannot move things sees the stash read-only", () => {
  const { screen } = sheet(wren(readyParty({ access: "observer", canMove: false })), { tab: "party" });
  assert.equal(one(screen, ".ve-dh-party-read-only").textContent, "You can see the stash. Ask your GM to add Wren to Harbor Crew to move things.");
  assert.equal(all(screen, ".ve-party-move, [data-party-gold], [data-party-mine], .ve-dh-party-needs-gm").length, 0);
  assert.equal(all(screen, ".ve-dh-party-stash .ve-party-row").length, 2);
  assert.equal(all(sheet(wren(readyParty({ access: "observer", canMove: false })), { tab: "inventory" }).screen, ".ve-dh-send-party").length, 0);
});

test("the party page explains a missing party or membership", async () => {
  const none = sheet(wren({ status: "none", reason: "noParty" }), { tab: "party" });
  assert.equal(one(none.screen, ".ve-party-card").dataset.partyState, "noParty");
  assert.equal(one(none.screen, ".ve-party-empty").textContent, "No party yetThere is no party yet. Your GM can create one in the Actors tab.");
  const outside = sheet(wren({ status: "none", reason: "notMember" }), { tab: "party" });
  assert.equal(one(outside.screen, ".ve-party-empty").textContent, "Not in a partyWren is not in a party yet. Your GM can add them from the party sheet.");
  await fire(one(outside.screen, ".ve-sheet-back"), "click");
  assert.deepEqual(outside.tabs, ["inventory"]);
});

test("the quantity sheet takes part of a stack and closes when the move lands", async () => {
  const view = sheet(wren(readyParty()), { tab: "party", partySheet: { kind: "item", direction: "take", itemId: "rations" } });
  const layer = one(view.screen, ".ve-dh-party-sheet");
  assert.equal(one(layer, "h2").textContent, "Rations");
  assert.equal(one(layer, ".ve-party-sheet-hint").textContent, "5 in this stack");
  assert.deepEqual(texts(layer, ".ve-party-presets button"), ["1", "Half", "All 5"]);
  await fire(all(layer, ".ve-party-presets button")[1], "click");
  assert.equal(one(layer, ".ve-currency-editor-submit").textContent, "Take 2");
  await fire(layer, "submit");
  assert.deepEqual(view.calls, [{ name: ACTOR_COMMANDS.TRANSFER_PARTY_ITEM,
    payload: { actorSourceUuid: "Actor.hero", partySourceUuid: PARTY, direction: "take", itemId: "rations", quantity: 2 } }]);
  assert.equal(view.closed, 1);
});

test("sending an equipped item says it will be unequipped", async () => {
  const view = sheet(wren(readyParty()), { tab: "inventory", partySheet: { kind: "item", direction: "send", itemId: "bow" } });
  const layer = one(view.screen, ".ve-dh-party-sheet");
  assert.equal(one(layer, "[data-party-unequips]").textContent, "Sending unequips it.");
  assert.equal(all(layer, ".ve-party-presets").length, 0);
  await fire(layer, "submit");
  assert.deepEqual(view.calls.map((call) => call.payload), [{ actorSourceUuid: "Actor.hero", partySourceUuid: PARTY, direction: "send", itemId: "bow", quantity: 1 }]);
});

test("a failed move keeps the sheet open and says why", async () => {
  const refusal = Object.assign(new Error("Only 1 Rations left."), { name: "CommandError", code: "STALE_STATE" });
  const view = sheet(wren(readyParty()), { tab: "party", partySheet: { kind: "item", direction: "take", itemId: "rations" },
    execute: async () => { throw refusal; } });
  await fire(one(view.screen, ".ve-dh-party-sheet"), "submit");
  assert.equal(view.closed, 0);
  assert.equal(view.notices.at(-1).type, "error");
  assert.match(view.notices.at(-1).message, /Only 1 Rations left/u);
});

test("the gold sheet deposits up to the character's own gold", async () => {
  const view = sheet(wren(readyParty()), { tab: "party", partySheet: { kind: "coins", direction: "deposit" } });
  const layer = one(view.screen, ".ve-dh-party-sheet");
  assert.equal(one(layer, "h2").textContent, "Deposit Gold");
  const rows = all(layer, ".ve-party-coin-row");
  assert.deepEqual(rows.map((row) => [row.dataset.coin, one(row, "input").getAttribute("max"), one(row, "input").disabled]),
    [["handfuls", "4", false], ["bags", "1", false], ["chests", "0", true]]);
  // Nothing entered: a warning and no command.
  await fire(layer, "submit");
  assert.equal(view.calls.length, 0);
  assert.deepEqual(view.notices.at(-1), { actorSourceUuid: "Actor.hero", message: "Enter how much gold to move.", type: "warn" });
  const handfuls = one(rows[0], "input");
  handfuls.value = "9";
  await fire(handfuls, "change");
  assert.equal(handfuls.value, "4");
  await fire(one(rows[1], ".ve-party-coin-max"), "click");
  await fire(layer, "submit");
  await settle();
  assert.deepEqual(view.calls, [{ name: ACTOR_COMMANDS.TRANSFER_PARTY_CURRENCY,
    payload: { actorSourceUuid: "Actor.hero", partySourceUuid: PARTY, direction: "deposit", amounts: { handfuls: 4, bags: 1 } } }]);
});

test("the withdraw sheet follows the party's gold", () => {
  const view = sheet(wren(readyParty()), { tab: "party", partySheet: { kind: "coins", direction: "withdraw" } });
  assert.deepEqual(all(view.screen, ".ve-party-coin-row input").map((input) => input.getAttribute("max")), ["7", "2", "0"]);
});
