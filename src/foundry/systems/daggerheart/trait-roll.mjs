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
  const trait = payload?.ability;
  if (typeof trait !== "string" || !TRAIT_KEYS.includes(trait)) invalid();
  const reaction = payload?.reaction ?? false;
  if (typeof reaction !== "boolean") invalid();
  if (!isCharacter(actor) || typeof actor.diceRoll !== "function") unavailable();
  const { advantage, experiences } = rollChoices(actor, payload);
  assertHope(actor, experiences.length);
  context?.assertCurrent?.();
  const ability = label(`DAGGERHEART.CONFIG.Traits.${trait}.name`, TRAIT_FALLBACKS[trait]);
  const result = await actor.diceRoll({
    // The system reads the event's modifier keys, so it must be an object.
    event: {},
    title: localizeFoundry("DAGGERHEART.UI.Chat.dualityRoll.abilityCheckTitle", "{ability} Roll", { ability }),
    headerTitle: `${label("DAGGERHEART.GENERAL.dualityRoll", "Duality Roll")}: ${actor.name ?? ""}`,
    effects: await rollEffects(actor),
    roll: { trait, type: "trait", advantage: advantage ?? 0 },
    experiences: [...experiences],
    hasRoll: true,
    actionType: reaction ? "reaction" : "action",
    dialog: { configure: false }
  });
  // A system hook refused the roll.
  if (!result) return null;
  await settleResources(actor, result.resourceUpdates, experiences.length);
  // The gateway reads the new message for the result overlay; `message` names it when the system returns one.
  return Object.freeze({ message: result.message ?? null });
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
