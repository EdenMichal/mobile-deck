// The Daggerheart integration: selected for its system id, Foundry v14 only, with the services
// the shell needs to boot and a combat adapter for the spotlight. Run: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { FakeCollection, FakeResourceUpdateMap, fakeCharacter, fakeDualityRoll, fakeGame } from "./fixtures/daggerheart-character.mjs";
import { ACTOR_COMMANDS } from "../src/kernel/command-names.mjs";
import { selectSystemIntegration, assertSystemIntegration } from "../src/foundry/system-integration.mjs";
import { daggerheartIntegration } from "../src/foundry/systems/daggerheart/integration.mjs";
import { appClassesSupported } from "../src/foundry/systems/daggerheart/system-data.mjs";
import { createFoundryCombatGateway } from "../src/foundry/combat-gateway.mjs";
import { createFoundryCommandGateway } from "../src/foundry/command-gateway.mjs";

const { actors } = daggerheartIntegration;

const refuses = (code, message) => error => {
  assert.equal(error.code, code);
  if (message) assert.equal(error.message, message);
  return true;
};
const readJson = path => JSON.parse(fs.readFileSync(new URL(path, import.meta.url), "utf8"));

test("the integration is selected for the daggerheart system id", () => {
  assert.equal(selectSystemIntegration("daggerheart"), daggerheartIntegration);
  assert.equal(daggerheartIntegration.id, "daggerheart");
  assert.ok(Object.isFrozen(daggerheartIntegration) && Object.isFrozen(daggerheartIntegration.services) && Object.isFrozen(daggerheartIntegration.actors));
  assert.equal(daggerheartIntegration.initiativeDecimals(), 0);
});

test("system application classes are trusted only on the 2.2 line Mobile Deck has run against", () => {
  for (const version of ["2.2.1", "2.2.0", "2.2.14"]) assert.equal(appClassesSupported({ system: { version } }), true, version);
  for (const version of ["2.3.0", "2.1.9", "3.0.0", "2.2", "2.2.1-beta", "", undefined]) assert.equal(appClassesSupported({ system: { version } }), false, String(version));
  assert.equal(appClassesSupported(null), false);
});

test("Foundry before v14 is refused", () => {
  const message = "Daggerheart support requires Foundry v14 or later.";
  for (const game of [{ release: { generation: 13 } }, { version: "13.351" }, { release: { generation: 12 }, version: "14.360" }, {}, null]) {
    assert.throws(() => daggerheartIntegration.assertCompatible(game), refuses("UNSUPPORTED_CORE", message), JSON.stringify(game));
  }
  for (const game of [{ release: { generation: 14 } }, { version: "14.360" }, { release: { generation: 15 } }]) {
    assert.doesNotThrow(() => daggerheartIntegration.assertCompatible(game));
  }
  assert.doesNotThrow(() => assertSystemIntegration(daggerheartIntegration, fakeGame()));
  assert.throws(() => assertSystemIntegration(daggerheartIntegration, { ...fakeGame(), system: { id: "pf2e" } }), refuses("STALE_SYSTEM"));
});

test("every service the shell requires is supplied, and the optional ones are left out", () => {
  const required = ["actorEditor", "biography", "templates", "tokenPlacement", "armorClass", "activeEffects", "actionSession", "quickbar", "hotbar"];
  // userQueries is optional for the shell: only Daggerheart answers its system's user queries.
  assert.deepEqual(Object.keys(daggerheartIntegration.services).sort(), [...required, "userQueries", "chatGuards", "partyRest", "partyRelay"].sort());
  for (const name of [...required, "userQueries", "chatGuards", "partyRest", "partyRelay"]) assert.equal(typeof daggerheartIntegration.services[name], "function", name);
  for (const name of ["builder", "turnEconomy", "crafting", "itemDetails"]) {
    assert.equal(Object.hasOwn(daggerheartIntegration.services, name), false, name);
  }
});

