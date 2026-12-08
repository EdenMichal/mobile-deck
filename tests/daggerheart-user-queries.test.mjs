// Daggerheart's user queries answered by Mobile Deck's prompts: the wrappers, the records they
// build, when they leave the system's handlers alone, and the armor prompt itself.
// Run: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { all, createScope, fire } from "./fixtures/fake-dom.mjs";
import { fakeCharacter, fakeGame } from "./fixtures/daggerheart-character.mjs";

const { armorPrompt, armorSources, createDaggerheartQueryGateway, damageReductionLimit } = await import("../src/foundry/systems/daggerheart/user-queries.mjs");
const { renderArmorPrompt } = await import("../src/features/characters/systems/daggerheart/damage-prompt.mjs");
const { daggerheartIntegration } = await import("../src/foundry/systems/daggerheart/integration.mjs");
const { characterSheetFor } = await import("../src/features/characters/system-sheets.mjs");

const RULES = {
  maxArmorMarked: { value: 1, stressExtra: 0 },
  increasePerArmorMark: 1,
  stressDamageReduction: { severe: { cost: 1 }, major: { cost: null }, minor: { cost: null }, any: { cost: null } },
  reduceSeverity: { physical: 0, magical: 0 },
  thresholdImmunities: { minor: false, major: false, severe: false },
  disabledArmor: false
};

/** The test hero as the spike found it: Chainmail Armor worn (0 of 4), Severe reducible for 1 Stress. */
function hero({ rules = RULES, isOwner = true, type = "character", effects = [] } = {}) {
  const actor = fakeCharacter();
  actor.type = type;
  actor.isOwner = isOwner;
  actor.system.rules = { damageReduction: structuredClone(rules) };
  for (const item of actor.items) {
    item.uuid = `Actor.hero.Item.${item.id}`;
    item.system.equipped = item.id === "chain";
  }
  for (const effect of effects) actor.effects.set(effect.id, effect);
  return actor;
}

function automation(rule = "onWithToggle", savePlayers = "never") {
  return { damageReductionRulesDefault: rule, roll: { roll: { gm: false, players: false }, save: { gm: "never", players: savePlayers } } };
}

/** A CONFIG with the system's two handlers, recording what reaches them. */
function config() {
  const calls = [];
  const queries = {
    dialog: () => "core",
    armorSlot: async (data, context) => { calls.push(["armorSlot", data, context]); return "native-armor"; },
    reactionRoll: async (data, context) => { calls.push(["reactionRoll", data, context]); return "native-reaction"; }
  };
  return { calls, CONFIG: { queries }, originals: { ...queries } };
}

function gateway({ actor = hero(), active = true, answer = async () => undefined, clock = { now: 100000 }, rule = "onWithToggle", game } = {}) {
  const setup = config();
  const prompts = [];
  const notices = [];
  const timers = [];
  const worldGame = game ?? fakeGame({ actors: [actor], automation: automation(rule) });
  const queries = createDaggerheartQueryGateway({
    getGame: () => worldGame,
    getConfig: () => setup.CONFIG,
    isActive: () => active,
    resolveUuid: async uuid => uuid === actor?.uuid ? actor : null,
    prompt: (request, options) => { prompts.push({ request, options }); return answer(request, options); },
    notify: message => notices.push(message),
    now: () => clock.now,
    setTimer: (callback, delay) => { const timer = { callback, delay }; timers.push(timer); return timer; },
    clearTimer: timer => { timer.cleared = true; }
  });
  const scope = createScope();
  queries.install(scope);
  return { ...setup, scope, prompts, notices, timers, actor, queries };
}

const ARMOR = "Actor.hero.Item.chain";

test("the wrappers replace the system's handlers and give them back with the scope", () => {
  const { CONFIG, originals, scope } = gateway();
  assert.notEqual(CONFIG.queries.armorSlot, originals.armorSlot);
  assert.equal(CONFIG.queries.dialog, originals.dialog, "core queries are left alone");
  scope.dispose();
  assert.equal(CONFIG.queries.armorSlot, originals.armorSlot);
  assert.equal(CONFIG.queries.reactionRoll, originals.reactionRoll);
});

