/** Daggerheart inventory, loadout and gold edits. Each one writes the same fields the
 * native character sheet does (applications/sheets/actors/character.mjs), as direct
 * document updates the owner may make, with no dialog and no GM proxy. */
import {
  GOLD_KEYS, collectionValues, currencyDenominations, embeddedItem, fail, invalid, isCharacter, loadoutState, number,
  resourceState, stale, unavailable
} from "./system-data.mjs";

const TWO_HANDED = "twoHanded";
const QUANTITY_TYPES = Object.freeze(["consumable", "loot"]);
export const DELETABLE_TYPES = Object.freeze(["weapon", "armor", "consumable", "loot"]);
const MAX_GOLD = 999999;
const MAX_QUANTITY = 9999;

// The equipped items one newly equipped item displaces.
function displacedBy(actor, item) {
  const equipped = collectionValues(actor.items).filter(other => other && other !== item && other.system?.equipped === true);
  if (item.type === "armor") return equipped.filter(other => other.type === "armor");
  const weapons = equipped.filter(other => other.type === "weapon");
  const primaries = weapons.filter(other => !other.system?.secondary);
  const secondaries = weapons.filter(other => other.system?.secondary);
  // Foundryborne 2.2.1 reads `primary.burden` here, which is always undefined (data/actor/character.mjs:678),
  // so a secondary weapon can sit beside a two-handed primary. The burden lives on the weapon's system data.
  if (item.system?.secondary) return [...primaries.filter(other => other.system?.burden === TWO_HANDED), ...secondaries];
  return [...primaries, ...(item.system?.burden === TWO_HANDED ? secondaries : [])];
}

/** ACTOR_COMMANDS.SET_ITEM_EQUIPPED: `{ itemId, equipped }`. Equipping swaps, as the native sheet
 * does: one armor, one primary and one secondary weapon, and no secondary beside a two-handed primary. */
export async function setItemEquipped(actor, payload, context) {
  if (typeof payload?.equipped !== "boolean") invalid();
  const item = embeddedItem(actor, payload.itemId);
  if (!isCharacter(actor) || !["weapon", "armor"].includes(item.type) || typeof item.update !== "function") unavailable();
  const result = unequipped => Object.freeze({ itemId: String(item.id), equipped: payload.equipped, unequipped: Object.freeze(unequipped) });
  if ((item.system?.equipped === true) === payload.equipped) return result([]);
  context?.assertCurrent?.();
  if (!payload.equipped) {
    await item.update({ "system.equipped": false });
    return result([]);
  }
  if (item.type === "weapon" && collectionValues(actor.effects).some(effect => effect?.type === "beastform" && !effect.disabled)) {
    fail("INVALID_STATE", "DAGGERHEART.UI.Notifications.beastformEquipWeapon", "You cannot use weapons while in a Beastform.");
  }
  const displaced = displacedBy(actor, item);
  for (const other of displaced) await other.update({ "system.equipped": false });
  await item.update({ "system.equipped": true });
  return result(displaced.map(other => String(other.id)));
}

/** ACTOR_COMMANDS.MOVE_DAGGERHEART_DOMAIN_CARD: `{ itemId, inVault, payRecallCost }`.
 * Into the vault is free. Into the loadout needs a free slot, and `payRecallCost` says
 * which of the two native choices is meant: true marks the card's recall cost in Stress
 * ("Recall"), false moves it for free ("Send to Loadout", used between sessions and at a rest). */
export async function moveDomainCard(actor, payload, context) {
  if (typeof payload?.inVault !== "boolean") invalid();
  const card = embeddedItem(actor, payload.itemId);
  if (!isCharacter(actor) || card.type !== "domainCard" || typeof card.update !== "function") unavailable();
  const result = stressMarked => Object.freeze({ itemId: String(card.id), inVault: payload.inVault, stressMarked });
  if (!payload.inVault && typeof payload.payRecallCost !== "boolean") invalid();
  if ((card.system?.inVault === true) === payload.inVault) return result(0);
  if (payload.inVault) {
    context?.assertCurrent?.();
    await card.update({ "system.inVault": true });
    return result(0);
  }
  if (!loadoutState(actor).available && card.system?.loadoutIgnore !== true) {
    fail("INVALID_STATE", "DAGGERHEART.UI.Notifications.loadoutMaxReached", "You already have the maximum number of domain cards in your loadout. Move one to the vault first.");
  }
  const cost = payload.payRecallCost ? Math.max(0, Math.trunc(number(card.system?.recallCost))) : 0;
  const stress = cost ? resourceState(actor, "stress") : null;
  if (cost) {
    if (!stress || typeof actor.update !== "function") unavailable();
    if (stress.value + cost > stress.max) {
      fail("INVALID_STATE", "VEMOBILE.DAGGERHEART.NotEnoughStress", "Not enough unmarked Stress to recall this card.");
    }
  }
  context?.assertCurrent?.();
  if (cost) await actor.update({ "system.resources.stress.value": stress.value + cost });
  await card.update({ "system.inVault": false });
  return result(cost);
}

