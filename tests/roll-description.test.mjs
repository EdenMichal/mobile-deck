// A system can describe a roll (messages.describeRoll): an outcome line, a tone and a label per die.
// Systems without the hook get the roll result they always had. Run: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";

// The smallest DOM the result overlay touches: elements with attributes, children and listeners.
class FakeNode {}
class FakeElement extends FakeNode {
  constructor(tag) { super(); this.tagName = tag.toUpperCase(); this.attributes = {}; this.children = []; this.className = ""; this.textContent = ""; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return this.attributes[name] ?? null; }
  append(...nodes) { this.children.push(...nodes); }
  addEventListener() {}
}
globalThis.Node ??= FakeNode;
globalThis.document ??= { createElement: (tag) => new FakeElement(tag), createTextNode: (text) => ({ text }) };

// Every descendant carrying the class, in document order.
function withClass(root, name) {
  const found = [];
  for (const child of root.children ?? []) {
    if (String(child.className ?? "").split(/\s+/u).includes(name)) found.push(child);
    found.push(...withClass(child, name));
  }
  return found;
}

const { rollResultRecord } = await import("../src/foundry/command-gateway.mjs");
const { rollDescription } = await import("../src/kernel/roll-breakdown.mjs");
const { renderRollResultOverlay } = await import("../src/ui/roll-result-overlay.mjs");

// Shapes match Foundry's Die and OperatorTerm.
const die = (faces, result) => ({ faces, number: 1, results: [{ result, active: true }], formula: `1d${faces}` });
const plus = { operator: "+", formula: " + " };
const duality = { total: 11, formula: "1d12 + 1d12", terms: [die(12, 7), plus, die(12, 4)] };
const message = { id: "msg1" };
const scope = { listen() {} };

test("a roll result is unchanged when the system has no describeRoll hook", () => {
  const expected = {
    total: 11, messageId: "msg1", formula: "1d12 + 1d12",
    breakdown: [{ kind: "die", label: "d12", value: 7 }, { kind: "die", label: "d12", value: 4 }]
  };
  assert.equal(JSON.stringify(rollResultRecord(duality, message)), JSON.stringify(expected));
  assert.equal(JSON.stringify(rollResultRecord(duality, message, () => null)), JSON.stringify(expected), "a hook with nothing to say adds nothing");
  assert.equal(JSON.stringify(rollResultRecord(duality, message, () => ({}))), JSON.stringify(expected));
  assert.equal(JSON.stringify(rollResultRecord(duality, message, () => { throw new Error("system hook failed"); })), JSON.stringify(expected), "a failing hook never costs the result");
  assert.equal(rollResultRecord({ total: "?" }, message, () => ({ outcome: "x" })), null);
});

test("describeRoll's answer is merged under one description key", () => {
  const seen = [];
  const record = rollResultRecord(duality, message, (roll, source) => {
    seen.push([roll, source]);
    return { outcome: "With Hope", tone: "hope", dieLabels: ["Hope", "Fear"], somethingElse: { live: true } };
  });
  assert.deepEqual(seen, [[duality, message]]);
  assert.deepEqual(Object.keys(record), ["total", "messageId", "formula", "breakdown", "description"]);
  assert.deepEqual(record.description, { outcome: "With Hope", tone: "hope", dieLabels: ["Hope", "Fear"] });
  assert.ok(Object.isFrozen(record.description) && Object.isFrozen(record.description.dieLabels));
});

test("a roll description is bounded to plain display fields", () => {
  assert.equal(rollDescription(null), null);
  assert.equal(rollDescription("With Hope"), null);
  assert.equal(rollDescription({ outcome: "  ", dieLabels: ["", null] }), null);
  assert.deepEqual(rollDescription({ outcome: " Critical success " }), { outcome: "Critical success" });
  assert.deepEqual(rollDescription({ tone: "fear" }), { tone: "fear" });
  assert.deepEqual(rollDescription({ outcome: "x", tone: "not a css token" }), { outcome: "x" }, "a tone is a single lowercase token for CSS");
  assert.deepEqual(rollDescription({ dieLabels: [null, "Fear", 3] }), { dieLabels: ["", "Fear", "3"] }, "an empty label keeps that die's own label");
  assert.equal(rollDescription({ outcome: "o".repeat(200) }).outcome.length, 60);
  assert.equal(rollDescription({ dieLabels: Array.from({ length: 40 }, () => "L".repeat(40)) }).dieLabels.length, 12);
  assert.equal(rollDescription({ dieLabels: ["L".repeat(40)] }).dieLabels[0].length, 24);
});

const shown = (description) => ({
  id: 1, label: "Agility", total: 11, formula: "1d12 + 1d12 + 2",
  breakdown: [{ kind: "die", label: "d12", value: 7 }, { kind: "die", label: "d12", value: 4 }, { kind: "modifier", label: "+2" }],
  ...(description ? { description } : {})
});

test("the overlay shows no outcome, tone or die labels for an undescribed roll", () => {
  const layer = renderRollResultOverlay(shown(), {}, scope);
  assert.equal(layer.getAttribute("data-roll-tone"), null);
  assert.equal(withClass(layer, "ve-roll-result-outcome").length, 0);
  const dice = withClass(layer, "ve-roll-result-die");
  assert.deepEqual(dice.map((entry) => entry.getAttribute("aria-label")), ["d12 rolled 7", "d12 rolled 4"]);
  assert.deepEqual(dice.map((entry) => entry.getAttribute("data-roll-die-label")), [null, null]);
});

test("the overlay shows the outcome line, the tone and the system's die labels", () => {
  const layer = renderRollResultOverlay(shown({ outcome: "With Hope", tone: "hope", dieLabels: ["Hope", "Fear"] }), {}, scope);
  assert.equal(layer.getAttribute("data-roll-tone"), "hope");
  const [outcome] = withClass(layer, "ve-roll-result-outcome");
  assert.equal(outcome.textContent, "With Hope");
  const overlay = withClass(layer, "ve-roll-result-overlay")[0];
  assert.deepEqual(overlay.children.map((child) => child.tagName), ["I", "SMALL", "STRONG", "EM", "DIV", "SPAN"], "the outcome sits between the total and the dice");
  const dice = withClass(layer, "ve-roll-result-die");
  assert.deepEqual(dice.map((entry) => entry.getAttribute("aria-label")), ["Hope rolled 7", "Fear rolled 4"]);
  assert.deepEqual(dice.map((entry) => entry.getAttribute("data-roll-die-label")), ["Hope", "Fear"]);
  assert.equal(withClass(layer, "ve-roll-result-die-icon").length, 2, "the die icon still follows the die's size");
  assert.equal(withClass(layer, "is-d12").length, 2);
});

test("a die without a system label keeps its own, and a pending roll shows no outcome yet", () => {
  const partial = renderRollResultOverlay(shown({ dieLabels: ["", "Fear"] }), {}, scope);
  assert.deepEqual(withClass(partial, "ve-roll-result-die").map((entry) => entry.getAttribute("aria-label")), ["d12 rolled 7", "Fear rolled 4"]);
  assert.equal(partial.getAttribute("data-roll-tone"), null);
  assert.equal(withClass(partial, "ve-roll-result-outcome").length, 0);
  const pending = renderRollResultOverlay({ ...shown({ outcome: "With Fear", tone: "fear" }), pending: true }, {}, scope);
  assert.equal(withClass(pending, "ve-roll-result-outcome").length, 0);
  assert.equal(pending.getAttribute("data-roll-tone"), null);
});