test("without the system's armorSlot handler nothing is wrapped", () => {
  const queries = { reactionRoll: () => "native" };
  const installed = createDaggerheartQueryGateway({ getConfig: () => ({ queries }) }).install(createScope());
  assert.equal(installed, false);
  assert.equal(queries.armorSlot, undefined);
  assert.equal(createDaggerheartQueryGateway({ getConfig: () => ({}) }).install(createScope()), false);
});

test("the system's dialog answers when Mobile Deck is not showing, or the actor is not this player's character", async () => {
  const data = { actorId: "Actor.hero", damage: 1, type: ["physical"] };
  for (const setup of [
    gateway({ active: false }),
    gateway({ actor: hero({ isOwner: false }) }),
    gateway({ actor: hero({ type: "adversary" }) })
  ]) {
    assert.equal(await setup.CONFIG.queries.armorSlot(data, { timeout: 30000 }), "native-armor");
    assert.deepEqual(setup.calls.map(call => call[0]), ["armorSlot"]);
    assert.deepEqual(setup.calls[0][2], { timeout: 30000 });
    assert.equal(setup.prompts.length, 0);
  }
  const missing = gateway();
  assert.equal(await missing.CONFIG.queries.armorSlot({ ...data, actorId: "Actor.nobody" }, {}), "native-armor");
});

test("the armor prompt record follows the dialog's inputs", () => {
  const actor = hero({ rules: { ...RULES, maxArmorMarked: { value: 2, stressExtra: 1 }, reduceSeverity: { physical: 1, magical: 0 }, thresholdImmunities: { minor: true },
    stressDamageReduction: { severe: { cost: 1 }, major: { cost: 2 }, minor: { cost: null }, any: { cost: 3 } } } });
  const request = armorPrompt(actor, { damage: 3, type: ["physical", "magical"] }, { game: fakeGame({ automation: automation("offWithToggle") }), deadline: 127000 });
  assert.equal(request.kind, "daggerheart-armor");
  assert.equal(request.actorSourceUuid, "Actor.hero");
  assert.equal(request.damage, 3);
  assert.equal(request.damageLabel, "Severe");
  assert.deepEqual(request.damageTypes, ["Physical", "Magical"]);
  assert.deepEqual(request.armorSources, [{ uuid: ARMOR, label: "Chainmail Armor", marked: 0, max: 4 }]);
  assert.deepEqual([request.armorMarksAllowed, request.stressForExtraArmor, request.reductionPerArmorMark], [2, 1, 1]);
  assert.deepEqual(request.stressReductions.map(rule => [rule.from, rule.cost, rule.any]), [[2, 2, false], [3, 1, false], [5, 3, true]]);
  assert.equal(request.stressReductions[1].toLabel, "Major");
  assert.equal(request.reduceSeverity, 1, "the largest for the damage types");
  assert.deepEqual(request.thresholdImmunities, [1]);
  assert.deepEqual([request.limitOn, request.limitToggleable], [false, true]);
  assert.deepEqual(request.stress, { value: 1, max: 6 });
  assert.equal(request.deadline, 127000);
});

test("armor sources: effects with armor data first, disabled ones left out, then the worn armor", () => {
  const cloak = { id: "cloak", uuid: "Actor.hero.ActiveEffect.cloak", name: "Cloak of Shadows", system: { armorData: { current: 1, max: 2 } }, parent: null };
  const off = { id: "off", uuid: "Actor.hero.ActiveEffect.off", name: "Off", disabled: true, system: { armorData: { current: 0, max: 1 } } };
  const plain = { id: "plain", uuid: "Actor.hero.ActiveEffect.plain", name: "Plain", system: {} };
  const actor = hero({ effects: [cloak, off, plain] });
  cloak.parent = actor;
  assert.deepEqual(armorSources(actor).map(source => [source.uuid, source.label, source.marked, source.max]),
    [["Actor.hero.ActiveEffect.cloak", "Cloak of Shadows", 1, 2], [ARMOR, "Chainmail Armor", 0, 4]]);
  for (const item of actor.items) item.system.equipped = false;
  assert.deepEqual(armorSources(actor).map(source => source.uuid), ["Actor.hero.ActiveEffect.cloak"]);
});

