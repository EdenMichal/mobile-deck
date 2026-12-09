/** Daggerheart action boundary. It maps allowlisted commands to document updates and the
 * system's own methods, with exact embedded-item validation and per-action stale-value checks.
 *
 * Rolling never opens a system dialog. The renderer's roll sheet collects the choices and sends:
 * - ROLL_ABILITY `{ ability, advantage?, experiences?, reaction? }` (trait-roll.mjs);
 * - USE_ITEM `{ itemId, actionId, targetUuid?, advantage?, experiences?, confirmedCost? }` (item-actions.mjs);
 * - ROLL_DAGGERHEART_DAMAGE and APPLY_DAGGERHEART_DAMAGE `{ messageId }` (damage-follow-up.mjs).
 * Before it opens the sheet for an action it reads `readItemMenu({ itemId, actionId })`, which adds
 * the action's facts (roll, cost, uses) and its target candidates to the item menu record. */
import { ACTOR_COMMANDS } from "../../../kernel/command-names.mjs";
import { canOwn } from "../../command-support.mjs";
import { actionFacts, resolveAction } from "./action-facts.mjs";
import { updateBiography } from "./character-edits.mjs";
import { setCondition } from "./conditions.mjs";
import { applyDamage, rollDamage } from "./damage-follow-up.mjs";
import { settleRisk, takeDeathMove } from "./death-move.mjs";
import { canCreateItem, createItem, readItemCreator } from "./item-create.mjs";
import { canDeleteItem, deleteItem, moveDomainCard, openItemSheet, setItemEquipped, setItemQuantity, updateGold } from "./inventory-controls.mjs";
import { useItemAction } from "./item-actions.mjs";
import { transferPartyGold, transferPartyItem } from "./party.mjs";
import { setResource } from "./resource-controls.mjs";
import { downtimeClass, takeRest } from "./rest.mjs";
import { targetCandidates } from "./target-candidates.mjs";
import { rollTrait } from "./trait-roll.mjs";
import { TRAIT_KEYS, currencyDenominations, embeddedItem, isCharacter, unavailable } from "./system-data.mjs";

// The command gateway enforces Actor identity and ownership before dispatch;
// handlers still validate each operation's current values.
const handlers = Object.freeze({
  [ACTOR_COMMANDS.ROLL_ABILITY]: rollTrait,
  [ACTOR_COMMANDS.USE_ITEM]: useItemAction,
  [ACTOR_COMMANDS.ROLL_DAGGERHEART_DAMAGE]: rollDamage,
  [ACTOR_COMMANDS.APPLY_DAGGERHEART_DAMAGE]: applyDamage,
  [ACTOR_COMMANDS.SET_DAGGERHEART_RESOURCE]: setResource,
  [ACTOR_COMMANDS.SET_DAGGERHEART_CONDITION]: setCondition,
  [ACTOR_COMMANDS.TAKE_DAGGERHEART_DEATH_MOVE]: takeDeathMove,
  [ACTOR_COMMANDS.SETTLE_DAGGERHEART_RISK]: settleRisk,
  [ACTOR_COMMANDS.TAKE_DAGGERHEART_REST]: takeRest,
  [ACTOR_COMMANDS.SET_ITEM_EQUIPPED]: setItemEquipped,
  [ACTOR_COMMANDS.MOVE_DAGGERHEART_DOMAIN_CARD]: moveDomainCard,
  [ACTOR_COMMANDS.SET_DAGGERHEART_ITEM_QUANTITY]: setItemQuantity,
  [ACTOR_COMMANDS.DELETE_ITEM]: deleteItem,
  // Weapons, armor, consumables and loot made on the phone (item-create.mjs).
  [ACTOR_COMMANDS.CREATE_ITEM]: createItem,
  [ACTOR_COMMANDS.OPEN_ITEM_SHEET]: openItemSheet,
  [ACTOR_COMMANDS.UPDATE_CURRENCY]: updateGold,
  [ACTOR_COMMANDS.UPDATE_BIOGRAPHY_SECTION]: updateBiography,
  // The party stash and gold, written on the GM's client (party.mjs).
  [ACTOR_COMMANDS.TRANSFER_PARTY_ITEM]: transferPartyItem,
  [ACTOR_COMMANDS.TRANSFER_PARTY_CURRENCY]: transferPartyGold
});

