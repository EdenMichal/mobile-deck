// The Daggerheart chat guards: which controls they stop, only with no canvas and Mobile Deck active,
// and what an inline roll button rolls instead. Run: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { createScope } from "./fixtures/fake-dom.mjs";
import { fakeCharacter } from "./fixtures/daggerheart-character.mjs";
import { createDaggerheartChatGuards, dualityButtonRoll } from "../src/foundry/systems/daggerheart/chat-guards.mjs";

// An element that answers closest() for class selectors along its parent chain.
function element(classes, { parent = null, dataset = {} } = {}) {
  const list = new Set(classes.split(" ").filter(Boolean));
  const self = {
    parent, dataset,
    classList: { contains: (name) => list.has(name) },
    closest(selector) {
      const wanted = selector.split(",").map((part) => part.trim().replace(/^\./u, ""));
      for (let node = self; node; node = node.parent) if (wanted.some((name) => node.classList.contains(name))) return node;
      return null;
    }
  };
  return self;
}

function setup({ active = true, canvas = { ready: false }, actor = fakeCharacter(), selected = "Actor.hero", enabled = true } = {}) {
  const listeners = new Map();
  const document = {
    addEventListener: (type, handler, options) => listeners.set(type, { handler, options }),
    removeEventListener: (type) => listeners.delete(type)
  };
  const notices = [];
  const rolls = [];
  const fates = [];
  const guards = createDaggerheartChatGuards({
    getDocument: () => document, getCanvas: () => canvas, isActive: () => active, selectedActorUuid: () => selected,
    resolveUuid: (uuid) => uuid === "Actor.hero" ? actor : null,
    notify: (message) => notices.push(message),
    duality: async (subject, request) => { rolls.push([subject, request]); },
    fate: async (subject, request) => { fates.push([subject, request]); },
    report() {},
    enabled
  });
  const scope = createScope();
  const installed = guards.install(scope);
  // Dispatch to the document's capture listener and report whether it stopped the event.
  const dispatch = (type, target) => {
    const event = { type, target, stopped: false, prevented: false, stopPropagation() { this.stopped = true; }, preventDefault() { this.prevented = true; } };
    listeners.get(type)?.handler(event);
    return event;
  };
  return { installed, listeners, scope, dispatch, notices, rolls, fates, actor };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

test("the guards listen in the capture phase for the life of the scope, and not at all when switched off", () => {
  const { installed, listeners, scope } = setup();
  assert.equal(installed, true);
  assert.deepEqual([...listeners.keys()].sort(), ["click", "mouseenter", "mouseleave", "pointerout", "pointerover"]);
  assert.ok([...listeners.values()].every((entry) => entry.options.capture === true));
  scope.dispose();
  assert.equal(listeners.size, 0);
  assert.equal(setup({ enabled: false }).installed, false);
});

test("target rows are stopped on hover, pointer-out and click, and nothing else happens", () => {
  const { dispatch, notices, rolls } = setup();
  const row = element("roll-target");
  const name = element("target-name", { parent: element("token-target-container", { dataset: { token: "t1" } }) });
  for (const type of ["mouseenter", "mouseleave", "click"]) assert.equal(dispatch(type, row).stopped, true, type);
  for (const type of ["pointerover", "pointerout", "click"]) assert.equal(dispatch(type, name).stopped, true, type);
  assert.deepEqual([notices, rolls], [[], []]);
  assert.equal(dispatch("click", element("chat-message")).stopped, false);
});

test("buttons that need tokens on a scene are stopped with a notice", () => {
  const { dispatch, notices } = setup();
  for (const classes of ["target-save", "button-target-selection", "action-areas"]) {
    const event = dispatch("click", element("fa-dice", { parent: element(classes, { parent: element("roll-target") }) }));
    assert.deepEqual([event.stopped, event.prevented], [true, true], classes);
  }
  assert.deepEqual(notices, ["This needs the scene.", "This needs the scene.", "This needs the scene."]);
  // Hovering one only stops it as part of its row.
  assert.equal(dispatch("pointerover", element("target-save")).stopped, false);
});

test("with a canvas, or with Mobile Deck off, every control is left to the system", () => {
  for (const options of [{ canvas: { ready: true } }, { active: false }]) {
    const { dispatch, notices, rolls } = setup(options);
    for (const classes of ["roll-target", "target-save", "duality-roll-button", "fate-roll-button"]) {
      assert.equal(dispatch("click", element(classes, { dataset: { trait: "agility" } })).stopped, false, classes);
    }
    assert.deepEqual([notices, rolls], [[], []]);
  }
});

test("Mobile Deck's own inert copies in the action card are left alone", () => {
  const { dispatch, rolls } = setup();
  assert.equal(dispatch("click", element("duality-roll-button ve-dh-inert", { dataset: { trait: "agility" } })).stopped, false);
  assert.deepEqual(rolls, []);
});

test("an inline duality button rolls for the selected character with its dataset", async () => {
  const { dispatch, rolls, notices, actor } = setup();
  const button = element("duality-roll-button", { dataset: { trait: "agility", difficulty: "12", advantage: "1", reaction: "false", title: "Agility Roll" } });
  const event = dispatch("click", element("fa-circle-half-stroke", { parent: button }));
  await settle();
  assert.deepEqual([event.stopped, event.prevented], [true, true]);
  assert.equal(rolls.length, 1);
  assert.equal(rolls[0][0], actor);
  assert.deepEqual(rolls[0][1], { trait: "agility", difficulty: 12, advantage: 1, reaction: false, title: "Agility Roll" });
  assert.deepEqual(notices, []);
});

test("a duality button with no trait, or with no character selected, is stopped with a notice", async () => {
  const plain = setup();
  plain.dispatch("click", element("duality-roll-button", { dataset: { reaction: "true" } }));
  const nobody = setup({ selected: "" });
  nobody.dispatch("click", element("duality-roll-button", { dataset: { trait: "agility" } }));
  const notMine = setup();
  notMine.actor.isOwner = false;
  notMine.dispatch("click", element("duality-roll-button", { dataset: { trait: "agility" } }));
  await settle();
  for (const { rolls, notices } of [plain, nobody, notMine]) assert.deepEqual([rolls, notices], [[], ["Roll this from your sheet."]]);
});

test("an inline fate button makes a fate roll with its type", async () => {
  const { dispatch, fates, actor } = setup();
  const event = dispatch("click", element("fate-roll-button", { dataset: { fatetype: "Fear", title: "Fate Roll", label: "Fear" } }));
  await settle();
  assert.equal(event.stopped, true);
  assert.deepEqual(fates, [[actor, { fateType: "Fear", title: "Fate Roll", headerTitle: "Fear" }]]);
});

test("the duality dataset is read the way the system writes it", () => {
  assert.deepEqual(dualityButtonRoll({ trait: "Knowledge", difficulty: "15", disadvantage: "true", reaction: "true", title: " Know " }),
    { trait: "knowledge", difficulty: 15, advantage: -1, reaction: true, title: "Know" });
  assert.deepEqual(dualityButtonRoll({ trait: "luck", difficulty: "hard", advantage: "true" }),
    { trait: "", difficulty: null, advantage: 1, reaction: false, title: "" });
  assert.deepEqual(dualityButtonRoll({ advantage: "-1" }).advantage, -1);
  assert.deepEqual(dualityButtonRoll().advantage, 0);
});

test("rollFate builds the system's fate roll with no dialog and returns the die", async () => {
  const { rollFate } = await import("../src/foundry/systems/daggerheart/trait-roll.mjs");
  const configs = [];
  globalThis.CONFIG = { Dice: { daggerheart: { FateRoll: { async build(config) {
    configs.push(config);
    return { ...config, roll: { fate: { dice: "d12", value: 4, fateDie: config.fateType } } };
  } } } } };
  try {
    assert.deepEqual(await rollFate(fakeCharacter(), { fateType: "hope", title: "Avoid Death" }), { dice: "d12", value: 4, fateDie: "Hope" });
    assert.deepEqual({ ...configs[0], event: null }, {
      event: null, title: "Avoid Death", headerTitle: "Hope", roll: {}, hasRoll: true, fateType: "Hope", skips: { reaction: true },
      dialog: { configure: false }, data: { experiences: {}, traits: {}, fateType: "Hope" }, source: { actor: "Actor.hero" }
    });
    await rollFate(null, { fateType: "Fear" });
    assert.equal(configs[1].source.actor, null);
    await assert.rejects(rollFate(null, { fateType: "Luck" }), (error) => error.code === "INVALID_INPUT");
  } finally { delete globalThis.CONFIG; }
});
