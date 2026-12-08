// The Daggerheart roll sheet, item action buttons and the damage follow-up in the action card:
// what each shows, what it sends, and what it refuses to send. Run: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { all, createScope, fire } from "./fixtures/fake-dom.mjs";
import { fakeCharacter, fakeGame } from "./fixtures/daggerheart-character.mjs";

const { createActorViewRecord } = await import("../src/foundry/systems/daggerheart/actor-view.mjs");
const { daggerheartActorActions } = await import("../src/foundry/systems/daggerheart/actor-actions.mjs");
const { ACTOR_COMMANDS } = await import("../src/kernel/command-names.mjs");
const { renderDaggerheartCharacters } = await import("../src/features/characters/systems/daggerheart/presenter.mjs");

/** The record the gateway builds for the fixture character, as an editable copy. */
function wren(change = () => {}) {
  const actor = fakeCharacter();
  const game = fakeGame({ actors: [actor] });
  globalThis.game = game;
  const record = structuredClone(createActorViewRecord(actor, game.user, (subject, user) => daggerheartActorActions.capabilitiesForActor(subject, user), []));
  change(record, record.daggerheart);
  return record;
}

const FACTS = { unavailable: false, roll: "", advantage: 0, targeted: false, friendly: false, costs: [], uses: null };
const GOBLIN = { uuid: "Actor.gob", name: "Goblin", img: "gob.webp", kind: "adversary", inCombat: true };
const ROOK = { uuid: "Actor.ally", name: "Rook", img: "", kind: "character", inCombat: false };

/** Render the sheet. `menu(request)` answers the action read; `execute` answers commands. */
function sheet(actor, { tab = "overview", state = {}, execute = async () => ({}), menu = () => ({ action: FACTS, targets: [] }), commands = {} } = {}) {
  const calls = [];
  const notices = [];
  const rolls = [];
  const sessions = [];
  const reads = [];
  const order = [];
  const supplied = {
    locale: "en",
    localize: (_key, fallback) => fallback,
    execute: async (name, payload, observer) => { calls.push({ name, payload }); return execute(name, payload, observer); },
    selectCharacterTab() {},
    readCharacterPreferences: () => ({}),
    readCharacterItemMenu: (request) => { reads.push(request); return menu(request); },
    notifyCharacterStatus: (notice) => { notices.push(notice); return true; },
    showRollResult: (result) => { rolls.push(result); order.push("roll"); return rolls.length; },
    openActionSession: (session, origin) => { sessions.push([session, origin]); order.push("session"); },
    dismissActionSession() {},
    mountActionSession: async () => ({ ok: true }),
    ...commands
  };
  const list = [actor];
  const scope = createScope();
  const screen = renderDaggerheartCharacters({ scope, commands: supplied, state: { status: "ready", route: "characters", formFactor: "phone", characterTab: tab,
    snapshot: { world: { systemId: "daggerheart" }, actors: list, selectedActor: actor }, ...state } });
  return { screen, calls, notices, rolls, sessions, reads, order, scope };
}

const one = (root, selector) => { const found = all(root, selector); assert.equal(found.length, 1, `one ${selector}`); return found[0]; };
const texts = (root, selector) => all(root, selector).map((element) => element.textContent);
const checked = (root, selector, attribute = "aria-checked") => all(root, selector).map((element) => element.getAttribute(attribute));
const refusal = (message) => Object.assign(new Error(message), { name: "CommandError", code: "INVALID_STATE" });
const actionButton = (screen, actionId) => all(screen, ".ve-dh-action-button").find((button) => button.dataset.actionId === actionId);
const confirm = (dialog) => all(dialog, "button").find((button) => button.dataset.roll === "confirm");
const cancel = (dialog) => all(dialog, "button").find((button) => button.dataset.roll === "cancel");

async function openTrait(view, index = 0) {
  await fire(all(view.screen, ".ve-dh-trait")[index], "click");
  return one(view.screen, ".ve-dh-roll-sheet");
}

