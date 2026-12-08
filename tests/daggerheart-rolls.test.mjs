// Daggerheart rolling and item actions at the gateway: the headless trait roll, using an action
// through the system with a dialog class of our own, target candidates, and the damage follow-up.
// Run: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { FakeCollection, FakeResourceUpdateMap, fakeAutomation, fakeCharacter, fakeDualityRoll, fakeGame } from "./fixtures/daggerheart-character.mjs";
import { ACTOR_COMMANDS } from "../src/kernel/command-names.mjs";
import { daggerheartActorActions as actions } from "../src/foundry/systems/daggerheart/actor-actions.mjs";
import { damageFollowUp } from "../src/foundry/systems/daggerheart/damage-follow-up.mjs";
import { targetCandidates } from "../src/foundry/systems/daggerheart/target-candidates.mjs";
import { createDaggerheartActionSessionGateway } from "../src/foundry/systems/daggerheart/action-session-gateway.mjs";
import { rollDuality } from "../src/foundry/systems/daggerheart/trait-roll.mjs";

const { handlers } = actions;

function setup({ isGM = false, activeGM = null, automation } = {}) {
  const log = [];
  const actor = fakeCharacter({ log });
  globalThis.game = fakeGame({ isGM, activeGM, automation, actors: [actor] });
  const context = { checks: 0, assertCurrent() { this.checks += 1; } };
  return { actor, log, context, run: async (name, payload) => handlers[name](actor, payload, context) };
}
const refuses = (code, message) => error => {
  assert.equal(error.name, "CommandError");
  assert.equal(error.code, code);
  if (message) assert.equal(error.message, message);
  return true;
};

// ---- Trait rolls ----

// What the system's diceRoll resolves with: the roll, the queued changes and the message.
function rolled(log, queued = []) {
  const resourceUpdates = new FakeResourceUpdateMap(log);
  resourceUpdates.addResources(queued);
  return { roll: fakeDualityRoll({ hope: 9, fear: 4 }), resourceUpdates, message: { id: "msg9" } };
}

test("a trait roll with no choices is a plain action roll, built headless", async () => {
  const { actor, log, run, context } = setup({ activeGM: { id: "gm1" } });
  const configs = [];
  actor.diceRoll = async config => { configs.push(config); return rolled(log, [{ key: "hope", value: 1, total: 1 }]); };
  const output = await run(ACTOR_COMMANDS.ROLL_ABILITY, { ability: "agility" });
  assert.deepEqual(configs, [{
    event: {}, title: "Agility Roll", headerTitle: "Duality Roll: Wren", effects: [],
    roll: { trait: "agility", type: "trait", advantage: 0 }, experiences: [], hasRoll: true, actionType: "action", dialog: { configure: false }
  }]);
  assert.deepEqual(output, { message: { id: "msg9" } });
  // Only what the system queued goes to the GM: the Hope the roll generated.
  assert.deepEqual(log, [{ proxied: [{ key: "hope", value: 1, total: 1 }] }]);
  assert.equal(context.checks, 1);
});

test("advantage, experiences and a reaction roll reach the system, and each experience costs one Hope", async () => {
  const { actor, log, run } = setup({ activeGM: { id: "gm1" } });
  const configs = [];
  actor.diceRoll = async config => { configs.push(config); return rolled(log, [{ key: "hope", value: 1, total: 1 }]); };
  await run(ACTOR_COMMANDS.ROLL_ABILITY, { ability: "presence", advantage: -1, experiences: ["exp1", "exp2"], reaction: true });
  assert.deepEqual([configs[0].roll, configs[0].experiences, configs[0].actionType],
    [{ trait: "presence", type: "trait", advantage: -1 }, ["exp1", "exp2"], "reaction"]);
  assert.deepEqual(log, [{ proxied: [{ key: "hope", value: -1, total: -1 }] }], "one Hope gained, two spent");
});

test("with no GM connected a trait roll writes the actor's own resources, clamped, and never Fear", async () => {
  const { actor, log, run } = setup();
  actor.diceRoll = async () => rolled(log, [{ key: "hope", value: 1, total: 1 }, { key: "stress", value: -1, total: -1 }, { key: "fear", value: 1, total: 1 },
    { key: "armor", value: 1, total: 1 }, { key: "resource", itemId: "card2", value: -1, total: -1 }]);
  await run(ACTOR_COMMANDS.ROLL_ABILITY, { ability: "presence", experiences: ["exp1", "exp2"] });
  assert.deepEqual(log, [
    { id: "hero", changes: { "system.resources.hope.value": 2, "system.resources.stress.value": 0 } },
    { id: "hero", armorChange: 1 }
  ]);
  log.length = 0;
  actor.system.resources.hope.value = 5;
  actor.diceRoll = async () => rolled(log, [{ key: "hope", value: 1, total: 1 }]);
  await run(ACTOR_COMMANDS.ROLL_ABILITY, { ability: "presence" });
  assert.deepEqual(log, [{ id: "hero", changes: { "system.resources.hope.value": 5 } }], "Hope stops at its maximum");
});

test("rollDuality rolls a trait against a difficulty as a reaction and returns the system's whole result", async () => {
  const { actor, log } = setup({ activeGM: { id: "gm1" } });
  const configs = [];
  const result = rolled(log, []);
  actor.diceRoll = async config => { configs.push(config); return result; };
  const output = await rollDuality(actor, { trait: "agility", advantage: 1, experiences: ["exp1"], reaction: true, difficulty: 15, title: "Reaction Roll" });
  assert.equal(output, result, "the roll and message come back for the caller to read");
  assert.deepEqual(configs, [{
    event: {}, title: "Reaction Roll", headerTitle: "Duality Roll: Wren", effects: [],
    roll: { trait: "agility", type: "trait", advantage: 1, difficulty: 15 }, experiences: ["exp1"], hasRoll: true, actionType: "reaction", dialog: { configure: false }
  }]);
  assert.deepEqual(log, [{ proxied: [{ key: "hope", value: -1, total: -1 }] }], "the experience's Hope is spent");
  // Without a difficulty the roll carries none, and the title is the trait's.
  await rollDuality(actor, { trait: "knowledge" });
  assert.deepEqual([configs[1].title, configs[1].roll, configs[1].actionType], ["Knowledge Roll", { trait: "knowledge", type: "trait", advantage: 0 }, "action"]);
});