/** ACTOR_COMMANDS.SET_DAGGERHEART_ITEM_QUANTITY: `{ itemId, quantity, originalQuantity }`. */
export async function setItemQuantity(actor, payload, context) {
  const item = embeddedItem(actor, payload?.itemId);
  if (!isCharacter(actor) || !QUANTITY_TYPES.includes(item.type) || typeof item.update !== "function") unavailable();
  const { quantity, originalQuantity } = payload;
  if (!Number.isSafeInteger(quantity) || quantity < 0 || quantity > MAX_QUANTITY || !Number.isSafeInteger(originalQuantity)) invalid();
  if (Math.trunc(number(item.system?.quantity)) !== originalQuantity) stale();
  context?.assertCurrent?.();
  if (quantity !== originalQuantity) await item.update({ "system.quantity": quantity });
  return Object.freeze({ itemId: String(item.id), quantity });
}

/** A weapon, armor, consumable or loot Item embedded in, and owned with, this character. */
export function canDeleteItem(actor, item) {
  return isCharacter(actor) && Boolean(item) && item.parent === actor && item.isOwner !== false
    && DELETABLE_TYPES.includes(item.type) && typeof item.delete === "function";
}

/** ACTOR_COMMANDS.DELETE_ITEM: `{ itemId }`. Classes, features and domain cards stay with the native sheet. */
export async function deleteItem(actor, payload, context) {
  const item = embeddedItem(actor, payload?.itemId);
  if (!canDeleteItem(actor, item)) {
    fail("CAPABILITY_UNAVAILABLE", "VEMOBILE.ItemDelete.Unavailable", "This item can't be deleted here. Use Foundry instead.");
  }
  context?.assertCurrent?.();
  const name = String(item.name ?? "");
  const id = String(item.id);
  await item.delete();
  return Object.freeze({ itemId: id, itemName: name, contentsDeleted: 0 });
}

/** ACTOR_COMMANDS.OPEN_ITEM_SHEET: `{ itemId }`. */
export function openItemSheet(actor, payload) {
  const item = embeddedItem(actor, payload?.itemId);
  if (typeof item.sheet?.render !== "function") unavailable();
  return item.sheet.render({ force: true });
}

/** ACTOR_COMMANDS.UPDATE_CURRENCY: `{ values, originalValues }`, each keyed by exactly the
 * denominations the world has enabled. Whole, non-negative amounts; nothing is converted. */
export async function updateGold(actor, payload, context) {
  if (!isCharacter(actor) || typeof actor.update !== "function" || !actor.system?.gold) unavailable();
  const keys = currencyDenominations().map(coin => coin.key);
  const validRecord = record => record && typeof record === "object" && !Array.isArray(record)
    && Object.keys(record).length === keys.length && Object.keys(record).every(key => keys.includes(key));
  if (!keys.length || !validRecord(payload?.values) || !validRecord(payload?.originalValues)) invalid();
  const update = {};
  for (const key of keys) {
    const value = payload.values[key];
    if (!Number.isSafeInteger(value) || value < 0 || value > MAX_GOLD) invalid();
    const current = Math.trunc(number(actor.system.gold[key]));
    if (current !== payload.originalValues[key]) stale();
    if (value !== current) update[`system.gold.${key}`] = value;
  }
  context?.assertCurrent?.();
  if (Object.keys(update).length) await actor.update(update);
  const currency = Object.fromEntries(GOLD_KEYS.filter(key => keys.includes(key)).map(key => [key, payload.values[key]]));
  return Object.freeze({ changed: Object.keys(update).length > 0, currency: Object.freeze(currency) });
}