test("the trait roll sheet starts as a plain action roll and sends exactly that", async () => {
  const actor = wren();
  const view = sheet(actor, { execute: async () => ({ rollResult: { total: 14, description: { outcome: "With Hope", tone: "hope" } } }) });
  const dialog = await openTrait(view);
  assert.equal(dialog.getAttribute("role"), "dialog");
  assert.equal(dialog.dataset.mode, "roll");
  assert.equal(one(dialog, "h3").textContent, "Agility");
  assert.deepEqual(all(dialog, ".ve-dh-roll-advantage button").map((button) => [button.dataset.advantage, button.textContent, button.getAttribute("aria-checked")]),
    [["1", "Advantage", "false"], ["0", "Normal", "true"], ["-1", "Disadvantage", "false"]]);
  assert.deepEqual(all(dialog, ".ve-dh-roll-experience").map((chip) => [chip.dataset.experience, chip.textContent, chip.getAttribute("aria-pressed"), chip.getAttribute("aria-label")]), [
    ["exp1", "Royal Forester+21 Hope", "false", "Royal Forester +2, 1 Hope"], ["exp2", "Never Lost+21 Hope", "false", "Never Lost +2, 1 Hope"]
  ]);
  assert.equal(one(dialog, ".ve-dh-roll-hope").textContent, "Hope left after this: 3");
  assert.deepEqual([one(dialog, ".ve-dh-roll-reaction").getAttribute("role"), one(dialog, ".ve-dh-roll-reaction").getAttribute("aria-checked")], ["switch", "false"]);
  assert.equal(all(dialog, ".ve-dh-roll-targets").length, 0, "a trait roll has no target");
  assert.equal(confirm(dialog).textContent, "Roll");
  await fire(confirm(dialog), "click");
  assert.deepEqual(view.calls, [{ name: ACTOR_COMMANDS.ROLL_ABILITY, payload: { actorSourceUuid: actor.sourceUuid, ability: "agility", advantage: 0, experiences: [], reaction: false } }]);
  assert.deepEqual(view.rolls, [{ label: "Agility", total: 14, description: { outcome: "With Hope", tone: "hope" } }]);
  assert.equal(all(view.screen, ".ve-dh-roll-sheet").length, 0, "the sheet closes once the roll is made");
});

test("the roll sheet's choices go out in the payload, and the Hope line follows them", async () => {
  const actor = wren();
  const view = sheet(actor);
  const dialog = await openTrait(view, 4);
  const [advantage, , disadvantage] = all(dialog, ".ve-dh-roll-advantage button");
  const [first, second] = all(dialog, ".ve-dh-roll-experience");
  await fire(advantage, "click");
  await fire(disadvantage, "click");
  assert.deepEqual(checked(dialog, ".ve-dh-roll-advantage button"), ["false", "false", "true"]);
  await fire(first, "click");
  assert.equal(one(dialog, ".ve-dh-roll-hope").textContent, "Hope left after this: 2");
  await fire(second, "click");
  await fire(first, "click");
  assert.deepEqual([checked(dialog, ".ve-dh-roll-experience", "aria-pressed"), one(dialog, ".ve-dh-roll-hope").textContent], [["false", "true"], "Hope left after this: 2"]);
  await fire(one(dialog, ".ve-dh-roll-reaction"), "click");
  assert.equal(one(dialog, ".ve-dh-roll-reaction").getAttribute("aria-checked"), "true");
  await fire(confirm(dialog), "click");
  assert.deepEqual(view.calls[0].payload, { actorSourceUuid: actor.sourceUuid, ability: "presence", advantage: -1, experiences: ["exp2"], reaction: true });
});

test("an experience chip is disabled when Hope would not cover another", async () => {
  const view = sheet(wren((_record, daggerheart) => { daggerheart.resources.hope.value = 1; }));
  const dialog = await openTrait(view);
  const [first, second] = all(dialog, ".ve-dh-roll-experience");
  assert.deepEqual([Boolean(first.disabled), Boolean(second.disabled)], [false, false]);
  await fire(first, "click");
  assert.deepEqual([Boolean(first.disabled), Boolean(second.disabled), one(dialog, ".ve-dh-roll-hope").textContent], [false, true, "Hope left after this: 0"]);
  // A tap that gets through anyway adds nothing.
  await fire(second, "click");
  assert.deepEqual(checked(dialog, ".ve-dh-roll-experience", "aria-pressed"), ["true", "false"]);
  await fire(first, "click");
  assert.deepEqual([Boolean(first.disabled), Boolean(second.disabled)], [false, false]);

  const empty = sheet(wren((_record, daggerheart) => { daggerheart.resources.hope.value = 0; }));
  const none = await openTrait(empty);
  assert.ok(all(none, ".ve-dh-roll-experience").every((chip) => chip.disabled));
  assert.equal(Boolean(confirm(none).disabled), false, "the roll itself costs nothing");
});

