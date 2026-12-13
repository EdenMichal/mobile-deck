import { test } from "node:test";
import assert from "node:assert/strict";
import { masteryStepCount } from "../src/foundry/systems/dnd5e/builder/mastery-step.mjs";

const fighter = { identifier: "fighter", levelsBefore: 0, levelsAfter: 1, dataCount: null, is2024: true, allowance: 3, known: 0 };

test("an imported 2024 Fighter with no mastery step in its data is asked for 3 masteries at level 1", () => {
  assert.equal(masteryStepCount(fighter), 3);
});

test("no builder step when the class data has its own mastery step", () => {
  assert.equal(masteryStepCount({ ...fighter, dataCount: 3 }), 0);
  assert.equal(masteryStepCount({ ...fighter, dataCount: 0 }), 0);
});

test("no builder step for a 2014 class without a Weapon Mastery feature, or a class without masteries", () => {
  assert.equal(masteryStepCount({ ...fighter, is2024: false }), 0);
  assert.equal(masteryStepCount({ ...fighter, is2024: false, hasFeature: true }), 3);
  assert.equal(masteryStepCount({ ...fighter, identifier: "wizard", allowance: 0 }), 0);
});

test("level-up asks only for what the table adds on that level", () => {
  assert.equal(masteryStepCount({ ...fighter, levelsBefore: 3, levelsAfter: 4, allowance: 4, known: 3 }), 1);
  assert.equal(masteryStepCount({ ...fighter, levelsBefore: 4, levelsAfter: 5, allowance: 4, known: 4 }), 0);
  assert.equal(masteryStepCount({ identifier: "rogue", levelsBefore: 0, levelsAfter: 1, dataCount: null, is2024: true, allowance: 2, known: 0 }), 2);
});

test("never more than the character may still learn", () => {
  assert.equal(masteryStepCount({ ...fighter, levelsBefore: 3, levelsAfter: 4, allowance: 4, known: 4 }), 0);
  assert.equal(masteryStepCount({ ...fighter, allowance: 3, known: 2 }), 1);
});
