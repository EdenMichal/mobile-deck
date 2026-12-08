/** Daggerheart asks a character's owner two things through Foundry user queries
 * (module/systemRegistration/socket.mjs:107-110 in Foundryborne 2.2.1): how to reduce incoming
 * damage (`armorSlot`, the Damage Reduction dialog) and to make a reaction roll (`reactionRoll`,
 * a save). While Mobile Deck is active these wrappers answer with Mobile Deck's own prompts; in
 * every other case the system's handler runs unchanged, so no system class is reached into.
 *
 * Foundry calls a handler as `handler(data, { timeout, user })` (client/documents/collections/
 * users.mjs). The GM side of `armorSlot` gives up after 30 s and then applies nothing, so the
 * prompt answers "take the damage" (undefined) 3 s before that. The GM side of `reactionRoll`
 * waits as long as it takes and reads only `result.roll.total` and `result.roll.success`
 * (module/data/fields/action/saveField.mjs:125-142). */
import { localizeFoundry } from "../../localization.mjs";
import { armorSlotAnswer } from "../../../kernel/daggerheart-damage-reduction.mjs";
import { SYSTEM_ID, TRAIT_KEYS, equippedArmor, isCharacter, label, resourceState, text } from "./system-data.mjs";
import { rollDuality } from "./trait-roll.mjs";

const QUERY_WINDOW = 30000;
const ANSWER_MARGIN = 3000;
const DAMAGE_KEYS = Object.freeze(["none", "minor", "major", "severe", "massive", "any"]);
const DAMAGE_FALLBACKS = Object.freeze(["None", "Minor", "Major", "Severe", "Massive", "Any"]);
const TRAIT_FALLBACKS = Object.freeze({ agility: "Agility", strength: "Strength", finesse: "Finesse", instinct: "Instinct", presence: "Presence", knowledge: "Knowledge" });
const KEY_NUMBERS = Object.freeze({ none: 0, minor: 1, major: 2, severe: 3, massive: 4, any: 5 });
// getArmorSources (helpers/utils.mjs:752-790) orders sources by what they come from.
const SOURCE_ORDER = Object.freeze({ class: 2, subclass: 2, ancestry: 2, community: 2, feature: 2, domainCard: 2, loot: 3, consumable: 3, character: 4, weapon: 5, armor: 6 });

const whole = (value, fallback = 0) => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.trunc(number) : fallback;
};

const damageLabel = damage => label(`DAGGERHEART.GENERAL.Damage.${DAMAGE_KEYS[damage] ?? "none"}`, DAMAGE_FALLBACKS[damage] ?? "None");

function setting(game, key) {
  try { return game?.settings?.get?.(SYSTEM_ID, key); } catch { return undefined; }
}

function originOf(document) {
  if (!document?.origin) return null;
  try { return (globalThis.foundry?.utils?.fromUuidSync ?? globalThis.fromUuidSync)?.(document.origin) ?? null; } catch { return null; }
}

/** The armor sources the Damage Reduction dialog offers: armor effects, then the worn armor,
 * without disabled or suppressed ones, each with its marked and total slots. */
export function armorSources(actor) {
  const raw = [];
  try {
    for (const effect of actor?.allApplicableEffects?.() ?? []) if (effect?.system?.armorData) raw.push(effect);
  } catch { /* no effects to read */ }
  const armor = actor?.system?.armor ?? equippedArmor(actor);
  if (armor) raw.push(armor);
  return raw
    .map((document, index) => {
      const origin = originOf(document);
      const data = document.type === "armor" ? document.system?.armor : document.system?.armorData;
      // The dialog names an effect after the item it comes from, unless that is armor or the actor.
      const owner = origin ?? document.parent ?? null;
      const ownName = owner?.type === "armor" || owner?.documentName === "Actor" || owner === actor || !owner?.name;
      return {
        index,
        order: SOURCE_ORDER[(origin ?? document)?.type] ?? 1,
        disabled: Boolean(document.disabled) || Boolean(document.isSuppressed),
        uuid: text(document.uuid),
        label: text(ownName ? document.name : owner.name),
        max: Math.max(0, whole(data?.max)),
        marked: Math.max(0, whole(data?.current))
      };
    })
    .filter(source => !source.disabled && source.uuid)
    .sort((left, right) => left.order - right.order || left.index - right.index)
    .map(({ uuid, label: name, max, marked }) => Object.freeze({ uuid, label: name, max, marked: Math.min(marked, max) }));
}