test("rollDuality refuses a bad trait, difficulty or title before the system is called", async () => {
  const { actor } = setup();
  let called = 0;
  actor.diceRoll = async () => { called += 1; return null; };
  for (const choices of [{ trait: "luck" }, { trait: "agility", difficulty: 12.5 }, { trait: "agility", difficulty: "15" }, { trait: "agility", title: 3 }, { trait: "agility", reaction: "yes" }, { trait: "agility", experiences: ["nope"] }]) {
    await assert.rejects(rollDuality(actor, choices), refuses("INVALID_INPUT"), JSON.stringify(choices));
  }
  assert.equal(await rollDuality(actor, { trait: "agility" }), null, "a refused roll is null");
  assert.equal(called, 1);
});

test("a trait roll is refused before the system is called for a bad payload or too little Hope", async () => {
  const { actor, log, run } = setup();
  let calls = 0;
  actor.diceRoll = async () => { calls += 1; return null; };
  for (const ability of ["dexterity", "", undefined, "constructor", 3]) {
    await assert.rejects(run(ACTOR_COMMANDS.ROLL_ABILITY, { ability }), refuses("INVALID_INPUT"), String(ability));
  }
  const bad = [{ advantage: 2 }, { advantage: "1" }, { experiences: "exp1" }, { experiences: ["exp9"] }, { experiences: ["exp1", "exp1"] },
    { experiences: [3] }, { experiences: ["constructor"] }, { reaction: "yes" }];
  for (const extra of bad) await assert.rejects(run(ACTOR_COMMANDS.ROLL_ABILITY, { ability: "finesse", ...extra }), refuses("INVALID_INPUT"), JSON.stringify(extra));
  actor.system.resources.hope.value = 1;
  await assert.rejects(run(ACTOR_COMMANDS.ROLL_ABILITY, { ability: "finesse", experiences: ["exp1", "exp2"] }), refuses("INVALID_STATE", "Not enough Hope for this roll."));
  assert.equal(calls, 0);
  // A roll a system hook refuses changes nothing.
  assert.equal(await run(ACTOR_COMMANDS.ROLL_ABILITY, { ability: "finesse", experiences: ["exp1"] }), null);
  delete actor.diceRoll;
  await assert.rejects(run(ACTOR_COMMANDS.ROLL_ABILITY, { ability: "finesse" }), refuses("CAPABILITY_UNAVAILABLE"));
  assert.deepEqual([calls, log], [1, []]);
});

// ---- Item actions ----

const goblin = (overrides = {}) => ({ uuid: "Actor.gob", name: "Goblin", img: "gob.webp", type: "adversary", prototypeToken: { name: "Goblin" }, ...overrides });

/** Put a combat with these combatants in the world; each is `{ actor, name?, img?, hidden?, token? }`. */
function fight(...combatants) {
  game.combats = [{ active: true, started: true, combatants: combatants.map(entry => ({ hidden: false, name: entry.actor?.name, img: entry.actor?.img, ...entry })) }];
}

/** Stand in for action.use: build the config the system would, run the dialog class the way the
 * roll builders do (dice/dhRoll.mjs:35-52), and record everything. */
function installUse(action, { log = [], hasRoll = true, lite = false, costs = [], uses = null, targets = [], queued = [], damageRoll = false, message = { id: "msgA" }, result } = {}) {
  const calls = [];
  action.use = async function use(event, options) {
    const call = { event, options, configure: [], formulas: 0 };
    calls.push(call);
    if (result === null) return undefined;
    const config = { hasRoll, costs: costs.map(cost => ({ ...cost })), uses, targets, data: { rules: { roll: {} } }, resourceUpdates: new FakeResourceUpdateMap(log),
      ...(hasRoll ? { roll: { type: "attack", advantage: 0, ...(lite ? { lite: true } : {}) } } : {}), message };
    globalThis.Hooks?.call("daggerheart.preUseAction", this, config);
    const roll = { constructFormula() { call.formulas += 1; } };
    const dialog = async subject => {
      if (!options.dialog?.class) return true;
      const answer = await options.dialog.class.configure(roll, subject);
      call.configure.push(answer === subject ? "ok" : answer);
      return Boolean(answer);
    };
    if (hasRoll && !(await dialog(config))) return undefined;
    // A damage roll made in the same use shares the dialog and carries its formulas as a list.
    if (damageRoll && !(await dialog({ ...config, roll: [{ formula: "1d8" }] }))) return undefined;
    config.resourceUpdates.addResources(queued);
    call.config = config;
    return config;
  };
  return calls;
}

const attackOf = (actor, itemId = "bow") => actor.items.get(itemId).system.attack;
const addAction = (actor, itemId, action) => { actor.items.get(itemId).system.actions.push(action); return action; };

test("a weapon attack goes to the system with its target and the roll sheet's choices", async () => {
  const { actor, run, context } = setup({ activeGM: { id: "gm1" } });
  fight({ actor: goblin() });
  const calls = installUse(attackOf(actor), { targets: [{ id: "t1", actorId: "Actor.gob", name: "Goblin", img: "gob.webp", evasion: 9, hit: true }] });
  const output = await run(ACTOR_COMMANDS.USE_ITEM, { itemId: "bow", actionId: "bowAtk", targetUuid: "Actor.gob", advantage: 1, experiences: ["exp2"] });
  assert.equal(calls.length, 1);
  const [{ event, options, config, configure, formulas }] = calls;
  assert.deepEqual(event, {});
  assert.deepEqual(Object.keys(options), ["targetUuid", "dialog"]);
  assert.equal(options.targetUuid, "Actor.gob");
  // Roll automation is off for players, so `configure: true` is what makes the dialog class run.
  assert.equal(options.dialog.configure, true);
  assert.deepEqual([configure, formulas], [["ok"], 1]);
  assert.deepEqual([config.roll.advantage, config.experiences], [1, ["exp2"]]);
  assert.deepEqual(config.costs, [{ extKey: "exp2", key: "hope", value: 1, name: "Never Lost", scale: 0, step: 1, total: 1, enabled: true }]);
  assert.deepEqual(output, { message: { id: "msgA" }, itemId: "bow", actionId: "bowAtk", targets: [{ name: "Goblin", img: "gob.webp", hit: true }] });
  assert.equal(context.checks, 1);
});

