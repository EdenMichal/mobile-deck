/** The Daggerheart death move, made from Mobile Deck when a character marks their last Hit Point.
 *
 * The system's DeathMove dialog (applications/dialogs/deathMove.mjs) is not used: in Foundryborne
 * 2.2.1 any actor update that sets a non-zero scar count throws in the character model's _preUpdate
 * (data/actor/character.mjs:838-850 reads `this.system`, which is already the system data), so a
 * native Avoid Death that earns a scar rolls and then stops: no scar, no Unconscious, no card.
 * Here the moves use the system's roll classes and actor methods, which are stable API, and only
 * the scar write (writeScars) knows about the bug.
 *
 * One rule differs from the system's on purpose: a scar ends the journey when it crosses out the
 * last Hope slot (the new Hope maximum is 0), as the rulebook says. The system compares the scar
 * count with a maximum that has already dropped, which makes the third scar fatal on six Hope.
 *
 * Every write is on the player's own actor: no GM is needed. */
import { localizeFoundry } from "../../localization.mjs";
import { clearLeftoverVulnerable } from "./conditions.mjs";
import { SYSTEM_ID, collectionValues, fail, invalid, isCharacter, label, number, resourceState, text, unavailable } from "./system-data.mjs";
import { rollFate } from "./trait-roll.mjs";

export const DEATH_MOVE_IDS = Object.freeze(["avoidDeath", "riskItAll", "blazeOfGlory"]);
const MOVE_FALLBACKS = Object.freeze({
  avoidDeath: { name: "Avoid Death", img: "icons/magic/time/hourglass-yellow-green.webp" },
  riskItAll: { name: "Risk It All", img: "icons/sundries/gaming/dice-pair-white-green.webp" },
  blazeOfGlory: { name: "Blaze Of Glory", img: "icons/magic/life/heart-cross-strong-flame-purple-orange.webp" }
});
const GUARANTEED_CRITICAL = "system.rules.roll.guaranteedCritical";
// The outcomes that end the death move; the default one (deathMove) is the state that asks for it.
const OUTCOME_STATUSES = Object.freeze(["unconscious", "dead", "defeated"]);
const CARD_TEMPLATE = "systems/daggerheart/templates/ui/chat/deathMove.hbs";

// Risk It All with Hope: the amount the player still has to split, by actor, until they settle it.
const pendingRisk = new Map();

const whole = value => Math.max(0, Math.trunc(number(value)));

function automation(game = globalThis.game) {
  try { return game?.settings?.get?.(SYSTEM_ID, "Automation") ?? null; } catch { return null; }
}

function configuredMove(id) {
  try { return globalThis.CONFIG?.DH?.GENERAL?.deathMoves?.[id] ?? null; } catch { return null; }
}

const moveName = id => label(`DAGGERHEART.CONFIG.DeathMoves.${id}.name`, MOVE_FALLBACKS[id].name);
const chatText = (key, fallback, data) => localizeFoundry(`DAGGERHEART.UI.Chat.deathMove.${key}`, fallback, data);

/** Every Hit Point marked and no outcome chosen yet (the system's deathMoveViable, read safely). */
export function deathMoveAvailable(actor) {
  try {
    const viable = actor?.system?.deathMoveViable;
    if (typeof viable === "boolean") return viable;
  } catch { /* fall through to the same rule */ }
  const hitPoints = resourceState(actor, "hitPoints");
  const statuses = collectionValues(actor?.statuses).map(status => text(status));
  return Boolean(hitPoints) && hitPoints.max > 0 && hitPoints.value >= hitPoints.max && !statuses.some(status => OUTCOME_STATUSES.includes(status));
}

/** The world automates this move (Automation.deathMoveAutomation). Unreadable counts as on, the system's default. */
export function deathMoveAutomated(id, game = globalThis.game) {
  return automation(game)?.deathMoveAutomation?.[id] !== false;
}

/**
 * @typedef {object} DaggerheartDeathMove
 * @property {"avoidDeath" | "riskItAll" | "blazeOfGlory"} id
 * @property {string} name
 * @property {string} description
 * @property {string} img
 * @property {boolean} automated   The world's deathMoveAutomation switch for this move.
 */

