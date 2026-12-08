import { speakerMatchesActor } from "../../character-source.mjs";
import { localizeFoundry } from "../../localization.mjs";
import { label } from "./system-data.mjs";

/** Apply Foundry's message visibility rules before a Daggerheart card or roll is shown. */
export function canRevealDaggerheartMessage(message, game = globalThis.game) {
  return message?.visible !== false && message?.isContentVisible !== false && (!message?.blind || game?.user?.isGM === true);
}

// The roll and ability-use message types carry their source: the actor's uuid and the Item
// and action ids (data/chat-message/actorRoll.mjs:44-49).
export function daggerheartMessageReferencesItem(message, itemId) {
  const source = message?.system?.source;
  return Boolean(itemId) && String(source?.item ?? "") === String(itemId);
}

/** Whether a message is this actor's. The source actor decides when the message names one: an
 * ability-use card is spoken by the user's assigned character, whoever acted (fields/actionField.mjs:296). */
export function messageFromActor(message, actor) {
  const source = String(message?.system?.source?.actor ?? "");
  return source ? source === String(actor?.uuid ?? "") : speakerMatchesActor(message, actor);
}

// A duality roll, known by its shape: the system's roll classes are not importable here.
// FateRoll carries the same five getters and one die, so its `fateDie` rules it out.
function isDualityRoll(roll) {
  if (!roll || typeof roll !== "object" || "fateDie" in roll) return false;
  return ["dHope", "dFear", "isCritical", "withHope", "withFear"].every(key => key in roll);
}

/** Dress a duality roll for the result overlay: which die won, and what each die is.
 * Returns null for every other roll, so the overlay shows it as a plain total.
 * The die labels follow the roll's own dice order (dice/dualityRoll.mjs:30-56). */
export function describeDaggerheartRoll(roll, _message) {
  if (!isDualityRoll(roll)) return null;
  const hope = label("DAGGERHEART.GENERAL.hope", "Hope");
  const fear = label("DAGGERHEART.GENERAL.fear", "Fear");
  const critical = roll.isCritical === true;
  const tone = critical ? "critical" : roll.withHope === true ? "hope" : roll.withFear === true ? "fear" : "";
  if (!tone) return null;
  const dieLabels = [hope, fear];
  if (roll.dAdvantage) dieLabels.push(label("DAGGERHEART.GENERAL.Advantage.full", "Advantage"));
  else if (roll.dDisadvantage) dieLabels.push(label("DAGGERHEART.GENERAL.Disadvantage.full", "Disadvantage"));
  // A reaction roll generates no Hope or Fear, and the native card leaves the phrase off too.
  const reaction = roll.options?.actionType === "reaction";
  // Known once the roll was made against a difficulty or a target (dice/d20Roll.mjs postEvaluate).
  const success = roll.options?.roll?.success;
  const result = typeof success !== "boolean" ? ""
    : success ? label("DAGGERHEART.GENERAL.success", "Success") : label("DAGGERHEART.GENERAL.failure", "Failure");
  const thing = tone === "hope" ? hope : fear;
  const outcome = critical ? label("DAGGERHEART.GENERAL.criticalSuccess", "Critical Success")
    : reaction ? result
      : result ? localizeFoundry("VEMOBILE.DAGGERHEART.ResultWith", "{result} with {thing}", { result, thing }) : withThing(thing);
  return Object.freeze({ ...(outcome ? { outcome } : {}), tone, dieLabels: Object.freeze(dieLabels) });
}

// "With Hope" in the system's own words; the key takes a {thing} placeholder.
const withThing = thing => localizeFoundry("DAGGERHEART.GENERAL.withThing", "With {thing}", { thing });

export const daggerheartActionMessages = Object.freeze({
  canReveal: canRevealDaggerheartMessage,
  // Daggerheart messages do not point back at the message that started them.
  originatingMessageId: () => "",
  referencesItem: daggerheartMessageReferencesItem,
  rootMatches(message, actor, item) {
    return messageFromActor(message, actor) && daggerheartMessageReferencesItem(message, item.id);
  },
  // Accept a message only when its actor, item, action and author match this request.
  acceptsAction(message, actor, item, _command, payload, userId, initiatingUserId) {
    if (!canRevealDaggerheartMessage(message) || !messageFromActor(message, actor)) return false;
    const author = String(message?.author?.id ?? message?.user?.id ?? message?.user ?? initiatingUserId ?? "");
    if (author !== String(userId)) return false;
    if (!item) return Boolean(message?.rolls?.length);
    const action = String(message?.system?.source?.action ?? "");
    return daggerheartMessageReferencesItem(message, item.id) && (!payload?.actionId || !action || action === String(payload.actionId));
  },
  // Using an action places nothing: an action's areas are placed from its chat card, and
  // Mobile Deck switches that button off (it needs the canvas). So there is nothing to wait for.
  watchItemUsage() { return Object.freeze({ pending: false, finish() {}, dispose() {} }); },
  describeRoll: describeDaggerheartRoll
});