test("the armor class and active effect services refuse with a native-sheet message", () => {
  const message = "Use the native Daggerheart sheet for this operation.";
  const armorClass = daggerheartIntegration.services.armorClass();
  const activeEffects = daggerheartIntegration.services.activeEffects();
  assert.throws(() => armorClass.open(), refuses("CAPABILITY_UNAVAILABLE", message));
  assert.throws(() => activeEffects.open(), refuses("CAPABILITY_UNAVAILABLE", message));
  assert.throws(() => activeEffects.select(), refuses("CAPABILITY_UNAVAILABLE", message));
  assert.doesNotThrow(() => activeEffects.close());
});

test("any daggerheart setting refreshes the selected actor, and other settings do not", () => {
  for (const key of ["daggerheart.Homebrew", "daggerheart.Automation", "daggerheart.LevelTiers"]) {
    assert.deepEqual(daggerheartIntegration.settingsInvalidation(key), { domains: ["actors", "combat"], refreshSelectedActor: true }, key);
  }
  for (const key of ["core.rollMode", "pf2e.homebrew", "daggerheartish.thing", "mobile-deck.theme"]) {
    assert.equal(daggerheartIntegration.settingsInvalidation(key), null, key);
  }
});

// A spotlight combat as Foundryborne runs it: started, and nobody's turn until the spotlight is given.
function spotlightCombat() {
  const combatants = [
    { id: "c1", actorId: "hero", name: "Wren", initiative: null, isOwner: true, visible: true, players: [], system: { spotlight: { requesting: true } } },
    // The system's isDefeated getter throws in 2.2.1; reading it would fail the whole snapshot.
    { id: "c2", actorId: "wolf", name: "Dire Wolf", initiative: null, isOwner: false, isNPC: true, visible: true, players: [],
      system: { spotlight: { requesting: false }, get isDefeated() { throw new Error("conditions is not iterable"); } } }
  ];
  return { id: "combat1", active: true, started: true, round: 1, turn: null, scene: { id: "sceneA" }, combatants, turns: combatants, combatant: null,
    canUserModify: () => true };
}

test("the combat adapter marks a spotlight combat: no initiative, no turn order, no round", () => {
  const { combatantFields, combatFields, controlFields, actions, ...flags } = daggerheartIntegration.combat;
  assert.deepEqual(flags, { usesInitiative: false, turnControls: "spotlight", showsRound: false });
  assert.deepEqual([combatantFields, combatFields, controlFields].map(hook => typeof hook), ["function", "function", "function"]);
  assert.deepEqual(Object.keys(actions).sort(), ["clearSpotlight", "giveSpotlight", "requestSpotlight"]);
  assert.ok(Object.isFrozen(daggerheartIntegration.combat));
  const combat = spotlightCombat();
  // No canvas and no game.combat: the gateway finds the active combat on its own.
  const game = { combat: null, combats: [combat], user: { id: "user1", isGM: false }, world: { id: "world1" }, scenes: { current: undefined } };
  const snapshot = createFoundryCombatGateway({
    getGame: () => game, getCanvas: () => ({ ready: false, scene: null }), isMobileActive: () => true,
    getLifecycleToken: () => "life1", systemIntegration: daggerheartIntegration
  }).snapshot();
  assert.deepEqual([snapshot.usesInitiative, snapshot.turnControls, snapshot.showsRound], [false, "spotlight", false]);
  assert.deepEqual([snapshot.turn, snapshot.currentCombatantId, snapshot.started], [null, "", true]);
  assert.deepEqual(snapshot.combatants.map(entry => [entry.id, entry.current, entry.spotlightRequested, entry.initiative, entry.canRollInitiative]), [
    ["c1", false, true, null, false],
    ["c2", false, false, null, false]
  ]);
});

test("combatant fields tolerate a combatant with no system data", () => {
  const { combatantFields } = daggerheartIntegration.combat;
  const none = { spotlightRequested: false, spotlightRequestOrder: 0, canRequestSpotlight: false, actionTokens: null };
  assert.deepEqual(combatantFields({}), none);
  assert.deepEqual(combatantFields(null), none);
  assert.deepEqual(combatantFields({ system: { spotlight: { requesting: true } } }), { ...none, spotlightRequested: true });
});