/** @returns {DaggerheartDeathMove[]} Always the three, in the system's order. */
export function deathMoves(game = globalThis.game) {
  return DEATH_MOVE_IDS.map(id => ({
    id,
    name: moveName(id),
    description: label(`DAGGERHEART.CONFIG.DeathMoves.${id}.description`, ""),
    img: text(configuredMove(id)?.img) || MOVE_FALLBACKS[id].img,
    automated: deathMoveAutomated(id, game)
  }));
}

/** The Blaze of Glory effect is on the actor: every duality roll is a critical. */
export function hasBlazeOfGlory(actor) {
  return collectionValues(actor?.effects).some(effect => collectionValues(effect?.changes).some(change => change?.key === GUARANTEED_CRITICAL));
}

/**
 * Set the actor's scar count. The plain update runs first, so a system version without the bug
 * takes that branch. On 2.2.1's TypeError the update runs again with `actor.system.system`
 * pointing at the system data, which is what the hook reads, and the shim is removed afterwards
 * whatever happens. Hope goes in the same update when it is above the new maximum: the hook adds
 * the clamped value onto what we send, and throws when the update has no Hope in it.
 */
export async function writeScars(actor, scars) {
  if (!Number.isSafeInteger(scars) || scars < 0) invalid();
  if (typeof actor?.update !== "function" || !actor.system) unavailable();
  const current = whole(actor.system.scars);
  const hope = resourceState(actor, "hope") ?? { value: 0, max: 0 };
  const hopeAboveNewMax = hope.value > hope.max - (scars - current);
  const update = { "system.scars": scars, ...(hopeAboveNewMax ? { "system.resources.hope.value": 0 } : {}) };
  try { await actor.update(update); }
  catch (error) {
    if (!(error instanceof TypeError) || Object.hasOwn(actor.system, "system")) throw error;
    Object.defineProperty(actor.system, "system", { value: actor.system, configurable: true });
    try { await actor.update(update); } finally { delete actor.system.system; }
  }
  if (whole(actor.system.scars) !== scars) fail("COMMAND_FAILED", "VEMOBILE.DAGGERHEART.ScarsNotWritten", "The scar could not be written. Add it on the Foundry sheet.");
}

async function setDefeated(actor, status) {
  if (typeof actor.setDeathMoveDefeated === "function") await actor.setDeathMoveDefeated(status);
}

// Clear every marked Hit Point and Stress, with the automatic Vulnerable a full Stress left.
async function clearAll(actor) {
  const stress = resourceState(actor, "stress");
  await actor.update({ "system.resources.hitPoints.value": 0, "system.resources.stress.value": 0 });
  if (stress) await clearLeftoverVulnerable(actor, stress.value, 0, stress.max);
}

async function avoidDeath(actor, automated) {
  const hope = label("DAGGERHEART.GENERAL.hope", "Hope");
  const fate = await rollFate(actor, { fateType: "Hope", title: moveName("avoidDeath"), headerTitle: `${hope} ${label("DAGGERHEART.GENERAL.fateRoll", "Fate Roll")}` });
  if (!fate) return null;
  const rolled = { die: fate.value, fear: null, critical: false, clear: 0 };
  if (!automated) return { ...rolled, outcome: "rolled", result: "" };
  const level = Math.max(1, whole(actor.system?.levelData?.level?.current));
  let outcome = "noScar";
  let result = chatText("avoidScar", "You have avoided a new scar.");
  if (fate.value <= level) {
    const scars = whole(actor.system.scars) + 1;
    const hopeMax = resourceState(actor, "hope")?.max ?? 0;
    await writeScars(actor, scars);
    if (hopeMax - 1 <= 0) {
      await setDefeated(actor, "dead");
      return { ...rolled, outcome: "journeysEnd", result: chatText("journeysEnd", "You have {scars} Scars and have crossed out your last Hope slot. Your character's journey ends.", { scars }) };
    }
    outcome = "scar";
    result = chatText("gainScar", "You gained a scar.");
  }
  await setDefeated(actor, "unconscious");
  return { ...rolled, outcome, result };
}

