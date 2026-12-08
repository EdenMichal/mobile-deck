// A system without initiative or a turn order describes its combat through the optional
// integration.combat adapter. Systems that omit it keep today's records. Run: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";

// The smallest DOM the combat presenter touches: elements with classes, attributes, children and listeners.
class FakeNode {}
class FakeElement extends FakeNode {
  constructor(tag) {
    super();
    this.tagName = tag.toUpperCase();
    this.attributes = {};
    this.children = [];
    this.dataset = {};
    this.style = {};
    this.className = "";
    this.textContent = "";
    this.hidden = false;
    const element = this;
    this.classList = {
      toggle(name, force) {
        const names = new Set(element.className.split(/\s+/u).filter(Boolean));
        const on = force ?? !names.has(name);
        if (on) names.add(name); else names.delete(name);
        element.className = [...names].join(" ");
        return on;
      },
      add(name) { this.toggle(name, true); },
      remove(name) { this.toggle(name, false); },
      contains: (name) => element.className.split(/\s+/u).includes(name)
    };
  }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return this.attributes[name] ?? null; }
  removeAttribute(name) { delete this.attributes[name]; }
  append(...nodes) { this.children.push(...nodes); }
  addEventListener() {}
  querySelector(selector) { return withClass(this, selector.slice(1))[0] ?? null; }
}
globalThis.Node ??= FakeNode;
globalThis.document ??= { createElement: (tag) => new FakeElement(tag), createTextNode: (text) => ({ text }) };

// Every descendant carrying the class, in document order.
function withClass(root, name) {
  const found = [];
  for (const child of root.children ?? []) {
    if (child.classList?.contains(name)) found.push(child);
    found.push(...withClass(child, name));
  }
  return found;
}

const { createFoundryCombatGateway } = await import("../src/foundry/combat-gateway.mjs");
const { dnd5eIntegration } = await import("../src/foundry/systems/dnd5e/integration.mjs");
const { pf2eIntegration } = await import("../src/foundry/systems/pf2e/integration.mjs");
const { combatPresentation, currentFirstCombatants } = await import("../src/features/combat/model.mjs");
const { renderCombat, renderGmCombatControls, renderSceneCombatCarousel } = await import("../src/features/combat/presenter.mjs");

const scope = { listen() {}, own() {}, disposed: false };
const spotlight = Object.freeze({ usesInitiative: false, turnControls: "spotlight", showsRound: false });

/** A scene-linked combat whose `combatant` follows Foundry: null while it is nobody's turn. */
function fakeCombat({ started = true, round = started ? 1 : 0, turn = 0 } = {}) {
  const combatants = [
    { id: "c1", actorId: "hero", name: "Hero", initiative: 17, isOwner: true, visible: true, players: [] },
    { id: "c2", actorId: "goblin", name: "Goblin", initiative: null, isOwner: true, isNPC: true, visible: true, players: [] }
  ];
  const calls = [];
  return {
    id: "combat1", active: true, started, round, turn, scene: { id: "sceneA" },
    combatants, turns: combatants, combatant: Number.isInteger(turn) ? combatants[turn] ?? null : null,
    calls,
    canUserModify: () => true,
    async startCombat() { calls.push("startCombat"); },
    async rollAll() { calls.push("rollAll"); },
    async rollNPC() { calls.push("rollNPC"); },
    async rollInitiative() { calls.push("rollInitiative"); },
    async previousTurn() { calls.push("previousTurn"); },
    async nextTurn() { calls.push("nextTurn"); }
  };
}

function gatewayFor(combat, systemIntegration, { isGM = false } = {}) {
  const game = { combat: null, combats: combat ? [combat] : [], user: { id: "user1", isGM }, world: { id: "world1" }, scenes: { current: undefined } };
  return createFoundryCombatGateway({
    getGame: () => game,
    getCanvas: () => ({ ready: false, scene: null }),
    isMobileActive: () => true,
    getLifecycleToken: () => "life1",
    systemIntegration
  });
}

const gmExpectation = (controls) => ({
  worldId: "world1", userId: "user1", connectionGeneration: 0, lifecycleToken: "life1",
  combatId: controls.combatId, combatInstanceRevision: controls.combatInstanceRevision,
  round: controls.round, turn: controls.turn, currentCombatantId: controls.currentCombatantId
});

const heroRecord = (current, extra = {}) => ({
  id: "c1", sceneId: "sceneA", actorId: "hero", tokenId: "", name: "Hero", img: "", initiative: 17,
  current, defeated: false, owned: true, canRollInitiative: false, canFocus: false, canTarget: false, ...extra
});
const goblinRecord = (current, extra = {}) => ({
  id: "c2", sceneId: "sceneA", actorId: "goblin", tokenId: "", name: "Goblin", img: "", initiative: null,
  current, defeated: false, owned: true, canRollInitiative: true, canFocus: false, canTarget: false, ...extra
});
const nothingSpent = (round) => ({ turnEconomy: { round, used: { action: false, bonus: false, reaction: false } } });

