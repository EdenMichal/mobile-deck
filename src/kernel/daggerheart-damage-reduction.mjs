/** Daggerheart's damage reduction, as the system's Damage Reduction dialog applies it
 * (module/applications/dialogs/damageReductionDialog.mjs in Foundryborne 2.2.1), written as pure
 * functions. The armor prompt uses them for its live preview, and the query gateway recomputes the
 * answer from the player's choice with them, so no number from the page is trusted.
 *
 * Damage is counted in Hit Points to mark: 0 none, 1 minor, 2 major, 3 severe, 4 massive. A Stress
 * reduction is keyed by the severity it lowers, with 5 for the "any severity" rule.
 *
 * @typedef {object} ArmorPromptRules  The parts of a DaggerheartArmorPrompt these rules read.
 * @property {number} damage
 * @property {{ value: number, max: number }} stress
 * @property {{ uuid: string, marked: number, max: number }[]} armorSources
 * @property {number} armorMarksAllowed
 * @property {number} stressForExtraArmor
 * @property {number} reductionPerArmorMark
 * @property {{ from: number, cost: number, any: boolean }[]} stressReductions
 * @property {number} reduceSeverity
 * @property {number[]} thresholdImmunities
 * @property {boolean} limitOn
 * @property {boolean} limitToggleable
 *
 * @typedef {{ armor?: { uuid: string, amount: number }[], extraArmorStress?: number, stressReductions?: number[], limitOn?: boolean }} ArmorChoice
 */

export const ANY_SEVERITY = 5;
const MAX_DAMAGE = 4;

const whole = (value, fallback = 0) => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.trunc(number) : fallback;
};

/** The armor-mark limit that applies: the world's default, or the player's switch when the world allows one. */
export function limitApplies(prompt, choice = {}) {
  return prompt?.limitToggleable === true && typeof choice?.limitOn === "boolean" ? choice.limitOn : prompt?.limitOn !== false;
}

/** The damage shown for a raw value: Severity reduction, then a threshold immunity. */
function shown(prompt, raw) {
  const reduced = Math.max(Math.max(raw, 0) - Math.max(0, whole(prompt.reduceSeverity)), 0);
  return (prompt.thresholdImmunities ?? []).includes(reduced) ? 0 : reduced;
}

// Is there an order in which every armor mark and Stress reduction could be chosen, as the dialog
// lets them be chosen one by one? A mark or an "any" reduction needs damage left to reduce; a
// severity reduction needs the damage to be that severity at the moment it is chosen.
function reachable(prompt, armorMarks, reductions) {
  const step = Math.max(0, whole(prompt.reductionPerArmorMark, 1));
  const seen = new Set();
  const walk = (raw, marksLeft, left) => {
    if (!marksLeft && !left.length) return true;
    const key = `${raw}:${marksLeft}:${left.join(",")}`;
    if (seen.has(key)) return false;
    seen.add(key);
    const current = shown(prompt, raw);
    if (marksLeft && current > 0 && walk(raw - step, marksLeft - 1, left)) return true;
    return left.some((from, index) => (from === ANY_SEVERITY ? current > 0 : current === from)
      && walk(raw - 1, marksLeft, left.filter((_, other) => other !== index)));
  };
  return walk(Math.min(MAX_DAMAGE, Math.max(0, whole(prompt.damage))), armorMarks, reductions);
}

const outcome = (damage, armorMarks, stressSpent, reason = "") =>
  Object.freeze({ damage, armorMarks, stressSpent, valid: !reason, reason });

/**
 * What a choice comes to: the Hit Points still marked, the armor marks and the Stress it costs.
 * `reason` names the first rule the choice breaks ("" when valid): unknownSource, noFreeSlots,
 * limit, extraStress, unknownReduction, notApplicable (a mark or reduction that could not be
 * chosen, damage already none included) or notEnoughStress.
 * @param {ArmorPromptRules} prompt
 * @param {ArmorChoice} [choice]
 * @returns {{ damage: number, armorMarks: number, stressSpent: number, valid: boolean, reason: string }}
 */
