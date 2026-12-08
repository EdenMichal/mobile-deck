// The Daggerheart death move: the scar write around the 2.2.1 bug, each move's branches, the
// card, and settling Risk It All. Run: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { FakeCollection, fakeCharacter, fakeGame } from "./fixtures/daggerheart-character.mjs";
import { ACTOR_COMMANDS } from "../src/kernel/command-names.mjs";
import { daggerheartActorActions as actions } from "../src/foundry/systems/daggerheart/actor-actions.mjs";
import { blazeOfGloryEffect, pendingRiskAmount, postDeathMoveCard, writeScars } from "../src/foundry/systems/daggerheart/death-move.mjs";

const HOPE_BASE = 6;

/** A level-2 character with every Hit Point marked. Its update behaves like 2.2.1's: a non-zero
 * scar count throws a TypeError unless `system.system` is there, and the scar hook adds the clamped
 * Hope onto the Hope in the update, throwing when there is none. `fixed` models a repaired system. */
function setup({ scars = 0, hope = 5, level = 2, automation = {}, fixed = false, marked = true, hitPoints = 6, stress = 3 } = {}) {
  const log = [];
  const actor = fakeCharacter({ log });
  const system = actor.system;
  Object.assign(system, { scars, levelData: { level: { current: level, changed: level } } });
  system.resources.hope = { value: hope, max: HOPE_BASE - scars };
  system.resources.hitPoints = { value: marked ? hitPoints : 2, max: 6 };
  system.resources.stress = { value: stress, max: 6 };
  actor.statuses = new Set(marked ? ["deathMove"] : []);
  actor.effects = new FakeCollection();
  actor.update = async (changes) => {
    log.push({ update: { ...changes } });
    if (changes["system.scars"]) {
      if (!fixed && !Object.hasOwn(system, "system")) throw new TypeError("Cannot read properties of undefined (reading 'scars')");
      const diff = system.scars - changes["system.scars"];
      const newHope = Math.min(system.resources.hope.max + diff, system.resources.hope.value);
      if (newHope !== system.resources.hope.value) {
        if (!("system.resources.hope.value" in changes)) throw new TypeError("Cannot read properties of undefined (reading 'hope')");
        changes = { ...changes, "system.resources.hope.value": changes["system.resources.hope.value"] + newHope };
      }
    }
    for (const [path, value] of Object.entries(changes)) {
      const keys = path.split(".").slice(1);
      keys.slice(0, -1).reduce((node, key) => node[key], system)[keys.at(-1)] = value;
    }
    system.resources.hope.max = HOPE_BASE - system.scars;
    return actor;
  };
  actor.setDeathMoveDefeated = async (status) => { log.push({ defeated: status }); actor.statuses = new Set([status]); };
  actor.createEmbeddedDocuments = async (type, data) => { log.push({ create: type, data }); };
  actor.deleteEmbeddedDocuments = async (type, ids) => { log.push({ delete: type, ids }); };
  const game = fakeGame({ actors: [actor] });
  const settings = game.settings.get;
  game.settings.get = (scope, key) => key === "Automation"
    ? { ...settings(scope, key), deathMoveAutomation: { avoidDeath: true, riskItAll: true, blazeOfGlory: true, ...automation } } : settings(scope, key);
  globalThis.game = game;
  const messages = [];
  globalThis.ChatMessage = { create: async (data) => { messages.push(data); return data; }, getSpeaker: ({ actor: subject }) => ({ actor: subject.id }) };
  globalThis.foundry = { applications: { handlebars: { renderTemplate: async (path, data) => `<card ${path}>${data.title}: ${data.result}</card>` } } };
  const fates = [];
  const dice = { fate: 1, risk: null };
  globalThis.CONFIG = { Dice: { daggerheart: { FateRoll: { build: async (config) => { fates.push(config); return { roll: { fate: { dice: "d12", value: dice.fate, fateDie: "Hope" } } }; } } } } };
  const riskCalls = [];
  actor.diceRoll = async (config) => { riskCalls.push(config); return dice.risk ? { roll: dice.risk } : null; };
  const context = { assertCurrent() {} };
  const take = (move) => actions.handlers[ACTOR_COMMANDS.TAKE_DAGGERHEART_DEATH_MOVE](actor, { move }, context);
  const settle = (payload) => actions.handlers[ACTOR_COMMANDS.SETTLE_DAGGERHEART_RISK](actor, payload, context);
  return { actor, log, messages, fates, dice, riskCalls, take, settle };
}