test("the dialog flag is the one that makes our dialog class run, for either automation setting and either role", async () => {
  const cases = [
    [{ isGM: false }, { gm: false, players: false }, true],
    [{ isGM: false }, { gm: false, players: true }, false],
    [{ isGM: false }, { gm: true, players: false }, true],
    [{ isGM: true }, { gm: true, players: false }, false],
    [{ isGM: true }, { gm: false, players: true }, true]
  ];
  for (const [role, setting, expected] of cases) {
    const { actor, run } = setup({ ...role, automation: fakeAutomation(setting) });
    const calls = installUse(attackOf(actor));
    await run(ACTOR_COMMANDS.USE_ITEM, { itemId: "bow", actionId: "bowAtk" });
    assert.equal(calls[0].options.dialog.configure, expected, JSON.stringify([role, setting]));
    assert.equal(typeof calls[0].options.dialog.class.configure, "function");
    assert.equal("targetUuid" in calls[0].options, false, "no target: the system rolls against nobody");
  }
  // An unreadable setting counts as automation off.
  const { actor, run } = setup();
  game.settings.get = () => { throw new Error("not registered"); };
  const calls = installUse(attackOf(actor));
  await run(ACTOR_COMMANDS.USE_ITEM, { itemId: "bow", actionId: "bowAtk" });
  assert.equal(calls[0].options.dialog.configure, true);
});

test("an action keeps its own advantage unless the payload names one, and a damage roll in the same use passes through", async () => {
  const { actor, run } = setup({ activeGM: { id: "gm1" } });
  const calls = installUse(attackOf(actor), { damageRoll: true });
  await run(ACTOR_COMMANDS.USE_ITEM, { itemId: "bow", actionId: "bowAtk", experiences: ["exp1"] });
  const [{ config, configure, formulas }] = calls;
  assert.equal(config.roll.advantage, 0);
  // The class ran twice and built both formulas, and the experience was charged once.
  assert.deepEqual([configure, formulas, config.costs.length], [["ok", "ok"], 2, 1]);
});

test("the character's own advantage and disadvantage dice are used, as the system dialog would", async () => {
  const { actor, run } = setup({ activeGM: { id: "gm1" } });
  const rolls = [];
  attackOf(actor).use = async (_event, options) => {
    const roll = { advantageFaces: 6, constructFormula() {} };
    const config = { hasRoll: true, roll: { advantage: 0 }, costs: [], data: { rules: { roll: { defaultAdvantageDice: "8", defaultDisadvantageDice: 10 } } }, resourceUpdates: new FakeResourceUpdateMap([]) };
    await options.dialog.class.configure(roll, config);
    rolls.push(roll.advantageFaces);
    return config;
  };
  for (const advantage of [1, -1, 0]) await run(ACTOR_COMMANDS.USE_ITEM, { itemId: "bow", actionId: "bowAtk", advantage });
  assert.deepEqual(rolls, [8, 10, 6]);
});

test("a plain dice-set roll takes no advantage or experiences", async () => {
  const { actor, run } = setup({ activeGM: { id: "gm1" } });
  const action = addAction(actor, "card1", { id: "diceAct", name: "Scatter", type: "attack", roll: { type: "diceSet" } });
  const calls = installUse(action, { lite: true });
  actor.system.resources.hope.value = 0;
  await run(ACTOR_COMMANDS.USE_ITEM, { itemId: "card1", actionId: "diceAct", advantage: 1, experiences: ["exp1"] });
  const [{ config, formulas }] = calls;
  assert.deepEqual([config.roll.advantage, config.experiences, config.costs, formulas], [0, undefined, [], 1]);
});

test("an action is refused before the system is called when its cost cannot be paid", async () => {
  const { actor, run } = setup({ activeGM: { id: "gm1" } });
  const hold = actor.items.get("f-hope").system.actions[0];
  Object.assign(hold, { roll: { type: "trait", trait: "presence" }, cost: [{ key: "hope", value: 3 }] });
  const calls = installUse(hold);
  await assert.rejects(run(ACTOR_COMMANDS.USE_ITEM, { itemId: "f-hope", actionId: "holdAct", experiences: ["exp1"] }), refuses("INVALID_STATE", "Not enough Hope for this roll."));
  hold.cost = [{ key: "stress", value: 6 }];
  await assert.rejects(run(ACTOR_COMMANDS.USE_ITEM, { itemId: "f-hope", actionId: "holdAct" }), refuses("INVALID_STATE", "You cannot pay this action's cost."));
  hold.cost = [];
  hold.uses = { value: 2, max: "2" };
  await assert.rejects(run(ACTOR_COMMANDS.USE_ITEM, { itemId: "f-hope", actionId: "holdAct" }), refuses("INVALID_STATE", "This action has no uses left."));
  const drink = actor.items.get("potion").system.actions[0];
  drink.cost = [{ key: "quantity", value: 1, itemId: "potion" }];
  actor.items.get("potion").system.quantity = 0;
  installUse(drink, { hasRoll: false });
  await assert.rejects(run(ACTOR_COMMANDS.USE_ITEM, { itemId: "potion", actionId: "drinkAct", confirmedCost: true }), refuses("INVALID_STATE", "You cannot pay this action's cost."));
  assert.equal(calls.length, 0);
  // Exactly enough is enough.
  Object.assign(hold, { cost: [{ key: "hope", value: 2 }], uses: { value: 1, max: "2" } });
  await run(ACTOR_COMMANDS.USE_ITEM, { itemId: "f-hope", actionId: "holdAct", experiences: ["exp1"] });
  assert.equal(calls.length, 1);
});

test("the system's own cost and uses checks can still refuse inside the dialog class", async () => {
  const { actor, run } = setup({ activeGM: { id: "gm1" } });
  const seen = [];
  game.system.api = { fields: { ActionFields: {
    CostField: { hasCost(costs) { seen.push(["cost", this.id, costs.length]); return false; } },
    UsesField: { hasUses() { return true; } }
  } } };
  const calls = installUse(attackOf(actor));
  await assert.rejects(run(ACTOR_COMMANDS.USE_ITEM, { itemId: "bow", actionId: "bowAtk", experiences: ["exp1"] }), refuses("INVALID_STATE", "You cannot pay this action's cost."));
  assert.deepEqual([seen, calls[0].configure, calls[0].formulas], [[["cost", "bowAtk", 1]], [false], 0]);
  game.system.api.fields.ActionFields.CostField.hasCost = () => true;
  game.system.api.fields.ActionFields.UsesField.hasUses = () => false;
  await assert.rejects(run(ACTOR_COMMANDS.USE_ITEM, { itemId: "bow", actionId: "bowAtk" }), refuses("INVALID_STATE"));
  game.system.api.fields.ActionFields.UsesField.hasUses = () => { throw new Error("unreadable"); };
  assert.equal((await run(ACTOR_COMMANDS.USE_ITEM, { itemId: "bow", actionId: "bowAtk" })).actionId, "bowAtk", "an unreadable check does not block the roll");
});

