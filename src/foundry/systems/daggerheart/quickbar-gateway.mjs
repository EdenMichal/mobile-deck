import { ACTOR_COMMANDS } from "../../../kernel/command-names.mjs";
import { localizeFoundry } from "../../localization.mjs";
import { createFoundryQuickbarGateway as createNativeQuickbarGateway, QUICKBAR_SLOT_COUNT, QuickbarError } from "../../native-quickbar-gateway.mjs";
import { actionId, actionUnavailable, itemActions } from "./action-facts.mjs";
import { TRAIT_KEYS, collectionValues, label, text } from "./system-data.mjs";

export { QUICKBAR_SLOT_COUNT, QuickbarError };

/** What a Daggerheart slot asks for before it runs: the Scene's action bar hands it to the sheet's
 * quickbar prompt (features/characters/systems/daggerheart/quickbar-roll.mjs), which opens the roll sheet. */
export const DAGGERHEART_QUICKBAR_PROMPT = "daggerheart-roll";

/** Daggerheart quickbar over the shared slot persistence. A trait slot opens that trait's roll
 * sheet. An item slot names one action (its id in `activityId`) and opens the same flow as the
 * sheet's action button. The native hotbar gets no item macros: a macro would open the system's dialogs. */
export function createDaggerheartQuickbarGateway(options = {}) {
  return createNativeQuickbarGateway({ ...options, systemAdapter: daggerheartQuickbarAdapter });
}

const daggerheartQuickbarAdapter = Object.freeze({
  resolveDescriptor(actor, descriptor) {
    if (descriptor.kind === "item") {
      const { item, action, reason } = resolveItemAction(actor, descriptor);
      const itemName = String(item?.name ?? "");
      const actionName = action ? label(text(action.name), text(action.name)) : "";
      return Object.freeze({
        ...descriptor,
        label: !itemName ? String(descriptor.label) : actionName && actionName !== itemName ? `${itemName}: ${actionName}` : itemName,
        img: String(item?.img ?? descriptor.img ?? ""),
        itemType: String(item?.type ?? "item"),
        available: !reason,
        prompt: DAGGERHEART_QUICKBAR_PROMPT,
        command: ACTOR_COMMANDS.USE_ITEM,
        payload: Object.freeze({ itemId: descriptor.itemId, actionId: String(descriptor.activityId ?? "") })
      });
    }
    const trait = TRAIT_KEYS.includes(descriptor.skill) ? descriptor.skill : "";
    return Object.freeze({
      ...descriptor,
      label: trait ? label(`DAGGERHEART.CONFIG.Traits.${trait}.name`, String(descriptor.label ?? trait)) : String(descriptor.label ?? ""),
      img: String(descriptor.img ?? ""),
      available: Boolean(trait && actor?.type === "character" && typeof actor.diceRoll === "function"),
      prompt: DAGGERHEART_QUICKBAR_PROMPT,
      command: ACTOR_COMMANDS.ROLL_ABILITY,
      payload: Object.freeze({ ability: descriptor.skill })
    });
  },
  assertDescriptorAvailable(actor, descriptor, _game, { QuickbarError: ErrorType }) {
    if (descriptor.kind === "item") {
      const { reason } = resolveItemAction(actor, descriptor);
      if (reason === "scene") throw new ErrorType("CAPABILITY_UNAVAILABLE", localizeFoundry("VEMOBILE.DAGGERHEART.ActionNeedsScene", "This action needs the scene. Use it from the Foundry sheet."));
      if (reason) throw new ErrorType("TARGET_MISSING", localizeFoundry("VEMOBILE.DAGGERHEART.ActionMissing", "This action is no longer available."));
      return;
    }
    if (!TRAIT_KEYS.includes(descriptor.skill) || actor?.type !== "character" || typeof actor.diceRoll !== "function") {
      throw new ErrorType("TARGET_MISSING", localizeFoundry("VEMOBILE.Interface.QuickbarGateway.ThatSkillIsNoLongerAvailable", "That skill is no longer available."));
    }
  }
});

/** The slot's item and action, and why it cannot be used now ("" when it can): the item or action
 * is gone, the item is out of play (unequipped, or a card in the vault), or the action needs the scene. */
function resolveItemAction(actor, descriptor) {
  const item = getItem(actor, descriptor.itemId);
  const id = String(descriptor.activityId ?? "");
  const action = item && id ? itemActions(item).find((entry) => actionId(entry) === id) ?? null : null;
  const reason = actor?.type !== "character" || !item || !action ? "missing"
    : !inPlay(item) ? "out-of-play"
      : actionUnavailable(action) ? "scene" : "";
  return { item, action, reason };
}

// The same rule as the sheet's action list: equipped weapons and armor, loadout cards, every other item.
function inPlay(item) {
  if (item.type === "weapon" || item.type === "armor") return item.system?.equipped === true;
  if (item.type === "domainCard") return item.system?.inVault !== true;
  return true;
}

function getItem(actor, itemId) {
  return actor?.items?.get?.(itemId) ?? collectionValues(actor?.items).find(item => String(item?.id ?? "") === itemId) ?? null;
}