test("systems without a combat adapter publish the same combat record as before", () => {
  const expected = {
    id: "combat1", instanceRevision: 1, sceneId: "sceneA", currentScene: false, started: true, round: 1, turn: 0,
    currentCombatantId: "c1", initiativeDecimals: 0, canEndTurn: false,
    // The goblin has not acted yet, so its own turn last began the round before.
    combatants: [heroRecord(true, nothingSpent(1)), goblinRecord(false, nothingSpent(0))]
  };
  for (const integration of [{ initiativeDecimals: () => 0 }, dnd5eIntegration, pf2eIntegration]) {
    const snapshot = gatewayFor(fakeCombat(), integration).snapshot();
    // Compare the serialized text so an added or reordered key fails too.
    assert.equal(JSON.stringify(snapshot), JSON.stringify(expected));
  }
});

test("without an adapter a combat that has not started still reads a null turn as the first combatant", () => {
  const expected = {
    id: "combat1", instanceRevision: 1, sceneId: "sceneA", currentScene: false, started: false, round: 0, turn: 0,
    currentCombatantId: "c1", initiativeDecimals: 0, canEndTurn: false,
    combatants: [heroRecord(true), goblinRecord(false)]
  };
  for (const integration of [dnd5eIntegration, pf2eIntegration]) {
    const gateway = gatewayFor(fakeCombat({ started: false, turn: null }), integration, { isGM: true });
    assert.equal(JSON.stringify(gateway.snapshot()), JSON.stringify(expected));
    assert.equal(JSON.stringify(gateway.controlsSnapshot()), JSON.stringify({
      isGM: true, combatId: "combat1", sceneId: "sceneA", combatInstanceRevision: 1, started: false, round: 0, turn: null,
      currentCombatantId: "c1", canStart: true, canRollAll: true, canRollNPCs: true, canEnd: false, canPrevious: false, canNext: false
    }));
  }
});

test("a spotlight system with nobody in the spotlight has no current combatant", () => {
  const combat = fakeCombat({ turn: null });
  const gateway = gatewayFor(combat, { initiativeDecimals: () => 0, combat: spotlight }, { isGM: true });
  const snapshot = gateway.snapshot();
  assert.equal(snapshot.currentCombatantId, "");
  assert.equal(snapshot.turn, null);
  assert.deepEqual(snapshot.combatants.map((entry) => entry.current), [false, false]);
  assert.equal(snapshot.usesInitiative, false);
  assert.equal(snapshot.turnControls, "spotlight");
  assert.equal(snapshot.showsRound, false);
  assert.equal(snapshot.canEndTurn, false);
  assert.deepEqual(snapshot.combatants.map((entry) => entry.initiative), [null, null]);
  assert.deepEqual(snapshot.combatants.map((entry) => entry.canRollInitiative), [false, false]);

  const controls = gateway.controlsSnapshot();
  assert.equal(controls.currentCombatantId, "");
  assert.equal(controls.turn, null);
  assert.deepEqual([controls.usesInitiative, controls.turnControls, controls.showsRound], [false, "spotlight", false]);
  assert.deepEqual([controls.canRollAll, controls.canRollNPCs, controls.canPrevious, controls.canNext], [false, false, false, false]);
});

test("a spotlight system still reports the combatant Foundry says is current", () => {
  const snapshot = gatewayFor(fakeCombat({ turn: 1 }), { initiativeDecimals: () => 0, combat: spotlight }).snapshot();
  assert.equal(snapshot.currentCombatantId, "c2");
  assert.equal(snapshot.turn, 1);
  assert.deepEqual(snapshot.combatants.map((entry) => entry.current), [false, true]);
});

test("the adapter can name the current combatant and add fields to each row", () => {
  const seen = [];
  const adapter = {
    currentCombatantId: (combat) => combat.turns[1].id,
    combatantFields: (combatant, user) => { seen.push(user.id); return { spotlightRequested: combatant.id === "c1", id: "ignored" }; }
  };
  const gateway = gatewayFor(fakeCombat({ turn: null }), { initiativeDecimals: () => 0, combat: adapter }, { isGM: true });
  const snapshot = gateway.snapshot();
  assert.equal(snapshot.currentCombatantId, "c2");
  assert.equal(gateway.controlsSnapshot().currentCombatantId, "c2");
  assert.deepEqual(snapshot.combatants.map((entry) => entry.current), [false, true]);
  assert.deepEqual(snapshot.combatants.map((entry) => entry.spotlightRequested), [true, false]);
  assert.deepEqual(snapshot.combatants.map((entry) => entry.id), ["c1", "c2"], "shared fields win over the adapter's");
  assert.deepEqual(seen, ["user1", "user1"]);
  // Defaults stay unsaid, so the record only grows when a system differs.
  for (const key of ["usesInitiative", "turnControls", "showsRound"]) assert.equal(Object.hasOwn(snapshot, key), false);
});

