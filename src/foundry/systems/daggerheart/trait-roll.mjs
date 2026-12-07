/** Provisional trait roll. It opens the system's own roll dialog (the mobile roll sheet
 * replaces that dialog in a later phase) and then settles the roll the way the native
 * character sheet's #rollAttribute does (applications/sheets/actors/character.mjs). */
import { TRAIT_KEYS, invalid, isCharacter, number, resourceState, unavailable } from "./system-data.mjs";

/** ACTOR_COMMANDS.ROLL_ABILITY: `{ ability }`, one of the six trait keys. */
export async function rollTrait(actor, payload, context) {
  const trait = payload?.ability;
  if (typeof trait !== "string" || !TRAIT_KEYS.includes(trait)) invalid();
  if (!isCharacter(actor) || typeof actor.rollTrait !== "function") unavailable();
  context?.assertCurrent?.();
  const result = await actor.rollTrait(trait);
  // The player closed the dialog without rolling.
  if (!result) return null;
  await settleResources(actor, result);
  // The gateway reads the new message for the result overlay; `message` names it when the system returns one.
  return Object.freeze({ message: result.message ?? null });
}

// Spend the costs the player ticked in the dialog and apply what the roll itself queued (Hope, Stress, Fear).
// A trait roll's only costs are the Hope spent on experiences, so the native sheet's plain negation is kept.
async function settleResources(actor, result) {
  const updates = result.resourceUpdates;
  if (!updates || typeof updates.addResources !== "function") return;
  const costs = Array.isArray(result.costs)
    ? result.costs.filter(cost => cost?.enabled).map(cost => ({ ...cost, value: -cost.value, total: -cost.total }))
    : [];
  updates.addResources(costs);
  const game = globalThis.game;
  // updateResources hands the write to a GM over the system socket, and the request is
  // dropped when no GM is connected. An owner may write these fields, so do that instead.
  if ((game?.user?.isGM === true || game?.users?.activeGM) && typeof updates.updateResources === "function") {
    await updates.updateResources();
    return;
  }
  await applyOwnResources(actor, typeof updates.values === "function" ? Array.from(updates.values()) : []);
}

/** The owner's share of a resource update: the actor's own Hope, Stress, Hit Points and armor
 * marks, clamped. Fear is the GM's and item-bound costs need the system's cost fields, so both
 * wait for a GM; Stress past its maximum is not turned into a Hit Point here. */
async function applyOwnResources(actor, resources) {
  const update = {};
  let armorChange = 0;
  for (const resource of resources) {
    if (!resource?.key || resource.itemId || resource.uuid) continue;
    if (resource.key === "armor") { armorChange += Math.trunc(number(resource.value)); continue; }
    if (!["hope", "stress", "hitPoints"].includes(resource.key)) continue;
    const state = resourceState(actor, resource.key);
    if (!state) continue;
    const next = resource.clear ? 0 : state.value + Math.trunc(number(resource.value));
    update[`system.resources.${resource.key}.value`] = Math.min(Math.max(next, 0), state.max);
  }
  if (Object.keys(update).length && typeof actor.update === "function") await actor.update(update);
  if (armorChange && typeof actor.system?.updateArmorValue === "function") await actor.system.updateArmorValue({ value: armorChange });
}
