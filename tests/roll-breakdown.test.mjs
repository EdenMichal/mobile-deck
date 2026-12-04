// Unit tests for the roll result breakdown (roll-breakdown.mjs). Run: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { rollBreakdown } from "../src/kernel/roll-breakdown.mjs";

// Shapes match Foundry's Die, OperatorTerm and NumericTerm.
const die = (faces, ...results) => ({ faces, number: results.length, results: results.map(result => ({ result, active: true })), formula: `${results.length}d${faces}` });
const op = operator => ({ operator, formula: ` ${operator} ` });
const num = (number, flavor = "") => ({ number, formula: `${number}${flavor ? `[${flavor}]` : ""}` });

test("a subtracted exhaustion penalty shows as -2, not +2", () => {
  // Insight +1 with one level of exhaustion: 1d20 + 1 - 2.
  const roll = { terms: [die(20, 10), op("+"), num(1), op("-"), num(2)] };
  assert.deepEqual(rollBreakdown(roll), [
    { kind: "die", label: "d20", value: 10 },
    { kind: "modifier", label: "+1" },
    { kind: "modifier", label: "-2" }
  ]);
});

test("a negative ability modifier and a subtracted penalty both show as negative", () => {
  const roll = { terms: [die(20, 12), op("-"), num(1), op("-"), num(2, "exhaustion")] };
  assert.deepEqual(rollBreakdown(roll).map(step => step.label), ["d20", "-1", "-2"]);
});

test("a number that is negative itself keeps its sign after +", () => {
  const roll = { terms: [die(20, 7), op("+"), num(-1)] };
  assert.deepEqual(rollBreakdown(roll).map(step => step.label), ["d20", "-1"]);
});

test("a subtracted die is marked negative", () => {
  const roll = { terms: [die(20, 15), op("+"), num(3), op("-"), die(4, 2)] };
  assert.deepEqual(rollBreakdown(roll).at(-1), { kind: "die", label: "d4", value: 2, negative: true });
});

test("dropped dice (advantage) are left out", () => {
  const advantage = { faces: 20, number: 2, results: [{ result: 4, active: false, discarded: true }, { result: 17, active: true }] };
  assert.deepEqual(rollBreakdown({ terms: [advantage, op("+"), num(5)] }), [
    { kind: "die", label: "2d20", value: 17 },
    { kind: "modifier", label: "+5" }
  ]);
});

test("multiplication falls back to the plain formula", () => {
  assert.deepEqual(rollBreakdown({ terms: [die(6, 4), op("*"), num(2)] }), []);
});