// The smallest host the action session touches.
function fakeHost() {
  const classes = new Set();
  return { children: [], classes, classList: { add: (...names) => names.forEach(name => classes.add(name)) }, replaceChildren(...nodes) { this.children = nodes; } };
}
const fakeScope = () => ({ disposed: false, hooks: [], own() {}, hook(name, handler) { this.hooks.push([name, handler]); } });
const fakeCard = id => ({ id, classes: [], classList: { add(name) { this.owner.classes.push(name); }, owner: null } });

test("the action session hosts the system's own rendered cards under ve-native-cards", async () => {
  const actor = fakeCharacter();
  const game = fakeGame({ actors: [actor] });
  const card = fakeCard("card-a");
  card.classList.owner = card;
  game.messages = [
    { id: "m1", speaker: { actor: "hero" }, system: { source: { item: "bow" } }, visible: true, renderHTML: async () => card },
    { id: "m2", speaker: { actor: "hero" }, system: { source: { item: "axe" } }, visible: true, renderHTML: async () => fakeCard("other-item") },
    { id: "m3", speaker: { actor: "someone-else" }, system: { source: { item: "bow" } }, visible: true, renderHTML: async () => fakeCard("other-actor") }
  ];
  const host = fakeHost();
  const scope = fakeScope();
  const result = await daggerheartIntegration.services.actionSession({ getGame: () => game })
    .mount(host, { actorSourceUuid: "Actor.hero", itemId: "bow", rootMessageId: "m1", messageIds: ["m2", "m3"] }, scope);
  assert.deepEqual(result, { ok: true });
  assert.deepEqual([...host.classes], ["chat-popout", "themed", "daggerheart", "chat-sidebar", "ve-native-cards"]);
  assert.deepEqual(host.children, [card]);
  assert.deepEqual(card.classes, ["ve-action-session-message"]);
  assert.deepEqual(scope.hooks.map(([name]) => name).slice(0, 3), ["createChatMessage", "updateChatMessage", "deleteChatMessage"]);
});

test("the action session shows nothing to a user who does not own the actor", async () => {
  const actor = fakeCharacter();
  actor.testUserPermission = () => false;
  const game = fakeGame({ actors: [actor] });
  game.messages = [{ id: "m1", speaker: { actor: "hero" }, system: { source: { item: "bow" } }, visible: true, renderHTML: async () => fakeCard("x") }];
  const host = fakeHost();
  const result = await daggerheartIntegration.services.actionSession({ getGame: () => game })
    .mount(host, { actorSourceUuid: "Actor.hero", itemId: "bow", rootMessageId: "m1" }, fakeScope());
  assert.deepEqual([result, host.children], [{ ok: false }, []]);
});

test("the biography service reads the three sections and offers editor fields to an owner", async () => {
  const actor = fakeCharacter();
  const game = fakeGame({ actors: [actor] });
  const editor = { enrichHTML: async html => `<enriched>${html}</enriched>` };
  const biography = daggerheartIntegration.services.biography({ getGame: () => game, getEditor: () => editor });
  const record = await biography.read({ actorSourceUuid: "Actor.hero" });
  assert.deepEqual([record.actorSourceUuid, record.owner, record.editable, record.inlineRollsInteractive], ["Actor.hero", true, true, false]);
  assert.deepEqual(record.sections.map(section => section.id), ["characteristics", "background", "connections"]);
  assert.deepEqual(record.sections[0].fields, [{ key: "pronouns", text: "she/her" }, { key: "age", text: "27" }, { key: "faith", text: "" }]);
  assert.deepEqual(record.sections[0].editorFields, [
    { key: "pronouns", kind: "text", value: "she/her" }, { key: "age", kind: "text", value: "27" }, { key: "faith", kind: "text", value: "" }
  ]);
  assert.deepEqual(record.sections[1].fields, [{ key: "background", html: "<enriched><p>Raised in the wood.</p></enriched>" }]);
  assert.equal(record.html, "<enriched><p>Raised in the wood.</p></enriched>\n<enriched></enriched>");
  assert.throws(() => biography.roll(), refuses("CAPABILITY_UNAVAILABLE"));
});

