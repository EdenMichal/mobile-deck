import { resolveActiveCombat } from "../../active-combat.mjs";
import { MODULE_ID } from "../../preferences.mjs";
import { TURN_ECONOMY_FLAG, economyKindForActivation, nextTurnEconomy, ownTurnRound } from "../../../kernel/turn-economy.mjs";

// The Actions tab's turn tracker, written from every client.
//
// D&D5e fires dnd5e.postUseActivity on the client that used the Activity, after it ran.
// Listening there marks the resource whether the player used it from Mobile Deck,
// Foundry's own sheet, the hotbar, a macro or another module, on a phone or a desktop.

/** Mark the turn resource of every Activity this client uses. Returns the hook id. */
export function registerTurnEconomyTracking({ hooks = globalThis.Hooks } = {}) {
  if (typeof hooks?.on !== "function") return null;
  // Never return false here: D&D5e reads that as "stop the Activity's follow-up actions".
  return hooks.on("dnd5e.postUseActivity", (activity) => {
    void markSpentInCombat(activity?.actor ?? activity?.item?.actor, activity?.activation?.type);
  });
}

/** Find the Actor's own combatant in the active, started combat. */
export function ownedCombatantInCombat(actor, game = globalThis.game) {
  const combat = resolveActiveCombat(game);
  if (!combat?.started || !actor) return null;
  const combatant = Array.from(combat.combatants ?? [])
    .find((entry) => (entry?.actor === actor || (!actor.isToken && entry?.actorId === actor.id)) && entry.isOwner);
  return combatant ? { combat, combatant } : null;
}

/** The round in which this combatant's current turn started, from the live turn order. */
export function combatantTurnRound(combat, combatant) {
  return ownTurnRound({ started: combat.started, round: combat.round, turn: combat.turn,
    turnIds: Array.from(combat.turns ?? [], (entry) => String(entry?.id ?? "")) }, String(combatant.id ?? ""));
}

/** Mark the Action, Bonus Action or Reaction an Activity just spent. The Activity
 * already ran, so a failed write is reported to the console and never undoes it. */
export async function markSpentInCombat(actor, activationType) {
  const kind = economyKindForActivation(activationType);
  if (!kind || !["character", "npc"].includes(actor?.type)) return;
  try {
    const found = ownedCombatantInCombat(actor);
    if (!found || typeof found.combatant.setFlag !== "function") return;
    const round = combatantTurnRound(found.combat, found.combatant);
    if (round === null) return;
    const current = found.combatant.getFlag?.(MODULE_ID, TURN_ECONOMY_FLAG);
    if (current?.round === round && current?.used?.[kind] === true) return;
    await found.combatant.setFlag(MODULE_ID, TURN_ECONOMY_FLAG, nextTurnEconomy(current, round, kind, true));
  } catch (error) {
    console.warn("Mobile Deck | Could not mark the turn resource as spent", error);
  }
}
