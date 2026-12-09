// The Daggerheart quickbar: trait and item action slots, what makes a slot unavailable, and what a
// slot asks for before it runs. Run: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { all, createScope, element, fire } from "./fixtures/fake-dom.mjs";
import { fakeCharacter, fakeGame } from "./fixtures/daggerheart-character.mjs";

const { ACTOR_COMMANDS } = await import("../src/kernel/command-names.mjs");
const { daggerheartIntegration } = await import("../src/foundry/systems/daggerheart/integration.mjs");
const { createActorViewRecord } = await import("../src/foundry/systems/daggerheart/actor-view.mjs");
const { characterSheetFor } = await import("../src/features/characters/system-sheets.mjs");

/** The fixture character with these quickbar slots saved, and its quickbar service. */
function hero(slots = [], change = () => {}) {
  const actor = fakeCharacter();
  const game = fakeGame({ actors: [actor] });
  globalThis.game = game;
  actor.flags = { "mobile-deck": { quickbar: { version: 2, slots } } };
  actor.getFlag = (scope, key) => actor.flags[scope]?.[key];
  actor.setFlag = async (scope, key, value) => { actor.flags[scope] = { ...actor.flags[scope], [key]: value }; return actor; };
  change(actor);
  const quickbar = daggerheartIntegration.services.quickbar({ getGame: () => game, isActive: () => true });
  return { actor, game, quickbar, read: () => quickbar.snapshotForActor(actor, game.user) };
}

const slot = (itemId, activityId, label = "Saved") => ({ kind: "item", itemId, ...(activityId ? { activityId } : {}), label });
const PROMPT = "daggerheart-roll";

test("an item slot carries its action id and asks before it runs", () => {
  const { read } = hero([slot("bow", "bowAtk"), slot("potion", "drinkAct"), slot("f-hope", "holdAct")]);
  const [attack, drink, feature] = read();
  assert.deepEqual(attack, {
    kind: "item", itemId: "bow", activityId: "bowAtk", label: "Longbow: Attack", img: "bow.webp", itemType: "weapon",
    available: true, prompt: PROMPT, command: ACTOR_COMMANDS.USE_ITEM, payload: { itemId: "bow", actionId: "bowAtk" }
  });
  assert.equal(drink.label, "Minor Health Potion: Drink");
  assert.equal(drink.available, true);
  // An action named after its item shows the item name once.
  assert.equal(feature.label, "Hold Them Off");
  assert.deepEqual(feature.payload, { itemId: "f-hope", actionId: "holdAct" });
});

test("an item slot is unavailable when its item or action is gone or out of play", () => {
  const { read } = hero([
    slot("ghost", "bowAtk"),
    slot("bow", "nope"),
    slot("bow"),
    slot("dagger", "dagAtk"),
    slot("card1", "trackAct"),
    slot("card1", "callAct")
  ], (actor) => {
    // Gifted Tracker goes to the vault and gains a summon, which needs the scene.
    actor.items.get("card1").system.inVault = true;
    actor.items.get("card1").system.actions.push({ id: "callAct", name: "Call", type: "summon" });
  });
  const slots = read();
  assert.deepEqual(slots.slice(0, 6).map((entry) => [entry.itemId, entry.available, entry.prompt]), [
    ["ghost", false, PROMPT], ["bow", false, PROMPT], ["bow", false, PROMPT],
    ["dagger", false, PROMPT], ["card1", false, PROMPT], ["card1", false, PROMPT]
  ]);
  assert.equal(slots[0].label, "Saved", "a missing item keeps its saved name");
});

test("a scene-only action on a card in play is unavailable", () => {
  const { read } = hero([slot("card1", "callAct")], (actor) => {
    actor.items.get("card1").system.actions.push({ id: "callAct", name: "Call", type: "summon" });
  });
  const [summon] = read();
  assert.equal(summon.available, false);
  assert.equal(summon.label, "Gifted Tracker: Call");
});

