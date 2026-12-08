/** A trait roll from Mobile Deck's own roll sheet. The system's dialog never opens: the choices
 * arrive in the payload and the roll is built headless, as actor.rollTrait builds it
 * (documents/actor.mjs:529-551) with `dialog.configure` off. */
import { localizeFoundry } from "../../localization.mjs";
import { applyOwnResources, assertHope, queuedResources, rollChoices } from "./roll-support.mjs";
import { TRAIT_KEYS, gmConnected, invalid, isCharacter, label, unavailable } from "./system-data.mjs";

const TRAIT_FALLBACKS = Object.freeze({ agility: "Agility", strength: "Strength", finesse: "Finesse", instinct: "Instinct", presence: "Presence", knowledge: "Knowledge" });

/** ACTOR_COMMANDS.ROLL_ABILITY: `{ ability, advantage?, experiences?, reaction? }`.
 * `ability` is one of the six trait keys; `advantage` is -1, 0 or 1 (default 0); `experiences`
 * lists this actor's experience ids, one Hope each (default none); `reaction` rolls without
 * generating Hope or Fear (default false). */
export async function rollTrait(actor, payload, context) {
  const result = await rollDuality(actor, {
    trait: payload?.ability,
    advantage: payload?.advantage ?? 0,
    experiences: payload?.experiences ?? [],
    reaction: payload?.reaction ?? false
  }, context);
  // A system hook refused the roll.
  if (!result) return null;
  // The gateway reads the new message for the result overlay; `message` names it when the system returns one.
  return Object.freeze({ message: result.message ?? null });
}

/** One headless duality roll for a trait, as the system builds it with `dialog.configure` off.
 * Settles Hope for the experiences the way the trait roll always has, and returns the system's
 * result (`{ roll, message, ... }`), or null when a system hook refused the roll.
 * `difficulty` rolls against a number (a reaction roll's save); `title` replaces the trait title. */
export async function rollDuality(actor, { trait, advantage = 0, experiences = [], reaction = false, difficulty = null, title = "" } = {}, context = null) {
  if (typeof trait !== "string" || !TRAIT_KEYS.includes(trait)) invalid();
  if (typeof reaction !== "boolean") invalid();
  if (difficulty !== null && (!Number.isFinite(difficulty) || !Number.isInteger(difficulty))) invalid();
  if (typeof title !== "string") invalid();
  if (!isCharacter(actor) || typeof actor.diceRoll !== "function") unavailable();
  const choices = rollChoices(actor, { advantage, experiences });
  assertHope(actor, choices.experiences.length);
  context?.assertCurrent?.();
  const ability = label(`DAGGERHEART.CONFIG.Traits.${trait}.name`, TRAIT_FALLBACKS[trait]);
  const result = await actor.diceRoll({
    // The system reads the event's modifier keys, so it must be an object.
    event: {},
    title: title || localizeFoundry("DAGGERHEART.UI.Chat.dualityRoll.abilityCheckTitle", "{ability} Roll", { ability }),
    headerTitle: `${label("DAGGERHEART.GENERAL.dualityRoll", "Duality Roll")}: ${actor.name ?? ""}`,
    effects: await rollEffects(actor),
    roll: { trait, type: "trait", advantage: choices.advantage ?? 0, ...(difficulty === null ? {} : { difficulty }) },
    experiences: [...choices.experiences],
    hasRoll: true,
    actionType: reaction ? "reaction" : "action",
    dialog: { configure: false }
  });
  if (!result) return null;
  await settleResources(actor, result.resourceUpdates, choices.experiences.length);
  return result;
}

// The actor's roll-bonus effects, as the native trait roll collects them. A roll without them is still a roll.
async function rollEffects(actor) {
  try { return await globalThis.game?.system?.api?.data?.actions?.actionsTypes?.base?.getEffects?.(actor) ?? []; }
  catch { return []; }
}

// A headless roll queues what the dice generated (Hope, Stress, Fear, when the world automates
// them) and nothing for the experiences, so their Hope is added here: one each.
async function settleResources(actor, updates, experienceCount) {
  if (!updates || typeof updates.addResources !== "function") return;
  if (experienceCount) updates.addResources([{ key: "hope", value: -experienceCount, total: -experienceCount }]);
  // updateResources hands the write to a GM over the system socket, and the request is
  // dropped when no GM is connected. An owner may write these fields, so do that instead.
  if (gmConnected() && typeof updates.updateResources === "function") {
    await updates.updateResources();
    return;
  }
  await applyOwnResources(actor, queuedResources(updates));
}

/** A headless fate roll: one Hope or Fear die, posted to chat with no dialog, as the system's
 * enrichedFateRoll builds it (enrichers/FateRollEnricher.mjs) with `dialog.configure` off.
 * Resolves to `{ dice, value, fateDie }` from the roll, or null when nothing was rolled.
 * `actor` may be null: the roll is then not tied to a character, as a native button with no target. */
export async function rollFate(actor, { fateType = "Hope", title = "", headerTitle = "" } = {}) {
  const type = String(fateType).toLowerCase() === "fear" ? "Fear" : String(fateType).toLowerCase() === "hope" ? "Hope" : "";
  if (!type) invalid();
  const FateRoll = globalThis.CONFIG?.Dice?.daggerheart?.FateRoll;
  if (typeof FateRoll?.build !== "function") unavailable();
  const config = await FateRoll.build({
    event: {},
    title: title || label("DAGGERHEART.GENERAL.fateRoll", "Fate Roll"),
    headerTitle: headerTitle || label(`DAGGERHEART.GENERAL.${type.toLowerCase()}`, type),
    roll: {},
    hasRoll: true,
    fateType: type,
    skips: { reaction: true },
    dialog: { configure: false },
    data: { experiences: {}, traits: {}, fateType: type },
    source: { actor: actor?.uuid ?? null }
  });
  const fate = config?.roll?.fate;
  if (!fate || !Number.isFinite(Number(fate.value))) return null;
  return Object.freeze({ dice: String(fate.dice ?? ""), value: Math.trunc(Number(fate.value)), fateDie: String(fate.fateDie ?? type) });
}