test("an observer reads the written biography only, with no editor fields", async () => {
  const actor = fakeCharacter();
  actor.testUserPermission = (_user, level) => level === "OBSERVER";
  const game = fakeGame({ actors: [actor] });
  const biography = daggerheartIntegration.services.biography({ getGame: () => game, getEditor: () => ({ enrichHTML: async html => html }) });
  const record = await biography.read({ actorSourceUuid: "Actor.hero" });
  assert.deepEqual([record.owner, record.editable], [false, false]);
  assert.deepEqual(record.sections.map(section => [section.id, section.fields.map(field => field.key), "editorFields" in section]), [
    ["characteristics", ["pronouns", "age"], false], ["background", ["background"], false], ["connections", [], false]
  ]);
  actor.testUserPermission = () => false;
  await assert.rejects(biography.read({ actorSourceUuid: "Actor.hero" }), refuses("CAPABILITY_UNAVAILABLE"));
});

test("a quickbar trait slot opens the roll sheet, and an item slot saved without an action is unavailable", () => {
  const actor = fakeCharacter();
  const game = fakeGame({ actors: [actor] });
  actor.flags = { "mobile-deck": { quickbar: { version: 2, slots: [
    { kind: "skill", skill: "agility", label: "Agility" },
    { kind: "item", itemId: "bow", label: "Old name" },
    { kind: "skill", skill: "acrobatics", label: "Acrobatics" }
  ] } } };
  const quickbar = daggerheartIntegration.services.quickbar({ getGame: () => game });
  const slots = quickbar.snapshotForActor(actor, game.user);
  assert.deepEqual(slots[0], { kind: "skill", skill: "agility", label: "Agility", img: "", available: true, prompt: "daggerheart-roll", command: ACTOR_COMMANDS.ROLL_ABILITY, payload: { ability: "agility" } });
  assert.deepEqual(slots[1], { kind: "item", itemId: "bow", label: "Longbow", img: "bow.webp", itemType: "weapon", available: false, prompt: "daggerheart-roll", command: ACTOR_COMMANDS.USE_ITEM, payload: { itemId: "bow", actionId: "" } });
  assert.equal(slots[2].available, false, "a slot saved under another system is shown as unavailable");
  assert.equal(slots[3], null);
});

test("the hotbar service reads the user's hotbar and has no item macros to offer", async () => {
  const game = { ...fakeGame(), macros: new FakeCollection(), settings: { get: () => false } };
  const hotbar = daggerheartIntegration.services.hotbar({ getGame: () => game, isActive: () => true });
  const snapshot = hotbar.snapshot();
  assert.equal(snapshot.slots.every(slot => slot === null), true);
  assert.deepEqual(snapshot.macros, []);
});

test("module.json lists Daggerheart 2.2.1 beside the other systems", () => {
  const manifest = readJson("../module.json");
  assert.deepEqual(manifest.relationships.systems.map(system => system.id), ["dnd5e", "pf2e", "daggerheart"]);
  assert.deepEqual(manifest.relationships.systems.at(-1), { id: "daggerheart", type: "system", compatibility: { minimum: "2.2.1", verified: "2.2.1" } });
});