const ITEM_COMMANDS = Object.freeze([
  ACTOR_COMMANDS.MOVE_DAGGERHEART_DOMAIN_CARD, ACTOR_COMMANDS.SET_DAGGERHEART_ITEM_QUANTITY,
  ACTOR_COMMANDS.DELETE_ITEM, ACTOR_COMMANDS.OPEN_ITEM_SHEET
]);

const DAMAGE_COMMANDS = Object.freeze([ACTOR_COMMANDS.ROLL_DAGGERHEART_DAMAGE, ACTOR_COMMANDS.APPLY_DAGGERHEART_DAMAGE]);

/** What the selected character's sheet may offer this user. Everything is owner-only and,
 * apart from `owner`, character-only. A false flag means the control must not be drawn. */
function capabilitiesForActor(actor, user) {
  const owner = canOwn(actor, user);
  const character = owner && isCharacter(actor);
  const editable = character && typeof actor.update === "function";
  return Object.freeze({
    owner,
    rollTrait: character && typeof actor.diceRoll === "function" ? TRAIT_KEYS : Object.freeze([]),
    // Attacks, domain card and feature actions, consumables. An action that needs the scene is flagged on its own record.
    useItem: character,
    // The shared Hit Points editor counts down from a maximum; Daggerheart marks count up.
    editHitPoints: false,
    editExperience: false,
    editResources: editable,
    editArmorMarks: character && typeof actor.system?.updateArmorValue === "function",
    equipItem: character,
    moveDomainCard: character,
    editQuantity: character,
    deleteItem: character,
    // The Inventory tab's Create item button.
    createItem: character && canCreateItem(actor),
    openItemSheet: owner,
    currency: editable && Boolean(actor.system?.gold) && currencyDenominations().length > 0,
    editBiography: editable,
    // Experiences are read-only in this phase.
    editExperiences: false,
    nativeEditor: character,
    // Vulnerable, Hidden and Restrained. Other statuses are shown, not set.
    toggleCondition: character && typeof actor.toggleStatusEffect === "function",
    // Avoid Death, Risk It All and Blaze of Glory, when every Hit Point is marked (record.death.moveAvailable).
    deathMove: editable,
    // Short and long rests through the system's Downtime dialog, on the 2.2 versions it was checked against.
    rest: editable && downtimeClass() !== null,
    // Moving things to and from the party. The party record says whether this character may (membership or Owner).
    transferParty: editable
  });
}