const risk = ({ hope, fear }) => ({ isCritical: hope === fear, result: { duality: hope > fear ? 1 : hope < fear ? -1 : 0 }, hope: { value: hope }, fear: { value: fear } });
const updates = (log) => log.filter((entry) => entry.update).map((entry) => entry.update);
const refuses = (code) => (error) => error.code === code;

test.afterEach(() => { delete globalThis.ChatMessage; delete globalThis.foundry; delete globalThis.CONFIG; });

test("writeScars takes the plain update when the system accepts it", async () => {
  const { actor, log } = setup({ fixed: true, hope: 3 });
  await writeScars(actor, 1);
  assert.deepEqual(updates(log), [{ "system.scars": 1 }]);
  assert.equal(actor.system.scars, 1);
  assert.equal(Object.hasOwn(actor.system, "system"), false);
});

test("writeScars retries with the shim on 2.2.1's TypeError and removes it afterwards", async () => {
  const { actor, log } = setup({ hope: 3 });
  await writeScars(actor, 1);
  assert.deepEqual(updates(log), [{ "system.scars": 1 }, { "system.scars": 1 }]);
  assert.deepEqual([actor.system.scars, actor.system.resources.hope.value, actor.system.resources.hope.max], [1, 3, 5]);
  assert.equal(Object.hasOwn(actor.system, "system"), false);
});

test("writeScars sends Hope only when it must drop, and the hook's arithmetic lands it on the new maximum", async () => {
  // Hope 6 of 6: the first scar takes the maximum to 5, so Hope drops to 5.
  const full = setup({ hope: 6 });
  await writeScars(full.actor, 1);
  assert.deepEqual(updates(full.log).at(-1), { "system.scars": 1, "system.resources.hope.value": 0 });
  assert.deepEqual([full.actor.system.resources.hope.value, full.actor.system.resources.hope.max], [5, 5]);
  // Scars 1 to 2 with Hope at 5 of 5: 4 of 4.
  const second = setup({ scars: 1, hope: 5 });
  await writeScars(second.actor, 2);
  assert.deepEqual([second.actor.system.resources.hope.value, second.actor.system.resources.hope.max], [4, 4]);
  // Hope 4 of 6: nothing to drop.
  const low = setup({ hope: 4 });
  await writeScars(low.actor, 1);
  assert.deepEqual(updates(low.log).at(-1), { "system.scars": 1 });
});

test("writeScars removes the shim even when the retried update fails, and passes other errors on", async () => {
  const { actor } = setup();
  let calls = 0;
  actor.update = async () => { calls += 1; throw calls === 1 ? new TypeError("reading 'scars'") : new Error("socket closed"); };
  await assert.rejects(writeScars(actor, 1), /socket closed/u);
  assert.equal(Object.hasOwn(actor.system, "system"), false);
  actor.update = async () => { throw new Error("permission denied"); };
  await assert.rejects(writeScars(actor, 1), /permission denied/u);
  assert.equal(calls, 2, "a plain error is not retried");
});

test("writeScars fails loudly when the scar did not land", async () => {
  const { actor } = setup({ fixed: true });
  actor.update = async () => actor;
  await assert.rejects(writeScars(actor, 1), (error) => error.code === "COMMAND_FAILED" && /Foundry sheet/u.test(error.message));
});

