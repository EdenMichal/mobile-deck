// Daggerheart damage reduction, the rules of the system's Damage Reduction dialog as pure functions.
// Run: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { ANY_SEVERITY, armorSlotAnswer, limitApplies, reductionOutcome } from "../src/kernel/daggerheart-damage-reduction.mjs";

const ARMOR = "Actor.hero.Item.chainmail";
const CLOAK = "Actor.hero.ActiveEffect.cloak";

// The test hero as the spike found it: one Chainmail Armor (0 of 4), one mark allowed, one per
// mark, and Severe damage reducible for 1 Stress.
function prompt(overrides = {}) {
  return {
    damage: 1,
    hitPoints: { value: 0, max: 6 },
    stress: { value: 0, max: 6 },
    armorSources: [{ uuid: ARMOR, label: "Chainmail Armor", marked: 0, max: 4 }],
    armorMarksAllowed: 1,
    stressForExtraArmor: 0,
    reductionPerArmorMark: 1,
    stressReductions: [{ from: 3, cost: 1, any: false }],
    reduceSeverity: 0,
    thresholdImmunities: [],
    limitOn: true,
    limitToggleable: true,
    ...overrides
  };
}
const mark = (amount, uuid = ARMOR) => ({ uuid, amount });

test("the two cases run live: Minor with one mark, Severe with one mark and the Severe reduction", () => {
  assert.deepEqual(armorSlotAnswer(prompt(), { armor: [mark(1)] }), { modifiedDamage: 0, armorChanges: [{ uuid: ARMOR, amount: 1 }], stressSpent: 0 });
  assert.deepEqual(armorSlotAnswer(prompt({ damage: 3 }), { armor: [mark(1)], stressReductions: [3] }),
    { modifiedDamage: 1, armorChanges: [{ uuid: ARMOR, amount: 1 }], stressSpent: 1 });
});

test("no choice takes the damage as it is", () => {
  assert.deepEqual({ ...reductionOutcome(prompt({ damage: 2 })) }, { damage: 2, armorMarks: 0, stressSpent: 0, valid: true, reason: "" });
  assert.deepEqual(armorSlotAnswer(prompt({ damage: 2 }), {}), { modifiedDamage: 2, armorChanges: [], stressSpent: 0 });
});

test("the armor-mark limit holds unless the world lets the player switch it off", () => {
  const twoSources = prompt({ damage: 3, armorSources: [{ uuid: ARMOR, marked: 0, max: 4 }, { uuid: CLOAK, marked: 0, max: 1 }] });
  assert.equal(reductionOutcome(twoSources, { armor: [mark(2)] }).reason, "limit");
  assert.equal(reductionOutcome(twoSources, { armor: [mark(1), mark(1, CLOAK)] }).reason, "limit");
  const off = reductionOutcome(twoSources, { armor: [mark(2), mark(1, CLOAK)], limitOn: false });
  assert.deepEqual([off.valid, off.damage, off.armorMarks, off.stressSpent], [true, 0, 3, 0]);
  // A world that does not let the player toggle keeps its own default, whatever the page sends.
  assert.equal(reductionOutcome({ ...twoSources, limitToggleable: false }, { armor: [mark(2)], limitOn: false }).reason, "limit");
  assert.equal(reductionOutcome({ ...twoSources, limitOn: false, limitToggleable: false }, { armor: [mark(2)], limitOn: true }).valid, true);
  assert.equal(limitApplies({ limitOn: false, limitToggleable: true }, {}), false, "the world's default until the player switches");
  assert.equal(limitApplies({ limitOn: false, limitToggleable: true }, { limitOn: true }), true);
});

test("a mark can only go on a free slot of a known source", () => {
  const worn = prompt({ armorSources: [{ uuid: ARMOR, marked: 3, max: 4 }] });
  assert.equal(reductionOutcome(worn, { armor: [mark(1)] }).valid, true);
  assert.equal(reductionOutcome(worn, { armor: [mark(2)], limitOn: false }).reason, "noFreeSlots");
  assert.equal(reductionOutcome(worn, { armor: [mark(1, "Actor.other.Item.x")] }).reason, "unknownSource");
  assert.equal(reductionOutcome(worn, { armor: [mark(1), mark(0)] }).reason, "unknownSource", "a source twice");
  assert.equal(reductionOutcome(worn, { armor: [mark(-1)] }).reason, "unknownSource");
  assert.equal(reductionOutcome(worn, { armor: [mark(0.5)] }).reason, "unknownSource");
});

test("extra armor through Stress: one more mark per Stress, paid only when used", () => {
  const rules = prompt({ damage: 3, stressForExtraArmor: 2, stressReductions: [] });
  assert.equal(reductionOutcome(rules, { armor: [mark(2)] }).reason, "limit");
  const one = reductionOutcome(rules, { armor: [mark(2)], extraArmorStress: 1 });
  assert.deepEqual([one.valid, one.damage, one.stressSpent], [true, 1, 1]);
  const unused = reductionOutcome(rules, { armor: [mark(1)], extraArmorStress: 2 });
  assert.deepEqual([unused.valid, unused.stressSpent], [true, 0], "the base allowance is free");
  assert.equal(reductionOutcome(rules, { armor: [mark(3)], extraArmorStress: 3 }).reason, "extraStress");
  assert.equal(reductionOutcome(rules, { armor: [mark(1)], extraArmorStress: -1 }).reason, "extraStress");
  // With the limit off the Stress buys nothing and costs nothing.
  assert.equal(reductionOutcome(rules, { armor: [mark(3)], extraArmorStress: 2, limitOn: false }).stressSpent, 0);
});