test("the armor-mark rule comes from the world's automation setting", () => {
  const rule = value => damageReductionLimit(fakeGame({ automation: automation(value) }));
  assert.deepEqual({ ...rule("on") }, { limitOn: true, limitToggleable: false });
  assert.deepEqual({ ...rule("onWithToggle") }, { limitOn: true, limitToggleable: true });
  assert.deepEqual({ ...rule("offWithToggle") }, { limitOn: false, limitToggleable: true });
  assert.deepEqual({ ...rule("off") }, { limitOn: false, limitToggleable: false });
});

test("a confirmed choice is answered by the rules, the two live cases included", async () => {
  const minor = gateway({ answer: async () => ({ armor: [{ uuid: ARMOR, amount: 1 }] }) });
  assert.deepEqual(await minor.CONFIG.queries.armorSlot({ actorId: "Actor.hero", damage: 1, type: ["physical"] }, { timeout: 30000 }),
    { modifiedDamage: 0, armorChanges: [{ uuid: ARMOR, amount: 1 }], stressSpent: 0 });
  assert.equal(minor.calls.length, 0, "the system's dialog never opens");
  const severe = gateway({ answer: async () => ({ armor: [{ uuid: ARMOR, amount: 1 }], stressReductions: [3] }) });
  assert.deepEqual(await severe.CONFIG.queries.armorSlot({ actorId: "Actor.hero", damage: 3, type: ["physical"] }, { timeout: 30000 }),
    { modifiedDamage: 1, armorChanges: [{ uuid: ARMOR, amount: 1 }], stressSpent: 1 });
});

test("Take the damage and a choice that breaks a rule both answer undefined", async () => {
  const taken = gateway({ answer: async () => null });
  assert.equal(await taken.CONFIG.queries.armorSlot({ actorId: "Actor.hero", damage: 2, type: ["physical"] }, { timeout: 30000 }), undefined);
  const forged = gateway({ answer: async () => ({ armor: [{ uuid: ARMOR, amount: 3 }] }) });
  assert.equal(await forged.CONFIG.queries.armorSlot({ actorId: "Actor.hero", damage: 2, type: ["physical"] }, { timeout: 30000 }), undefined);
});

test("the prompt closes 3 s before the GM stops waiting, answers undefined and tells the player", async () => {
  const clock = { now: 100000 };
  const setup = gateway({ clock, answer: (_request, { signal }) => new Promise(resolve => signal.addEventListener("abort", () => resolve(undefined))) });
  const pending = setup.CONFIG.queries.armorSlot({ actorId: "Actor.hero", damage: 2, type: ["physical"] }, { timeout: 30000 });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(setup.prompts[0].request.deadline, 127000);
  assert.equal(setup.timers[0].delay, 27000);
  setup.timers[0].callback();
  assert.equal(await pending, undefined);
  assert.deepEqual(setup.notices, ["Time ran out. You took the full damage."]);
  // A shorter timeout from the GM shortens the deadline; a longer one does not lengthen it.
  const short = gateway({ answer: async () => null });
  await short.CONFIG.queries.armorSlot({ actorId: "Actor.hero", damage: 2, type: ["physical"] }, { timeout: 10000 });
  assert.equal(short.prompts[0].request.deadline, 107000);
  const long = gateway({ answer: async () => null });
  await long.CONFIG.queries.armorSlot({ actorId: "Actor.hero", damage: 2, type: ["physical"] }, { timeout: 60000 });
  assert.equal(long.prompts[0].request.deadline, 127000);
  assert.equal(long.timers[0].cleared, true, "an answered prompt stops its timer");
  assert.deepEqual(long.notices, []);
});

test("the integration offers the gateway and the sheet entry the armor prompt", () => {
  assert.equal(daggerheartIntegration.services.userQueries, createDaggerheartQueryGateway);
  assert.equal(characterSheetFor("daggerheart").prompts["daggerheart-armor"], renderArmorPrompt);
  assert.equal(characterSheetFor("dnd5e").prompts, undefined);
  assert.equal(characterSheetFor("pf2e").prompts, undefined);
});

// ---- The armor prompt ----