test("a trait slot opens the roll sheet and otherwise resolves as before", () => {
  const { read } = hero([{ kind: "skill", skill: "agility", label: "Agility" }]);
  assert.deepEqual(read()[0], {
    kind: "skill", skill: "agility", label: "Agility", img: "", available: true, prompt: PROMPT,
    command: ACTOR_COMMANDS.ROLL_ABILITY, payload: { ability: "agility" }
  });
});

test("adding an item action to the quickbar saves it in the first empty slot", async () => {
  const { actor, quickbar } = hero([{ kind: "skill", skill: "agility", label: "Agility" }]);
  const result = await quickbar.add({ actorSourceUuid: "Actor.hero", descriptor: { kind: "item", itemId: "bow", activityId: "bowAtk", label: "Longbow: Attack", img: "bow.webp" } });
  assert.equal(result.index, 1);
  assert.equal(result.slots[1].available, true);
  assert.deepEqual(actor.flags["mobile-deck"].quickbar.slots[1], { kind: "item", itemId: "bow", activityId: "bowAtk", label: "Longbow: Attack", img: "bow.webp" });
});

test("adding an action that is gone, out of play or needs the scene is refused", async () => {
  const { actor, quickbar } = hero([], (subject) => {
    subject.items.get("card1").system.actions.push({ id: "callAct", name: "Call", type: "summon" });
  });
  const add = (itemId, activityId) => quickbar.add({ actorSourceUuid: "Actor.hero", descriptor: { kind: "item", itemId, ...(activityId ? { activityId } : {}), label: "Name" } });
  await assert.rejects(add("ghost", "bowAtk"), { name: "QuickbarError", code: "TARGET_MISSING" });
  await assert.rejects(add("bow", "nope"), { name: "QuickbarError", code: "TARGET_MISSING" });
  await assert.rejects(add("bow"), { name: "QuickbarError", code: "TARGET_MISSING" });
  await assert.rejects(add("dagger", "dagAtk"), { name: "QuickbarError", code: "TARGET_MISSING" });
  await assert.rejects(add("card1", "callAct"), { name: "QuickbarError", code: "CAPABILITY_UNAVAILABLE" });
  assert.deepEqual(actor.flags["mobile-deck"].quickbar.slots, [], "nothing was written");
});

// ---- Tapping a slot on the Scene: the roll sheet over the map, or the action straight away. ----

const FACTS = Object.freeze({ id: "bowAtk", name: "Attack", type: "attack", unavailable: false, roll: "", advantage: 0, targeted: false, friendly: false, costs: [], uses: null });
const GOBLIN = { uuid: "Actor.gob", name: "Goblin", img: "gob.webp", kind: "adversary", inCombat: true };

/** The selected character's record, as the snapshot carries it. */
function record() {
  const actor = fakeCharacter();
  const game = fakeGame({ actors: [actor] });
  globalThis.game = game;
  return structuredClone(createActorViewRecord(actor, game.user, (subject, user) => daggerheartIntegration.actions.capabilitiesForActor(subject, user), []));
}

/** Tap one resolved slot: what the kernel hands the Daggerheart prompt, and what came of it. */
async function tapSlot(shortcut, { menu = () => ({ name: "Longbow", action: FACTS, targets: [] }), execute = async () => ({}), withRecord = true, observerSession = null } = {}) {
  const host = element("section");
  const scope = createScope();
  const calls = [];
  const notices = [];
  const sessions = [];
  const reads = [];
  const commands = {
    locale: "en",
    localize: (_key, fallback) => fallback,
    execute: async (name, payload, observer) => {
      calls.push({ name, payload });
      if (observerSession) observer?.onActionSession?.(observerSession);
      return execute(name, payload, observer);
    },
    openActionSession: (session, origin) => sessions.push([session, origin]),
    readActionSummaryPreferences: () => ({ showActionSummaries: true }),
    showRollResult() {},
    notifyCharacterStatus: () => { throw new Error("the sheet notice is not used on the Scene"); }
  };
  const prompt = characterSheetFor("daggerheart").quickbarPrompt;
  const outcome = prompt({
    shortcut, actorSourceUuid: "Actor.hero", record: withRecord ? record() : null, host, scope, commands,
    readItemMenu: (request) => { reads.push(request); return menu(request); },
    notify: (message, type) => { notices.push([message, type]); return true; }
  });
  let error = null;
  try { await outcome; } catch (caught) { error = caught; }
  const sheet = () => all(host, ".ve-dh-roll-sheet")[0] ?? null;
  return { host, scope, calls, notices, sessions, reads, error, sheet };
}