test("a death move is refused while one is not available", async () => {
  const { take, log } = setup({ marked: false });
  await assert.rejects(take("avoidDeath"), refuses("INVALID_STATE"));
  await assert.rejects(setup().take("jump"), refuses("INVALID_INPUT"));
  assert.deepEqual(log, []);
});

test("Avoid Death above the level: no scar, Unconscious, and the card", async () => {
  const { take, log, dice, fates, messages, actor } = setup({ level: 2 });
  dice.fate = 5;
  const result = await take("avoidDeath");
  assert.deepEqual(result, { move: "avoidDeath", die: 5, fear: null, critical: false, clear: 0, outcome: "noScar", result: "You have avoided a new scar." });
  assert.deepEqual([fates[0].fateType, fates[0].dialog, fates[0].source], ["Hope", { configure: false }, { actor: actor.uuid }]);
  assert.deepEqual(log.filter((entry) => entry.defeated), [{ defeated: "unconscious" }]);
  assert.equal(updates(log).length, 0);
  assert.equal(messages.length, 1);
  assert.match(messages[0].content, /deathMove\.hbs>Avoid Death: You have avoided a new scar\./u);
  assert.deepEqual(messages[0].speaker, { actor: "hero" });
});

test("Avoid Death at or under the level: a scar through the shim, Unconscious", async () => {
  const { take, log, dice, actor } = setup({ level: 2, hope: 5 });
  dice.fate = 2;
  const result = await take("avoidDeath");
  assert.deepEqual([result.outcome, result.result], ["scar", "You gained a scar."]);
  assert.deepEqual([actor.system.scars, actor.system.resources.hope.max, actor.system.resources.hope.value], [1, 5, 5]);
  assert.deepEqual(log.filter((entry) => entry.defeated), [{ defeated: "unconscious" }]);
  assert.equal(Object.hasOwn(actor.system, "system"), false);
});

test("Avoid Death that crosses out the last Hope slot ends the journey, by the rulebook", async () => {
  // Five scars: one Hope slot left. The system's own check would have ended it at the third.
  const { take, log, dice } = setup({ scars: 5, hope: 1 });
  dice.fate = 1;
  const result = await take("avoidDeath");
  assert.equal(result.outcome, "journeysEnd");
  assert.match(result.result, /6 Scars/u);
  assert.deepEqual(log.filter((entry) => entry.defeated), [{ defeated: "dead" }]);
  // The third scar on six Hope is only a scar.
  const third = setup({ scars: 2, hope: 4 });
  third.dice.fate = 1;
  assert.equal((await third.take("avoidDeath")).outcome, "scar");
});

test("Risk It All rolls a reaction with no resources, and each branch does what the rules say", async () => {
  const critical = setup();
  critical.dice.risk = risk({ hope: 7, fear: 7 });
  assert.deepEqual(await critical.take("riskItAll"), { move: "riskItAll", die: 7, fear: 7, critical: true, clear: 0, outcome: "cleared", result: "Critical Rolled, clearing all marked Stress and Hit Points." });
  assert.deepEqual(critical.riskCalls[0].skips, { resources: true, triggers: true, reaction: true });
  assert.deepEqual([critical.riskCalls[0].actionType, critical.riskCalls[0].dialog], ["reaction", { configure: false }]);
  assert.deepEqual(updates(critical.log), [{ "system.resources.hitPoints.value": 0, "system.resources.stress.value": 0 }]);

  const covering = setup({ stress: 3 });
  covering.dice.risk = risk({ hope: 10, fear: 4 });
  assert.equal((await covering.take("riskItAll")).outcome, "cleared", "Hope 10 covers 6 Hit Points and 3 Stress");

  const partial = setup({ stress: 3 });
  partial.dice.risk = risk({ hope: 5, fear: 2 });
  const chosen = await partial.take("riskItAll");
  assert.deepEqual([chosen.outcome, chosen.clear, chosen.result], ["choose", 5, "The hope die rolled higher, clear up to 5 Stress And Hit Points."]);
  assert.equal(pendingRiskAmount(partial.actor), 5);
  assert.deepEqual(updates(partial.log), []);

  const fear = setup();
  fear.dice.risk = risk({ hope: 2, fear: 9 });
  assert.equal((await fear.take("riskItAll")).outcome, "dead");
  assert.deepEqual(fear.log.filter((entry) => entry.defeated), [{ defeated: "dead" }]);
});