export function reductionOutcome(prompt, choice = {}) {
  const damage = Math.min(MAX_DAMAGE, Math.max(0, whole(prompt?.damage)));
  const sources = prompt?.armorSources ?? [];
  const marks = new Map();
  for (const entry of Array.isArray(choice?.armor) ? choice.armor : []) {
    const source = sources.find((candidate) => candidate.uuid === entry?.uuid);
    const amount = whole(entry?.amount, -1);
    if (!source || marks.has(source.uuid) || amount < 0 || amount !== Number(entry?.amount)) return outcome(damage, 0, 0, "unknownSource");
    if (amount > Math.max(0, whole(source.max) - whole(source.marked))) return outcome(damage, 0, 0, "noFreeSlots");
    marks.set(source.uuid, amount);
  }
  const armorMarks = [...marks.values()].reduce((sum, amount) => sum + amount, 0);
  const limitOn = limitApplies(prompt, choice);
  const extra = choice?.extraArmorStress === undefined ? 0 : whole(choice.extraArmorStress, -1);
  if (extra < 0 || extra !== Number(choice?.extraArmorStress ?? 0) || extra > Math.max(0, whole(prompt.stressForExtraArmor))) return outcome(damage, armorMarks, 0, "extraStress");
  const base = Math.max(0, whole(prompt.armorMarksAllowed));
  if (limitOn && armorMarks > base + extra) return outcome(damage, armorMarks, 0, "limit");
  // A Stress mark buys a slot only when it is used: marks within the base allowance are free.
  const extraSpent = limitOn ? Math.max(0, armorMarks - base) : 0;

  const chosen = Array.isArray(choice?.stressReductions) ? choice.stressReductions : [];
  const offered = prompt?.stressReductions ?? [];
  const reductions = [];
  let reductionStress = 0;
  for (const from of chosen) {
    const rule = offered.find((entry) => entry.from === from);
    if (!rule || reductions.includes(from)) return outcome(damage, armorMarks, extraSpent, "unknownReduction");
    reductions.push(from);
    reductionStress += Math.max(0, whole(rule.cost));
  }
  if (!reachable(prompt, armorMarks, reductions)) return outcome(damage, armorMarks, extraSpent + reductionStress, "notApplicable");
  const raw = damage - armorMarks * Math.max(0, whole(prompt.reductionPerArmorMark, 1)) - reductions.length;
  const finalDamage = shown(prompt, raw);
  const stressSpent = extraSpent + reductionStress;
  const room = Math.max(0, whole(prompt.stress?.max) - whole(prompt.stress?.value));
  if (stressSpent > room) return outcome(finalDamage, armorMarks, stressSpent, "notEnoughStress");
  return outcome(finalDamage, armorMarks, stressSpent);
}

/**
 * The answer the system's armorSlot query expects (damageReductionDialog.mjs takeDamage):
 * `{ modifiedDamage, armorChanges: [{ uuid, amount }], stressSpent }`, sources in the prompt's order.
 * Throws for a choice that breaks a rule; the caller then answers "no reduction".
 * @param {ArmorPromptRules} prompt
 * @param {ArmorChoice} choice
 */
export function armorSlotAnswer(prompt, choice) {
  const result = reductionOutcome(prompt, choice);
  if (!result.valid) throw new Error(`Invalid damage reduction: ${result.reason}`);
  const amounts = new Map((choice?.armor ?? []).map((entry) => [entry.uuid, whole(entry.amount)]));
  return Object.freeze({
    modifiedDamage: result.damage,
    armorChanges: Object.freeze((prompt.armorSources ?? [])
      .filter((source) => amounts.get(source.uuid) > 0)
      .map((source) => Object.freeze({ uuid: source.uuid, amount: amounts.get(source.uuid) }))),
    stressSpent: result.stressSpent
  });
}