const TRAIT = Object.freeze({ kind: "skill", skill: "agility", label: "Agility", available: true, prompt: "daggerheart-roll",
  command: ACTOR_COMMANDS.ROLL_ABILITY, payload: Object.freeze({ ability: "agility" }) });
const ATTACK = Object.freeze({ kind: "item", itemId: "bow", activityId: "bowAtk", label: "Longbow: Attack", available: true, prompt: "daggerheart-roll",
  command: ACTOR_COMMANDS.USE_ITEM, payload: Object.freeze({ itemId: "bow", actionId: "bowAtk" }) });
const button = (root, key, value) => all(root, "button").find((entry) => entry.dataset[key] === value);

test("a trait slot opens the trait's roll sheet over the Scene and rolls with the choices", async () => {
  const view = await tapSlot(TRAIT);
  assert.equal(view.error, null);
  const layer = all(view.host, ".ve-daggerheart-layer")[0];
  assert.ok(layer, "the sheet mounts on the Scene");
  assert.equal(layer.getAttribute("data-ve-scene-control"), "true", "map gestures leave it alone");
  assert.equal(layer.classList.contains("ve-dh-scene-layer"), true);
  const sheet = view.sheet();
  assert.equal(all(sheet, "h3")[0].textContent, "Agility");
  assert.deepEqual(all(sheet, ".ve-dh-roll-experience").map((chip) => chip.dataset.experience), ["exp1", "exp2"]);
  await fire(button(sheet, "advantage", "1"), "click");
  await fire(button(sheet, "experience", "exp2"), "click");
  await fire(button(sheet, "roll", "confirm"), "click");
  assert.deepEqual(view.calls, [{ name: ACTOR_COMMANDS.ROLL_ABILITY, payload: { actorSourceUuid: "Actor.hero", ability: "agility", advantage: 1, experiences: ["exp2"], reaction: false } }]);
  assert.equal(view.sheet(), null, "it closes after the roll");
});

test("an item slot reads the action fresh and opens its roll sheet with targets", async () => {
  const session = { rootMessageId: "msg1" };
  const view = await tapSlot(ATTACK, { menu: () => ({ name: "Longbow", action: { ...FACTS, roll: "duality", targeted: true }, targets: [GOBLIN] }), observerSession: session });
  assert.deepEqual(view.reads, [{ itemId: "bow", actionId: "bowAtk" }]);
  const sheet = view.sheet();
  assert.equal(all(sheet, "h3")[0].textContent, "Longbow: Attack");
  await fire(button(sheet, "roll", "confirm"), "click");
  assert.deepEqual(view.calls, [{ name: ACTOR_COMMANDS.USE_ITEM, payload: { actorSourceUuid: "Actor.hero", itemId: "bow", actionId: "bowAtk", targetUuid: "Actor.gob", advantage: 0, experiences: [] } }]);
  assert.deepEqual(view.sessions, [[session, "scene"]], "the action card opens on the Scene");
});

test("an item slot with nothing to choose or pay runs straight away", async () => {
  const session = { rootMessageId: "msg2" };
  const view = await tapSlot({ ...ATTACK, itemId: "f-hope", activityId: "holdAct", label: "Hold Them Off" },
    { menu: () => ({ name: "Hold Them Off", action: { ...FACTS, id: "holdAct", name: "Hold Them Off", type: "effect" }, targets: [] }), execute: async () => ({ actionSession: session }) });
  assert.equal(view.sheet(), null);
  assert.deepEqual(view.calls, [{ name: ACTOR_COMMANDS.USE_ITEM, payload: { actorSourceUuid: "Actor.hero", itemId: "f-hope", actionId: "holdAct" } }]);
  assert.deepEqual(view.sessions, [[session, "scene"]]);
});