test("a target must be one of the action's current candidates", async () => {
  const { actor, run } = setup({ activeGM: { id: "gm1" } });
  const hiddenOne = goblin({ uuid: "Actor.lurker", name: "Lurker" });
  fight({ actor: goblin() }, { actor: hiddenOne, hidden: true });
  const calls = installUse(attackOf(actor));
  const use = targetUuid => run(ACTOR_COMMANDS.USE_ITEM, { itemId: "bow", actionId: "bowAtk", targetUuid });
  for (const bad of [5, "gob", "Compendium.x.Actor.gob", "Actor.a.b", "Scene.s.Token.t"]) await assert.rejects(use(bad), refuses("INVALID_INPUT"), String(bad));
  await assert.rejects(use("Actor.lurker"), refuses("TARGET_MISSING", "That target is no longer available."));
  await assert.rejects(use("Actor.nobody"), refuses("TARGET_MISSING"));
  await assert.rejects(use("Actor.hero"), refuses("TARGET_MISSING"), "an attack is not aimed at its user");
  // The system resolves the uuid itself and throws when it cannot, so that is checked too.
  globalThis.fromUuidSync = () => null;
  try { await assert.rejects(use("Actor.gob"), refuses("TARGET_MISSING")); }
  finally { delete globalThis.fromUuidSync; }
  assert.equal(calls.length, 0);
  globalThis.fromUuidSync = uuid => uuid === "Actor.gob" ? goblin() : null;
  try { await use("Actor.gob"); }
  finally { delete globalThis.fromUuidSync; }
  assert.equal(calls[0].options.targetUuid, "Actor.gob");
  // An action that takes no target ignores a stray one.
  const track = actor.items.get("card1").system.actions[0];
  const untargeted = installUse(track, { hasRoll: false });
  await run(ACTOR_COMMANDS.USE_ITEM, { itemId: "card1", actionId: "trackAct", targetUuid: "Actor.gob" });
  assert.equal("targetUuid" in untargeted[0].options, false);
});

test("actions that need the scene, a GM or a card in play are refused with a reason", async () => {
  const { actor, run } = setup();
  for (const type of ["summon", "transform", "beastform"]) {
    const action = addAction(actor, "card1", { id: `${type}Act`, name: type, type });
    const calls = installUse(action, { hasRoll: false });
    await assert.rejects(run(ACTOR_COMMANDS.USE_ITEM, { itemId: "card1", actionId: `${type}Act` }),
      refuses("CAPABILITY_UNAVAILABLE", "This action needs the scene. Use it from the Foundry sheet."), type);
    assert.equal(calls.length, 0);
  }
  const countdown = addAction(actor, "card1", { id: "countAct", name: "Tick", type: "countdown" });
  const counted = installUse(countdown, { hasRoll: false });
  await assert.rejects(run(ACTOR_COMMANDS.USE_ITEM, { itemId: "card1", actionId: "countAct" }), refuses("CAPABILITY_UNAVAILABLE", "This action needs a GM online."));
  game.users.activeGM = { id: "gm1" };
  await run(ACTOR_COMMANDS.USE_ITEM, { itemId: "card1", actionId: "countAct" });
  assert.equal(counted.length, 1);
  // A vault card is out of play, and an action without the system's method cannot run.
  addAction(actor, "card3", { id: "braceAct", name: "Brace", type: "effect", use: async () => ({}) });
  await assert.rejects(run(ACTOR_COMMANDS.USE_ITEM, { itemId: "card3", actionId: "braceAct" }), refuses("CAPABILITY_UNAVAILABLE"));
  await assert.rejects(run(ACTOR_COMMANDS.USE_ITEM, { itemId: "card1", actionId: "trackAct" }), refuses("CAPABILITY_UNAVAILABLE"));
  await assert.rejects(run(ACTOR_COMMANDS.USE_ITEM, { itemId: "card1", actionId: "gone" }), refuses("TARGET_MISSING", "This action is no longer available."));
  await assert.rejects(run(ACTOR_COMMANDS.USE_ITEM, { itemId: "bow", actionId: "dagAtk" }), refuses("TARGET_MISSING"), "another weapon's attack");
  await assert.rejects(run(ACTOR_COMMANDS.USE_ITEM, { itemId: "gone", actionId: "bowAtk" }), refuses("TARGET_MISSING", "This item is no longer available."));
  for (const actionId of [undefined, "", 7]) await assert.rejects(run(ACTOR_COMMANDS.USE_ITEM, { itemId: "bow", actionId }), refuses("INVALID_INPUT"));
});

test("an action with no roll runs straight away, and one with a cost only once the cost is confirmed", async () => {
  const { actor, run } = setup({ activeGM: { id: "gm1" } });
  const track = actor.items.get("card1").system.actions[0];
  const free = installUse(track, { hasRoll: false });
  await run(ACTOR_COMMANDS.USE_ITEM, { itemId: "card1", actionId: "trackAct" });
  // No dialog class, the system's own checks on, and Shift so that no cost dialog can open.
  assert.deepEqual([free[0].event, free[0].options], [{ shiftKey: true }, { dialog: { configure: false } }]);

  const hold = actor.items.get("f-hope").system.actions[0];
  hold.cost = [{ key: "hope", value: 3 }];
  const paid = installUse(hold, { hasRoll: false });
  const confirm = refuses("INVALID_INPUT", "Confirm this action's cost before using it.");
  await assert.rejects(run(ACTOR_COMMANDS.USE_ITEM, { itemId: "f-hope", actionId: "holdAct" }), confirm);
  await assert.rejects(run(ACTOR_COMMANDS.USE_ITEM, { itemId: "f-hope", actionId: "holdAct", confirmedCost: "true" }), confirm);
  assert.equal(paid.length, 0);
  await run(ACTOR_COMMANDS.USE_ITEM, { itemId: "f-hope", actionId: "holdAct", confirmedCost: true });
  assert.deepEqual([paid[0].event, paid[0].options], [{ shiftKey: true }, { dialog: { configure: false } }]);
  // Limited uses count as a cost.
  Object.assign(hold, { cost: [], uses: { value: 0, max: "1" } });
  await assert.rejects(run(ACTOR_COMMANDS.USE_ITEM, { itemId: "f-hope", actionId: "holdAct" }), confirm);
});

