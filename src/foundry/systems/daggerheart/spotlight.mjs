/** Daggerheart's spotlight in Mobile Deck's combat records, and the three things a phone may do
 * with it: a player asks for it or withdraws the ask, and a GM hands it over or clears it.
 *
 * The data follows Foundryborne 2.2.1. `combat.turn` indexes the holder in `combat.turns` (the
 * system's own sort: characters, then adversaries, each by name) and is null for nobody.
 * `combatant.system.spotlight = { requesting, requestOrderIndex }` (module/data/combatant.mjs), and
 * the GM's request queue lists only requests with an index above 0, oldest first
 * (applications/ui/combatTracker.mjs:56-82). `combatant.system.isDefeated` throws in 2.2.1, so
 * nothing here reads it. */
import { SYSTEM_ID, appClassesSupported, collectionValues, fail, invalid } from "./system-data.mjs";

const spotlightState = combatant => combatant?.system?.spotlight ?? {};
const requesting = combatant => spotlightState(combatant).requesting === true;
const requestIndex = combatant => {
  const index = Number(spotlightState(combatant).requestOrderIndex);
  return Number.isSafeInteger(index) && index > 0 ? index : 0;
};
const isNpc = combatant => combatant?.isNPC === true;
const idOf = combatant => String(combatant?.id ?? "");
const isHolder = (combat, combatant) => Boolean(combatant) && idOf(spotlightHolder(combat)) === idOf(combatant) && idOf(combatant) !== "";

function setting(game, key) {
  try { return game?.settings?.get?.(SYSTEM_ID, key); } catch { return undefined; }
}

/** Tokens each character starts with while the action-token variant rule is on, else null. */
export function actionTokenAllowance(game = globalThis.game) {
  const rule = setting(game, "VariantRules")?.actionTokens;
  if (rule?.enabled !== true) return null;
  const tokens = Math.trunc(Number(rule.tokens));
  return Number.isFinite(tokens) && tokens > 0 ? tokens : null;
}

/** The combatant holding the spotlight, or null for nobody. */
export function spotlightHolder(combat) {
  if (!Number.isInteger(combat?.turn)) return null;
  return combat.combatant ?? Array.from(combat.turns ?? [])[combat.turn] ?? null;
}

/** Everyone asking for the spotlight, first asked first. An ask written without an index
 * (another client that set only `requesting`) waits behind the numbered ones. */
export function spotlightRequests(combat) {
  const all = collectionValues(combat?.combatants).length ? collectionValues(combat.combatants) : Array.from(combat?.turns ?? []);
  const order = Array.from(combat?.turns ?? all).map(idOf);
  return all.filter(requesting).map(combatant => ({ combatant, index: requestIndex(combatant) || Infinity, turn: order.indexOf(idOf(combatant)) }))
    .sort((left, right) => left.index - right.index || left.turn - right.turn)
    .map(entry => entry.combatant);
}

function owns(combatant, user) {
  if (!combatant || !user) return false;
  try {
    if (typeof combatant.testUserPermission === "function") return combatant.testUserPermission(user, "OWNER") === true;
    if (typeof combatant.actor?.testUserPermission === "function") return combatant.actor.testUserPermission(user, "OWNER") === true;
  } catch { return false; }
  return combatant.isOwner === true;
}

/** integration.combat.combatFields: the spotlight as the whole table sees it. */
export function spotlightCombatFields(combat, game = globalThis.game) {
  return {
    spotlight: Object.freeze({
      holderId: String(spotlightHolder(combat)?.id ?? ""),
      requestQueue: setting(game, "SpotlightRequestQueue") === true,
      actionTokens: actionTokenAllowance(game)
    })
  };
}

/** integration.combat.combatantFields: one row's spotlight state for this user.
 * The request button is the owner's, never the GM's (the GM gives the spotlight instead), and a
 * holder may still withdraw a request left over from before. */
export function spotlightCombatantFields(combatant, user, combat = null, game = globalThis.game) {
  const asking = requesting(combatant);
  const place = asking && combat ? spotlightRequests(combat).findIndex(entry => idOf(entry) === idOf(combatant)) + 1 : 0;
  const holding = isHolder(combat, combatant);
  const allowance = isNpc(combatant) ? null : actionTokenAllowance(game);
  const tokens = Math.trunc(Number(combatant?.system?.actionTokens));
  return {
    spotlightRequested: asking,
    spotlightRequestOrder: Math.max(0, place),
    canRequestSpotlight: Boolean(combat?.started) && !isNpc(combatant) && user?.isGM !== true && owns(combatant, user) && (!holding || asking),
    actionTokens: allowance === null ? null : Math.min(Math.max(0, Number.isFinite(tokens) ? tokens : allowance), allowance)
  };
}