function draw(overrides = {}, { now = Date.now() } = {}) {
  const request = { ...armorPrompt(hero(), { damage: 1, type: ["physical"] }, { game: fakeGame({ automation: automation() }), deadline: now + 27000 }), ...overrides };
  const answers = [];
  const scope = createScope();
  const layer = { classList: { added: [], add(name) { this.added.push(name); } } };
  const sheet = renderArmorPrompt({ request, commands: { localize: key => key }, scope, resolve: value => answers.push(value), layer });
  scope.dispose();
  return { sheet, answers, layer, request };
}
const pips = sheet => all(sheet, ".ve-dh-prompt-pip");
const outcome = sheet => sheet.querySelector(".ve-dh-prompt-outcome").textContent;

test("the armor prompt shows the hit, a pip per slot and both buttons", () => {
  const { sheet, layer } = draw({ armorSources: [{ uuid: ARMOR, label: "Chainmail Armor", marked: 1, max: 4 }] });
  assert.ok(layer.classList.added.includes("ve-daggerheart-layer"));
  assert.match(sheet.textContent, /Incoming damage/u);
  assert.match(sheet.textContent, /Minor: mark 1 Hit Points · Physical/u);
  assert.equal(pips(sheet).length, 4);
  assert.equal(pips(sheet)[0].disabled, true, "a marked slot is locked");
  assert.ok(pips(sheet)[0].classList.contains("is-spent"));
  assert.equal(outcome(sheet), "You will mark 1 Hit Points, 0 Armor Slots and 0 Stress.");
  assert.equal(sheet.getAttribute("aria-modal"), "true");
  assert.equal(sheet.querySelector(".ve-dh-prompt-outcome").getAttribute("aria-live"), "polite");
  assert.ok(sheet.querySelector("[data-prompt='confirm']"));
  assert.ok(sheet.querySelector("[data-prompt='take']"));
  assert.match(sheet.querySelector(".ve-dh-prompt-timer").textContent, /27 s left/u);
});

test("marking a slot updates the outcome, and the limit and 'already none' are refused", async () => {
  const { sheet, answers } = draw({ damage: 2, damageLabel: "Major" });
  await fire(pips(sheet)[0], "click");
  assert.equal(pips(sheet)[0].getAttribute("aria-pressed"), "true");
  assert.equal(outcome(sheet), "You will mark 1 Hit Points, 1 Armor Slots and 0 Stress.");
  await fire(pips(sheet)[1], "click");
  assert.equal(pips(sheet)[1].getAttribute("aria-pressed"), "false", "the limit holds");
  assert.equal(sheet.querySelector(".ve-dh-prompt-hint").textContent, "No more Armor Slots can be marked.");
  // The world lets the player switch the limit off.
  await fire(sheet.querySelector("[data-prompt-limit='toggle']"), "click");
  await fire(pips(sheet)[1], "click");
  assert.equal(outcome(sheet), "You will mark no Hit Points, 2 Armor Slots and 0 Stress.");
  await fire(pips(sheet)[2], "click");
  assert.equal(sheet.querySelector(".ve-dh-prompt-hint").textContent, "The damage is already none.");
  // Switching the limit back on drops the mark it no longer allows.
  await fire(sheet.querySelector("[data-prompt-limit='toggle']"), "click");
  assert.deepEqual(pips(sheet).map(pip => pip.getAttribute("aria-pressed")), ["true", "false", "false", "false"]);
  await fire(sheet.querySelector("[data-prompt='confirm']"), "click");
  assert.deepEqual(answers, [{ armor: [{ uuid: ARMOR, amount: 1 }], extraArmorStress: 0, stressReductions: [], limitOn: true }]);
});

test("a Stress reduction is offered only when it applies, and taking the damage answers null", async () => {
  const { sheet, answers } = draw({ damage: 3, damageLabel: "Severe" });
  const severe = sheet.querySelector("[data-reduction='3']");
  assert.match(severe.textContent, /Mark 1 Stress: Severe becomes Major/u);
  assert.equal(severe.disabled, false);
  // The dialog takes the reduction while the damage is still Severe; here the order does not matter.
  await fire(pips(sheet)[0], "click");
  assert.equal(severe.disabled, false);
  await fire(severe, "click");
  assert.equal(outcome(sheet), "You will mark 1 Hit Points, 1 Armor Slots and 1 Stress.");
  // Only Severe is reducible: with the damage at Major and no mark, nothing else is offered.
  const major = draw({ damage: 2, damageLabel: "Major" }).sheet;
  assert.equal(major.querySelector("[data-reduction='3']").disabled, true);
  await fire(sheet.querySelector("[data-prompt='take']"), "click");
  await fire(sheet.querySelector("[data-prompt='confirm']"), "click");
  assert.deepEqual(answers, [null], "only the first answer counts");
});

