/** What Mobile Deck needs to know about one Daggerheart action before it is used: whether it rolls,
 * what it costs, how many uses are left and whether it takes a target. Read from prepared action
 * data (Foundryborne 2.2.1, module/data/action/baseAction.mjs and module/data/fields/action/*.mjs). */
import { collectionValues, fail, formulaNumber, invalid, label, number, text } from "./system-data.mjs";

// These open a token preview or a native picker and need the scene (summonField, transformField, beastformField).
const UNAVAILABLE_TYPES = Object.freeze(["summon", "transform", "beastform"]);
const ADVANTAGE_STATES = Object.freeze({ advantage: 1, disadvantage: -1 });
const COST_FALLBACKS = Object.freeze({
  hope: "Hope", stress: "Stress", hitPoints: "Hit Points", armor: "Armor Slot", fear: "Fear", resource: "Resource", quantity: "Quantity"
});

export const actionId = action => text(action?.id ?? action?._id);
export const actionUnavailable = action => UNAVAILABLE_TYPES.includes(text(action?.type));

/** Every action an item offers, in the sheet's order: a weapon's attack leads its own actions. */
export function itemActions(item) {
  const attack = item?.type === "weapon" ? item.system?.attack : null;
  return [attack, ...collectionValues(item?.system?.actions)].filter(action => action && actionId(action));
}

/** Resolve the exact action on this item, or refuse. */
export function resolveAction(item, id) {
  if (typeof id !== "string" || !id || id.length > 128) invalid();
  const action = itemActions(item).find(entry => actionId(entry) === id);
  if (!action) fail("TARGET_MISSING", "VEMOBILE.DAGGERHEART.ActionMissing", "This action is no longer available.");
  return action;
}

function costLabel(key) {
  if (key === "resource" || key === "quantity") return label(`DAGGERHEART.GENERAL.${key}`, COST_FALLBACKS[key]);
  return label(`DAGGERHEART.CONFIG.HealingType.${key}.name`, COST_FALLBACKS[key] ?? key);
}

/**
 * @typedef {object} DaggerheartActionFacts
 * @property {string} id
 * @property {string} name
 * @property {string} type
 * @property {boolean} unavailable       Summon, transform and beastform: not usable from Mobile Deck.
 * @property {"" | "duality" | "dice"} roll  "duality": advantage and experiences apply. "dice": a plain dice set. "": no roll.
 * @property {-1 | 0 | 1} advantage      The action's own preset.
 * @property {boolean} targeted          It takes a target other than its user.
 * @property {boolean} friendly          Its user is a sensible target too (friendly targets, healing).
 * @property {{ key: string, label: string, value: number, item: boolean }[]} costs  What using it once costs.
 * @property {{ value: number, max: number } | null} uses  Uses spent of the maximum, null when unlimited.
 */

/** @returns {DaggerheartActionFacts} */
export function actionFacts(action, item, actor) {
  const name = text(action?.name);
  const type = text(action?.type);
  const rollType = text(action?.roll?.type);
  const targetType = text(action?.target?.type);
  // A consumable that is not used up does not pay its quantity (costField.mjs calcCosts).
  const keepsQuantity = item?.system?.consumeOnUse === false;
  const costs = collectionValues(action?.cost)
    .filter(cost => cost?.key && number(cost.value) > 0 && !(keepsQuantity && cost.key === "quantity"))
    .map(cost => Object.freeze({ key: text(cost.key), label: costLabel(text(cost.key)), value: Math.trunc(number(cost.value)), item: Boolean(cost.itemId) }));
  const maxFormula = text(action?.uses?.max).trim();
  const max = maxFormula ? formulaNumber(maxFormula, actor) : null;
  return Object.freeze({
    id: actionId(action),
    name: name ? label(name, name) : "",
    type,
    unavailable: actionUnavailable(action),
    roll: !rollType ? "" : rollType === "diceSet" ? "dice" : "duality",
    advantage: ADVANTAGE_STATES[text(action?.roll?.advState)] ?? 0,
    targeted: Boolean(targetType) && targetType !== "self",
    friendly: targetType === "friendly" || type === "healing",
    costs: Object.freeze(costs),
    uses: max === null ? null : Object.freeze({ value: Math.max(0, Math.trunc(number(action.uses.value))), max })
  });
}
