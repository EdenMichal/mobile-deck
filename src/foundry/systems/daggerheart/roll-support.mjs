/** Shared by the trait roll and item actions: the roll sheet's choices, checked against the
 * actor, and the owner's own share of a resource update when no GM is connected. */
import { fail, invalid, number, resourceState } from "./system-data.mjs";

const ADVANTAGE_VALUES = Object.freeze([-1, 0, 1]);
const MAX_EXPERIENCES = 12;

/** The roll sheet's choices: `{ advantage, experiences }`. `advantage` is null when the payload
 * leaves it out, so an action keeps its own preset. Experience ids must be this actor's, once each. */
export function rollChoices(actor, payload) {
  const advantage = payload?.advantage ?? null;
  if (advantage !== null && !ADVANTAGE_VALUES.includes(advantage)) invalid();
  const chosen = payload?.experiences ?? [];
  if (!Array.isArray(chosen) || chosen.length > MAX_EXPERIENCES) invalid();
  const known = actor?.system?.experiences ?? {};
  for (const id of chosen) {
    if (typeof id !== "string" || !id || !Object.hasOwn(known, id)) invalid();
  }
  if (new Set(chosen).size !== chosen.length) invalid();
  return Object.freeze({ advantage, experiences: Object.freeze([...chosen]) });
}

/** Refuse before anything is rolled when the actor's Hope does not cover what the roll spends. */
export function assertHope(actor, needed) {
  if (needed <= 0) return;
  const hope = resourceState(actor, "hope");
  if (!hope || hope.value < needed) fail("INVALID_STATE", "VEMOBILE.DAGGERHEART.NotEnoughHope", "Not enough Hope for this roll.");
}

/** The owner's share of a resource update: the actor's own Hope, Stress and Hit Points, clamped,
 * its armor marks, and the quantity or tracker of its own items. Fear is the GM's and other
 * actors are never written; Stress past its maximum is not turned into a Hit Point here.
 * `armor: false` leaves armor out when the system has applied it already (modifyResource does
 * that part directly, without the GM). */
export async function applyOwnResources(actor, resources, { armor = true, items = false } = {}) {
  const update = {};
  let armorChange = 0;
  for (const resource of resources) {
    if (!resource?.key) continue;
    if (resource.itemId) {
      if (items) await applyItemCost(actor, resource);
      continue;
    }
    if (resource.uuid) continue;
    if (resource.key === "armor") { armorChange += Math.trunc(number(resource.value)); continue; }
    if (!["hope", "stress", "hitPoints"].includes(resource.key)) continue;
    const state = resourceState(actor, resource.key);
    if (!state) continue;
    const next = resource.clear ? 0 : state.value + Math.trunc(number(resource.value));
    update[`system.resources.${resource.key}.value`] = Math.min(Math.max(next, 0), state.max);
  }
  if (Object.keys(update).length && typeof actor.update === "function") await actor.update(update);
  if (armor && armorChange && typeof actor.system?.updateArmorValue === "function") await actor.system.updateArmorValue({ value: armorChange });
}

// An item-bound cost, written the way costField.mjs getItemIdCostUpdate does, on this actor's own item only.
async function applyItemCost(actor, resource) {
  const item = resource.target;
  if (!item || item.parent !== actor || typeof item.update !== "function") return;
  const change = Math.trunc(number(resource.value));
  if (resource.key === "quantity") await item.update({ "system.quantity": Math.max(0, Math.trunc(number(item.system?.quantity)) + change) });
  else if (resource.key === "resource" && item.system?.resource) {
    await item.update({ "system.resource.value": Math.max(0, Math.trunc(number(item.system.resource.value)) + change) });
  }
}

/** A ResourceUpdateMap's entries as a list. */
export const queuedResources = updates => typeof updates?.values === "function" ? Array.from(updates.values()) : [];
