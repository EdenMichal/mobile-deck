// Stable actor-action names shared by the kernel and system command adapters; display text never selects an action.
export const ACTOR_COMMANDS = Object.freeze({
  ROLL_STATISTIC: "actor.roll-statistic",
  ROLL_PF2E_RECOVERY: "actor.roll-pf2e-recovery",
  SET_PF2E_RESOURCE: "actor.set-pf2e-resource",
  SET_PF2E_CONDITION: "actor.set-pf2e-condition",
  EDIT_PF2E_PERSISTENT_DAMAGE: "actor.edit-pf2e-persistent-damage",
  EDIT_PF2E_AC_MODIFIER: "actor.edit-pf2e-ac-modifier",
  EDIT_PF2E_SHIELD: "actor.edit-pf2e-shield",
  EDIT_PF2E_DEFENSES: "actor.edit-pf2e-defenses",
  ROLL_ABILITY: "actor.roll-ability",
  ROLL_SAVE: "actor.roll-save",
  ROLL_SKILL: "actor.roll-skill",
  USE_PF2E_MOVEMENT_ACTION: "actor.use-pf2e-movement-action",
  EDIT_PF2E_SPELL_PREPARATION: "actor.edit-pf2e-spell-preparation",
  EDIT_PF2E_PLAY: "actor.edit-pf2e-play",
  EDIT_PF2E_INVENTORY: "actor.edit-pf2e-inventory",
  EDIT_PF2E_EFFECT: "actor.edit-pf2e-effect",
  EDIT_PF2E_SPELLS: "actor.edit-pf2e-spells",
  EDIT_PF2E_CRAFTING: "actor.edit-pf2e-crafting",
  EDIT_PF2E_SOCIETY: "actor.edit-pf2e-society",
  SET_DAGGERHEART_RESOURCE: "actor.set-daggerheart-resource",
  MOVE_DAGGERHEART_DOMAIN_CARD: "actor.move-daggerheart-domain-card",
  SET_DAGGERHEART_ITEM_QUANTITY: "actor.set-daggerheart-item-quantity",
  ROLL_DAGGERHEART_DAMAGE: "actor.roll-daggerheart-damage",
  APPLY_DAGGERHEART_DAMAGE: "actor.apply-daggerheart-damage",
  SET_DAGGERHEART_CONDITION: "actor.set-daggerheart-condition",
  TAKE_DAGGERHEART_DEATH_MOVE: "actor.take-daggerheart-death-move",
  SETTLE_DAGGERHEART_RISK: "actor.settle-daggerheart-risk",
  TAKE_DAGGERHEART_REST: "actor.take-daggerheart-rest",
  ROLL_TOOL: "actor.roll-tool",
  ROLL_INITIATIVE: "actor.roll-initiative",
  ROLL_DEATH_SAVE: "actor.roll-death-save",
  SET_INSPIRATION: "actor.set-inspiration",
  TOGGLE_CONDITION: "actor.toggle-condition",
  SET_EXHAUSTION_LEVEL: "actor.set-exhaustion-level",
  EDIT_HIT_POINTS: "actor.edit-hit-points",
  ADD_EXPERIENCE: "actor.add-experience",
  UPDATE_BIOGRAPHY_SECTION: "actor.update-biography-section",
  UPDATE_IDENTITY: "actor.update-identity", // Player feedback (fork): change the name and portrait after creation
  UPDATE_CURRENCY: "actor.update-currency",
  SET_SPELL_SLOT_VALUE: "actor.set-spell-slot-value",
  SET_ITEM_EQUIPPED: "actor.set-item-equipped",
  SET_ITEM_ATTUNED: "actor.set-item-attuned",
  SET_ITEM_FAVORITE: "actor.set-item-favorite",
  SET_SPELL_PREPARED: "actor.set-spell-prepared",
  OPEN_ITEM_SHEET: "actor.open-item-sheet",
  ADJUST_HIT_DICE: "actor.adjust-hit-dice",
  TAKE_REST: "actor.take-rest",
  USE_ITEM: "actor.use-item",
  SET_TURN_ECONOMY: "actor.set-turn-economy", // Actions tab: mark this turn's Action, Bonus Action or Reaction spent or ready
  ADD_LIBRARY_ITEM: "actor.add-library-item", // Add an existing item from the compendiums
  CREATE_ITEM: "actor.create-item", // Player feedback (fork): create an inventory item from the mobile sheet
  DELETE_ITEM: "actor.delete-item", // Player feedback (fork): delete an inventory item (a container with its contents)
  TRANSFER_PARTY_ITEM: "actor.transfer-party-item",
  TRANSFER_PARTY_CURRENCY: "actor.transfer-party-currency"
});