/** The world's armor-mark rule (Automation.damageReductionRulesDefault). */
export function damageReductionLimit(game = globalThis.game) {
  const rule = setting(game, "Automation")?.damageReductionRulesDefault;
  return Object.freeze({
    limitOn: !["off", "offWithToggle"].includes(rule),
    limitToggleable: ["onWithToggle", "offWithToggle"].includes(rule)
  });
}

/** The armor prompt record (DaggerheartArmorPrompt) for one armorSlot query. */
export function armorPrompt(actor, { damage, type } = {}, { game = globalThis.game, deadline = 0 } = {}) {
  const rules = actor?.system?.rules?.damageReduction ?? {};
  const hitPoints = Math.min(4, Math.max(0, whole(damage)));
  const types = (Array.isArray(type) ? type : [type]).filter(entry => typeof entry === "string" && entry);
  const reductions = Object.entries(rules.stressDamageReduction ?? {})
    .filter(([key, rule]) => Object.hasOwn(KEY_NUMBERS, key) && whole(rule?.cost) > 0)
    .map(([key, rule]) => {
      const from = KEY_NUMBERS[key];
      return Object.freeze({ from, cost: whole(rule.cost), any: key === "any", fromLabel: damageLabel(from), toLabel: from === 5 ? "" : damageLabel(from - 1) });
    })
    .sort((left, right) => left.from - right.from);
  const immunities = Object.entries(rules.thresholdImmunities ?? {})
    .filter(([key, on]) => on && Object.hasOwn(KEY_NUMBERS, key)).map(([key]) => KEY_NUMBERS[key]);
  return Object.freeze({
    kind: "daggerheart-armor",
    actorSourceUuid: text(actor?.uuid),
    actorName: text(actor?.name),
    damage: hitPoints,
    damageLabel: damageLabel(hitPoints),
    damageLabels: Object.freeze([0, 1, 2, 3, 4].map(damageLabel)),
    damageTypes: Object.freeze(types.map(entry => label(`DAGGERHEART.CONFIG.DamageType.${entry}.name`, entry.charAt(0).toUpperCase() + entry.slice(1)))),
    hitPoints: resourceState(actor, "hitPoints") ?? Object.freeze({ value: 0, max: 0 }),
    stress: resourceState(actor, "stress") ?? Object.freeze({ value: 0, max: 0 }),
    armorSources: Object.freeze(armorSources(actor)),
    armorMarksAllowed: Math.max(0, whole(rules.maxArmorMarked?.value, 1)),
    stressForExtraArmor: Math.max(0, whole(rules.maxArmorMarked?.stressExtra)),
    reductionPerArmorMark: Math.max(0, whole(rules.increasePerArmorMark, 1)),
    stressReductions: Object.freeze(reductions),
    reduceSeverity: Math.max(0, ...types.map(entry => whole(rules.reduceSeverity?.[entry]))),
    thresholdImmunities: Object.freeze(immunities),
    ...damageReductionLimit(game),
    deadline
  });
}

/** The reaction prompt record (DaggerheartReactionPrompt), or null when the save is not one of the six traits. */
export function reactionPrompt(actor, action) {
  const trait = action?.save?.trait;
  if (typeof trait !== "string" || !TRAIT_KEYS.includes(trait)) return null;
  const difficulty = Number(action.save.difficulty ?? action.actor?.baseSaveDifficulty);
  return Object.freeze({
    kind: "daggerheart-reaction",
    actorSourceUuid: text(actor?.uuid),
    actorName: text(actor?.name),
    trait,
    traitLabel: label(`DAGGERHEART.CONFIG.Traits.${trait}.name`, TRAIT_FALLBACKS[trait]),
    difficulty: Number.isInteger(difficulty) ? difficulty : null,
    sourceName: text(action.item?.name ?? action.name),
    experiences: Object.freeze(Object.entries(actor?.system?.experiences ?? {})
      .map(([id, experience]) => Object.freeze({ id, name: text(experience?.name), value: whole(experience?.value) }))),
    hope: resourceState(actor, "hope")?.value ?? 0
  });
}

/** What the GM's card reads from a reaction roll, and what the prompt shows. */
function rollSummary(result) {
  const roll = result?.roll ?? {};
  return Object.freeze({
    total: Number.isFinite(Number(roll.total)) ? Number(roll.total) : null,
    success: typeof roll.success === "boolean" ? roll.success : undefined,
    label: text(roll.result?.label),
    duality: whole(roll.result?.duality)
  });
}

const answerFor = summary => summary ? { roll: { total: summary.total, success: summary.success } } : undefined;

/**
 * @param {object} options
 * @param {() => boolean} options.isActive                 Mobile Deck is showing on this client.
 * @param {(request: object, options?: { signal?: AbortSignal }) => Promise<any>} options.prompt   frame.showSystemPrompt.
 */