test("cancel sends nothing, and the next roll starts from scratch", async () => {
  const view = sheet(wren());
  let dialog = await openTrait(view);
  await fire(all(dialog, ".ve-dh-roll-advantage button")[0], "click");
  await fire(all(dialog, ".ve-dh-roll-experience")[0], "click");
  await fire(cancel(dialog), "click");
  assert.deepEqual([view.calls, view.rolls, all(view.screen, ".ve-dh-roll-sheet").length], [[], [], 0]);
  dialog = await openTrait(view);
  assert.deepEqual([checked(dialog, ".ve-dh-roll-advantage button"), checked(dialog, ".ve-dh-roll-experience", "aria-pressed")], [["false", "true", "false"], ["false", "false"]]);
});

test("a roll the gateway refuses is notified and the sheet stays open for another try", async () => {
  const actor = wren();
  const view = sheet(actor, { execute: async () => { throw refusal("Not enough Hope for this roll."); } });
  const dialog = await openTrait(view);
  await fire(confirm(dialog), "click");
  assert.deepEqual(view.notices, [{ actorSourceUuid: actor.sourceUuid, message: "Not enough Hope for this roll.", type: "error" }]);
  one(view.screen, ".ve-dh-roll-sheet");
  assert.ok(all(dialog, "button").every((button) => !button.disabled));
  assert.deepEqual(view.rolls, []);
});

// ---- Item actions ----

const attackMenu = (targets) => () => ({ action: { ...FACTS, roll: "duality", targeted: true }, targets });

test("an attack opens the roll sheet with the target picker on top, then shows its card", async () => {
  const actor = wren();
  const session = { rootMessageId: "msgA", itemId: "bow", label: "Longbow" };
  const view = sheet(actor, { tab: "actions", menu: attackMenu([GOBLIN, ROOK]),
    execute: async (_name, _payload, observer) => { observer.onActionSession(session); return { actionSession: session, rollResult: { total: 15, description: { outcome: "Success with Hope", tone: "hope" } } }; } });
  await fire(actionButton(view.screen, "bowAtk"), "click");
  assert.deepEqual(view.reads, [{ actorSourceUuid: actor.sourceUuid, itemId: "bow", actionId: "bowAtk" }]);
  const dialog = one(view.screen, ".ve-dh-roll-sheet");
  assert.equal(one(dialog, "h3").textContent, "Longbow: Attack");
  assert.deepEqual(dialog.children.slice(0, 3).map((child) => child.tagName === "H3" ? "h3" : child.className.split(" ").at(-1)), ["h3", "ve-dh-roll-targets", "ve-dh-roll-advantage"]);
  assert.equal(one(dialog, ".ve-dh-roll-target-list").getAttribute("role"), "radiogroup");
  assert.deepEqual(all(dialog, ".ve-dh-roll-target").map((button) => [button.dataset.targetUuid, button.textContent, button.getAttribute("aria-checked")]),
    [["Actor.gob", "GoblinIn combat", "false"], ["Actor.ally", "Rook", "false"], ["", "No target", "true"]]);
  assert.equal(all(dialog, ".ve-dh-roll-reaction").length, 0, "the reaction switch is for trait rolls");
  await fire(all(dialog, ".ve-dh-roll-target")[0], "click");
  assert.deepEqual(checked(dialog, ".ve-dh-roll-target"), ["true", "false", "false"]);
  await fire(all(dialog, ".ve-dh-roll-advantage button")[0], "click");
  await fire(all(dialog, ".ve-dh-roll-experience")[1], "click");
  await fire(confirm(dialog), "click");
  assert.deepEqual(view.calls, [{ name: ACTOR_COMMANDS.USE_ITEM, payload: { actorSourceUuid: actor.sourceUuid, itemId: "bow", actionId: "bowAtk", targetUuid: "Actor.gob", advantage: 1, experiences: ["exp2"] } }]);
  // The card opens once and shows the roll itself. No overlay is queued behind it, where it
  // would only appear after the card is closed.
  assert.deepEqual(view.sessions, [[session, "character"]]);
  assert.deepEqual(view.rolls, []);
  assert.deepEqual(view.order, ["session"]);
  assert.equal(all(view.screen, ".ve-dh-roll-sheet").length, 0);
});