// A gated command with no tab of its own runs from any tab of the sheet.
const ANY_TAB = "";

/** Commands that edit the sheet in view. The kernel runs one only while the
 * Characters route shows the Actor it names, and a command mapped to a tab also
 * needs that tab showing. A command left out skips that guard, so a system's
 * sheet-editing commands belong in its group here. */
export const SHEET_GATED_COMMANDS = Object.freeze({
  shared: Object.freeze({
    [ACTOR_COMMANDS.ADD_EXPERIENCE]: ANY_TAB,
    [ACTOR_COMMANDS.UPDATE_CURRENCY]: ANY_TAB,
    [ACTOR_COMMANDS.SET_ITEM_EQUIPPED]: ANY_TAB,
    [ACTOR_COMMANDS.SET_ITEM_ATTUNED]: ANY_TAB,
    [ACTOR_COMMANDS.OPEN_ITEM_SHEET]: ANY_TAB,
    [ACTOR_COMMANDS.UPDATE_BIOGRAPHY_SECTION]: "biography"
  }),
  dnd5e: Object.freeze({
    [ACTOR_COMMANDS.SET_SPELL_SLOT_VALUE]: ANY_TAB,
    [ACTOR_COMMANDS.SET_ITEM_FAVORITE]: ANY_TAB,
    [ACTOR_COMMANDS.SET_SPELL_PREPARED]: ANY_TAB,
    [ACTOR_COMMANDS.SET_EXHAUSTION_LEVEL]: ANY_TAB,
    [ACTOR_COMMANDS.UPDATE_IDENTITY]: "biography",
    [ACTOR_COMMANDS.CREATE_ITEM]: ANY_TAB,
    [ACTOR_COMMANDS.ADD_LIBRARY_ITEM]: ANY_TAB,
    [ACTOR_COMMANDS.DELETE_ITEM]: ANY_TAB,
    [ACTOR_COMMANDS.TRANSFER_PARTY_ITEM]: ANY_TAB,
    [ACTOR_COMMANDS.TRANSFER_PARTY_CURRENCY]: ANY_TAB
  }),
  pf2e: Object.freeze({
    [ACTOR_COMMANDS.EDIT_PF2E_SPELL_PREPARATION]: ANY_TAB,
    [ACTOR_COMMANDS.EDIT_PF2E_PLAY]: ANY_TAB,
    [ACTOR_COMMANDS.EDIT_PF2E_INVENTORY]: ANY_TAB,
    [ACTOR_COMMANDS.EDIT_PF2E_EFFECT]: ANY_TAB,
    [ACTOR_COMMANDS.EDIT_PF2E_PERSISTENT_DAMAGE]: ANY_TAB,
    [ACTOR_COMMANDS.EDIT_PF2E_SPELLS]: ANY_TAB,
    [ACTOR_COMMANDS.EDIT_PF2E_CRAFTING]: "crafting",
    [ACTOR_COMMANDS.EDIT_PF2E_SOCIETY]: "society"
  }),
  // Daggerheart also runs the shared edits above and DELETE_ITEM, which are gated in their own groups.
  daggerheart: Object.freeze({
    [ACTOR_COMMANDS.SET_DAGGERHEART_RESOURCE]: ANY_TAB,
    [ACTOR_COMMANDS.MOVE_DAGGERHEART_DOMAIN_CARD]: ANY_TAB,
    [ACTOR_COMMANDS.SET_DAGGERHEART_ITEM_QUANTITY]: ANY_TAB,
    [ACTOR_COMMANDS.SET_DAGGERHEART_CONDITION]: ANY_TAB,
    [ACTOR_COMMANDS.TAKE_DAGGERHEART_DEATH_MOVE]: ANY_TAB,
    [ACTOR_COMMANDS.SETTLE_DAGGERHEART_RISK]: ANY_TAB
  })
});

// Command names are unique across systems, so the kernel checks one flat table.
const SHEET_GATED_TABS = Object.freeze(Object.assign(Object.create(null), ...Object.values(SHEET_GATED_COMMANDS)));

// Whether the command only runs while the Characters route shows its Actor.
export function isSheetGatedCommand(name) {
  return Object.hasOwn(SHEET_GATED_TABS, name);
}

// The tab a gated command also needs showing, or "" when any tab will do.
export function sheetGatedCommandTab(name) {
  return isSheetGatedCommand(name) ? SHEET_GATED_TABS[name] : "";
}