test("a limited action's use is counted, which the system leaves to its dialog", async () => {
  const listeners = new Map();
  globalThis.Hooks = {
    on(name, handler) { const id = listeners.size + 1; listeners.set(id, [name, handler]); return id; },
    off(name, id) { if (listeners.get(id)?.[0] === name) listeners.delete(id); },
    call(name, ...args) { for (const [hook, handler] of listeners.values()) if (hook === name) handler(...args); return true; }
  };
  try {
    const { actor, run } = setup({ activeGM: { id: "gm1" } });
    const hold = actor.items.get("f-hope").system.actions[0];
    Object.assign(hold, { cost: [], uses: { value: 0, max: "1" } });
    const limited = installUse(hold, { hasRoll: false, uses: { value: 0, max: "1" } });
    await run(ACTOR_COMMANDS.USE_ITEM, { itemId: "f-hope", actionId: "holdAct", confirmedCost: true });
    assert.equal(limited[0].config.uses.enabled, true);
    assert.equal(listeners.size, 0, "nothing is left listening");
    // An action with no limit has nothing to count, and a refused use stops listening too.
    const free = installUse(attackOf(actor));
    await run(ACTOR_COMMANDS.USE_ITEM, { itemId: "bow", actionId: "bowAtk" });
    assert.equal(free[0].config.uses, null);
    hold.use = async () => { throw new Error("refused"); };
    await assert.rejects(run(ACTOR_COMMANDS.USE_ITEM, { itemId: "f-hope", actionId: "holdAct", confirmedCost: true }));
    assert.equal(listeners.size, 0);
  } finally { delete globalThis.Hooks; }
});

test("the system applies an action's costs, and with no GM connected the owner's share is written here", async () => {
  const queued = actor => [{ key: "hope", value: -2, total: -2 }, { key: "stress", value: 1, total: 1 }, { key: "armor", value: 1, total: 1 }, { key: "fear", value: 1, total: 1 },
    { key: "quantity", itemId: "potion", target: actor.items.get("potion"), value: -1 }, { key: "resource", itemId: "card2", target: actor.items.get("card2"), value: -1 }];
  const online = setup({ activeGM: { id: "gm1" } });
  installUse(attackOf(online.actor), { log: online.log, queued: queued(online.actor) });
  await online.run(ACTOR_COMMANDS.USE_ITEM, { itemId: "bow", actionId: "bowAtk" });
  assert.deepEqual(online.log, [], "action.use has settled the resources itself");

  const offline = setup();
  installUse(attackOf(offline.actor), { log: offline.log, queued: queued(offline.actor) });
  await offline.run(ACTOR_COMMANDS.USE_ITEM, { itemId: "bow", actionId: "bowAtk" });
  // Armor is left out because the system writes it without a GM; Fear and other documents are never written.
  assert.deepEqual(offline.log, [
    { id: "potion", changes: { "system.quantity": 2 } },
    { id: "card2", changes: { "system.resource.value": 0 } },
    { id: "hero", changes: { "system.resources.hope.value": 1, "system.resources.stress.value": 2 } }
  ]);
  offline.log.length = 0;
  const foreign = { parent: {}, system: { quantity: 4 }, update() { throw new Error("not this actor's item"); } };
  installUse(attackOf(offline.actor), { log: offline.log, queued: [{ key: "quantity", itemId: "x", target: foreign, value: -1 }] });
  await offline.run(ACTOR_COMMANDS.USE_ITEM, { itemId: "bow", actionId: "bowAtk" });
  assert.deepEqual(offline.log, [], "another document's item is left alone");
});

test("a use the system refuses or cancels returns nothing", async () => {
  const { actor, log, run } = setup();
  const calls = installUse(attackOf(actor), { result: null });
  assert.equal(await run(ACTOR_COMMANDS.USE_ITEM, { itemId: "bow", actionId: "bowAtk" }), null);
  assert.deepEqual([calls.length, log], [1, []]);
});

// ---- Target candidates and the action read ----

test("target candidates are the combat first, then the scene, then the party, and never anything hidden", () => {
  const { actor } = setup();
  const token = (id, target, overrides = {}) => ({ id, name: `${target.name} token`, hidden: false, texture: { src: `${id}.webp` }, actor: target, ...overrides });
  const orc = goblin({ uuid: "Scene.s1.Token.t2.Actor.orc", name: "Orc", img: "orc.webp" });
  const ally = { uuid: "Actor.ally", name: "Rook", img: "rook.webp", type: "character" };
  const pet = { uuid: "Actor.pet", name: "Fen", img: "fen.webp", type: "companion" };
  fight(
    { actor: goblin(), name: "Goblin Boss", img: "boss.webp" },
    { actor, name: "Wren" },
    { actor: goblin({ uuid: "Actor.lurker", name: "Lurker" }), hidden: true },
    { actor: goblin({ uuid: "Actor.sneak", name: "Sneak" }), token: { hidden: true } },
    { actor: orc, name: "Orc", img: undefined, token: { hidden: false, texture: { src: "orc-token.webp" } } },
    { actor: null, name: "Empty" }
  );
  game.scenes = { active: { tokens: [
    token("t1", goblin()), token("t3", ally), token("t4", goblin({ uuid: "Actor.ghost", name: "Ghost" }), { hidden: true }),
    token("t5", { uuid: "Actor.cave", name: "Cave", type: "environment" }), token("t6", actor)
  ] } };
  game.actors.party = { system: { partyMembers: [actor, ally, pet, null] } };
  assert.deepEqual(targetCandidates(actor), [
    { uuid: "Actor.gob", name: "Goblin Boss", img: "boss.webp", kind: "adversary", inCombat: true },
    { uuid: "Scene.s1.Token.t2.Actor.orc", name: "Orc", img: "orc-token.webp", kind: "adversary", inCombat: true },
    { uuid: "Actor.ally", name: "Rook token", img: "t3.webp", kind: "character", inCombat: false },
    { uuid: "Actor.pet", name: "Fen", img: "fen.webp", kind: "companion", inCombat: false }
  ]);
  // A friendly action can be aimed at its user, who leads the list.
  assert.deepEqual(targetCandidates(actor, { includeSelf: true })[0], { uuid: "Actor.hero", name: "Wren", img: "wren.webp", kind: "self", inCombat: true });
  assert.equal(targetCandidates(actor, { includeSelf: true }).length, 5);
  // No combat, no active scene and no party: nobody, and nothing throws.
  setup();
  assert.deepEqual(targetCandidates(fakeCharacter()), []);
});

