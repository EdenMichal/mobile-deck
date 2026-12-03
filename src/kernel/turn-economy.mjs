// The Action, Bonus Action and Reaction a combatant has spent this turn.
//
// The record lives in a combatant flag as { round, used: { action, bonus, reaction } }.
// `round` is the round in which the combatant's own turn last started. Everything
// resets when that turn starts again, so a record from an older turn reads as
// nothing spent and no hook or GM client has to clear it.

export const TURN_ECONOMY_FLAG = "turnEconomy";
export const TURN_ECONOMY_KINDS = Object.freeze(["action", "bonus", "reaction"]);

const NOTHING_USED = Object.freeze({ action: false, bonus: false, reaction: false });

// Map a D&D5e activation type onto the turn resource it spends, if any.
export function economyKindForActivation(type) {
  const key = String(type ?? "").trim().toLowerCase();
  return TURN_ECONOMY_KINDS.includes(key) ? key : null;
}

// The round in which this combatant's own turn last started, from the combat's
// turn order. Null before the combat starts or when the combatant has no turn.
export function ownTurnRound({ started, round, turn, turnIds } = {}, combatantId) {
  const currentRound = Math.trunc(Number(round) || 0);
  if (!started || currentRound < 1 || !combatantId) return null;
  const index = Array.from(turnIds ?? []).indexOf(String(combatantId));
  if (index < 0) return null;
  const currentTurn = Number.isInteger(Number(turn)) ? Number(turn) : 0;
  return currentTurn >= index ? currentRound : currentRound - 1;
}

// Read what is spent for the turn that starts in `markerRound`.
export function readTurnEconomy(flag, markerRound) {
  if (markerRound === null || markerRound === undefined || Number(flag?.round) !== Number(markerRound)) return NOTHING_USED;
  const used = flag?.used ?? {};
  return Object.freeze(Object.fromEntries(TURN_ECONOMY_KINDS.map((kind) => [kind, used[kind] === true])));
}

// The flag value after marking one resource spent or ready again.
export function nextTurnEconomy(flag, markerRound, kind, used) {
  if (!TURN_ECONOMY_KINDS.includes(kind)) throw new TypeError(`Unknown turn resource: ${kind}`);
  return { round: Number(markerRound), used: { ...readTurnEconomy(flag, markerRound), [kind]: Boolean(used) } };
}