test("the adapter's combat, combatant and control fields reach the records, and nobody else's do", () => {
  const seen = [];
  const adapter = {
    ...spotlight,
    combatFields: (combat, game) => { seen.push(["combat", combat.id, game.user.id]); return { spotlight: { holderId: "c1" }, id: "ignored" }; },
    combatantFields: (combatant, user, combat) => { seen.push(["combatant", combatant.id, combat?.id]); return { spotlightRequestOrder: combatant.id === "c2" ? 1 : 0 }; },
    controlFields: (combat, game) => { seen.push(["controls", combat?.id ?? null, game.user.isGM]); return { canGiveSpotlight: Boolean(combat), isGM: "ignored" }; }
  };
  const gateway = gatewayFor(fakeCombat(), { initiativeDecimals: () => 0, combat: adapter }, { isGM: true });
  const snapshot = gateway.snapshot();
  assert.deepEqual(snapshot.spotlight, { holderId: "c1" });
  assert.equal(snapshot.id, "combat1", "shared fields win over the adapter's");
  assert.deepEqual(snapshot.combatants.map((entry) => entry.spotlightRequestOrder), [0, 1]);
  const controls = gateway.controlsSnapshot();
  assert.equal(controls.canGiveSpotlight, true);
  assert.equal(controls.isGM, true);
  assert.deepEqual(seen, [["combatant", "c1", "combat1"], ["combatant", "c2", "combat1"], ["combat", "combat1", "user1"], ["controls", "combat1", true]]);

  // With no combat the control hook still runs, and says so with a null combat.
  const empty = gatewayFor(null, { initiativeDecimals: () => 0, combat: adapter }, { isGM: true });
  assert.equal(empty.snapshot(), null);
  assert.equal(empty.controlsSnapshot().canGiveSpotlight, false);

  // dnd5e and pf2e define none of these, so neither record grows.
  for (const integration of [dnd5eIntegration, pf2eIntegration]) {
    const native = gatewayFor(fakeCombat(), integration, { isGM: true });
    for (const key of ["spotlight", "canGiveSpotlight", "canClearSpotlight"]) {
      assert.equal(Object.hasOwn(native.snapshot(), key), false, key);
      assert.equal(Object.hasOwn(native.controlsSnapshot(), key), false, key);
    }
    for (const row of native.snapshot().combatants) {
      for (const key of ["spotlightRequested", "spotlightRequestOrder", "canRequestSpotlight", "actionTokens"]) assert.equal(Object.hasOwn(row, key), false, key);
    }
  }
});

test("the gateway refuses initiative and turn-order actions a spotlight system does not have", async () => {
  const unavailable = { name: "CombatError", code: "CAPABILITY_UNAVAILABLE" };
  const before = fakeCombat({ started: false, turn: null });
  const waiting = gatewayFor(before, { initiativeDecimals: () => 0, combat: spotlight }, { isGM: true });
  const session = { worldId: "world1", userId: "user1", connectionGeneration: 0 };
  await assert.rejects(waiting.rollInitiative({ combatId: "combat1", combatantId: "c2" }, session), unavailable);
  await assert.rejects(waiting.rollAllInitiative(gmExpectation(waiting.controlsSnapshot())), unavailable);
  await assert.rejects(waiting.rollNPCInitiative(gmExpectation(waiting.controlsSnapshot())), unavailable);
  await waiting.startCombat(gmExpectation(waiting.controlsSnapshot()));
  assert.deepEqual(before.calls, ["startCombat"]);

  const running = fakeCombat({ turn: 0 });
  const started = gatewayFor(running, { initiativeDecimals: () => 0, combat: spotlight }, { isGM: true });
  await assert.rejects(started.endTurn({ combatId: "combat1", ...session }), unavailable);
  await assert.rejects(started.previousTurn(gmExpectation(started.controlsSnapshot())), unavailable);
  await assert.rejects(started.nextTurn(gmExpectation(started.controlsSnapshot())), unavailable);
  assert.deepEqual(running.calls, []);
});

