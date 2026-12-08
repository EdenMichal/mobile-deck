/** Daggerheart resource steppers. Hit Points and Stress count marks up, Hope counts a pool
 * down, and all three are plain fields on the actor. Armor marks are spread over the equipped
 * armor Item and armor effects, so they go through the system's own method. */
import { clearLeftoverVulnerable } from "./conditions.mjs";
import { RESOURCE_KEYS, invalid, isCharacter, resourceState, stale, unavailable } from "./system-data.mjs";

/** ACTOR_COMMANDS.SET_DAGGERHEART_RESOURCE: `{ resource, value, originalValue }`.
 * `value` is clamped to 0..max; `originalValue` is the value the control showed. */
export async function setResource(actor, payload, context) {
  const resource = payload?.resource;
  if (!RESOURCE_KEYS.includes(resource)) invalid();
  if (!Number.isSafeInteger(payload.value) || !Number.isSafeInteger(payload.originalValue)) invalid();
  const state = isCharacter(actor) ? resourceState(actor, resource) : null;
  if (!state) unavailable();
  if (payload.originalValue !== state.value) stale();
  const value = Math.min(Math.max(payload.value, 0), state.max);
  if (value !== state.value) {
    context?.assertCurrent?.();
    if (resource === "armor") {
      // updateArmorValue takes a change, not a total (data/actor/character.mjs:480).
      if (typeof actor.system?.updateArmorValue !== "function") unavailable();
      await actor.system.updateArmorValue({ value: value - state.value });
    } else {
      if (typeof actor.update !== "function") unavailable();
      await actor.update({ [`system.resources.${resource}.value`]: value });
      // Stress cleared from its maximum to 0 leaves the automatic Vulnerable behind (conditions.mjs).
      if (resource === "stress") {
        try { await clearLeftoverVulnerable(actor, state.value, value, state.max); }
        catch (error) { console.warn("Mobile Deck | Could not clear the automatic Vulnerable", error); }
      }
    }
  }
  return Object.freeze({ resource, value, max: state.max, previous: state.value });
}