test("an action roll shows the result overlay when no card opens for it", async () => {
  const session = { rootMessageId: "msgA", itemId: "bow", label: "Longbow" };
  const rollResult = { total: 15, description: { outcome: "Success with Hope", tone: "hope" } };
  const rolled = async (execute, commands = {}) => {
    const view = sheet(wren(), { tab: "actions", menu: attackMenu([GOBLIN]), execute, commands });
    await fire(actionButton(view.screen, "bowAtk"), "click");
    await fire(confirm(one(view.screen, ".ve-dh-roll-sheet")), "click");
    return view;
  };
  // Action summaries are switched off in the settings: the card is never drawn.
  const off = await rolled(async (_name, _payload, observer) => { observer.onActionSession(session); return { actionSession: session, rollResult }; },
    { readActionSummaryPreferences: () => ({ showActionSummaries: false }) });
  assert.deepEqual(off.rolls, [{ label: "Longbow", ...rollResult }]);
  // The gateway found no message to show.
  const none = await rolled(async () => ({ rollResult }));
  assert.deepEqual([none.sessions, none.rolls], [[], [{ label: "Longbow", ...rollResult }]]);
});

test("a target is preselected only when it is the one adversary in the fight", async () => {
  const selected = async (targets) => {
    const view = sheet(wren(), { tab: "actions", menu: attackMenu(targets) });
    await fire(actionButton(view.screen, "bowAtk"), "click");
    return [view, checked(view.screen, ".ve-dh-roll-target")];
  };
  const [view, lone] = await selected([GOBLIN]);
  assert.deepEqual(lone, ["true", "false"]);
  await fire(confirm(one(view.screen, ".ve-dh-roll-sheet")), "click");
  assert.equal(view.calls[0].payload.targetUuid, "Actor.gob");
  assert.deepEqual((await selected([GOBLIN, { ...GOBLIN, uuid: "Actor.orc", name: "Orc" }]))[1], ["false", "false", "true"]);
  assert.deepEqual((await selected([{ ...GOBLIN, inCombat: false }]))[1], ["false", "true"], "not in the fight");
  assert.deepEqual((await selected([{ ...ROOK, inCombat: true }]))[1], ["false", "true"], "not an adversary");
  // Nobody to aim at: "No target" is still there, and it sends no target.
  const [nobody, none] = await selected([]);
  assert.deepEqual(none, ["true"]);
  await fire(confirm(one(nobody.screen, ".ve-dh-roll-sheet")), "click");
  assert.equal("targetUuid" in nobody.calls[0].payload, false);
  // A friendly action offers its user by name.
  const friendly = sheet(wren(), { tab: "actions", menu: () => ({ action: { ...FACTS, targeted: true, friendly: true }, targets: [{ uuid: "Actor.hero", name: "Wren", img: "wren.webp", kind: "self", inCombat: false }] }) });
  await fire(actionButton(friendly.screen, "drinkAct"), "click");
  assert.deepEqual(texts(friendly.screen, ".ve-dh-roll-target"), ["Yourself", "No target"]);
});