test("the item menu read describes one action for the roll sheet: its roll, cost, uses and targets", () => {
  const { actor } = setup();
  fight({ actor: goblin() });
  const read = (itemId, actionId) => actions.readItemMenu(actor, { itemId, actionId });
  const attack = read("bow", "bowAtk");
  assert.deepEqual(attack.action, { id: "bowAtk", name: "Attack", type: "attack", unavailable: false, roll: "duality", advantage: 0, targeted: true, friendly: false, costs: [], uses: null });
  assert.deepEqual(attack.targets, [{ uuid: "Actor.gob", name: "Goblin", img: "gob.webp", kind: "adversary", inCombat: true }]);
  assert.deepEqual([attack.itemId, attack.type, attack.activities], ["bow", "weapon", []]);

  const drink = actor.items.get("potion").system.actions[0];
  Object.assign(drink, { target: { type: "friendly" }, cost: [{ key: "quantity", value: 1, itemId: "potion" }, { key: "stress", value: 1 }, { key: "hope", value: 0 }], uses: { value: 1, max: "@system.proficiency" } });
  const potion = read("potion", "drinkAct");
  assert.deepEqual(potion.action, { id: "drinkAct", name: "Drink", type: "healing", unavailable: false, roll: "", advantage: 0, targeted: true, friendly: true,
    costs: [{ key: "quantity", label: "Quantity", value: 1, item: true }, { key: "stress", label: "Stress", value: 1, item: false }], uses: { value: 1, max: 1 } });
  assert.deepEqual(potion.targets.map(target => target.kind), ["self", "adversary"]);
  // A consumable that is not used up does not pay its quantity.
  actor.items.get("potion").system.consumeOnUse = false;
  assert.deepEqual(read("potion", "drinkAct").action.costs.map(cost => cost.key), ["stress"]);

  const track = read("card1", "trackAct");
  assert.deepEqual([track.action.roll, track.action.targeted, track.targets], ["", false, []]);
  Object.assign(actor.items.get("card1").system.actions[0], { roll: { type: "spellcast", advState: "disadvantage" }, target: { type: "self" } });
  assert.deepEqual([read("card1", "trackAct").action.advantage, read("card1", "trackAct").action.targeted], [-1, false]);
  addAction(actor, "card1", { id: "summonAct", name: "Call", type: "summon", target: { type: "any" } });
  const summon = read("card1", "summonAct");
  assert.deepEqual([summon.action.unavailable, summon.targets], [true, []]);
  assert.throws(() => read("card1", "gone"), refuses("TARGET_MISSING"));
  assert.equal("action" in actions.readItemMenu(actor, { itemId: "bow" }), false, "the plain item menu is unchanged");
});

// ---- Damage follow-up ----

/** An action's chat message after its roll, shaped like the system's actor-roll message. */
function actionMessage(actor, overrides = {}, system = {}) {
  const calls = [];
  const message = {
    id: "msgA", speaker: { actor: "hero" }, author: { id: "user1" }, visible: true, calls,
    system: { source: { actor: actor.uuid, item: "bow", action: "bowAtk" }, action: attackOf(actor), hasRoll: true, hasDamage: true, hasHealing: false, hasSave: false, damage: {},
      targets: [{ id: "t1", actorId: "Actor.gob", name: "Goblin", img: "gob.webp", hit: true, saved: { success: null } }, { id: "t2", actorId: "Actor.ally", name: "Rook", img: "rook.webp", hit: false, saved: { success: null } }],
      ...system },
    async onRollDamage(event) { calls.push(["roll", event.shiftKey, typeof event.stopPropagation]); message.system.damage = { hitPoints: { total: 7, parts: [] } }; },
    async onApplyDamage(event) { calls.push(["apply", event.shiftKey ?? false, typeof event.stopPropagation]); },
    ...overrides
  };
  game.messages = new FakeCollection([[message.id, message]]);
  return message;
}
const writable = (...uuids) => { globalThis.fromUuidSync = uuid => ({ canUserModify: () => uuids.includes(uuid) }); };

test("the follow-up state says what can be rolled, who was hit and who applies it", () => {
  const { actor } = setup({ activeGM: { id: "gm1" } });
  const message = actionMessage(actor);
  try {
    writable();
    assert.deepEqual(damageFollowUp(message, actor), {
      messageId: "msgA", kind: "damage", rolled: false, canRollDamage: true, canApplyDamage: false, hasRoll: true,
      targets: [{ name: "Goblin", img: "gob.webp", hit: true }, { name: "Rook", img: "rook.webp", hit: false }]
    });
    message.system.damage = { hitPoints: { total: 7 } };
    assert.deepEqual([damageFollowUp(message, actor).rolled, damageFollowUp(message, actor).canRollDamage, damageFollowUp(message, actor).canApplyDamage], [true, false, false]);
    // Only a hit target this user may update makes Apply theirs.
    writable("Actor.ally");
    assert.equal(damageFollowUp(message, actor).canApplyDamage, false, "the target they may update was missed");
    writable("Actor.gob");
    assert.equal(damageFollowUp(message, actor).canApplyDamage, true);
    // A pending reaction roll would open the system's own confirmation, and with no GM the write is dropped.
    message.system.hasSave = true;
    assert.equal(damageFollowUp(message, actor).canApplyDamage, false);
    message.system.hasSave = false;
    game.users.activeGM = null;
    assert.equal(damageFollowUp(message, actor).canApplyDamage, false);
    // Healing without a roll: everyone targeted counts, and nobody is marked hit or missed.
    const healing = actionMessage(actor, {}, { hasRoll: false, hasDamage: false, hasHealing: true });
    assert.deepEqual([damageFollowUp(healing, actor).kind, damageFollowUp(healing, actor).targets.map(target => target.hit)], ["healing", [null, null]]);
    // A judged roll says who was hit; a plain dice set leaves the system's "missed" marks meaningless.
    const judged = damageFollowUp(actionMessage(actor, { rolls: [{ options: { roll: { success: true } } }] }), actor);
    assert.deepEqual([judged.hasRoll, judged.targets.map(target => target.hit)], [true, [true, false]]);
    const diceSet = damageFollowUp(actionMessage(actor, { rolls: [{ options: { roll: { total: 4 } } }] }, { hasDamage: false }), actor);
    assert.deepEqual([diceSet.hasRoll, diceSet.targets.map(target => target.hit)], [false, [null, null]]);
    assert.equal(damageFollowUp(actionMessage(actor, {}, { hasDamage: false }), actor).canRollDamage, false);
    assert.equal(damageFollowUp(actionMessage(actor, {}, { source: { actor: "Actor.other", item: "bow" } }), actor).canRollDamage, false);
    assert.equal(damageFollowUp(actionMessage(actor, {}, { action: null }), actor).canRollDamage, false);
    assert.equal(damageFollowUp(actionMessage(actor, { canUserModify: () => false }), actor).canRollDamage, false, "another user's message cannot be updated");
    // The system's own getters throw on a message that never prepared targets.
    const bare = actionMessage(actor, {}, { targets: [] });
    Object.defineProperty(bare.system, "hitTargets", { get() { throw new TypeError("no targets"); } });
    assert.deepEqual([damageFollowUp(bare, actor).canRollDamage, damageFollowUp(bare, actor).targets], [true, []]);
  } finally { delete globalThis.fromUuidSync; }
});