test("a slot whose card went to the vault, or whose action needs the scene, is refused before anything opens", async () => {
  const vault = await tapSlot(ATTACK, { menu: () => ({ name: "Gifted Tracker", inVault: true, action: FACTS, targets: [] }) });
  assert.match(vault.error?.message ?? "", /Longbow: Attack is no longer available/u);
  const unequipped = await tapSlot(ATTACK, { menu: () => ({ name: "Longbow", canEquip: true, equipped: false, action: FACTS, targets: [] }) });
  assert.match(unequipped.error?.message ?? "", /no longer available/u);
  const scene = await tapSlot(ATTACK, { menu: () => ({ name: "Longbow", action: { ...FACTS, unavailable: true }, targets: [] }) });
  assert.match(scene.error?.message ?? "", /no longer available/u);
  for (const view of [vault, unequipped, scene]) {
    assert.equal(view.sheet(), null);
    assert.deepEqual(view.calls, []);
  }
});

test("a refused roll is reported on the Scene, and the sheet stays open", async () => {
  const refusal = Object.assign(new Error("Not enough Hope for this roll."), { name: "CommandError", code: "INVALID_STATE" });
  const view = await tapSlot(TRAIT, { execute: async () => { throw refusal; } });
  await fire(button(view.sheet(), "roll", "confirm"), "click");
  assert.deepEqual(view.notices, [["Not enough Hope for this roll.", "error"]]);
  assert.ok(view.sheet());
});

test("a slot whose Actor is not the selected character asks for it to be selected", async () => {
  const view = await tapSlot(TRAIT, { withRecord: false });
  assert.match(view.error?.message ?? "", /Choose this character on the Character tab/u);
  assert.equal(view.sheet(), null);
});

test("the Scene's roll sheet closes with the scope it was opened in", async () => {
  const view = await tapSlot(TRAIT);
  assert.ok(view.sheet());
  view.scope.dispose();
  assert.equal(view.sheet(), null);
});

// ---- The Scene's slots follow item changes. ----

const { sessionInvalidationForHook } = await import("../src/foundry/session-gateway.mjs");
const { selectSystemIntegration } = await import("../src/foundry/system-integration.mjs");

test("moving a card, equipping a weapon or changing an item's actions refreshes the Scene's quickbar", () => {
  const actor = fakeCharacter();
  const card = actor.items.get("card1");
  const domains = (hook, document, changes = {}) => sessionInvalidationForHook(hook, document, changes, daggerheartIntegration).domains;
  for (const changes of [{ system: { inVault: true } }, { system: { equipped: false } }, { system: { actions: { trackAct: { name: "Hunt" } } } }, { system: { attack: { name: "Shoot" } } }, { name: "Renamed" }, { img: "new.webp" }]) {
    assert.ok(domains("updateItem", card, changes).includes("scene"), JSON.stringify(changes));
  }
  assert.ok(domains("createItem", card).includes("scene"));
  assert.ok(domains("deleteItem", card).includes("scene"));
  assert.deepEqual(domains("updateItem", card, { system: { description: "<p>New.</p>" } }), ["actors"], "other edits leave the Scene alone");
  assert.deepEqual(domains("updateItem", card, { system: { quantity: 2 } }), ["actors"]);
});

test("item changes in other systems still refresh the actors only", () => {
  const owner = { type: "character", documentName: "Actor", id: "a1", uuid: "Actor.a1" };
  const item = { id: "i1", type: "weapon", parent: owner };
  for (const systemId of ["dnd5e", "pf2e"]) {
    const integration = selectSystemIntegration(systemId);
    assert.deepEqual(sessionInvalidationForHook("updateItem", item, { system: { equipped: true } }, integration).domains, ["actors"], systemId);
    assert.deepEqual(sessionInvalidationForHook("deleteItem", item, {}, integration).domains, ["actors"], systemId);
  }
});

// ---- Adding a trait or an action from the sheet: a long press offers "Add to Quickbar". ----

