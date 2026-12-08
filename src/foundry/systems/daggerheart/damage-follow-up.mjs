/** After an action: rolling its damage or healing into the action's own chat message, and
 * applying it. Both go through the message's own handlers (documents/chatMessage.mjs:163-208),
 * the ones the card's buttons call. The card's target rows need the canvas, so Mobile Deck
 * draws its own controls from the state read here. */
import { resolveActorSource } from "../../character-source.mjs";
import { canRevealDaggerheartMessage, messageFromActor } from "./action-messages.mjs";
import { collectionValues, fail, gmConnected, invalid, text } from "./system-data.mjs";

const SETTLE_STEP_MS = 50;
const SETTLE_LIMIT_MS = 1500;

const hasResult = damage => Boolean(damage) && typeof damage === "object" && Object.keys(damage).length > 0;

function resolveTargetActor(uuid, game) {
  try { return (globalThis.fromUuidSync ?? globalThis.foundry?.utils?.fromUuidSync)?.(uuid) ?? resolveActorSource(uuid, { game }); }
  catch { return null; }
}

// The targets this user may write to, as the system's own filter decides (chatMessage.mjs:304-306).
function writableTargets(targets, game) {
  return targets.filter(target => {
    const actor = resolveTargetActor(text(target?.actorId), game);
    return typeof actor?.canUserModify === "function" ? actor.canUserModify(game?.user, "update") === true : actor?.isOwner === true;
  });
}

/**
 * @typedef {object} DaggerheartDamageFollowUp
 * @property {string} messageId
 * @property {"" | "damage" | "healing"} kind   What the action deals; "" when it deals nothing.
 * @property {boolean} rolled            The damage or healing is already on the message.
 * @property {boolean} canRollDamage     This user may roll it now.
 * @property {boolean} canApplyDamage    This user may apply it now; otherwise the GM does.
 * @property {boolean} hasRoll           The action's roll was judged against its targets, so `hit` means something.
 * @property {{ name: string, img: string, hit: boolean | null }[]} targets
 */

/** @returns {DaggerheartDamageFollowUp} */
export function damageFollowUp(message, actor, game = globalThis.game) {
  const system = message?.system ?? {};
  const kind = system.hasHealing === true ? "healing" : system.hasDamage === true ? "damage" : "";
  const rolled = hasResult(system.damage);
  const mine = messageFromActor(message, actor) && canRevealDaggerheartMessage(message, game);
  const hasRoll = system.hasRoll === true;
  // Only a roll against a difficulty or a target is judged (dice/d20Roll.mjs postEvaluate). A plain
  // dice set is not, and the system leaves each of its targets marked as missed.
  const rolls = collectionValues(message?.rolls);
  const judged = hasRoll && !(rolls.length > 0 && typeof rolls[0]?.options?.roll?.success !== "boolean");
  const targets = collectionValues(system.targets);
  // Both getters read derived data that a message without targets never prepares.
  const read = key => { try { return system[key]; } catch { return null; } };
  const listed = read("hitTargets");
  const hitTargets = Array.isArray(listed) ? listed : targets.filter(target => target?.hit === true || !hasRoll);
  // A pending reaction roll makes the system ask in a dialog of its own before it applies.
  const pendingSave = system.hasSave === true && hitTargets.some(target => (target?.saved?.success ?? null) === null);
  const usable = Boolean(kind) && mine && Boolean(read("action"));
  return Object.freeze({
    messageId: text(message?.id),
    kind,
    rolled,
    canRollDamage: usable && !rolled && typeof message.onRollDamage === "function" && message.canUserModify?.(game?.user, "update") !== false,
    // Applying writes through the GM, so without one the request would be dropped silently.
    canApplyDamage: usable && rolled && !pendingSave && gmConnected(game) && typeof message.onApplyDamage === "function"
      && writableTargets(hitTargets, game).length > 0,
    hasRoll: judged,
    targets: Object.freeze(targets.slice(0, 20).map(target => Object.freeze({
      name: text(target?.name).slice(0, 100), img: text(target?.img), hit: judged && typeof target?.hit === "boolean" ? target.hit : null
    })))
  });
}

// This actor's own action message, or a refusal.
function ownMessage(actor, payload, game) {
  const id = payload?.messageId;
  if (typeof id !== "string" || !id || id.length > 128) invalid();
  const messages = game?.messages;
  const message = messages?.get?.(id) ?? collectionValues(messages).find(entry => entry?.id === id) ?? null;
  if (!message || !canRevealDaggerheartMessage(message, game) || !messageFromActor(message, actor)) {
    fail("TARGET_MISSING", "VEMOBILE.DAGGERHEART.MessageMissing", "That action is no longer in the chat.");
  }
  return message;
}

// The system writes the rolled damage to the message without waiting for it (dice/damageRoll.mjs buildPost).
async function settled(done) {
  for (let waited = 0; waited < SETTLE_LIMIT_MS && !done(); waited += SETTLE_STEP_MS) {
    await new Promise(resolve => setTimeout(resolve, SETTLE_STEP_MS));
  }
  return done();
}

const cardEvent = extra => ({ stopPropagation() {}, preventDefault() {}, ...extra });

/** ACTOR_COMMANDS.ROLL_DAGGERHEART_DAMAGE: `{ messageId }`. Rolls the action's damage or healing
 * into its message with no dialog. */
export async function rollDamage(actor, payload, context) {
  const game = globalThis.game;
  const message = ownMessage(actor, payload, game);
  if (!damageFollowUp(message, actor, game).canRollDamage) {
    fail("INVALID_STATE", "VEMOBILE.DAGGERHEART.NoDamageToRoll", "There is nothing left to roll for this action.");
  }
  context?.assertCurrent?.();
  // Shift rolls without the system's damage dialog.
  await message.onRollDamage(cardEvent({ shiftKey: true }));
  const rolled = await settled(() => hasResult(message.system?.damage));
  return Object.freeze({ messageId: String(message.id), rolled });
}

/** ACTOR_COMMANDS.APPLY_DAGGERHEART_DAMAGE: `{ messageId }`. Applies rolled damage or healing to
 * the hit targets this user may update. Everyone else's targets are the GM's to apply. */
export async function applyDamage(actor, payload, context) {
  const game = globalThis.game;
  const message = ownMessage(actor, payload, game);
  if (!damageFollowUp(message, actor, game).canApplyDamage) {
    fail("CAPABILITY_UNAVAILABLE", "VEMOBILE.DAGGERHEART.GmAppliesDamage", "The GM applies this from the chat.");
  }
  context?.assertCurrent?.();
  await message.onApplyDamage(cardEvent());
  return Object.freeze({ messageId: String(message.id), applied: true });
}