test("damage is rolled into the action's own message, with no dialog", async () => {
  const { actor, run, context } = setup({ activeGM: { id: "gm1" } });
  const message = actionMessage(actor);
  const output = await run(ACTOR_COMMANDS.ROLL_DAGGERHEART_DAMAGE, { messageId: "msgA" });
  assert.deepEqual(message.calls, [["roll", true, "function"]]);
  assert.deepEqual([output, context.checks], [{ messageId: "msgA", rolled: true }, 1]);
  // Once rolled there is nothing left to roll.
  await assert.rejects(run(ACTOR_COMMANDS.ROLL_DAGGERHEART_DAMAGE, { messageId: "msgA" }), refuses("INVALID_STATE", "There is nothing left to roll for this action."));
});

test("the system writes rolled damage late, so the command waits for it", async () => {
  const { actor, run } = setup({ activeGM: { id: "gm1" } });
  const message = actionMessage(actor, { async onRollDamage() { setTimeout(() => { message.system.damage = { hitPoints: { total: 3 } }; }, 60); } });
  assert.deepEqual(await run(ACTOR_COMMANDS.ROLL_DAGGERHEART_DAMAGE, { messageId: "msgA" }), { messageId: "msgA", rolled: true });
});

test("damage commands only touch this actor's own visible action messages", async () => {
  const { actor, run } = setup({ activeGM: { id: "gm1" } });
  const missing = refuses("TARGET_MISSING", "That action is no longer in the chat.");
  for (const command of [ACTOR_COMMANDS.ROLL_DAGGERHEART_DAMAGE, ACTOR_COMMANDS.APPLY_DAGGERHEART_DAMAGE]) {
    const other = actionMessage(actor, {}, { source: { actor: "Actor.other", item: "bow", action: "bowAtk" } });
    await assert.rejects(run(command, { messageId: "msgA" }), missing, "another actor's action");
    const hidden = actionMessage(actor, { visible: false });
    await assert.rejects(run(command, { messageId: "msgA" }), missing, "a message this user cannot see");
    // With no source actor the speaker decides.
    const spoken = actionMessage(actor, { speaker: { actor: "someone-else" } }, { source: { item: "bow" } });
    await assert.rejects(run(command, { messageId: "msgA" }), missing, "another speaker");
    await assert.rejects(run(command, { messageId: "nope" }), missing);
    for (const messageId of [undefined, "", 4]) await assert.rejects(run(command, { messageId }), refuses("INVALID_INPUT"));
    assert.deepEqual([other.calls, hidden.calls, spoken.calls], [[], [], []]);
  }
});

test("damage is applied only when this user may, and otherwise it is the GM's", async () => {
  const { actor, run } = setup({ activeGM: { id: "gm1" } });
  const gm = refuses("CAPABILITY_UNAVAILABLE", "The GM applies this from the chat.");
  try {
    writable("Actor.gob");
    const unrolled = actionMessage(actor);
    await assert.rejects(run(ACTOR_COMMANDS.APPLY_DAGGERHEART_DAMAGE, { messageId: "msgA" }), gm, "nothing is rolled yet");
    assert.deepEqual(unrolled.calls, []);
    const message = actionMessage(actor, {}, { damage: { hitPoints: { total: 7 } } });
    assert.deepEqual(await run(ACTOR_COMMANDS.APPLY_DAGGERHEART_DAMAGE, { messageId: "msgA" }), { messageId: "msgA", applied: true });
    assert.deepEqual(message.calls, [["apply", false, "function"]]);
    writable();
    await assert.rejects(run(ACTOR_COMMANDS.APPLY_DAGGERHEART_DAMAGE, { messageId: "msgA" }), gm, "no target this user may update");
    assert.equal(message.calls.length, 1);
  } finally { delete globalThis.fromUuidSync; }
});

// ---- The action card ----

/** A card with the parts the system renders, each a node that can be copied and replaced. */
function fakeCard(parts) {
  const classes = new Set();
  const card = { children: [], classList: { add: name => classes.add(name), contains: name => classes.has(name) } };
  const part = selector => {
    const node = { selector, listeners: 1, classes: new Set(), attrs: {}, parentNode: card,
      classList: { add: name => node.classes.add(name) }, setAttribute(name, value) { node.attrs[name] = value; },
      cloneNode() { const copy = part(selector); copy.listeners = 0; copy.disabled = false; return copy; },
      replaceWith(copy) { card.children[card.children.indexOf(node)] = copy; } };
    return node;
  };
  card.children = parts.map(part);
  card.querySelectorAll = selectors => card.children.filter(child => selectors.split(", ").includes(child.selector));
  return card;
}

test("the action card loses the parts that need the canvas and reports the damage follow-up", async () => {
  const { actor } = setup({ activeGM: { id: "gm1" } });
  const card = fakeCard([".roll-target", ".duality-action-damage", ".duality-action-effect", ".action-areas", ".target-save", ".duality-roll-button"]);
  const message = actionMessage(actor, { renderHTML: async () => card });
  const followUps = [];
  const visible = [];
  const classes = new Set();
  const host = { children: [], classList: { add: (...names) => names.forEach(name => classes.add(name)) }, replaceChildren(...nodes) { this.children = nodes; }, __veDaggerheartFollowUp: state => followUps.push(state) };
  const hooks = {};
  const scope = { disposed: false, own() {}, hook(name, handler) { hooks[name] = handler; } };
  const result = await createDaggerheartActionSessionGateway({ getGame: () => game })
    .mount(host, { actorSourceUuid: "Actor.hero", itemId: "bow", rootMessageId: "msgA" }, scope, { onCompactVisibility: shown => visible.push(shown) });
  assert.deepEqual([result, host.children, visible], [{ ok: true }, [card], [true]]);
  // Every part but the effect button is now an inert copy with none of the system's listeners.
  assert.deepEqual(card.children.map(part => [part.selector, part.listeners, part.classes.has("ve-dh-inert"), part.attrs["aria-disabled"] ?? ""]), [
    [".roll-target", 0, true, "true"], [".duality-action-damage", 0, true, "true"], [".duality-action-effect", 1, false, ""],
    [".action-areas", 0, true, "true"], [".target-save", 0, true, "true"], [".duality-roll-button", 0, true, "true"]
  ]);
  assert.deepEqual(followUps.map(state => [state.messageId, state.canRollDamage, state.rolled]), [["msgA", true, false]]);
  // The message changes when damage is rolled; the card is drawn again and the state follows.
  message.system.damage = { hitPoints: { total: 7 } };
  await hooks.updateChatMessage(message);
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(followUps.map(state => state.rolled), [false, true]);
  // The ability-use card is spoken by the user's assigned character; its source still names this actor.
  message.speaker = { actor: "assigned-elsewhere" };
  await hooks.updateChatMessage(message);
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(host.children.length, 1);
});