test("the turn-order actions still reach Foundry for systems without an adapter", async () => {
  const combat = fakeCombat({ turn: 0 });
  const gateway = gatewayFor(combat, dnd5eIntegration, { isGM: true });
  await gateway.nextTurn(gmExpectation(gateway.controlsSnapshot()));
  await gateway.rollInitiative({ combatId: "combat1", combatantId: "c2" }, { worldId: "world1", userId: "user1", connectionGeneration: 0 });
  assert.deepEqual(combat.calls, ["nextTurn", "rollInitiative"]);
});

test("the presentation flags default to Foundry's turn order", () => {
  assert.deepEqual({ ...combatPresentation({}) }, { usesInitiative: true, turnOrderControls: true, showsRound: true });
  assert.deepEqual({ ...combatPresentation(null) }, { usesInitiative: true, turnOrderControls: true, showsRound: true });
  assert.deepEqual({ ...combatPresentation(spotlight) }, { usesInitiative: false, turnOrderControls: false, showsRound: false });
  const combatants = [{ id: "c1", current: false }, { id: "c2", current: false }];
  assert.deepEqual(currentFirstCombatants({ currentCombatantId: "", combatants }).map((entry) => entry.id), ["c1", "c2"], "nobody current keeps the published order");
});

test("the Combat tab drops the round, initiative and End Turn for a spotlight system", () => {
  const records = (integration) => {
    const snapshot = gatewayFor(fakeCombat(), integration, { isGM: true }).snapshot();
    return renderCombat({ state: { snapshot: { combat: snapshot } }, commands: {}, scope });
  };
  const count = (screen, name) => withClass(screen, name).length;
  const native = records(dnd5eIntegration);
  assert.deepEqual(
    ["ve-combat-round", "ve-combat-end-turn", "ve-combat-initiative", "ve-combat-roll-initiative"].map((name) => count(native, name)),
    [1, 1, 2, 1]
  );
  const spot = records({ initiativeDecimals: () => 0, combat: spotlight });
  assert.deepEqual(
    ["ve-combat-round", "ve-combat-end-turn", "ve-combat-initiative", "ve-combat-roll-initiative"].map((name) => count(spot, name)),
    [0, 0, 0, 0]
  );
  assert.equal(count(spot, "ve-combat-name"), 2, "the rows themselves stay");
});

test("the GM controls keep only Start and End Combat for a spotlight system", () => {
  const classes = (integration, started) => {
    const controls = gatewayFor(fakeCombat({ started, turn: started ? 0 : null }), integration, { isGM: true }).controlsSnapshot();
    return withClass(renderGmCombatControls({ controls, commands: {}, scope }), "ve-gm-combat-control").map((button) => button.className.split(" ").at(-1));
  };
  assert.deepEqual(classes(dnd5eIntegration, false), ["ve-gm-combat-roll-all", "ve-gm-combat-center", "ve-gm-combat-roll-npcs"]);
  assert.deepEqual(classes(dnd5eIntegration, true), ["ve-gm-combat-previous", "ve-gm-combat-center", "ve-gm-combat-next"]);
  const integration = { initiativeDecimals: () => 0, combat: spotlight };
  assert.deepEqual(classes(integration, false), ["ve-gm-combat-center"]);
  assert.deepEqual(classes(integration, true), ["ve-gm-combat-center"]);
});

test("the Scene carousel keeps its collapse control but drops the round, initiative and End Turn", () => {
  const carousel = (integration) => {
    const snapshot = gatewayFor(fakeCombat(), integration, { isGM: true }).snapshot();
    return renderSceneCombatCarousel({ combat: snapshot, commands: {}, scope });
  };
  const count = (root, name) => withClass(root, name).length;
  const native = carousel(dnd5eIntegration);
  assert.deepEqual(
    ["ve-scene-combat-round", "ve-scene-combat-round-value", "ve-scene-combat-end-turn", "ve-scene-combatant"].map((name) => count(native, name)),
    [1, 1, 1, 2]
  );
  assert.equal(native.getAttribute("aria-label"), "Round 1 combat turn order");
  assert.equal(withClass(native, "ve-scene-combatant")[0].children.filter((child) => child.tagName === "STRONG").length, 1);

  const spot = carousel({ initiativeDecimals: () => 0, combat: spotlight });
  assert.deepEqual(
    ["ve-scene-combat-round", "ve-scene-combat-round-value", "ve-scene-combat-round-label", "ve-scene-combat-round-chevron", "ve-scene-combat-end-turn", "ve-scene-combatant"].map((name) => count(spot, name)),
    [1, 0, 0, 1, 0, 2]
  );
  assert.equal(spot.getAttribute("aria-label"), "Combat turn order");
  assert.equal(withClass(spot, "ve-scene-combat-round")[0].getAttribute("title"), null);
  assert.equal(withClass(spot, "ve-scene-combatant")[0].children.filter((child) => child.tagName === "STRONG").length, 0);
});