test("an action with no roll and a cost asks first, names the cost and sends the confirmation", async () => {
  const actor = wren();
  const costs = [{ key: "hope", label: "Hope", value: 3, item: false }, { key: "stress", label: "Stress", value: 1, item: false }];
  const view = sheet(actor, { tab: "actions", menu: () => ({ action: { ...FACTS, costs, uses: { value: 1, max: 3 } }, targets: [] }) });
  await fire(actionButton(view.screen, "holdAct"), "click");
  const dialog = one(view.screen, ".ve-dh-roll-sheet");
  assert.equal(dialog.dataset.mode, "use");
  assert.equal(one(dialog, "h3").textContent, "Hold Them Off");
  assert.deepEqual(texts(dialog, ".ve-dh-roll-cost"), ["Cost: 3 Hope, 1 Stress", "Uses left: 2"]);
  assert.equal(one(dialog, ".ve-dh-roll-hope").textContent, "Hope left after this: 0");
  assert.deepEqual([all(dialog, ".ve-dh-roll-advantage").length, all(dialog, ".ve-dh-roll-experience").length, all(dialog, ".ve-dh-roll-targets").length], [0, 0, 0]);
  assert.equal(confirm(dialog).textContent, "Use");
  assert.deepEqual(view.calls, [], "nothing is spent before the player confirms");
  await fire(confirm(dialog), "click");
  assert.deepEqual(view.calls, [{ name: ACTOR_COMMANDS.USE_ITEM, payload: { actorSourceUuid: actor.sourceUuid, itemId: "f-hope", actionId: "holdAct", confirmedCost: true } }]);
  assert.deepEqual(view.rolls, [], "an action without a roll shows no roll result");
});

test("a cost the character cannot pay disables the confirm button and says why", async () => {
  const costs = [{ key: "hope", label: "Hope", value: 3, item: false }];
  const short = sheet(wren((_record, daggerheart) => { daggerheart.resources.hope.value = 2; }), { tab: "actions", menu: () => ({ action: { ...FACTS, costs }, targets: [] }) });
  await fire(actionButton(short.screen, "holdAct"), "click");
  const dialog = one(short.screen, ".ve-dh-roll-sheet");
  assert.deepEqual([one(dialog, ".ve-dh-roll-hope").textContent, Boolean(confirm(dialog).disabled)], ["Not enough Hope.", true]);
  await fire(confirm(dialog), "click");
  assert.deepEqual(short.calls, []);
  const spent = sheet(wren(), { tab: "actions", menu: () => ({ action: { ...FACTS, uses: { value: 2, max: 2 } }, targets: [] }) });
  await fire(actionButton(spent.screen, "holdAct"), "click");
  assert.deepEqual([texts(spent.screen, ".ve-dh-roll-cost"), Boolean(confirm(one(spent.screen, ".ve-dh-roll-sheet")).disabled)], [["Uses left: 0"], true]);
  // A rolled action that costs Hope leaves less for experiences.
  const rolled = sheet(wren(), { tab: "actions", menu: () => ({ action: { ...FACTS, roll: "duality", costs: [{ key: "hope", label: "Hope", value: 2, item: false }] }, targets: [] }) });
  await fire(actionButton(rolled.screen, "trackAct"), "click");
  const chips = all(rolled.screen, ".ve-dh-roll-experience");
  await fire(chips[0], "click");
  assert.deepEqual([one(rolled.screen, ".ve-dh-roll-hope").textContent, Boolean(chips[1].disabled)], ["Hope left after this: 0", true]);
});

test("an action with nothing to choose or pay runs on the tap", async () => {
  const actor = wren();
  const session = { rootMessageId: "msgT", itemId: "card1", label: "Gifted Tracker" };
  const view = sheet(actor, { tab: "actions", execute: async () => ({ actionSession: session, rollResult: { total: 4 } }) });
  await fire(actionButton(view.screen, "trackAct"), "click");
  assert.equal(all(view.screen, ".ve-dh-roll-sheet").length, 0);
  assert.deepEqual(view.calls, [{ name: ACTOR_COMMANDS.USE_ITEM, payload: { actorSourceUuid: actor.sourceUuid, itemId: "card1", actionId: "trackAct" } }]);
  assert.deepEqual([view.sessions, view.rolls], [[[session, "character"]], []]);
  // A dice-set roll has no advantage or experiences to send, and its result is still shown.
  const dice = sheet(actor, { tab: "actions", menu: () => ({ action: { ...FACTS, roll: "dice" }, targets: [] }), execute: async () => ({ rollResult: { total: 9 } }) });
  await fire(actionButton(dice.screen, "trackAct"), "click");
  const dialog = one(dice.screen, ".ve-dh-roll-sheet");
  assert.deepEqual([all(dialog, ".ve-dh-roll-advantage").length, all(dialog, ".ve-dh-roll-hope").length, confirm(dialog).textContent], [0, 0, "Roll"]);
  await fire(confirm(dialog), "click");
  assert.deepEqual([dice.calls[0].payload, dice.rolls], [{ actorSourceUuid: actor.sourceUuid, itemId: "card1", actionId: "trackAct" }, [{ label: "Track", total: 9 }]]);
});