/** integration.combat.controlFields: what the GM bar may offer. */
export function spotlightControlFields(combat, game = globalThis.game) {
  let canModify = false;
  try { canModify = Boolean(combat && game?.user?.isGM && (typeof combat.canUserModify !== "function" || combat.canUserModify(game.user, "update", { turn: 0, round: 0 }))); }
  catch { canModify = false; }
  const canGive = canModify && Boolean(combat?.started);
  return { canGiveSpotlight: canGive, canClearSpotlight: canGive && Number.isInteger(combat?.turn) };
}

/** The owner asks for the spotlight or withdraws the ask. `wanted` is the state to end in, so a
 * repeated tap changes nothing. Both fields are always written: an ask with index 0 never
 * reaches the GM's queue. */
export async function requestSpotlight(combat, combatant, wanted) {
  if (typeof wanted !== "boolean") invalid();
  if (wanted && isHolder(combat, combatant)) {
    fail("STALE_VALUE", "VEMOBILE.DAGGERHEART.HoldsSpotlight", "This character already has the spotlight.");
  }
  if (requesting(combatant) === wanted && (!wanted || requestIndex(combatant) > 0)) return Object.freeze({ changed: false });
  const indexes = collectionValues(combat?.combatants).filter(entry => !isNpc(entry)).map(requestIndex);
  const requestOrderIndex = wanted ? Math.max(0, ...indexes) + 1 : 0;
  await combatant.update({ "system.spotlight": { requesting: wanted, requestOrderIndex } });
  return Object.freeze({ changed: true });
}

// The tracker's own spotlight methods act on the combat it views, and also tick spotlight
// countdowns, spend an action token under automation and expire "until you act" effects.
function nativeTracker(combat, { game, ui }) {
  const tracker = ui?.combat;
  return appClassesSupported(game) && tracker?.viewed === combat ? tracker : null;
}

function sortedIds(combat) {
  const combatants = collectionValues(combat?.combatants);
  const sort = typeof combat?._sortCombatants === "function" ? combat._sortCombatants.bind(combat) : null;
  return (sort ? [...combatants].sort(sort) : Array.from(combat?.turns ?? combatants)).map(idOf);
}

/** GM: hand the spotlight to this combatant. The native call toggles, so the holder is refused. */
export async function giveSpotlight(combat, combatant, { game = globalThis.game, ui = globalThis.ui } = {}) {
  if (isHolder(combat, combatant)) fail("STALE_VALUE", "VEMOBILE.DAGGERHEART.HoldsSpotlight", "This character already has the spotlight.");
  const tracker = nativeTracker(combat, { game, ui });
  if (typeof tracker?.setCombatantSpotlight === "function") {
    await tracker.setCombatantSpotlight(combatant.id);
    return Object.freeze({ native: true });
  }
  // Without the tracker: move the spotlight and clear this combatant's ask, but no countdown
  // ticks, token spend or effect expiry.
  const turn = sortedIds(combat).indexOf(idOf(combatant));
  if (turn < 0) invalid();
  await combat.update({ turn, round: (Number(combat.round) || 0) + 1 });
  await combatant.update({ "system.spotlight": { requesting: false, requestOrderIndex: 0 } });
  return Object.freeze({ native: false });
}

/** GM: nobody holds the spotlight. */
export async function clearSpotlight(combat, { game = globalThis.game, ui = globalThis.ui } = {}) {
  if (!Number.isInteger(combat?.turn)) fail("STALE_VALUE", "VEMOBILE.DAGGERHEART.NoSpotlight", "Nobody has the spotlight.");
  const tracker = nativeTracker(combat, { game, ui });
  if (typeof tracker?.clearTurn === "function") {
    await tracker.clearTurn();
    return Object.freeze({ native: true });
  }
  await combat.update({ turn: null, round: (Number(combat.round) || 0) + 1 });
  return Object.freeze({ native: false });
}

export const spotlightActions = Object.freeze({ requestSpotlight, giveSpotlight, clearSpotlight });