async function riskItAll(actor, automated) {
  if (typeof actor.diceRoll !== "function") unavailable();
  const name = moveName("riskItAll");
  // A reaction duality roll with no trait: it gains no Hope or Fear (deathMove.mjs:79-95).
  const risk = await actor.diceRoll({
    event: {}, title: name, headerTitle: label("DAGGERHEART.GENERAL.dualityDice", "Duality Dice"), actionType: "reaction",
    roll: { trait: null, difficulty: null, advantage: null },
    skips: { resources: true, triggers: true, reaction: true },
    type: "trait", hasRoll: true, dialog: { configure: false }
  });
  const roll = risk?.roll;
  if (!roll) return null;
  const hopeDie = whole(roll.hope?.value ?? roll.dHope?.total);
  const fearDie = whole(roll.fear?.value ?? roll.dFear?.total);
  const critical = roll.isCritical === true;
  const rolled = { die: hopeDie, fear: fearDie, critical, clear: 0 };
  if (!automated) return { ...rolled, outcome: "rolled", result: "" };
  const duality = Math.sign(number(roll.result?.duality ?? (roll.withHope ? 1 : roll.withFear ? -1 : 0)));
  if (critical) {
    await clearAll(actor);
    return { ...rolled, outcome: "cleared", result: chatText("riskItAllCritical", "Critical Rolled, clearing all marked Stress and Hit Points.") };
  }
  if (duality > 0) {
    const marked = (resourceState(actor, "hitPoints")?.value ?? 0) + (resourceState(actor, "stress")?.value ?? 0);
    if (hopeDie >= marked) {
      await clearAll(actor);
      return { ...rolled, outcome: "cleared", result: chatText("riskItAllSuccessWithEnoughHope", "The Hope value is more than the marked Stress and Hit Points. Both are cleared fully.") };
    }
    pendingRisk.set(text(actor.uuid), hopeDie);
    return { ...rolled, outcome: "choose", clear: hopeDie, result: chatText("riskItAllSuccess", "The hope die rolled higher, clear up to {hope} Stress And Hit Points.", { hope: hopeDie }) };
  }
  await setDefeated(actor, "dead");
  return { ...rolled, outcome: "dead", result: chatText("riskItAllFailure", "The fear die rolled higher. You have crossed through the veil of death.") };
}

/** The effect Blaze of Glory adds, as the system builds it (deathMove.mjs:133-153). */
export function blazeOfGloryEffect() {
  return {
    name: moveName("blazeOfGlory"),
    description: label("DAGGERHEART.CONFIG.DeathMoves.blazeOfGlory.description", ""),
    img: text(configuredMove("blazeOfGlory")?.img) || MOVE_FALLBACKS.blazeOfGlory.img,
    changes: [{ key: GUARANTEED_CRITICAL, mode: 2, value: "true" }]
  };
}

async function blazeOfGlory(actor, automated) {
  const rolled = { die: null, fear: null, critical: false, clear: 0 };
  if (!automated) return { ...rolled, outcome: "rolled", result: "" };
  if (typeof actor.createEmbeddedDocuments !== "function") unavailable();
  await actor.createEmbeddedDocuments("ActiveEffect", [blazeOfGloryEffect()]);
  await setDefeated(actor, "dead");
  return { ...rolled, outcome: "blaze", result: chatText("blazeOfGlory", "Blaze of Glory Effect Added!") };
}