const { renderDaggerheartCharacters } = await import("../src/features/characters/systems/daggerheart/presenter.mjs");

/** Render the sheet with these quickbar preferences. */
function sheetWith({ tab = "overview", preferences = { quickbarEnabled: true, quickbarSource: "character" }, add = async () => ({ ok: true }), change = () => {} } = {}) {
  const actor = record();
  change(actor);
  const added = [];
  const commands = {
    locale: "en",
    localize: (_key, fallback) => fallback,
    execute: async () => ({}),
    selectCharacterTab() {},
    readCharacterPreferences: () => preferences,
    readCharacterItemMenu: () => ({ action: FACTS, targets: [] }),
    addQuickbarAction: async (sourceUuid, descriptor) => { added.push([sourceUuid, descriptor]); return add(sourceUuid, descriptor); }
  };
  const scope = createScope();
  const screen = renderDaggerheartCharacters({ scope, commands, state: { status: "ready", route: "characters", formFactor: "phone", characterTab: tab,
    snapshot: { world: { systemId: "daggerheart" }, actors: [actor], selectedActor: actor } } });
  const prompt = () => all(screen, ".ve-quickbar-add-prompt")[0] ?? null;
  return { screen, added, prompt, scope };
}
const trait = (screen, key) => all(screen, ".ve-dh-trait").find((entry) => entry.dataset.trait === key);
const actionButtonFor = (screen, actionId) => all(screen, ".ve-dh-action-button").find((entry) => entry.dataset.actionId === actionId);

test("a long press on a trait offers Add to Quickbar and adds the trait", async () => {
  const view = sheetWith();
  assert.deepEqual(JSON.parse(trait(view.screen, "agility").dataset.dhShortcut), { kind: "skill", skill: "agility", label: "Agility" });
  await fire(trait(view.screen, "agility"), "contextmenu");
  const prompt = view.prompt();
  assert.ok(prompt);
  assert.equal(prompt.getAttribute("aria-label"), "Add to Quickbar: Agility");
  await fire(prompt, "click");
  assert.deepEqual(view.added, [["Actor.hero", { kind: "skill", skill: "agility", label: "Agility", img: "" }]]);
  assert.equal(view.prompt(), null, "it closes once added");
});

test("a long press on an action button adds that action", async () => {
  const view = sheetWith({ tab: "actions" });
  const attack = actionButtonFor(view.screen, "bowAtk");
  assert.deepEqual(JSON.parse(attack.dataset.dhShortcut), { kind: "item", itemId: "bow", activityId: "bowAtk", label: "Longbow: Attack" });
  await fire(attack, "contextmenu");
  await fire(view.prompt(), "click");
  assert.deepEqual(view.added, [["Actor.hero", { kind: "item", itemId: "bow", activityId: "bowAtk", label: "Longbow: Attack", img: "" }]]);
});

test("an action that needs the scene offers no shortcut", () => {
  const view = sheetWith({ tab: "actions", change: (actor) => {
    const feature = actor.daggerheart.features.flatMap((group) => group.items).find((item) => item.id === "f-hope");
    feature.actions = feature.actions.map((entry) => ({ ...entry, unavailable: true }));
  } });
  assert.equal(actionButtonFor(view.screen, "holdAct").dataset.dhShortcut, undefined);
});

test("no shortcut is offered with the quickbar off or showing the Foundry hotbar", async () => {
  for (const preferences of [{ quickbarEnabled: false, quickbarSource: "character" }, { quickbarEnabled: true, quickbarSource: "foundry" }]) {
    const view = sheetWith({ preferences });
    await fire(trait(view.screen, "agility"), "contextmenu");
    assert.equal(view.prompt(), null, JSON.stringify(preferences));
  }
});

test("a full quickbar says so instead of adding", async () => {
  const view = sheetWith({ change: (actor) => { actor.quickbar = Array.from({ length: 50 }, () => ({ kind: "skill", skill: "agility", label: "Agility" })); } });
  await fire(trait(view.screen, "agility"), "contextmenu");
  assert.equal(view.prompt().disabled, true);
  assert.equal(view.prompt().textContent, "Quickbar full");
});