export function createDaggerheartQueryGateway({
  getGame = () => globalThis.game,
  getConfig = () => globalThis.CONFIG,
  isActive = () => false,
  prompt = async () => undefined,
  resolveUuid = uuid => globalThis.fromUuid?.(uuid),
  notify = message => globalThis.ui?.notifications?.warn?.(message, { console: false }),
  roll = rollDuality,
  now = () => Date.now(),
  setTimer = (callback, delay) => setTimeout(callback, delay),
  clearTimer = handle => clearTimeout(handle)
} = {}) {
  const resolve = async (uuid) => {
    if (typeof uuid !== "string" || !uuid) return null;
    try { return await resolveUuid(uuid) ?? null; } catch { return null; }
  };
  // A character this user owns, or null for the system's own handler.
  const ownCharacter = async (uuid) => {
    const actor = await resolve(uuid);
    return isCharacter(actor) && actor.isOwner === true ? actor : null;
  };

  async function armorSlot(original, data, context) {
    const arrival = now();
    const fallback = () => original(data, context);
    if (!isActive()) return fallback();
    const actor = await ownCharacter(data?.actorId);
    if (!actor) return fallback();
    const timeout = Number(context?.timeout);
    const window = Math.min(Number.isFinite(timeout) && timeout > 0 ? timeout : QUERY_WINDOW, QUERY_WINDOW);
    const deadline = arrival + window - ANSWER_MARGIN;
    let request;
    try { request = armorPrompt(actor, data, { game: getGame(), deadline }); }
    catch { return fallback(); }
    if (request.damage < 1) return undefined;
    const timer = new AbortController();
    const handle = setTimer(() => timer.abort(), Math.max(0, deadline - now()));
    let choice;
    try { choice = await prompt(request, { signal: timer.signal }); }
    catch { choice = undefined; }
    finally { clearTimer(handle); }
    if (timer.signal.aborted) {
      notify(localizeFoundry("VEMOBILE.DAGGERHEART.Prompts.Armor.TimedOut", "Time ran out. You took the full damage."));
      return undefined;
    }
    // "Take the damage", or nobody could answer.
    if (!choice) return undefined;
    // The answer is rebuilt from the choice by the rules; no number from the page is used.
    try { return armorSlotAnswer(request, choice); }
    catch { return undefined; }
  }

  async function reactionRoll(original, data, context) {
    const fallback = () => original(data, context);
    if (!isActive()) return fallback();
    const actor = await ownCharacter(data?.actorId);
    const action = actor ? await resolve(data?.actionId) : null;
    const request = action ? reactionPrompt(actor, action) : null;
    if (!request) return fallback();
    // null when a system hook refused the roll: the GM's card keeps waiting, as for "Not now".
    const rollFor = async ({ advantage = 0, experiences = [] } = {}) => {
      const result = await roll(actor, { trait: request.trait, advantage, experiences, reaction: true, difficulty: request.difficulty });
      return result ? rollSummary(result) : null;
    };
    // The world rolls players' saves without asking: so does Mobile Deck.
    if (setting(getGame(), "Automation")?.roll?.save?.players === "always") return answerFor(await rollFor());
    // Otherwise the player chooses advantage and experiences, or declines ("Not now" leaves the
    // GM's card waiting, as closing the system's dialog does). The GM's card gets the result as
    // soon as the dice land; the prompt stays open to show it.
    let rolled;
    const landed = new Promise((settle) => { rolled = settle; });
    const shown = prompt(Object.freeze({
      ...request,
      async roll(choice) {
        const summary = await rollFor(choice);
        rolled(summary);
        return summary;
      }
    }));
    const answer = await Promise.race([landed, shown.then(() => null, () => null)]);
    return answerFor(answer);
  }

  return Object.freeze({
    /** Wrap the system's two handlers for the life of `scope`; the originals come back after it. */
    install(scope) {
      const queries = getConfig()?.queries;
      if (!queries || typeof queries.armorSlot !== "function") return false;
      const wrapped = [];
      for (const [name, wrapper] of [["armorSlot", armorSlot], ["reactionRoll", reactionRoll]]) {
        const original = queries[name];
        if (typeof original !== "function") continue;
        const handler = (data, context) => wrapper((...args) => original.apply(queries, args), data, context);
        queries[name] = handler;
        wrapped.push([name, original, handler]);
      }
      scope.own(() => {
        for (const [name, original, handler] of wrapped) if (queries[name] === handler) queries[name] = original;
      });
      return true;
    }
  });
}