test("a failed read or a refused action is notified, and the button works again", async () => {
  const actor = wren();
  const unread = sheet(actor, { tab: "actions", menu: () => { throw refusal("This action is no longer available."); } });
  await fire(actionButton(unread.screen, "trackAct"), "click");
  assert.deepEqual([unread.notices.map((notice) => notice.message), unread.calls], [["This action is no longer available."], []]);
  const refused = sheet(actor, { tab: "actions", execute: async () => { throw refusal("This action needs a GM online."); } });
  const button = actionButton(refused.screen, "trackAct");
  await fire(button, "click");
  assert.deepEqual([refused.notices.map((notice) => notice.message), Boolean(button.disabled), button.classList.contains("is-pending")], [["This action needs a GM online."], false, false]);
});

test("an action that needs the scene is drawn disabled, with the reason", async () => {
  const actor = wren((_record, daggerheart) => { daggerheart.domainCards.loadout[0].actions.push({ id: "summonAct", name: "Call the Pack", type: "summon", unavailable: true }); });
  const view = sheet(actor, { tab: "actions" });
  const button = actionButton(view.screen, "summonAct");
  assert.deepEqual([Boolean(button.disabled), button.dataset.unavailable, button.classList.contains("is-unavailable")], [true, "true", true]);
  assert.equal(button.textContent, "Call the PackFoundry sheet only");
  assert.equal(button.getAttribute("aria-label"), "Call the Pack needs the scene. Use it from the Foundry sheet.");
  await fire(button, "click");
  assert.deepEqual([view.reads, view.calls], [[], []]);
  const usable = actionButton(view.screen, "trackAct");
  assert.deepEqual([Boolean(usable.disabled), usable.dataset.unavailable, usable.getAttribute("aria-label")], [false, "false", "Use Track (Gifted Tracker)"]);
});

test("loadout cards and features carry their action buttons; vault cards do not", async () => {
  const actor = wren((_record, daggerheart) => { daggerheart.domainCards.vault[0].actions = [{ id: "braceAct", name: "Brace", type: "effect", unavailable: false }]; });
  const cards = sheet(actor, { tab: "cards" });
  assert.deepEqual(all(cards.screen, ".ve-dh-action-button").map((button) => [button.dataset.itemId, button.dataset.actionId, Boolean(button.disabled)]), [["card1", "trackAct", false]]);
  await fire(actionButton(cards.screen, "trackAct"), "click");
  assert.deepEqual(cards.calls.map((call) => call.payload.itemId), ["card1"]);
  const features = sheet(actor, { tab: "features" });
  assert.deepEqual(all(features.screen, ".ve-dh-action-button").map((button) => [button.dataset.actionId, Boolean(button.disabled)]), [["holdAct", false]]);
});

// ---- Damage follow-up in the action card ----

const FOLLOW_UP = { messageId: "msgA", kind: "damage", rolled: false, canRollDamage: true, canApplyDamage: false, hasRoll: true,
  targets: [{ name: "Goblin", img: "gob.webp", hit: true }, { name: "Rook", img: "", hit: false }] };

/** The sheet with an action card open. Resolves once the modal has mounted its message host. */
async function card(actor, options = {}) {
  let host = null;
  const view = sheet(actor, { ...options, state: { actionSession: { rootMessageId: "msgA", itemId: "bow", label: "Longbow" }, actionSessionOrigin: "character" },
    commands: { mountActionSession: async (messageHost) => { host = messageHost; return { ok: true }; } } });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(typeof host.__veDaggerheartFollowUp, "function", "the sheet listens before the gateway draws the card");
  return { ...view, host, bar: one(view.screen, ".ve-dh-follow-up"), publish: (state) => host.__veDaggerheartFollowUp(state) };
}
const followButton = (bar) => all(bar, ".ve-dh-follow-up-button");