test("the action cards sit in a chat log list, where the system's card styles apply", async () => {
  const { actor } = setup({ activeGM: { id: "gm1" } });
  const card = fakeCard([]);
  actionMessage(actor, { renderHTML: async () => card });
  const classes = new Set();
  const list = { className: "", children: [], replaceChildren(...nodes) { this.children = nodes; } };
  const host = { children: [], ownerDocument: { createElement: tag => (tag === "ol" ? list : null) },
    classList: { add: (...names) => names.forEach(name => classes.add(name)) }, replaceChildren(...nodes) { this.children = nodes; } };
  const disposers = [];
  const scope = { disposed: false, own(dispose) { disposers.push(dispose); }, hook() {} };
  await createDaggerheartActionSessionGateway({ getGame: () => game }).mount(host, { actorSourceUuid: "Actor.hero", itemId: "bow", rootMessageId: "msgA" }, scope);
  // `.daggerheart.chat-sidebar .chat-log .chat-message` is the selector the system's stylesheet uses.
  for (const name of ["daggerheart", "chat-sidebar", "ve-native-cards"]) assert.ok(classes.has(name), name);
  assert.deepEqual(host.children, [list]);
  assert.ok(list.className.split(" ").includes("chat-log"));
  assert.deepEqual(list.children, [card]);
  for (const dispose of disposers) dispose();
  assert.deepEqual(host.children, []);
});

test("a card's Formula, Damage and Target parts open on a tap and stay open when the card is redrawn", async () => {
  const { actor } = setup({ activeGM: { id: "gm1" } });
  const EXPAND = "[data-action=\"expandRoll\"]";
  const part = () => { const names = new Set(); return { names, classList: { add: name => names.add(name), contains: name => names.has(name), toggle: name => (names.has(name) ? names.delete(name) : names.add(name)) } }; };
  const card = parts => ({ parts, classList: { add() {} }, querySelectorAll: selector => (selector === EXPAND ? parts : []) });
  let drawn = card([part(), part(), part()]);
  const message = actionMessage(actor, { renderHTML: async () => drawn });
  const list = { children: [], replaceChildren(...nodes) { this.children = nodes; }, querySelectorAll: selector => this_parts(selector) };
  const this_parts = selector => (selector === EXPAND ? list.children.flatMap(child => child.parts) : []);
  const host = { ownerDocument: { createElement: () => list }, classList: { add() {} }, replaceChildren() {}, contains: () => true };
  const listeners = {};
  const hooks = {};
  const scope = { disposed: false, own() {}, hook(name, handler) { hooks[name] = handler; }, listen(target, type, handler) { if (target === host) listeners[type] = handler; } };
  await createDaggerheartActionSessionGateway({ getGame: () => game }).mount(host, { actorSourceUuid: "Actor.hero", itemId: "bow", rootMessageId: "msgA" }, scope);
  const [formula, damage, target] = drawn.parts;
  // A tap anywhere inside a part reaches it; a tap elsewhere in the card does nothing.
  listeners.click({ target: { closest: selector => (selector === EXPAND ? target : null) } });
  listeners.click({ target: { closest: () => null } });
  assert.deepEqual([formula, damage, target].map(entry => entry.names.has("expanded")), [false, false, true]);
  listeners.click({ target: { closest: selector => (selector === EXPAND ? formula : null) } });
  // Inside an open part a tap on a die or a target row leaves it open; its heading closes it.
  listeners.click({ target: { closest: selector => (selector === EXPAND ? target : null) } });
  assert.deepEqual([formula, damage, target].map(entry => entry.names.has("expanded")), [true, false, true]);
  listeners.click({ target: { closest: selector => (selector === EXPAND ? target : selector === ".roll-part-header" ? {} : null) } });
  assert.deepEqual([formula, damage, target].map(entry => entry.names.has("expanded")), [true, false, false]);
  // Rolling the damage updates the message; the new card opens the same parts.
  drawn = card([part(), part(), part()]);
  await hooks.updateChatMessage(message);
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(list.children, [drawn]);
  assert.deepEqual(drawn.parts.map(entry => entry.names.has("expanded")), [true, false, false]);
});

// ---- Locks and result fields ----

test("fingerprints keep actions and damage rolls apart, and repeat taps together", () => {
  const print = (name, payload) => actions.fingerprint(name, "Actor.hero", payload);
  assert.notEqual(print(ACTOR_COMMANDS.USE_ITEM, { itemId: "bow", actionId: "bowAtk" }), print(ACTOR_COMMANDS.USE_ITEM, { itemId: "bow", actionId: "other" }));
  assert.equal(print(ACTOR_COMMANDS.USE_ITEM, { itemId: "bow", actionId: "bowAtk", advantage: 1 }), print(ACTOR_COMMANDS.USE_ITEM, { itemId: "bow", actionId: "bowAtk", targetUuid: "Actor.gob" }));
  assert.notEqual(print(ACTOR_COMMANDS.ROLL_DAGGERHEART_DAMAGE, { messageId: "a" }), print(ACTOR_COMMANDS.ROLL_DAGGERHEART_DAMAGE, { messageId: "b" }));
  assert.notEqual(print(ACTOR_COMMANDS.ROLL_DAGGERHEART_DAMAGE, { messageId: "a" }), print(ACTOR_COMMANDS.APPLY_DAGGERHEART_DAMAGE, { messageId: "a" }));
});

test("result fields carry an action's targets and a damage command's outcome", () => {
  assert.deepEqual(actions.resultFields(ACTOR_COMMANDS.USE_ITEM, { message: { id: "m" }, itemId: "bow", actionId: "bowAtk", targets: [{ name: "Goblin", img: "", hit: false }] }),
    { itemId: "bow", actionId: "bowAtk", targets: [{ name: "Goblin", img: "", hit: false }] });
  assert.deepEqual(actions.resultFields(ACTOR_COMMANDS.ROLL_DAGGERHEART_DAMAGE, { messageId: "m", rolled: true, extra: 1 }), { messageId: "m", rolled: true });
  assert.deepEqual(actions.resultFields(ACTOR_COMMANDS.APPLY_DAGGERHEART_DAMAGE, { messageId: "m", applied: true }), { messageId: "m", applied: true });
  assert.deepEqual(actions.resultFields(ACTOR_COMMANDS.USE_ITEM, null), {});
});
