import { speakerMatchesActor } from "../../character-source.mjs";
import { localizeFoundry } from "../../localization.mjs";
import { label } from "./system-data.mjs";

/** Apply Foundry's message visibility rules before a Daggerheart card or roll is shown. */
export function canRevealDaggerheartMessage(message, game = globalThis.game) {
  return message?.visible !== false && message?.isContentVisible !== false && (!message?.blind || game?.user?.isGM === true);
}

// The roll and ability-use message types carry the source Item id (data/chat-message/actorRoll.mjs:44-49).
export function daggerheartMessageReferencesItem(message, itemId) {
  const source = message?.system?.source;
  return Boolean(itemId) && String(source?.item ?? "") === String(itemId);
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
  const outcome = critical ? label("DAGGERHEART.GENERAL.criticalSuccess", "Critical Success")
    : reaction ? "" : withThing(tone === "hope" ? hope : fear);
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
    return speakerMatchesActor(message, actor) && daggerheartMessageReferencesItem(message, item.id);
  },
  // Accept a message only when its speaker, item and author match this request.
  acceptsAction(message, actor, item, _command, _payload, userId, initiatingUserId) {
    if (!canRevealDaggerheartMessage(message) || !speakerMatchesActor(message, actor)) return false;
    const author = String(message?.author?.id ?? message?.user?.id ?? message?.user ?? initiatingUserId ?? "");
    if (author !== String(userId)) return false;
    return item ? daggerheartMessageReferencesItem(message, item.id) : Boolean(message?.rolls?.length);
  },
  // Item use arrives with the mobile roll sheet; nothing places a template from here yet.
  watchItemUsage() { return Object.freeze({ pending: false, finish() {}, dispose() {} }); },
  describeRoll: describeDaggerheartRoll
});