test("the action card shows who was hit and Mobile Deck's own Roll damage button", async () => {
  const actor = wren();
  const view = await card(actor);
  // The bar sits between the cards and the modal's Done button, and is empty until the card is drawn.
  const section = one(view.screen, ".ve-action-session");
  assert.deepEqual(section.children.map((child) => child.tagName === "DIV" ? child.className.split(" ")[0] : child.tagName), ["HEADER", "ve-action-session-messages", "ve-dh-follow-up", "FOOTER"]);
  assert.equal(view.bar.hidden, true);
  view.publish(FOLLOW_UP);
  assert.equal(view.bar.hidden, false);
  assert.deepEqual(all(view.bar, "li").map((row) => [row.dataset.hit, row.textContent]), [["true", "GoblinHit"], ["false", "RookMiss"]]);
  const [roll] = followButton(view.bar);
  assert.deepEqual([followButton(view.bar).length, roll.dataset.followUp, roll.textContent], [1, "roll", "Roll damage"]);
  await fire(roll, "click");
  assert.deepEqual(view.calls, [{ name: ACTOR_COMMANDS.ROLL_DAGGERHEART_DAMAGE, payload: { actorSourceUuid: actor.sourceUuid, messageId: "msgA" } }]);
  // Healing is named as healing, and an action without a roll lists no hits.
  view.publish({ ...FOLLOW_UP, kind: "healing", hasRoll: false });
  assert.deepEqual([followButton(view.bar)[0].textContent, all(view.bar, "li").length], ["Roll healing", 0]);
});

test("Apply is offered only when this user may apply; otherwise one line says the GM does", async () => {
  const actor = wren();
  const view = await card(actor);
  view.publish({ ...FOLLOW_UP, rolled: true, canRollDamage: false });
  assert.deepEqual([followButton(view.bar).length, texts(view.bar, ".ve-dh-follow-up-note")], [0, ["The GM applies the damage from the chat."]]);
  view.publish({ ...FOLLOW_UP, kind: "healing", rolled: true, canRollDamage: false });
  assert.deepEqual(texts(view.bar, ".ve-dh-follow-up-note"), ["The GM applies the healing from the chat."]);

  const allowed = { ...FOLLOW_UP, rolled: true, canRollDamage: false, canApplyDamage: true };
  view.publish(allowed);
  const [apply] = followButton(view.bar);
  assert.deepEqual([apply.dataset.followUp, apply.textContent, all(view.bar, ".ve-dh-follow-up-note").length], ["apply", "Apply damage", 0]);
  await fire(apply, "click");
  assert.deepEqual(view.calls, [{ name: ACTOR_COMMANDS.APPLY_DAGGERHEART_DAMAGE, payload: { actorSourceUuid: actor.sourceUuid, messageId: "msgA" } }]);
  // Applied once: the button goes, and a later redraw of the card does not bring it back.
  assert.deepEqual([followButton(view.bar).length, texts(view.bar, ".ve-dh-follow-up-note")], [0, ["Damage applied."]]);
  view.publish(allowed);
  assert.equal(followButton(view.bar).length, 0);
  view.publish({ ...allowed, kind: "healing", messageId: "msgB" });
  assert.equal(followButton(view.bar)[0].textContent, "Apply healing");
});

test("a damage command the gateway refuses is notified, and nothing shows when there is nothing to follow up", async () => {
  const actor = wren();
  const view = await card(actor, { execute: async () => { throw refusal("There is nothing left to roll for this action."); } });
  view.publish(FOLLOW_UP);
  const [roll] = followButton(view.bar);
  await fire(roll, "click");
  assert.deepEqual([view.notices.map((notice) => notice.message), Boolean(roll.disabled)], [["There is nothing left to roll for this action."], false]);
  view.publish({ ...FOLLOW_UP, kind: "", canRollDamage: false, hasRoll: false, targets: [] });
  assert.deepEqual([view.bar.hidden, view.bar.children.length], [true, 0]);
  view.publish(FOLLOW_UP);
  view.publish(null);
  assert.deepEqual([view.bar.hidden, view.bar.children.length], [true, 0]);
  // Closing the card stops listening.
  view.scope.dispose();
  assert.equal("__veDaggerheartFollowUp" in view.host, false);
});
