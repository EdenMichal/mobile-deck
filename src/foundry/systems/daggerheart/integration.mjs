import { createActorDirectoryRecord, createActorViewRecord } from "./actor-view.mjs";
import { daggerheartActorActions } from "./actor-actions.mjs";
import { daggerheartActionMessages } from "./action-messages.mjs";
import { createDaggerheartActionSessionGateway } from "./action-session-gateway.mjs";
import { createDaggerheartBiographyGateway } from "./biography-gateway.mjs";
import { createDaggerheartQuickbarGateway } from "./quickbar-gateway.mjs";
import { createDaggerheartHotbarGateway } from "./hotbar-gateway.mjs";
import { createDaggerheartQueryGateway } from "./user-queries.mjs";
import { createDaggerheartChatGuards } from "./chat-guards.mjs";
import { createDaggerheartPartyRest } from "./party-rest.mjs";
import { partyReferenceUuids, registerDaggerheartPartyRelay } from "./party.mjs";
import { tableClientSettingChanged, tableSnapshot } from "./table-state.mjs";
import { createActorEditorGateway } from "../../native-actor-editor-gateway.mjs";
import { createFoundryTemplatePlacementGateway } from "../../native-template-placement-gateway.mjs";
import { createNativeTokenPlacementGateway } from "../../native-token-placement-gateway.mjs";
import { CommandError } from "../../command-support.mjs";
import { localizeFoundry } from "../../localization.mjs";
import { SYSTEM_ID } from "./system-data.mjs";
import { spotlightActions, spotlightCombatFields, spotlightCombatantFields, spotlightControlFields } from "./spotlight.mjs";

/** Daggerheart (Foundryborne) integration: player characters only. Adversaries, companions,
 * environments and parties stay with the native sheets, as does anything not built here yet.
 * A character's sheet shows its party's stash, gold and members (party.mjs). */
const actorTypes = Object.freeze(["character"]);
const unavailable = () => { throw new CommandError("CAPABILITY_UNAVAILABLE", localizeFoundry("VEMOBILE.DAGGERHEART.NativeEditorRequired", "Use the native Daggerheart sheet for this operation.")); };

export const daggerheartIntegration = Object.freeze({
  id: SYSTEM_ID,
  assertCompatible(game) {
    const generation = Number(game?.release?.generation ?? String(game?.version ?? "").split(".")[0]);
    if (!Number.isInteger(generation) || generation < 14) throw new CommandError("UNSUPPORTED_CORE", localizeFoundry("VEMOBILE.DAGGERHEART.RequiresV14", "Daggerheart support requires Foundry v14 or later."));
  },
  actors: Object.freeze({
    directory: createActorDirectoryRecord, view: createActorViewRecord,
    // A character's snapshot follows its party (the stash and gold) and the other members (the overview).
    references: actor => actor?.type === "character" ? partyReferenceUuids(actor) : [],
    eligible(actor, user, { canObserve }) {
      if (!actorTypes.includes(actor?.type)) return false;
      return canObserve(actor, user);
    },
    // The chooser shows the level, and the class Item names the class and picks the theme.
    directoryFieldsChanged(fields) { return fields.some(field => /^system\.levelData(?:\.|$)/u.test(field)); },
    directoryItemChanged(item) { return item?.type === "class"; },
    // A quickbar slot follows its item: added or removed, renamed, equipped, moved to or from the vault, actions edited.
    quickbarItemChanged(hook, item, fields = []) {
      if (item?.parent?.type !== "character") return false;
      if (hook === "createItem" || hook === "deleteItem") return true;
      return fields.some(field => /^(?:name|img|system\.(?:equipped|inVault|actions|attack))(?:\.|$)/u.test(field));
    },
    // A party appearing, going away, or changing its members or ownership can change which party a
    // character shows, so the selected character re-reads it. Changes to the party it shows already
    // refresh through references.
    refreshesSelectedActor(hook, document, fields = []) {
      if (document?.type !== "party") return false;
      if (hook === "createActor" || hook === "deleteActor") return true;
      return hook === "updateActor" && fields.some(field => /^(?:ownership|system\.partyMembers)(?:\.|$)/u.test(field));
    }
  }),
  /** The system's always-on desktop windows: the Fear tracker, the countdowns and the effects
   * display. They render again whenever their data changes, so the mobile interface would
   * otherwise admit each one as a floating window over the sheet and its dialogs. */
  ownsPersistentHud(application, ui = globalThis.ui) {
    return Boolean(application) && [ui?.resources, ui?.countdowns, ui?.effectsDisplay].includes(application);
  },
  actions: daggerheartActorActions,
  messages: daggerheartActionMessages,
  // Homebrew, automation and variant-rule settings all change what a character record says.
  settingsInvalidation(key) {
    return key.startsWith(`${SYSTEM_ID}.`) ? { domains: Object.freeze(["actors", "combat"]), refreshSelectedActor: true } : null;
  },
  // The spotlight queue, variant rules and other settings are often saved for the first time
  // mid-session, which raises createSetting rather than updateSetting.
  settingsInvalidateOnCreate: true,
  // This user's own Appearance setting (client scope) decides whether Fear and the countdowns show.
  clientSettingsInvalidation(key) {
    return tableClientSettingChanged(key) ? { domains: Object.freeze(["combat"]) } : null;
  },
  /** The GM's Fear and the countdowns this user may see, read-only, with the combat domain. */
  table: Object.freeze({ snapshot: tableSnapshot }),
  initiativeDecimals: () => 0,
  /** Daggerheart has no initiative and no turn order: the spotlight moves by choice, `combat.turn`
   * is null until someone holds it, and the round only counts spotlight passes. */
  combat: Object.freeze({
    usesInitiative: false,
    turnControls: "spotlight",
    showsRound: false,
    // combatant.system.isDefeated throws in 2.2.1 (it indexes a config function), so it is not read.
    combatantFields: (combatant, user, combat) => spotlightCombatantFields(combatant, user, combat),
    combatFields: (combat, game) => spotlightCombatFields(combat, game),
    controlFields: (combat, game) => spotlightControlFields(combat, game),
    // Ask for the spotlight (the owner), hand it over or clear it (the GM).
    actions: spotlightActions
  }),
  services: Object.freeze({
    actorEditor: options => createActorEditorGateway({ ...options, actorTypes }),
    // Evasion, thresholds and armor are derived; there is no armor class editor or effect manager to host yet.
    armorClass: () => Object.freeze({ open: unavailable }),
    activeEffects: () => Object.freeze({ open: unavailable, select: unavailable, close() {} }),
    actionSession: createDaggerheartActionSessionGateway,
    biography: createDaggerheartBiographyGateway,
    quickbar: createDaggerheartQuickbarGateway,
    hotbar: createDaggerheartHotbarGateway,
    // Native defaults: Daggerheart 2.2.1 places its templates through core Foundry.
    templates: createFoundryTemplatePlacementGateway,
    tokenPlacement: createNativeTokenPlacementGateway,
    // The armor and reaction prompts, in place of the system's dialogs while Mobile Deck shows.
    userQueries: createDaggerheartQueryGateway,
    // Inline rolls and target rows in chat, journals and sheets, which reach for the canvas when touched.
    chatGuards: createDaggerheartChatGuards,
    // A GM's party rest, as Mobile Deck's rest prompt for a character this player owns.
    partyRest: createDaggerheartPartyRest,
    // Party stash and gold moves: every client registers the GM-side query; only the active GM is asked.
    partyRelay: registerDaggerheartPartyRelay
  })
});