test("each Stress reduction drops its own severity by one, in any order the dialog allows", () => {
  const all = prompt({ damage: 3, stressReductions: [{ from: 3, cost: 1, any: false }, { from: 2, cost: 2, any: false }, { from: 1, cost: 3, any: false }] });
  const twoSteps = reductionOutcome(all, { stressReductions: [2, 3] });
  assert.deepEqual([twoSteps.valid, twoSteps.damage, twoSteps.stressSpent], [true, 1, 3]);
  assert.equal(reductionOutcome(all, { stressReductions: [3, 2, 1] }).damage, 0);
  // Major cannot be reduced while the damage is Severe and nothing else lowers it first.
  assert.equal(reductionOutcome(all, { stressReductions: [2] }).reason, "notApplicable");
  // A reduction chosen before an armor mark still counts, as in the dialog: Severe -> Major by Stress, then a mark.
  const mixed = reductionOutcome(all, { armor: [mark(1)], stressReductions: [3] });
  assert.deepEqual([mixed.valid, mixed.damage], [true, 1]);
  assert.equal(reductionOutcome(all, { stressReductions: [4] }).reason, "unknownReduction");
  assert.equal(reductionOutcome(all, { stressReductions: [3, 3] }).reason, "unknownReduction");
});

test("the any-severity reduction lowers whatever is left", () => {
  const rules = prompt({ damage: 2, stressReductions: [{ from: ANY_SEVERITY, cost: 2, any: true }] });
  const used = reductionOutcome(rules, { stressReductions: [ANY_SEVERITY] });
  assert.deepEqual([used.valid, used.damage, used.stressSpent], [true, 1, 2]);
  assert.equal(reductionOutcome({ ...rules, damage: 1 }, { armor: [mark(1)], stressReductions: [ANY_SEVERITY] }).reason, "notApplicable", "nothing left to reduce");
});

test("Severity reduction applies after the choices, and a threshold immunity makes it none", () => {
  assert.equal(reductionOutcome(prompt({ damage: 3, reduceSeverity: 1 }), {}).damage, 2);
  assert.equal(reductionOutcome(prompt({ damage: 3, reduceSeverity: 1 }), { armor: [mark(1)] }).damage, 1);
  assert.equal(reductionOutcome(prompt({ damage: 2, reduceSeverity: 3 }), {}).damage, 0, "floored at none");
  assert.equal(reductionOutcome(prompt({ damage: 1, thresholdImmunities: [1] }), {}).damage, 0);
  assert.equal(reductionOutcome(prompt({ damage: 2, thresholdImmunities: [1] }), { armor: [mark(1)] }).damage, 0);
  // The dialog compares a Stress reduction with the damage it shows, Severity reduction included.
  const shownMajor = prompt({ damage: 3, reduceSeverity: 1, stressReductions: [{ from: 2, cost: 1, any: false }, { from: 3, cost: 1, any: false }] });
  assert.equal(reductionOutcome(shownMajor, { stressReductions: [2] }).damage, 1);
  assert.equal(reductionOutcome(shownMajor, { stressReductions: [3] }).reason, "notApplicable");
});

test("nothing more can be chosen once the damage is none, and it never goes below none", () => {
  const rules = prompt({ damage: 1, armorSources: [{ uuid: ARMOR, marked: 0, max: 4 }], limitOn: false });
  assert.equal(reductionOutcome(rules, { armor: [mark(1)] }).damage, 0);
  assert.equal(reductionOutcome(rules, { armor: [mark(2)] }).reason, "notApplicable");
  const big = prompt({ damage: 1, reductionPerArmorMark: 3 });
  assert.deepEqual([reductionOutcome(big, { armor: [mark(1)] }).damage, reductionOutcome(big, { armor: [mark(1)] }).valid], [0, true]);
  assert.equal(reductionOutcome(prompt({ damage: 0 }), { armor: [mark(1)] }).reason, "notApplicable");
});

test("the Stress spent has to fit on the track", () => {
  const rules = prompt({ damage: 3, stress: { value: 5, max: 6 }, stressForExtraArmor: 1, stressReductions: [{ from: 3, cost: 1, any: false }, { from: 2, cost: 1, any: false }] });
  assert.equal(reductionOutcome(rules, { stressReductions: [3] }).valid, true);
  assert.equal(reductionOutcome(rules, { stressReductions: [3, 2] }).reason, "notEnoughStress");
  assert.equal(reductionOutcome(rules, { armor: [mark(2)], extraArmorStress: 1, stressReductions: [3] }).reason, "notEnoughStress");
});

test("an invalid choice is never turned into an answer", () => {
  assert.throws(() => armorSlotAnswer(prompt(), { armor: [mark(2)] }), /limit/u);
  assert.throws(() => armorSlotAnswer(prompt(), { stressReductions: [3] }), /notApplicable/u);
});

test("the answer lists sources in the prompt's order and leaves out unused ones", () => {
  const rules = prompt({ damage: 3, limitOn: false, armorSources: [{ uuid: CLOAK, marked: 0, max: 1 }, { uuid: ARMOR, marked: 1, max: 4 }] });
  assert.deepEqual(armorSlotAnswer(rules, { armor: [mark(2), mark(0, CLOAK)] }), { modifiedDamage: 1, armorChanges: [{ uuid: ARMOR, amount: 2 }], stressSpent: 0 });
  assert.deepEqual(armorSlotAnswer(rules, { armor: [mark(1), mark(1, CLOAK)] }).armorChanges, [{ uuid: CLOAK, amount: 1 }, { uuid: ARMOR, amount: 1 }]);
});
