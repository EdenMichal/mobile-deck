// A game system is one entry on each side: its integration (gateway side) and its
// character sheet (feature side). Unknown systems are refused the same way as before. Run: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";

// The smallest DOM the unsupported and unselected character screens touch.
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
  replaceChildren(...nodes) { this.children = [...nodes]; }
  addEventListener() {}
  querySelector() { return null; }
  querySelectorAll() { return []; }
}
globalThis.Node ??= FakeNode;
globalThis.document ??= { createElement: (tag) => new FakeElement(tag), createTextNode: (text) => ({ text }) };

const { SYSTEM_INTEGRATIONS, selectSystemIntegration } = await import("../src/foundry/system-integration.mjs");
const { dnd5eIntegration } = await import("../src/foundry/systems/dnd5e/integration.mjs");
const { pf2eIntegration } = await import("../src/foundry/systems/pf2e/integration.mjs");
const { daggerheartIntegration } = await import("../src/foundry/systems/daggerheart/integration.mjs");
const { CHARACTER_SHEETS, characterSheetFor } = await import("../src/features/characters/system-sheets.mjs");
const routed = await import("../src/features/characters/presenter.mjs");
const dnd5ePresenter = await import("../src/features/characters/systems/dnd5e/presenter.mjs");
const { renderPf2eCharacters } = await import("../src/features/characters/systems/pf2e/presenter.mjs");
const { renderDaggerheartCharacters } = await import("../src/features/characters/systems/daggerheart/presenter.mjs");
const { characterBackTab } = await import("../src/ui/ve-back-dispatcher.mjs");

const scope = { listen() {}, own() {}, child() { return scope; }, dispose() {}, disposed: false };
const unknownIds = ["starfinder", "", "DND5E", "constructor", "toString", "__proto__", undefined, null, 5];

test("the gateway side lists exactly the supported systems", () => {
  assert.deepEqual(SYSTEM_INTEGRATIONS.map((integration) => integration.id), ["dnd5e", "pf2e", "daggerheart"]);
  assert.ok(Object.isFrozen(SYSTEM_INTEGRATIONS));
  assert.equal(selectSystemIntegration("dnd5e"), dnd5eIntegration);
  assert.equal(selectSystemIntegration("pf2e"), pf2eIntegration);
  assert.equal(selectSystemIntegration("daggerheart"), daggerheartIntegration);
});

test("an unknown system is still refused with UNSUPPORTED_SYSTEM", () => {
  for (const id of unknownIds) {
    assert.throws(() => selectSystemIntegration(id), {
      name: "CommandError", code: "UNSUPPORTED_SYSTEM", message: "Mobile Deck does not support this world's game system."
    }, String(id));
  }
});

test("the feature side has one sheet for every supported system", () => {
  assert.deepEqual(Object.keys(CHARACTER_SHEETS), SYSTEM_INTEGRATIONS.map((integration) => integration.id));
  assert.ok(Object.isFrozen(CHARACTER_SHEETS) && Object.values(CHARACTER_SHEETS).every(Object.isFrozen));
  assert.equal(characterSheetFor("dnd5e").render, dnd5ePresenter.renderCharacters);
  assert.equal(characterSheetFor("pf2e").render, renderPf2eCharacters);
  assert.equal(characterSheetFor("daggerheart").render, renderDaggerheartCharacters);
  for (const id of unknownIds) assert.equal(characterSheetFor(id), null, String(id));
});

test("the characters presenter keeps its exports and the dnd5e re-export", () => {
  assert.equal(typeof routed.renderCharacters, "function");
  assert.notEqual(routed.renderCharacters, dnd5ePresenter.renderCharacters, "the router, not the dnd5e presenter");
  for (const name of Object.keys(dnd5ePresenter).filter((name) => name !== "renderCharacters")) {
    assert.equal(routed[name], dnd5ePresenter[name], name);
  }
});

test("an unknown system renders the unsupported section", () => {
  for (const systemId of ["starfinder", "", undefined, "constructor"]) {
    const screen = routed.renderCharacters({ state: { snapshot: { world: { systemId } } }, commands: {}, scope });
    assert.equal(screen.className, "ve-character-screen ve-character-unsupported-system", String(systemId));
    assert.equal(screen.children[0].className, "ve-empty");
    assert.equal(screen.children[0].textContent, "No supported characters are available to this user.");
  }
});

test("a snapshot without a system id still renders the dnd5e sheet", () => {
  const unselected = "ve-character-screen ve-character-unselected";
  for (const snapshot of [undefined, {}, { world: {} }, { world: { systemId: "dnd5e" } }]) {
    const screen = routed.renderCharacters({ state: { snapshot }, commands: {}, scope });
    assert.equal(screen.className, unselected);
  }
});

test("Back's in-sheet tab comes from the system's sheet entry", () => {
  const at = (systemId, characterTab) => ({ route: "characters", characterTab, snapshot: { world: { systemId } } });
  assert.deepEqual(["party", "abilities", "effects", "inventory", "overview"].map((tab) => characterBackTab(at("dnd5e", tab))), ["inventory", "overview", "overview", "", ""]);
  assert.deepEqual(["inventory", "spells", "overview"].map((tab) => characterBackTab(at("pf2e", tab))), ["overview", "overview", ""]);
  assert.deepEqual(["cards", "biography", "overview"].map((tab) => characterBackTab(at("daggerheart", tab))), ["overview", "overview", ""]);
  for (const id of unknownIds) assert.equal(characterBackTab(at(id, "inventory")), "", String(id));
  assert.equal(characterBackTab({ route: "characters", characterTab: "party" }), "", "no system id means no in-sheet Back");
  assert.equal(characterBackTab({ ...at("dnd5e", "party"), route: "scene" }), "");
});
