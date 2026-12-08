/** The three Daggerheart conditions a player sets by hand: Vulnerable, Hidden and Restrained.
 * A condition is an ActiveEffect carrying its status (Foundryborne 2.2.1, config/generalConfig.mjs:230-251).
 *
 * The system's own toggle (documents/actor.mjs:561-594) deletes every effect with the status when
 * turning it off, a feature's effect with real changes included. So turning off is done here: only
 * the plain toggles go, and the automatic Vulnerable when Stress is no longer at its maximum.
 * With Automation.vulnerableAutomation on, Stress reaching its maximum adds an effect flagged
 * `auto-vulnerable`; Stress going back to 0 leaves it behind, because the hook's guard reads the new
 * value as falsy (data/actor/creature.mjs:34-39). */
import { collectionValues, fail, invalid, isCharacter, label, resourceState, text, unavailable } from "./system-data.mjs";

export const CONDITION_IDS = Object.freeze(["vulnerable", "hidden", "restrained"]);
const AUTO_VULNERABLE = "auto-vulnerable";
const FALLBACKS = Object.freeze({ vulnerable: "Vulnerable", hidden: "Hidden", restrained: "Restrained" });

/**
 * @typedef {object} DaggerheartConditionChoice
 * @property {"vulnerable" | "hidden" | "restrained"} id
 * @property {string} label
 * @property {string} description    Plain text from the system's strings.
 * @property {string} img
 * @property {boolean} active        The actor has the status.
 * @property {boolean} locked        Something a toggle must not delete keeps it on.
 * @property {"" | "stress" | "effect"} lock   What locks it: Stress at its maximum, or another effect.
 * @property {string} lockedBy       The locking effect's name, "" otherwise.
 * @property {boolean} leftover      The automatic Vulnerable is still on with Stress below its maximum.
 */

const autoFlag = effect => effect?.flags?.daggerheart?.autoApplyFlagId === AUTO_VULNERABLE;

function applicableEffects(actor) {
  let effects;
  try { effects = typeof actor?.allApplicableEffects === "function" ? Array.from(actor.allApplicableEffects()) : collectionValues(actor?.effects); }
  catch { effects = collectionValues(actor?.effects); }
  return effects.filter(effect => effect && effect.disabled !== true && effect.isSuppressed !== true);
}

// A plain toggle: on the actor itself, this one status, no changes and no origin.
function plainToggle(effect, actor, id) {
  const statuses = collectionValues(effect.statuses).map(status => text(status));
  const own = !effect.parent || effect.parent === actor;
  return own && !autoFlag(effect) && statuses.length === 1 && statuses[0] === id && collectionValues(effect.changes).length === 0 && !effect.origin;
}

/** Which effects carry the condition, and which of them turning it off may delete. */
export function conditionState(actor, id) {
  const stress = resourceState(actor, "stress");
  const stressFull = Boolean(stress) && stress.max > 0 && stress.value >= stress.max;
  const carriers = applicableEffects(actor).filter(effect => collectionValues(effect.statuses).some(status => text(status) === id));
  const removable = [];
  const locks = [];
  let leftover = false;
  for (const effect of carriers) {
    if (id === "vulnerable" && autoFlag(effect) && (!effect.parent || effect.parent === actor)) {
      if (stressFull) locks.push({ lock: "stress", name: "" });
      else { leftover = true; removable.push(text(effect.id)); }
    } else if (plainToggle(effect, actor, id)) removable.push(text(effect.id));
    else locks.push({ lock: "effect", name: text(effect.name) });
  }
  const statuses = collectionValues(actor?.statuses).map(status => text(status));
  const active = statuses.includes(id) || carriers.length > 0;
  // On with nothing here carrying it (a token or another module set it): not ours to clear.
  if (active && !carriers.length) locks.push({ lock: "effect", name: "" });
  const lock = locks.find(entry => entry.lock === "stress") ?? locks[0] ?? null;
  return Object.freeze({ active, removable: Object.freeze(removable.filter(Boolean)), lock, leftover });
}

function configured(id) {
  try { return globalThis.CONFIG?.DH?.GENERAL?.conditions?.()?.[id] ?? null; } catch { return null; }
}

/** @returns {DaggerheartConditionChoice[]} Always the three, in the system's order. */
export function conditionChoices(actor) {
  return CONDITION_IDS.map(id => {
    const state = conditionState(actor, id);
    return {
      id,
      label: label(`DAGGERHEART.CONFIG.Condition.${id}.name`, FALLBACKS[id]),
      description: label(`DAGGERHEART.CONFIG.Condition.${id}.description`, ""),
      img: text(configured(id)?.img),
      active: state.active,
      locked: Boolean(state.lock),
      lock: state.lock?.lock ?? "",
      lockedBy: state.lock?.lock === "effect" ? state.lock.name : "",
      leftover: state.leftover
    };
  });
}

/** ACTOR_COMMANDS.SET_DAGGERHEART_CONDITION: `{ condition, active }`. Asking for the state the
 * actor already has writes nothing. Turning off refuses while something else keeps it on. */
export async function setCondition(actor, payload, context) {
  const id = payload?.condition;
  if (!CONDITION_IDS.includes(id) || typeof payload?.active !== "boolean") invalid();
  if (!isCharacter(actor) || typeof actor.toggleStatusEffect !== "function") unavailable();
  const state = conditionState(actor, id);
  const name = label(`DAGGERHEART.CONFIG.Condition.${id}.name`, FALLBACKS[id]);
  if (payload.active === state.active) return Object.freeze({ condition: id, active: state.active, changed: false });
  context?.assertCurrent?.();
  if (payload.active) {
    await actor.toggleStatusEffect(id, { active: true });
    return Object.freeze({ condition: id, active: true, changed: true });
  }
  if (state.lock || !state.removable.length) {
    const source = state.lock?.lock === "stress" ? label("DAGGERHEART.GENERAL.stress", "Stress") : state.lock?.name ?? "";
    if (!source) fail("INVALID_STATE", "VEMOBILE.DAGGERHEART.ConditionSetElsewhere", "{condition} was set outside this sheet and cannot be cleared here.", { condition: name });
    fail("INVALID_STATE", "VEMOBILE.DAGGERHEART.ConditionLocked", "{condition} comes from {source} and cannot be cleared here.", { condition: name, source });
  }
  if (typeof actor.deleteEmbeddedDocuments !== "function") unavailable();
  await actor.deleteEmbeddedDocuments("ActiveEffect", [...state.removable]);
  return Object.freeze({ condition: id, active: false, changed: true });
}

/** Stress set to 0 from its maximum leaves the automatic Vulnerable behind (see above). Any lower
 * value runs the system's own removal, so this only acts on 0 and never races it. */
export async function clearLeftoverVulnerable(actor, previous, next, max) {
  if (!(max > 0 && previous >= max && next === 0) || typeof actor?.deleteEmbeddedDocuments !== "function") return;
  const ids = collectionValues(actor.effects).filter(effect => autoFlag(effect)).map(effect => text(effect.id)).filter(Boolean);
  if (ids.length) await actor.deleteEmbeddedDocuments("ActiveEffect", ids);
}