export const daggerheartActorActions = Object.freeze({
  handlers,
  capabilitiesForActor,
  readItemCreator,
  resolveItem: embeddedItem,
  assertActorCommand(actor, name) {
    if (!Object.hasOwn(handlers, name) || !actor) unavailable();
  },
  /** Rolls are busy per trait, actions per action, damage per message and item edits per item. Edits that
   * read one value and write another (resources, equipping, gold, biography) are busy per kind, so two taps cannot interleave. */
  fingerprint(name, sourceUuid, payload) {
    if (name === ACTOR_COMMANDS.ROLL_ABILITY) return `${sourceUuid}:${name}:${payload.ability ?? ""}`;
    if (name === ACTOR_COMMANDS.USE_ITEM) return `${sourceUuid}:${name}:${payload.itemId ?? ""}:${payload.actionId ?? ""}`;
    if (DAMAGE_COMMANDS.includes(name)) return `${sourceUuid}:${name}:${payload.messageId ?? ""}`;
    if (name === ACTOR_COMMANDS.SET_DAGGERHEART_RESOURCE) return `${sourceUuid}:${name}:${payload.resource ?? ""}`;
    if (name === ACTOR_COMMANDS.SET_DAGGERHEART_CONDITION) return `${sourceUuid}:${name}:${payload.condition ?? ""}`;
    if (name === ACTOR_COMMANDS.UPDATE_BIOGRAPHY_SECTION) return `${sourceUuid}:${name}:${payload.section ?? ""}`;
    if (ITEM_COMMANDS.includes(name)) return `${sourceUuid}:${name}:${payload.itemId ?? ""}`;
    if (name === ACTOR_COMMANDS.TRANSFER_PARTY_ITEM) return `${sourceUuid}:${name}:${payload.itemId ?? ""}`;
    if (name === ACTOR_COMMANDS.TRANSFER_PARTY_CURRENCY) return `${sourceUuid}:${name}:party-gold`;
    // A second tap on Create while the first is running is the same item, not a new one.
    if (name === ACTOR_COMMANDS.CREATE_ITEM) return `${sourceUuid}:${name}:${payload.draft?.type ?? ""}:${String(payload.draft?.name ?? "").trim()}`;
    return `${sourceUuid}:${name}`;
  },
  /** The item menu's facts, read fresh: what this item is and which of the edits apply to it now.
   * With an `actionId` it also describes that action for the roll sheet: `action` (see
   * DaggerheartActionFacts) and `targets`, the candidates it can be aimed at (empty unless it takes one). */
  readItemMenu(actor, payload) {
    const item = embeddedItem(actor, payload?.itemId);
    const facts = payload?.actionId === undefined ? null : actionFacts(resolveAction(item, payload.actionId), item, actor);
    return Object.freeze({
      itemId: String(item.id),
      name: String(item.name ?? ""),
      type: String(item.type ?? ""),
      // No activities: actions are used from the sheet's own buttons, not from the menu.
      activities: Object.freeze([]),
      ...(facts ? { action: facts, targets: facts.targeted && !facts.unavailable ? targetCandidates(actor, { includeSelf: facts.friendly }) : Object.freeze([]) } : {}),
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
      case ACTOR_COMMANDS.SET_DAGGERHEART_CONDITION:
        return { condition: output.condition, active: output.active, changed: output.changed };
      case ACTOR_COMMANDS.TAKE_DAGGERHEART_DEATH_MOVE:
        return { move: output.move, outcome: output.outcome, die: output.die, fear: output.fear, critical: output.critical, clear: output.clear, result: output.result };
      case ACTOR_COMMANDS.SETTLE_DAGGERHEART_RISK:
        return { hitPoints: output.hitPoints, stress: output.stress };
      case ACTOR_COMMANDS.TAKE_DAGGERHEART_REST:
        return { type: output.type, moves: output.moves };
      case ACTOR_COMMANDS.SET_ITEM_EQUIPPED:
        return { itemId: output.itemId, equipped: output.equipped, unequipped: output.unequipped };
      case ACTOR_COMMANDS.MOVE_DAGGERHEART_DOMAIN_CARD:
        return { itemId: output.itemId, inVault: output.inVault, stressMarked: output.stressMarked };
      case ACTOR_COMMANDS.SET_DAGGERHEART_ITEM_QUANTITY:
        return { itemId: output.itemId, quantity: output.quantity };
      case ACTOR_COMMANDS.DELETE_ITEM:
        return { itemId: output.itemId, itemName: output.itemName, contentsDeleted: output.contentsDeleted };
      case ACTOR_COMMANDS.CREATE_ITEM:
        return { itemId: output.itemId, itemName: output.itemName, type: output.type };
      case ACTOR_COMMANDS.UPDATE_CURRENCY:
        return { changed: output.changed, currency: output.currency };
      case ACTOR_COMMANDS.USE_ITEM:
        return { itemId: output.itemId, actionId: output.actionId, targets: output.targets };
      case ACTOR_COMMANDS.ROLL_DAGGERHEART_DAMAGE:
        return { messageId: output.messageId, rolled: output.rolled };
      case ACTOR_COMMANDS.APPLY_DAGGERHEART_DAMAGE:
        return { messageId: output.messageId, applied: output.applied };
      case ACTOR_COMMANDS.TRANSFER_PARTY_ITEM:
        return { direction: output.direction, itemId: output.itemId, moved: output.moved, name: output.name };
      case ACTOR_COMMANDS.TRANSFER_PARTY_CURRENCY:
        return { direction: output.direction, moved: output.moved };
      default:
        return {};
    }
  }
});