test("settling Risk It All writes the split once, within the die and the marks", async () => {
  const { take, settle, dice, log, actor } = setup({ stress: 3 });
  dice.risk = risk({ hope: 5, fear: 2 });
  await take("riskItAll");
  await assert.rejects(settle({ hitPoints: 4, stress: 2 }), refuses("INVALID_INPUT"), "over the die");
  await assert.rejects(settle({ hitPoints: 1, stress: 4 }), refuses("INVALID_INPUT"), "more Stress than is marked");
  await assert.rejects(settle({ hitPoints: -1, stress: 2 }), refuses("INVALID_INPUT"));
  assert.deepEqual(await settle({ hitPoints: 3, stress: 2 }), { hitPoints: 3, stress: 2 });
  assert.deepEqual(updates(log), [{ "system.resources.hitPoints.value": 3, "system.resources.stress.value": 1 }]);
  assert.equal(pendingRiskAmount(actor), 0);
  await assert.rejects(settle({ hitPoints: 1, stress: 0 }), refuses("INVALID_STATE"), "only once");
});

test("Blaze of Glory adds the guaranteed-critical effect and the character dies", async () => {
  const { take, log } = setup();
  const result = await take("blazeOfGlory");
  assert.deepEqual([result.outcome, result.result], ["blaze", "Blaze of Glory Effect Added!"]);
  assert.deepEqual(log.filter((entry) => entry.create), [{ create: "ActiveEffect", data: [blazeOfGloryEffect()] }]);
  assert.deepEqual(blazeOfGloryEffect().changes, [{ key: "system.rules.roll.guaranteedCritical", mode: 2, value: "true" }]);
  assert.deepEqual(log.filter((entry) => entry.defeated), [{ defeated: "dead" }]);
});

test("with a move's automation off only the roll and the card happen", async () => {
  const avoid = setup({ automation: { avoidDeath: false } });
  avoid.dice.fate = 1;
  assert.deepEqual(await avoid.take("avoidDeath"), { move: "avoidDeath", die: 1, fear: null, critical: false, clear: 0, outcome: "rolled", result: "" });
  const riskOff = setup({ automation: { riskItAll: false } });
  riskOff.dice.risk = risk({ hope: 2, fear: 9 });
  assert.equal((await riskOff.take("riskItAll")).outcome, "rolled");
  const blaze = setup({ automation: { blazeOfGlory: false } });
  assert.equal((await blaze.take("blazeOfGlory")).outcome, "rolled");
  for (const run of [avoid, riskOff, blaze]) {
    assert.deepEqual(run.log, []);
    assert.equal(run.messages.length, 1);
  }
});

test("a refused roll makes no move and posts nothing", async () => {
  const { take, messages, log } = setup();
  assert.equal(await take("riskItAll"), null);
  assert.deepEqual([messages, log], [[], []]);
});

test("the card falls back to a plain message when the template does not render", async () => {
  const { actor, messages } = setup();
  globalThis.foundry.applications.handlebars.renderTemplate = async () => { throw new Error("missing template"); };
  await postDeathMoveCard(actor, "riskItAll", "The fear die <rolled> higher.");
  assert.equal(messages[0].content, "<p><strong>Risk It All</strong></p><p>The fear die &lt;rolled&gt; higher.</p>");
  assert.equal(messages[0].title, "Death Move");
});
