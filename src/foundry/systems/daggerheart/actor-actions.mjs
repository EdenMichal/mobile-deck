/** Daggerheart action boundary. It maps allowlisted commands to document updates and the
 * system's own methods, with exact embedded-item validation and per-action stale-value checks.
 * Using an item (attacks, domain card actions, consumables) is not here yet: USE_ITEM has no
 * handler, so the gateway rejects it as an unknown command and `capabilities.useItem` is false. */
import { ACTOR_COMMANDS } from "../../../kernel/command-names.mjs";
import { canOwn } from "../../command-support.mjs";
import { updateBiography } from "./character-edits.mjs";
import { canDeleteItem, deleteItem, moveDomainCard, openItemSheet, setItemEquipped, setItemQuantity, updateGold } from "./inventory-controls.mjs";
import { setResource } from "./resource-controls.mjs";
import { rollTrait } from "./trait-roll.mjs";
import { TRAIT_KEYS, currencyDenominations, embeddedItem, isCharacter, unavailable } from "./system-data.mjs";

// The command gateway enforces Actor identity and ownership before dispatch;
// handlers still validate each operation's current values.
const handlers = Object.freeze({
  [ACTOR_COMMANDS.ROLL_ABILITY]: rollTrait,
  [ACTOR_COMMANDS.SET_DAGGERHEART_RESOURCE]: setResource,
  [ACTOR_COMMANDS.SET_ITEM_EQUIPPED]: setItemEquipped,
  [ACTOR_COMMANDS.MOVE_DAGGERHEART_DOMAIN_CARD]: moveDomainCard,
  [ACTOR_COMMANDS.SET_DAGGERHEART_ITEM_QUANTITY]: setItemQuantity,
  [ACTOR_COMMANDS.DELETE_ITEM]: deleteItem,
  [ACTOR_COMMANDS.OPEN_ITEM_SHEET]: openItemSheet,
  [ACTOR_COMMANDS.UPDATE_CURRENCY]: updateGold,
  [ACTOR_COMMANDS.UPDATE_BIOGRAPHY_SECTION]: updateBiography
});

const ITEM_COMMANDS = Object.freeze([
  ACTOR_COMMANDS.MOVE_DAGGERHEART_DOMAIN_CARD, ACTOR_COMMANDS.SET_DAGGERHEART_ITEM_QUANTITY,
  ACTOR_COMMANDS.DELETE_ITEM, ACTOR_COMMANDS.OPEN_ITEM_SHEET
]);

/** What the selected character's sheet may offer this user. Everything is owner-only and,
 * apart from `owner`, character-only. A false flag means the control must not be drawn. */
function capabilitiesForActor(actor, user) {
  const owner = canOwn(actor, user);
  const character = owner && isCharacter(actor);
  const editable = character && typeof actor.update === "function";
  return Object.freeze({
    owner,
    rollTrait: character && typeof actor.rollTrait === "function" ? TRAIT_KEYS : Object.freeze([]),
    // Attacks, domain card actions and consumables wait for the mobile roll sheet.
    useItem: false,
    // The shared Hit Points editor counts down from a maximum; Daggerheart marks count up.
    editHitPoints: false,
    editExperience: false,
    editResources: editable,
    editArmorMarks: character && typeof actor.system?.updateArmorValue === "function",
    equipItem: character,
    moveDomainCard: character,
    editQuantity: character,
    deleteItem: character,
    openItemSheet: owner,
    currency: editable && Boolean(actor.system?.gold) && currencyDenominations().length > 0,
    editBiography: editable,
    // Experiences are read-only in this phase.
    editExperiences: false,
    nativeEditor: character,
    rest: false
  });
}

export const daggerheartActorActions = Object.freeze({
  handlers,
  capabilitiesForActor,
  resolveItem: embeddedItem,
  assertActorCommand(actor, name) {
    if (!Object.hasOwn(handlers, name) || !actor) unavailable();
  },
  /** Rolls are busy per trait and item edits per item. Edits that read one value and write
   * another (resources, equipping, gold, biography) are busy per kind, so two taps cannot interleave. */
  fingerprint(name, sourceUuid, payload) {
    if (name === ACTOR_COMMANDS.ROLL_ABILITY) return `${sourceUuid}:${name}:${payload.ability ?? ""}`;
    if (name === ACTOR_COMMANDS.SET_DAGGERHEART_RESOURCE) return `${sourceUuid}:${name}:${payload.resource ?? ""}`;
    if (name === ACTOR_COMMANDS.UPDATE_BIOGRAPHY_SECTION) return `${sourceUuid}:${name}:${payload.section ?? ""}`;
    if (ITEM_COMMANDS.includes(name)) return `${sourceUuid}:${name}:${payload.itemId ?? ""}`;
    return `${sourceUuid}:${name}`;
  },
  /** The item menu's facts, read fresh: what this item is and which of the edits apply to it now. */
  readItemMenu(actor, payload) {
    const item = embeddedItem(actor, payload?.itemId);
    return Object.freeze({
      itemId: String(item.id),
      name: String(item.name ?? ""),
      type: String(item.type ?? ""),
      // No activities: nothing is used from the menu in this phase.
      activities: Object.freeze([]),
      canEquip: isCharacter(actor) && ["weapon", "armor"].includes(item.type),
      equipped: item.system?.equipped === true,
      canMove: isCharacter(actor) && item.type === "domainCard",
      inVault: item.system?.inVault === true,
      canDelete: canDeleteItem(actor, item),
      canOpenSheet: typeof item.sheet?.render === "function"
    });
  },
  resultFields(name, output) {
    if (!output || typeof output !== "object") return {};
    switch (name) {
      case ACTOR_COMMANDS.SET_DAGGERHEART_RESOURCE:
        return { resource: output.resource, value: output.value, max: output.max, previous: output.previous };
      case ACTOR_COMMANDS.SET_ITEM_EQUIPPED:
        return { itemId: output.itemId, equipped: output.equipped, unequipped: output.unequipped };
      case ACTOR_COMMANDS.MOVE_DAGGERHEART_DOMAIN_CARD:
        return { itemId: output.itemId, inVault: output.inVault, stressMarked: output.stressMarked };
      case ACTOR_COMMANDS.SET_DAGGERHEART_ITEM_QUANTITY:
        return { itemId: output.itemId, quantity: output.quantity };
      case ACTOR_COMMANDS.DELETE_ITEM:
        return { itemId: output.itemId, itemName: output.itemName, contentsDeleted: output.contentsDeleted };
      case ACTOR_COMMANDS.UPDATE_CURRENCY:
        return { changed: output.changed, currency: output.currency };
      default:
        return {};
    }
  }
});
