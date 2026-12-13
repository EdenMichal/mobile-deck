/**
 * Weapon Mastery for class data that has no dnd5e Weapon Mastery step (D&D Beyond imports of the 2024 classes).
 * dnd5e's own data asks for masteries with a Trait step in "mastery" mode; an imported Fighter, Barbarian, Paladin,
 * Ranger or Rogue has none, so creation and level-up never asked. This builder step (createLevelUpSession extraSteps,
 * through builderSpellSteps) asks for the masteries the 2024 class table gives on the new level, from the weapons the
 * character is proficient with, and saves them to dnd5e's field (system.traits.weaponProf.mastery.value), which the
 * sheet's Weapon masteries card reads. It uses the Trait screen.
 */
import { allowanceOf, loadMasteryIndex, masteryDataCount, masteryLabel, rulesOf } from "./weapon-mastery.mjs";
import { isProficient, tableMasteries } from "./mastery-rules.mjs";

const tr = (key, fallback, data = {}) => {
  const i18n = globalThis.game?.i18n;
  const full = `VEMOBILE.Builder.${key}`;
  const template = i18n?.has?.(full) ? i18n.localize(full) : fallback;
  return String(template).replace(/\{(\w+)\}/g, (m, k) => (data[k] !== undefined ? String(data[k]) : m));
};

/**
 * Pure: how many masteries the builder's step asks for, 0 for no step.
 * Only for a class whose data has no mastery step (`dataCount` null) that the 2024 table covers (`is2024`, or the
 * character has a Weapon Mastery feature): what the table adds between `levelsBefore` and `levelsAfter`, capped by
 * what the character may still learn (`allowance` − `known`).
 */
export function masteryStepCount({ identifier, levelsBefore = 0, levelsAfter = 0, dataCount = null, is2024 = false, hasFeature = false, allowance = 0, known = 0 }) {
  if (dataCount !== null && dataCount !== undefined) return 0;
  if (!is2024 && !hasFeature) return 0;
  const gained = tableMasteries(identifier, levelsAfter) - tableMasteries(identifier, levelsBefore);
  return Math.max(0, Math.min(gained, allowance - known));
}

/** The class whose levels grew on the copy, with its levels before. */
function levelledClass(clone, actor) {
  for (const cls of Object.values(clone.classes ?? {})) {
    const before = Number(actor.classes?.[cls.identifier]?.system.levels) || 0;
    if ((Number(cls.system.levels) || 0) > before) return { cls, levelsBefore: before };
  }
  return null;
}

/** Weapons the copy is proficient with and doesn't have the mastery of: [{ key, label, group }], by group then name. */
async function masteryOptions(clone) {
  const Trait = globalThis.dnd5e.documents.Trait;
  await loadMasteryIndex().catch(() => false);
  const categories = await Trait.categories("weapon");
  const proficiencies = new Set(clone.system?.traits?.weaponProf?.value ?? []);
  const known = new Set(clone.system?.traits?.weaponProf?.mastery?.value ?? []);
  const out = [];
  for (const [category, data] of Object.entries(categories)) {
    const children = data.children ? Object.entries(data.children) : [[category, data]];
    for (const [key, child] of children) {
      if (known.has(key) || !isProficient(proficiencies, key, data.children ? category : "")) continue;
      const mastery = masteryLabel(key);
      const name = String(child.label ?? key);
      out.push({ key, label: mastery ? `${name} (${mastery})` : name, group: data.children ? String(data.label ?? category) : "" });
    }
  }
  return out;
}

/** extraSteps entries (creation and level-up): zero or one Weapon Mastery step for the class being levelled. */
export async function masterySteps(manager, actor) {
  const clone = manager.clone;
  const found = levelledClass(clone, actor);
  if (!found) return [];
  const { cls, levelsBefore } = found;
  const levelsAfter = Number(cls.system.levels) || 0;
  const hasFeature = clone.items.some(i => i.type === "feat" && /^weapon[- ]mastery$/i.test(String(i.system?.identifier || i.name).trim()));
  const known = [...(clone.system?.traits?.weaponProf?.mastery?.value ?? [])];
  const count = masteryStepCount({ identifier: cls.identifier, levelsBefore, levelsAfter, dataCount: masteryDataCount(cls),
    is2024: rulesOf(cls) === "2024", hasFeature, allowance: allowanceOf(clone).total, known: known.length });
  if (!count) return [];
  let cache = null;
  const options = async () => (cache ??= await masteryOptions(clone));
  return [{
    key: `mastery|${cls.identifier}|${levelsAfter}`, type: "Trait", title: tr("Mastery.StepTitle", "Weapon Mastery"), item: cls.name, level: levelsAfter,
    async model() {
      const list = await options();
      return { mode: "mastery", hint: tr("Mastery.StepHint", "Choose weapons you're proficient with to use their mastery properties. You can change one after a Long Rest."),
        slots: list.length ? [{ count, granted: false, options: list }] : [] };
    },
    async apply(data = {}) {
      const offered = new Set((await options()).map(o => o.key));
      const picks = [...new Set(data?.chosen ?? [])].filter(key => offered.has(key)).slice(0, count);
      if (!picks.length) return;
      clone.updateSource({ "system.traits.weaponProf.mastery.value": [...new Set([...known, ...picks])] });
    }
  }];
}