const escapeHtml = value => text(value).replace(/[&<>"']/gu, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[character]);

/** Post the death move card: the system's template when it renders, a plain message otherwise. */
export async function postDeathMoveCard(actor, id, result, game = globalThis.game) {
  const Message = (typeof globalThis.getDocumentClass === "function" ? globalThis.getDocumentClass("ChatMessage") : null) ?? globalThis.ChatMessage;
  if (typeof Message?.create !== "function") return false;
  const title = moveName(id);
  const description = label(`DAGGERHEART.CONFIG.DeathMoves.${id}.description`, "");
  const img = text(configuredMove(id)?.img) || MOVE_FALLBACKS[id].img;
  let content = "";
  try {
    const render = globalThis.foundry?.applications?.handlebars?.renderTemplate;
    if (typeof render !== "function") throw new Error("No template renderer");
    content = await render(CARD_TEMPLATE, {
      player: actor.name, actor, actorId: actor._id ?? actor.id, author: game?.users?.get?.(game?.user?.id) ?? game?.user,
      title, img, description, result, open: "", showRiskItAllButton: false, riskItAllButtonLabel: "", riskItAllHope: 0
    });
  } catch { content = ""; }
  if (!text(content).trim()) content = `<p><strong>${escapeHtml(title)}</strong></p>${result ? `<p>${escapeHtml(result)}</p>` : ""}`;
  let speaker;
  try { speaker = Message.getSpeaker?.({ actor }); } catch { speaker = undefined; }
  await Message.create({
    user: game?.user?.id, content, title: chatText("title", "Death Move"), ...(speaker ? { speaker } : {}),
    flags: { daggerheart: { cssClass: "dh-chat-message dh-style" } }
  });
  return true;
}

const MOVES = Object.freeze({ avoidDeath, riskItAll, blazeOfGlory });

/** ACTOR_COMMANDS.TAKE_DAGGERHEART_DEATH_MOVE: `{ move }`. Returns `{ move, outcome, die, fear,
 * critical, clear, result }`. `outcome` is scar, noScar, journeysEnd, cleared, choose, dead, blaze,
 * or rolled when the world resolves the move by hand. `clear` is what is left to split after
 * Risk It All with Hope (SETTLE_DAGGERHEART_RISK), 0 otherwise. Null when no roll was made. */
export async function takeDeathMove(actor, payload, context) {
  const id = payload?.move;
  if (!DEATH_MOVE_IDS.includes(id)) invalid();
  if (!isCharacter(actor)) unavailable();
  if (!deathMoveAvailable(actor)) fail("INVALID_STATE", "VEMOBILE.DAGGERHEART.NoDeathMove", "There is no death move to make now.");
  context?.assertCurrent?.();
  pendingRisk.delete(text(actor.uuid));
  const outcome = await MOVES[id](actor, deathMoveAutomated(id));
  if (!outcome) return null;
  try { await postDeathMoveCard(actor, id, outcome.result); }
  catch (error) { console.warn("Mobile Deck | The death move card could not be posted", error); }
  return Object.freeze({ move: id, ...outcome });
}

/** What Risk It All left this actor to split, 0 when nothing. */
export const pendingRiskAmount = actor => pendingRisk.get(text(actor?.uuid)) ?? 0;

/** ACTOR_COMMANDS.SETTLE_DAGGERHEART_RISK: `{ hitPoints, stress }`, the marks to clear after
 * Risk It All with Hope. Together they may not pass the Hope die, and each may not pass its marks. */
export async function settleRisk(actor, payload, context) {
  if (!isCharacter(actor) || typeof actor.update !== "function") unavailable();
  const amount = pendingRiskAmount(actor);
  if (!amount) fail("INVALID_STATE", "VEMOBILE.DAGGERHEART.NoRiskToSettle", "There is nothing left to clear from Risk It All.");
  const { hitPoints, stress } = payload ?? {};
  if (![hitPoints, stress].every(value => Number.isSafeInteger(value) && value >= 0) || hitPoints + stress > amount) invalid();
  const marks = { hitPoints: resourceState(actor, "hitPoints"), stress: resourceState(actor, "stress") };
  if (hitPoints > (marks.hitPoints?.value ?? 0) || stress > (marks.stress?.value ?? 0)) invalid();
  context?.assertCurrent?.();
  await actor.update({
    "system.resources.hitPoints.value": marks.hitPoints.value - hitPoints,
    "system.resources.stress.value": marks.stress.value - stress
  });
  pendingRisk.delete(text(actor.uuid));
  if (stress) await clearLeftoverVulnerable(actor, marks.stress.value, marks.stress.value - stress, marks.stress.max);
  return Object.freeze({ hitPoints, stress });
}