test("extra slots through Stress: one switch each, paid only when used", async () => {
  const { sheet, answers } = draw({ damage: 3, stressForExtraArmor: 1, stressReductions: [] });
  const extra = sheet.querySelector("[data-extra-slot='0']");
  assert.match(extra.textContent, /Mark 1 Stress to use another slot/u);
  await fire(pips(sheet)[0], "click");
  await fire(pips(sheet)[1], "click");
  assert.equal(pips(sheet)[1].getAttribute("aria-pressed"), "false");
  await fire(extra, "click");
  await fire(pips(sheet)[1], "click");
  assert.equal(outcome(sheet), "You will mark 1 Hit Points, 2 Armor Slots and 1 Stress.");
  await fire(extra, "click");
  assert.equal(outcome(sheet), "You will mark 2 Hit Points, 1 Armor Slots and 0 Stress.", "the bought slot goes with its Stress");
  await fire(sheet.querySelector("[data-prompt='confirm']"), "click");
  assert.equal(answers[0].extraArmorStress, 0);
});

// ---- Reaction rolls ----

const { reactionPrompt } = await import("../src/foundry/systems/daggerheart/user-queries.mjs");
const { renderReactionPrompt } = await import("../src/features/characters/systems/daggerheart/reaction-prompt.mjs");

const SAVE = { uuid: "Actor.gob.Item.claw.Action.save", name: "Claw", item: { name: "Claws" }, actor: { baseSaveDifficulty: 12 }, save: { trait: "agility", difficulty: 15 } };

/** A gateway whose actor resolves, plus the action; `rolls` records each roll and returns `result`. */
function reacting({ action = SAVE, savePlayers = "never", answer, result = { roll: { total: 19, success: true, result: { label: "With Hope", duality: 1 } } }, active = true } = {}) {
  const actor = hero();
  const setup = config();
  const prompts = [];
  const rolls = [];
  const queries = createDaggerheartQueryGateway({
    getGame: () => fakeGame({ actors: [actor], automation: automation("onWithToggle", savePlayers) }),
    getConfig: () => setup.CONFIG,
    isActive: () => active,
    resolveUuid: async uuid => uuid === actor.uuid ? actor : uuid === action?.uuid ? action : null,
    prompt: (request, options) => { prompts.push(request); return answer(request, options); },
    roll: async (subject, options) => { rolls.push({ subject, options }); return result; }
  });
  queries.install(createScope());
  const ask = () => setup.CONFIG.queries.reactionRoll({ actionId: SAVE.uuid, actorId: "Actor.hero", event: {}, message: { _id: "m1" } }, {});
  return { ...setup, prompts, rolls, ask, actor };
}

test("the reaction prompt record names the trait, the difficulty and the source", () => {
  const request = reactionPrompt(hero(), SAVE);
  assert.equal(request.kind, "daggerheart-reaction");
  assert.deepEqual([request.trait, request.traitLabel, request.difficulty, request.sourceName], ["agility", "Agility", 15, "Claws"]);
  assert.deepEqual(request.experiences.map(experience => experience.id), ["exp1", "exp2"]);
  assert.equal(request.hope, 3);
  assert.equal(reactionPrompt(hero(), { ...SAVE, save: { trait: "agility", difficulty: null } }).difficulty, 12, "the adversary's base save difficulty");
  assert.equal(reactionPrompt(hero(), { ...SAVE, save: { trait: "agility" }, actor: null }).difficulty, null);
  assert.equal(reactionPrompt(hero(), { ...SAVE, save: { trait: "luck" } }), null);
});

test("a roll from the prompt answers with only the total and success, before the prompt closes", async () => {
  let rollFromPrompt;
  const setup = reacting({ answer: request => new Promise(() => { rollFromPrompt = request.roll; }) });
  const pending = setup.ask();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(setup.prompts.length, 1);
  const summary = await rollFromPrompt({ advantage: 1, experiences: ["exp1"] });
  assert.deepEqual({ ...summary }, { total: 19, success: true, label: "With Hope", duality: 1 });
  assert.deepEqual(await pending, { roll: { total: 19, success: true } });
  assert.deepEqual(setup.rolls[0].options, { trait: "agility", advantage: 1, experiences: ["exp1"], reaction: true, difficulty: 15 });
  assert.equal(setup.calls.length, 0, "the system's dialog never opens");
});