test("a refused add shows the reason in the prompt", async () => {
  const refusal = Object.assign(new Error("This action is no longer available."), { name: "QuickbarError", code: "TARGET_MISSING" });
  const view = sheetWith({ add: async () => { throw refusal; } });
  await fire(trait(view.screen, "agility"), "contextmenu");
  await fire(view.prompt(), "click");
  assert.equal(view.prompt().textContent, "This action is no longer available.");
  assert.equal(view.prompt().classList.contains("is-error"), true);
});

// ---- The action card a slot opens on the Scene: Roll damage and Apply damage, as on the sheet. ----

const { createActionSessionFollowUp } = await import("../src/kernel/action-session-follow-up.mjs");
const { attachDamageFollowUp } = await import("../src/features/characters/systems/daggerheart/damage-follow-up.mjs");

/** The kernel side, with the Scene state it reads and the handler it resolves for the world's system. */
function sceneFollowUp(state) {
  const attached = [];
  const systems = { daggerheart: (...args) => { attached.push(args); } };
  const notices = [];
  const commands = { marker: true, notifyCharacterStatus: () => { throw new Error("the sheet notice is not used on the Scene"); } };
  const attach = createActionSessionFollowUp({
    readState: () => state,
    resolveHandler: (systemId) => systems[systemId] ?? null,
    notify: (message, type) => { notices.push([message, type]); return true; },
    getCommands: () => commands
  });
  return { attach, attached, notices, commands };
}

test("the Daggerheart sheet entry follows an action card up with damage on the Scene too", () => {
  assert.equal(characterSheetFor("daggerheart").actionSessionFollowUp, attachDamageFollowUp);
});

test("the Scene's action card gets the system's follow-up for the session's Actor, with notices on the Scene", () => {
  const state = { route: "scene", selectedActorSourceUuid: "Actor.hero", snapshot: { world: { systemId: "daggerheart" }, scene: { quickbarActorSourceUuid: "Actor.hero" } } };
  const view = sceneFollowUp(state);
  const modal = element("div");
  const scope = createScope();
  view.attach(modal, { rootMessageId: "m1", actorId: "hero" }, scope);
  assert.equal(view.attached.length, 1);
  const [givenModal, actor, commands, givenScope] = view.attached[0];
  assert.equal(givenModal, modal);
  assert.deepEqual(actor, { sourceUuid: "Actor.hero" });
  assert.equal(givenScope, scope);
  assert.equal(commands.marker, true);
  assert.equal(commands.notifyCharacterStatus({ actorSourceUuid: "Actor.hero", message: "That could not be rolled.", type: "error" }), true);
  assert.deepEqual(view.notices, [["That could not be rolled.", "error"]]);
  view.attach(modal, { rootMessageId: "m2", actorSourceUuid: "Scene.s.Token.t.Actor.hero" }, scope);
  assert.deepEqual(view.attached[1][1], { sourceUuid: "Scene.s.Token.t.Actor.hero" });
});

test("a system without a follow-up leaves the Scene's action card as it was", () => {
  const state = { route: "scene", selectedActorSourceUuid: "Actor.hero", snapshot: { world: { systemId: "dnd5e" }, scene: {} } };
  const view = sceneFollowUp(state);
  view.attach(element("div"), { rootMessageId: "m1" }, createScope());
  assert.equal(view.attached.length, 0);
});

test("the Scene asks for the follow-up when it draws an action card", () => {
  const scene = fs.readFileSync(new URL("../src/features/scene/presenter.mjs", import.meta.url), "utf8");
  assert.match(scene, /if \(actionModal\) commands\.attachActionSessionFollowUp\?\.\(actionModal, state\.actionSession, scope\);/u);
  const kernel = fs.readFileSync(new URL("../src/kernel/app-kernel.mjs", import.meta.url), "utf8");
  assert.match(kernel, /resolveHandler: \(systemId\) => characterSheetFor\(systemId\)\?\.actionSessionFollowUp/u);
});