test("every Daggerheart string the gateway uses is in all three locales, and matches its English fallback", () => {
  const directory = new URL("../src/foundry/systems/daggerheart/", import.meta.url);
  const source = fs.readdirSync(directory).map(file => fs.readFileSync(new URL(file, directory), "utf8")).join("\n");
  const used = new Map(Array.from(source.matchAll(/"VEMOBILE\.DAGGERHEART\.(\w+)",\s*"([^"]+)"/gu), match => [match[1], match[2]]));
  assert.deepEqual([...used.keys()].sort(), [
    "ActionMissing", "ActionNeedsScene", "ChatNeedsScene", "ChatRollFailed", "ChatRollFromSheet", "ConditionLocked", "ConditionSetElsewhere", "ConfirmCost", "GmAppliesDamage", "HoldsSpotlight", "InvalidInput", "ItemMissing", "MessageMissing", "NativeEditorRequired", "NeedsGm",
    "NoDamageToRoll", "NoDeathMove", "NoRiskToSettle", "NoSpotlight", "NoUsesLeft", "NotEnoughHope", "NotEnoughResources", "NotEnoughStress", "RequiresV14", "RestChoicesLeft", "RestFromFoundrySheet", "RestRunning", "ResultWith", "ScarsNotWritten", "TargetUnavailable", "Unavailable", "ValueChanged"
  ]);
  // The character sheet's own strings sit under Sheet, the table flow's under Combat, Prompts and
  // Table, the party's under Party and item creation's under ItemCreate; their own tests cover those.
  const gatewayStrings = (locale) => {
    const { Sheet: _sheet, Combat: _combat, Prompts: _prompts, Table: _table, Party: _party, ItemCreate: _itemCreate, ...strings } = readJson(`../locales/${locale}.json`).VEMOBILE.DAGGERHEART;
    return strings;
  };
  const english = gatewayStrings("en");
  assert.deepEqual(english, Object.fromEntries(Object.keys(english).map(key => [key, used.get(key)])));
  for (const locale of ["en-AU", "ru"]) {
    const strings = gatewayStrings(locale);
    assert.deepEqual(Object.keys(strings), Object.keys(english), locale);
    assert.ok(Object.values(strings).every(value => typeof value === "string" && value.trim()), locale);
  }
});

test("only characters are eligible, and only with observer access", () => {
  const actor = fakeCharacter();
  const user = { id: "user1" };
  assert.equal(actors.eligible(actor, user, { canObserve: () => true }), true);
  assert.equal(actors.eligible(actor, user, { canObserve: () => false }), false);
  for (const type of ["adversary", "companion", "environment", "party", "npc"]) {
    assert.equal(actors.eligible({ type }, user, { canObserve: () => true }), false, type);
  }
  assert.deepEqual(actors.references(actor), []);
});

test("the chooser refreshes for a level change or a class item, and nothing else", () => {
  assert.equal(actors.directoryFieldsChanged(["system.levelData.level.current"]), true);
  assert.equal(actors.directoryFieldsChanged(["system.resources.hope.value", "system.gold.bags"]), false);
  assert.equal(actors.directoryItemChanged({ type: "class" }), true);
  assert.equal(actors.directoryItemChanged({ type: "domainCard" }), false);
});

// The command gateway end to end, with the Daggerheart integration selected.
function gatewayFor() {
  return createFoundryCommandGateway({ getGame: () => globalThis.game, getHooks: () => null, systemIntegration: daggerheartIntegration });
}

test("through the gateway a trait roll returns the described duality result", async () => {
  const actor = fakeCharacter();
  globalThis.game = fakeGame({ activeGM: { id: "gm1" }, actors: [actor] });
  actor.diceRoll = async () => {
    const result = { roll: fakeDualityRoll({ hope: 9, fear: 4 }), costs: [], resourceUpdates: new FakeResourceUpdateMap([]), message: { id: "msg9" } };
    // The system posts the roll as a chat message spoken by the actor.
    game.messages.push({ id: "msg9", speaker: { actor: "hero" }, author: { id: "user1" }, rolls: [result.roll], visible: true });
    return result;
  };
  const response = await gatewayFor().execute(ACTOR_COMMANDS.ROLL_ABILITY, { actorSourceUuid: "Actor.hero", ability: "agility" });
  assert.deepEqual([response.ok, response.command, response.actorId], [true, ACTOR_COMMANDS.ROLL_ABILITY, "hero"]);
  assert.deepEqual([response.rollResult.total, response.rollResult.messageId], [13, "msg9"]);
  assert.deepEqual(response.rollResult.description, { outcome: "With Hope", tone: "hope", dieLabels: ["Hope", "Fear"] });
});

test("through the gateway an edit returns its fields, and a command Daggerheart has no handler for is rejected cleanly", async () => {
  const actor = fakeCharacter();
  globalThis.game = fakeGame({ actors: [actor] });
  const gateway = gatewayFor();
  const moved = await gateway.execute(ACTOR_COMMANDS.MOVE_DAGGERHEART_DOMAIN_CARD, { actorSourceUuid: "Actor.hero", itemId: "card3", inVault: false, payRecallCost: true });
  assert.deepEqual(moved, { ok: true, command: ACTOR_COMMANDS.MOVE_DAGGERHEART_DOMAIN_CARD, actorId: "hero", actorSourceUuid: "Actor.hero", itemId: "card3", inVault: false, stressMarked: 2 });
  await assert.rejects(gateway.execute(ACTOR_COMMANDS.EDIT_HIT_POINTS, { actorSourceUuid: "Actor.hero", operation: "set-hp", value: 1 }), refuses("UNKNOWN_COMMAND"));
  assert.equal(gateway.capabilitiesForActor(actor).useItem, true);
});

test("through the gateway an attack returns its card as an action session and its roll with the outcome", async () => {
  const actor = fakeCharacter();
  globalThis.game = fakeGame({ activeGM: { id: "gm1" }, actors: [actor] });
  // The system posts the roll as a message that names the actor, item and action it came from.
  actor.items.get("bow").system.attack.use = async (_event, options) => {
    const roll = fakeDualityRoll({ hope: 9, fear: 4, success: true });
    await options.dialog.class.configure({ constructFormula() {} }, { hasRoll: true, roll: { advantage: 0 }, costs: [], resourceUpdates: new FakeResourceUpdateMap([]) });
    const message = { id: "msgA", speaker: { actor: "hero" }, author: { id: "user1" }, rolls: [roll], visible: true,
      system: { source: { actor: "Actor.hero", item: "bow", action: "bowAtk" } } };
    game.messages.push(message, { id: "msgB", speaker: { actor: "hero" }, author: { id: "user1" }, rolls: [], visible: true, system: { source: { actor: "Actor.hero", item: "axe" } } });
    return { hasRoll: true, message, targets: [{ name: "Goblin", img: "gob.webp", hit: true }], resourceUpdates: new FakeResourceUpdateMap([]) };
  };
  const response = await gatewayFor().execute(ACTOR_COMMANDS.USE_ITEM, { actorSourceUuid: "Actor.hero", itemId: "bow", actionId: "bowAtk", advantage: 1 });
  assert.deepEqual([response.ok, response.itemId, response.actionId, response.targets], [true, "bow", "bowAtk", [{ name: "Goblin", img: "gob.webp", hit: true }]]);
  assert.deepEqual(response.actionSession, { rootMessageId: "msgA", messageIds: ["msgA"], actorId: "hero", actorSourceUuid: "Actor.hero", itemId: "bow", label: "Longbow", img: "bow.webp" });
  assert.deepEqual([response.rollResult.total, response.rollResult.messageId, response.rollResult.description.outcome], [13, "msgA", "Success with Hope"]);
  await assert.rejects(gatewayFor().execute(ACTOR_COMMANDS.USE_ITEM, { actorSourceUuid: "Actor.hero", itemId: "bow", actionId: "nope" }), refuses("TARGET_MISSING"));
});

test("the system's always-on desktop windows stay out of the mobile interface", async () => {
  const { classifyMobileApplication } = await import("../src/foundry/mobile-presentation.mjs");
  const fear = { id: "resources" };
  const countdowns = { id: "countdowns" };
  const effects = { id: "effects-display" };
  const ui = { resources: fear, countdowns, effectsDisplay: effects };
  for (const application of [fear, countdowns, effects]) assert.equal(daggerheartIntegration.ownsPersistentHud(application, ui), true);
  // A roll dialog, an item sheet or a missing application is not one of them.
  for (const application of [{ id: "resources" }, {}, null, undefined]) assert.equal(daggerheartIntegration.ownsPersistentHud(application, ui), false);
  assert.equal(daggerheartIntegration.ownsPersistentHud(undefined, {}), false);
  // The Fear tracker renders after the mobile interface starts; it must not be admitted as a floating window.
  const element = { isConnected: true, matches: () => false, closest: () => null, parentElement: null };
  const policy = { isPersistentOverlay: (_root, application) => daggerheartIntegration.ownsPersistentHud(application, ui) };
  assert.equal(classifyMobileApplication(element, fear, policy).admitted, false);
  assert.equal(classifyMobileApplication(element, { id: "item-sheet" }, policy).admitted, true);
});