test("Not now answers undefined, and a refused roll does too", async () => {
  assert.equal(await reacting({ answer: async () => null }).ask(), undefined);
  const refused = reacting({ result: null, answer: async request => { assert.equal(await request.roll({}), null); return null; } });
  assert.equal(await refused.ask(), undefined);
});

test("with saves automated for players the roll is made at once, flat", async () => {
  const setup = reacting({ savePlayers: "always", answer: async () => assert.fail("no prompt") });
  assert.deepEqual(await setup.ask(), { roll: { total: 19, success: true } });
  assert.deepEqual(setup.rolls[0].options, { trait: "agility", advantage: 0, experiences: [], reaction: true, difficulty: 15 });
});

test("the system's handler rolls an unknown trait, an unresolved action, or when Mobile Deck is not showing", async () => {
  for (const setup of [
    reacting({ action: { ...SAVE, save: { trait: "spellcast" } }, answer: async () => assert.fail("no prompt") }),
    reacting({ action: null, answer: async () => assert.fail("no prompt") }),
    reacting({ active: false, answer: async () => assert.fail("no prompt") })
  ]) {
    assert.equal(await setup.ask(), "native-reaction");
    assert.equal(setup.calls[0][0], "reactionRoll");
  }
});

test("the reaction prompt: advantage, experiences within Hope, the roll and its result in place", async () => {
  const answers = [];
  const rolled = [];
  const scope = createScope();
  const request = { ...reactionPrompt(hero(), SAVE), hope: 1, roll: async choice => { rolled.push(choice); return { total: 21, success: false, label: "With Fear" }; } };
  const sheet = renderReactionPrompt({ request, commands: { localize: key => key }, scope, resolve: value => answers.push(value), layer: null });
  assert.match(sheet.textContent, /Reaction roll/u);
  assert.match(sheet.textContent, /Agility against 15/u);
  assert.match(sheet.textContent, /Wren · Claws/u);
  await fire(sheet.querySelector("[data-advantage='-1']"), "click");
  await fire(sheet.querySelector("[data-experience='exp1']"), "click");
  assert.equal(sheet.querySelector("[data-experience='exp2']").disabled, true, "one Hope covers one experience");
  await fire(sheet.querySelector("[data-prompt='roll']"), "click");
  assert.deepEqual(rolled, [{ advantage: -1, experiences: ["exp1"] }]);
  assert.match(sheet.textContent, /21With Fear/u);
  assert.match(sheet.textContent, /Failure\./u);
  assert.equal(sheet.querySelector("[data-prompt='roll']"), null);
  assert.deepEqual(answers, [], "the result stays until Close");
  await fire(sheet.querySelector("[data-prompt='close']"), "click");
  assert.equal(answers[0].total, 21);
  scope.dispose();
});

test("the reaction prompt keeps its choices when the roll fails, and Not now answers null", async () => {
  const answers = [];
  const scope = createScope();
  const request = { ...reactionPrompt(hero(), { ...SAVE, save: { trait: "agility" }, actor: null }), roll: async () => { const error = new Error("Not enough Hope for this roll."); error.name = "CommandError"; error.code = "INVALID_STATE"; throw error; } };
  const sheet = renderReactionPrompt({ request, commands: { localize: key => key }, scope, resolve: value => answers.push(value), layer: null });
  assert.match(sheet.textContent, /Agility roll, with no difficulty set/u);
  await fire(sheet.querySelector("[data-prompt='roll']"), "click");
  assert.equal(sheet.querySelector(".ve-dh-prompt-hint").textContent, "Not enough Hope for this roll.");
  assert.equal(sheet.querySelector("[data-prompt='roll']").disabled, false);
  await fire(sheet.querySelector("[data-prompt='decline']"), "click");
  assert.deepEqual(answers, [null]);
  assert.equal(characterSheetFor("daggerheart").prompts["daggerheart-reaction"], renderReactionPrompt);
  scope.dispose();
});
