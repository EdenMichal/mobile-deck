import { ACTOR_COMMANDS } from "../../../kernel/command-names.mjs";
import { localizeFoundry } from "../../localization.mjs";
import { createFoundryQuickbarGateway as createNativeQuickbarGateway, QUICKBAR_SLOT_COUNT, QuickbarError } from "../../native-quickbar-gateway.mjs";
import { TRAIT_KEYS, collectionValues, label } from "./system-data.mjs";

export { QUICKBAR_SLOT_COUNT, QuickbarError };

/** Daggerheart quickbar over the shared slot persistence. A trait slot rolls that trait.
 * An item slot keeps its place and shows as unavailable: an action needs the sheet's roll sheet
 * (target, advantage, experiences), which the quickbar does not open yet. */
export function createDaggerheartQuickbarGateway(options = {}) {
  return createNativeQuickbarGateway({ ...options, systemAdapter: daggerheartQuickbarAdapter });
}

const daggerheartQuickbarAdapter = Object.freeze({
  resolveDescriptor(actor, descriptor) {
    if (descriptor.kind === "item") {
      const item = getItem(actor, descriptor.itemId);
      return Object.freeze({
        ...descriptor,
        label: String(item?.name ?? descriptor.label),
        img: String(item?.img ?? descriptor.img ?? ""),
        itemType: String(item?.type ?? "item"),
        available: false,
        command: ACTOR_COMMANDS.USE_ITEM,
        payload: Object.freeze({ itemId: descriptor.itemId })
      });
    }
    const trait = TRAIT_KEYS.includes(descriptor.skill) ? descriptor.skill : "";
    return Object.freeze({
      ...descriptor,
      label: trait ? label(`DAGGERHEART.CONFIG.Traits.${trait}.name`, String(descriptor.label ?? trait)) : String(descriptor.label ?? ""),
      img: String(descriptor.img ?? ""),
      available: Boolean(trait && actor?.type === "character" && typeof actor.diceRoll === "function"),
      command: ACTOR_COMMANDS.ROLL_ABILITY,
      payload: Object.freeze({ ability: descriptor.skill })
    });
  },
  assertDescriptorAvailable(actor, descriptor, _game, { QuickbarError: ErrorType }) {
    if (descriptor.kind === "item") {
      throw new ErrorType("CAPABILITY_UNAVAILABLE", localizeFoundry("VEMOBILE.DAGGERHEART.Unavailable", "This Daggerheart action is unavailable."));
    }
    if (!TRAIT_KEYS.includes(descriptor.skill) || actor?.type !== "character" || typeof actor.diceRoll !== "function") {
      throw new ErrorType("TARGET_MISSING", localizeFoundry("VEMOBILE.Interface.QuickbarGateway.ThatSkillIsNoLongerAvailable", "That skill is no longer available."));
    }
  }
});

function getItem(actor, itemId) {
  return actor?.items?.get?.(itemId) ?? collectionValues(actor?.items).find(item => String(item?.id ?? "") === itemId) ?? null;
}
