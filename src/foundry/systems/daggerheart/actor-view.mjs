import { readCustomHeaderImage } from "../../custom-header-image.mjs";
import { daggerheartClassSlug, daggerheartClassThemeKey } from "../../../kernel/daggerheart-class-appearance.mjs";
import { localizeFoundry } from "../../localization.mjs";
import {
  TRAIT_KEYS, collectionValues, currencyDenominations, currencyTitle, formulaNumber, isCharacter, label, loadoutState, number,
  resourceState, text
} from "./system-data.mjs";
import { actionBlock, actionFacts, actionId, actionUnavailable } from "./action-facts.mjs";
import { conditionChoices } from "./conditions.mjs";
import { deathMoveAvailable, deathMoves, hasBlazeOfGlory, pendingRiskAmount } from "./death-move.mjs";
import { restRecord } from "./rest.mjs";
import { partyViewRecord } from "./party.mjs";

/**
 * The Daggerheart part of a selected character's record (`record.daggerheart`).
 * Plain frozen data only: no documents, no functions. Built from Foundryborne 2.2.1
 * prepared data (module/data/actor/character.mjs and module/data/item/*.mjs).
 * Every `label` is already localized (the system's own `DAGGERHEART.*` keys, English fallback).
 *
 * @typedef {object} DaggerheartRecord
 * @property {number} level                Committed level (`system.levelData.level.current`).
 * @property {number} tier                 1 to 4.
 * @property {boolean} canLevelUp          A level-up is waiting (`level.current < level.changed`).
 * @property {boolean} needsSetup          No class, subclass, ancestry or community yet.
 * @property {DaggerheartTrait[]} traits   Always six, in the system's order.
 * @property {{ hitPoints: DaggerheartResource, stress: DaggerheartResource, hope: DaggerheartResource, armor: DaggerheartArmorResource }} resources
 * @property {number} evasion              Prepared value.
 * @property {number} proficiency          Prepared value.
 * @property {{ major: number, severe: number }} damageThresholds   Prepared. Derived by the system, never editable.
 * @property {DaggerheartExperience[]} experiences   Read-only in this phase.
 * @property {{ title: string, denominations: DaggerheartCoin[] }} gold   Enabled denominations only, largest last.
 * @property {DaggerheartClass | null} class
 * @property {DaggerheartSubclass | null} subclass
 * @property {(DaggerheartClass & { subclass: DaggerheartSubclass | null }) | null} multiclass
 * @property {DaggerheartOrigin | null} ancestry
 * @property {DaggerheartOrigin | null} community
 * @property {DaggerheartDomain[]} domains            Class domains, then multiclass domains.
 * @property {DaggerheartWeapon[]} weapons            Equipped primary, equipped secondary, then the rest by name.
 * @property {DaggerheartArmor[]} armor               Equipped first, then by name.
 * @property {{ loadout: DaggerheartCard[], vault: DaggerheartCard[], loadoutLimit: number | null, loadoutCount: number, loadoutFull: boolean }} domainCards
 *   `loadoutLimit` is null when the world sets no limit. `loadoutFull` already counts every card out of the vault.
 * @property {DaggerheartFeatureGroup[]} features     Always five groups in this order: class, subclass, ancestry, community, other.
 * @property {{ consumables: DaggerheartStack[], loot: DaggerheartStack[] }} inventory
 * @property {DaggerheartCondition[]} conditions      Status ids the actor has now (`actor.statuses`).
 * @property {import("./conditions.mjs").DaggerheartConditionChoice[]} conditionChoices
 *   Vulnerable, Hidden and Restrained, always in that order, with whether each is on and what locks it.
 * @property {DaggerheartEffect[]} effects            Every effect that applies to the actor, its Items' included.
 * @property {number} scars                Each scar lowers the Hope maximum by one.
 * @property {{ state: "" | "deathMove" | "unconscious" | "dead" | "defeated", allHitPointsMarked: boolean, moveAvailable: boolean,
 *   moves: import("./death-move.mjs").DaggerheartDeathMove[], blazeOfGlory: boolean, riskToClear: number }} death
 *   The system stores no death-move field; `state` is the defeated status the actor carries, "" for none.
 *   `moveAvailable`: every Hit Point is marked and no outcome is chosen yet. `moves` is always the three.
 *   `riskToClear`: what a Risk It All on this client left to split between Hit Points and Stress, 0 otherwise.
 * @property {import("./rest.mjs").DaggerheartRest | null} rest   The rest moves, or null when this character cannot rest from Mobile Deck.
 * @property {{ pronouns: string, age: string, faith: string }} biography   Header fields. The long text comes from the biography service.
 * @property {import("./party.mjs").DaggerheartParty} party   The party's stash, gold and members, or why there is none.
 *
 * @typedef {object} DaggerheartTrait
 * @property {"agility" | "strength" | "finesse" | "instinct" | "presence" | "knowledge"} key
 * @property {string} label
 * @property {string} short       Three-letter label ("AGI").
 * @property {number} value       Prepared modifier (level-up bonuses and effects included).
 * @property {boolean} tierMarked The trait was raised this tier.
 *
 * @typedef {object} DaggerheartResource
 * @property {number} value       HP and Stress: marks made. Hope: Hope available. Already clamped to 0..max.
 * @property {number} max
 * @property {boolean} reversed   true: counts up as marks (draw `value` filled pips of `max`, full is bad).
 *                                false: a pool that is spent (Hope).
 * @property {string} label
 *
 * @typedef {DaggerheartResource & { itemId: string }} DaggerheartArmorResource
 *   `max` is the Armor Score, `value` the marked slots, both summed over the equipped armor and
 *   armor effects. `itemId` is the equipped armor Item, "" when none is worn (then `max` is usually 0).
 *
 * @typedef {object} DaggerheartExperience
 * @property {string} id
 * @property {string} name
 * @property {number} value       Prepared modifier.
 * @property {string} description
 * @property {boolean} core       One of the two starting experiences.
 *
 * @typedef {object} DaggerheartCoin
 * @property {"coins" | "handfuls" | "bags" | "chests"} key
 * @property {string} label       The world's own name for the denomination.
 * @property {string} icon        Font Awesome class list.
 * @property {number} value
 *
 * @typedef {object} DaggerheartClass
 * @property {string} id
 * @property {string} name
 * @property {string} img
 * @property {string} slug        One of the nine SRD class slugs, "" for a homebrew class.
 * @property {string[]} domains   Domain keys.
 *
 * @typedef {object} DaggerheartSubclass
 * @property {string} id
 * @property {string} name
 * @property {string} img
 * @property {string} spellcastingTrait   Trait key, "" for none.
 * @property {number} featureState        1 foundation, 2 specialization, 3 mastery.
 *
 * @typedef {object} DaggerheartOrigin
 * @property {string} id
 * @property {string} name
 * @property {string} img
 *
 * @typedef {object} DaggerheartDomain
 * @property {string} key
 * @property {string} label
 * @property {string} img         The domain's icon, "" when the system config is unavailable.
 *
 * @typedef {object} DaggerheartAction
 * @property {string} id
 * @property {string} name
 * @property {string} type        attack, damage, healing, effect, countdown, summon, macro, beastform or transform.
 * @property {boolean} unavailable  The action needs the scene or a native dialog (summon, transform, beastform):
 *                                  draw it disabled. Its roll, cost and targets are read fresh when the player
 *                                  taps it, through the item menu read.
 * @property {"" | "uses" | "hope" | "stress" | "hitPoints" | "armor" | "quantity"} blocked
 *                                  Why it cannot be used now (actionBlock), "" when it can.
 * @property {{ value: number, max: number } | null} uses   Uses spent of the maximum, null when unlimited.
 *
 * @typedef {object} DaggerheartWeapon
 * @property {string} id
 * @property {string} name
 * @property {string} img
 * @property {boolean} equipped
 * @property {boolean} secondary  false: primary weapon.
 * @property {"oneHanded" | "twoHanded" | string} burden
 * @property {string} burdenLabel
 * @property {string} trait       Attack trait key.
 * @property {string} traitLabel
 * @property {string} range       melee, veryClose, close, far or veryFar.
 * @property {string} rangeLabel
 * @property {string} damage      Display string with the dice count resolved ("1d10 + 3"), "" when unknown.
 * @property {string[]} damageTypes   "physical" and/or "magical".
 * @property {number} tier
 * @property {DaggerheartAction[]} actions   The attack first, then the weapon's other actions.
 *
 * @typedef {object} DaggerheartArmor
 * @property {string} id
 * @property {string} name
 * @property {string} img
 * @property {boolean} equipped
 * @property {number} tier
 * @property {number} score       Armor Score (`system.armor.max`).
 * @property {number} marks       Marked slots on this armor (`system.armor.current`).
 * @property {{ major: number, severe: number }} baseThresholds   Before the level is added.
 * @property {DaggerheartAction[]} actions
 *
 * @typedef {object} DaggerheartTracker
 * @property {"simple" | "diceValue" | "die" | string} type
 * @property {number} value
 * @property {number | null} max  null when the system's formula could not be resolved here.
 * @property {string} maxFormula  The stored formula ("@system.proficiency"), "" for none.
 * @property {string} icon
 * @property {string} recovery    session, shortRest, longRest or "".
 * @property {"increasing" | "decreasing" | string} progression
 * @property {string} dieFaces    "d4" to "d20".
 * @property {{ index: string, value: number, used: boolean }[]} dice
 *
 * @typedef {object} DaggerheartCard
 * @property {string} id
 * @property {string} name
 * @property {string} img
 * @property {string} domain
 * @property {string} domainLabel
 * @property {number} level
 * @property {"ability" | "spell" | "grimoire" | string} type
 * @property {string} typeLabel
 * @property {number} recallCost  Stress to mark when recalling it from the vault.
 * @property {boolean} inVault
 * @property {boolean} loadoutIgnore   May enter a full loadout.
 * @property {string} description HTML as stored, not enriched.
 * @property {DaggerheartAction[]} actions
 * @property {DaggerheartTracker | null} resource
 *
 * @typedef {object} DaggerheartFeatureGroup
 * @property {"class" | "subclass" | "ancestry" | "community" | "other"} origin
 * @property {string} label       "Class", "Subclass", "Ancestry", "Community" or "Features".
 * @property {string} sourceName  The class, subclass, ancestry or community name, "" for other.
 * @property {DaggerheartFeature[]} items   May be empty.
 *
 * @typedef {object} DaggerheartFeature
 * @property {string} id
 * @property {string} name
 * @property {string} img
 * @property {string} description HTML as stored, not enriched.
 * @property {"passive" | "action" | "reaction" | string} form
 * @property {string} identifier  hope, class, foundation, specialization, mastery, primary, secondary or "".
 * @property {boolean} multiclass From the multiclass.
 * @property {DaggerheartAction[]} actions
 * @property {DaggerheartTracker | null} resource
 *
 * @typedef {object} DaggerheartStack
 * @property {string} id
 * @property {string} name
 * @property {string} img
 * @property {number} quantity
 * @property {string} description HTML as stored, not enriched.
 * @property {DaggerheartAction[]} actions
 *
 * @typedef {object} DaggerheartCondition
 * @property {string} id          vulnerable, hidden, restrained, deathMove, unconscious, dead, defeated or a generic status.
 * @property {string} label
 *
 * @typedef {object} DaggerheartEffect
 * @property {string} id
 * @property {string} name
 * @property {string} img
 * @property {boolean} disabled
 * @property {boolean} suppressed The system holds it back (unequipped item, card in the vault).
 * @property {string} sourceItemId The embedded Item the effect comes from, "" for the actor's own.
 * @property {string[]} statuses
 */

const INVENTORY_TYPES = Object.freeze(["weapon", "armor", "consumable", "loot"]);
const FEATURE_ORIGINS = Object.freeze(["class", "subclass", "ancestry", "community"]);
// Most to least final; an actor carries at most one of these in practice.
const DEFEATED_STATUSES = Object.freeze(["dead", "unconscious", "defeated", "deathMove"]);
const TRAIT_FALLBACKS = Object.freeze({
  agility: ["Agility", "AGI"], strength: ["Strength", "STR"], finesse: ["Finesse", "FIN"],
  instinct: ["Instinct", "INS"], presence: ["Presence", "PRE"], knowledge: ["Knowledge", "KNO"]
});
const RANGE_FALLBACKS = Object.freeze({ self: "Self", melee: "Melee", veryClose: "Very Close", close: "Close", far: "Far", veryFar: "Very Far" });
const BURDEN_FALLBACKS = Object.freeze({ oneHanded: "One-Handed", twoHanded: "Two-Handed" });
const CARD_TYPE_FALLBACKS = Object.freeze({ ability: "Ability", spell: "Spell", grimoire: "Grimoire" });

/** Minimal Daggerheart Actor record used by character discovery and its chooser. */
export function createActorDirectoryRecord(actor) {
  const classes = classItems(actor);
  return {
    id: text(actor?.id),
    sourceUuid: text(actor?.uuid),
    name: text(actor?.name, localizeFoundry("VEMOBILE.Character.ActorView.UnknownActor", "Unknown actor")),
    img: text(actor?.img),
    type: text(actor?.type),
    themeClassKey: themeKeys(actor, classes)[0],
    themeClassKeys: themeKeys(actor, classes),
    sort: number(actor?.sort),
    folderPath: folderPath(actor),
    header: { customImage: readCustomHeaderImage(actor), labels: { level: label("DAGGERHEART.GENERAL.level", "Level") } },
    level: actorLevel(actor),
    classes: classes.map((item, index) => ({ id: text(item.id), name: text(item.name), levels: index === 0 ? actorLevel(actor) : 0 })),
    npc: null
  };
}

/** Convert a Daggerheart character into a transport-safe renderer record. */
export function createActorViewRecord(actor, user, capabilitiesForActor = () => null, users = globalThis.game?.users ?? []) {
  const items = collectionValues(actor?.items).filter(Boolean);
  const hitPoints = resourceState(actor, "hitPoints");
  const capabilities = typeof capabilitiesForActor === "function" ? capabilitiesForActor(actor, user) : null;
  const record = {
    ...createActorDirectoryRecord(actor),
    // Marks made out of the maximum. The shared HP editor stays closed (capabilities.editHitPoints is false).
    hp: hitPoints ? { value: hitPoints.value, max: hitPoints.max, temp: 0 } : null,
    capabilities,
    // Id indexes for the shared frame, which closes an open item that has gone and rebuilds
    // when the set changes. A move between loadout and vault, or equipping, counts as a change.
    inventory: items.filter(item => INVENTORY_TYPES.includes(item.type)).map(item => ({
      id: text(item.id), name: text(item.name), type: text(item.type), containerId: item.system?.equipped ? "equipped" : ""
    })),
    spells: [],
    features: items.filter(item => !INVENTORY_TYPES.includes(item.type)).map(item => ({
      id: text(item.id), name: text(item.name), type: text(item.type),
      containerId: item.type === "domainCard" ? (item.system?.inVault ? "vault" : "loadout") : ""
    })),
    items: [],
    daggerheart: isCharacter(actor) ? deepFreeze({ ...daggerheartRecord(actor, items), party: partyRecord(actor, user, capabilities) }) : null
  };
  // `users` is accepted to match the shared actor projection signature.
  void users;
  return record;
}

/** @returns {DaggerheartRecord} */
function daggerheartRecord(actor, items) {
  const system = actor.system ?? {};
  const primary = items.find(item => item.type === "class" && !item.system?.isMulticlass) ?? null;
  const primarySubclass = items.find(item => item.type === "subclass" && !item.system?.isMulticlass) ?? null;
  const multiclass = items.find(item => item.type === "class" && item.system?.isMulticlass) ?? null;
  const multiclassSubclass = items.find(item => item.type === "subclass" && item.system?.isMulticlass) ?? null;
  const ancestry = items.find(item => item.type === "ancestry") ?? null;
  const community = items.find(item => item.type === "community") ?? null;
  const level = actorLevel(actor);
  const statuses = collectionValues(actor.statuses).map(status => text(status)).filter(Boolean);
  const hitPoints = resourceRecord(actor, "hitPoints", "DAGGERHEART.GENERAL.HitPoints.plural", "Hit Points", true);
  const cards = items.filter(item => item.type === "domainCard").map(cardRecord(actor)).sort(byLevelThenName);
  const loadout = loadoutState(actor);
  const origins = { class: primary, subclass: primarySubclass, ancestry, community };
  const features = items.filter(item => item.type === "feature" && featureAvailable(item, primarySubclass, multiclassSubclass));
  return {
    level,
    tier: actorTier(system, level),
    canLevelUp: level < number(system.levelData?.level?.changed),
    needsSetup: !(primary || primarySubclass || ancestry || community),
    traits: TRAIT_KEYS.map(key => ({
      key,
      label: label(`DAGGERHEART.CONFIG.Traits.${key}.name`, TRAIT_FALLBACKS[key][0]),
      short: label(`DAGGERHEART.CONFIG.Traits.${key}.short`, TRAIT_FALLBACKS[key][1]),
      value: number(system.traits?.[key]?.value),
      tierMarked: system.traits?.[key]?.tierMarked === true
    })),
    resources: {
      hitPoints,
      stress: resourceRecord(actor, "stress", "DAGGERHEART.GENERAL.stress", "Stress", true),
      hope: resourceRecord(actor, "hope", "DAGGERHEART.GENERAL.hope", "Hope", false),
      armor: { ...resourceRecord(actor, "armor", "DAGGERHEART.GENERAL.armor", "Armor", true), itemId: text(items.find(item => item.type === "armor" && item.system?.equipped)?.id) }
    },
    evasion: number(system.evasion),
    proficiency: number(system.proficiency),
    damageThresholds: { major: number(system.damageThresholds?.major), severe: number(system.damageThresholds?.severe) },
    experiences: Object.entries(plainObject(system.experiences)).map(([id, experience]) => ({
      id, name: text(experience?.name), value: number(experience?.value), description: text(experience?.description), core: experience?.core === true
    })),
    gold: {
      title: currencyTitle(),
      denominations: currencyDenominations().map(coin => ({ ...coin, value: Math.max(0, Math.trunc(number(system.gold?.[coin.key]))) }))
    },
    class: primary ? classRecord(primary) : null,
    subclass: primarySubclass ? subclassRecord(primarySubclass) : null,
    multiclass: multiclass ? { ...classRecord(multiclass), subclass: multiclassSubclass ? subclassRecord(multiclassSubclass) : null } : null,
    ancestry: ancestry ? originRecord(ancestry) : null,
    community: community ? originRecord(community) : null,
    domains: [primary, multiclass].flatMap(item => stringList(item?.system?.domains)).map(domainRecord),
    weapons: items.filter(item => item.type === "weapon").map(weaponRecord(actor)).sort(byWeaponSlot),
    armor: items.filter(item => item.type === "armor").map(armorRecord(actor)).sort((a, b) => Number(b.equipped) - Number(a.equipped) || a.name.localeCompare(b.name)),
    domainCards: {
      loadout: cards.filter(card => !card.inVault),
      vault: cards.filter(card => card.inVault),
      loadoutLimit: loadout.limit,
      loadoutCount: loadout.count,
      loadoutFull: !loadout.available
    },
    features: [...FEATURE_ORIGINS, "other"].map(origin => ({
      origin,
      label: origin === "other" ? label("DAGGERHEART.GENERAL.features", "Features") : label(`TYPES.Item.${origin}`, origin.replace(/^./u, letter => letter.toUpperCase())),
      sourceName: text(origins[origin]?.name),
      items: features.filter(item => featureOrigin(item) === origin).map(featureRecord(actor))
    })),
    inventory: {
      consumables: items.filter(item => item.type === "consumable").map(stackRecord(actor)).sort(byName),
      loot: items.filter(item => item.type === "loot").map(stackRecord(actor)).sort(byName)
    },
    conditions: statuses.map(id => ({ id, label: label(`DAGGERHEART.CONFIG.Condition.${id}.name`, humanize(id)) })),
    conditionChoices: conditionChoices(actor),
    effects: effectRecords(actor),
    scars: Math.max(0, Math.trunc(number(system.scars))),
    death: {
      state: DEFEATED_STATUSES.find(status => statuses.includes(status)) ?? "",
      allHitPointsMarked: hitPoints.max > 0 && hitPoints.value >= hitPoints.max,
      moveAvailable: deathMoveAvailable(actor),
      moves: deathMoves(),
      blazeOfGlory: hasBlazeOfGlory(actor),
      riskToClear: pendingRiskAmount(actor)
    },
    rest: restRecord(actor),
    biography: Object.fromEntries(["pronouns", "age", "faith"].map(key => [key, text(system.biography?.characteristics?.[key])]))
  };
}

// The party never stops the sheet from drawing: a failure reads as "not in a party".
function partyRecord(actor, user, capabilities) {
  try { return partyViewRecord(actor, { user, capabilities }) ?? { status: "none", reason: "noParty" }; }
  catch (error) {
    console.warn("Mobile Deck | Could not read the Daggerheart party", error);
    return { status: "none", reason: "noParty" };
  }
}

function resourceRecord(actor, key, labelKey, fallback, reversed) {
  const state = resourceState(actor, key) ?? { value: 0, max: 0 };
  return { value: state.value, max: state.max, reversed, label: label(labelKey, fallback) };
}

function classRecord(item) {
  return {
    id: text(item.id), name: text(item.name), img: text(item.img),
    slug: daggerheartClassSlug(item.name, item._stats?.compendiumSource),
    domains: stringList(item.system?.domains)
  };
}

function subclassRecord(item) {
  return {
    id: text(item.id), name: text(item.name), img: text(item.img),
    spellcastingTrait: text(item.system?.spellcastingTrait),
    featureState: Math.max(1, Math.trunc(number(item.system?.featureState)) || 1)
  };
}

const originRecord = item => ({ id: text(item.id), name: text(item.name), img: text(item.img) });

// Built-in domains localize by key; a Homebrew domain carries its literal label in the system config.
function domainRecord(key) {
  let configured = null;
  try { configured = globalThis.CONFIG?.DH?.DOMAIN?.allDomains?.()?.[key] ?? null; } catch { configured = null; }
  const configuredLabel = text(configured?.label).trim();
  const literal = configuredLabel && !configuredLabel.startsWith("DAGGERHEART.") ? configuredLabel : "";
  return { key, label: literal || label(`DAGGERHEART.GENERAL.Domain.${key}.label`, humanize(key)), img: text(configured?.src) };
}

const weaponRecord = actor => item => {
  const system = item.system ?? {};
  const attack = system.attack ?? {};
  // The override is applied in the weapon's own derived data; reading it here keeps a bare source record right.
  const trait = text(system.rules?.attack?.roll?.trait ?? attack.roll?.trait);
  const range = text(attack.range);
  const burden = text(system.burden);
  const part = damagePart(attack);
  return {
    id: text(item.id), name: text(item.name), img: text(item.img),
    equipped: system.equipped === true,
    secondary: system.secondary === true,
    burden, burdenLabel: burden ? label(`DAGGERHEART.CONFIG.Burden.${burden}`, BURDEN_FALLBACKS[burden] ?? humanize(burden)) : "",
    trait, traitLabel: trait ? label(`DAGGERHEART.CONFIG.Traits.${trait}.name`, TRAIT_FALLBACKS[trait]?.[0] ?? humanize(trait)) : "",
    range, rangeLabel: range ? label(`DAGGERHEART.CONFIG.Range.${range}.name`, RANGE_FALLBACKS[range] ?? humanize(range)) : "",
    damage: damageFormula(part?.value, actor),
    damageTypes: stringList(part?.type),
    tier: Math.max(1, Math.trunc(number(system.tier)) || 1),
    actions: [attack, ...collectionValues(system.actions)].map(actionRecord(item, actor)).filter(action => action.id)
  };
};

const armorRecord = actor => item => {
  const system = item.system ?? {};
  return {
    id: text(item.id), name: text(item.name), img: text(item.img),
    equipped: system.equipped === true,
    tier: Math.max(1, Math.trunc(number(system.tier)) || 1),
    score: Math.max(0, Math.trunc(number(system.armor?.max))),
    marks: Math.max(0, Math.trunc(number(system.armor?.current))),
    baseThresholds: { major: number(system.baseThresholds?.major), severe: number(system.baseThresholds?.severe) },
    actions: collectionValues(system.actions).map(actionRecord(item, actor)).filter(action => action.id)
  };
};

const cardRecord = actor => item => {
  const system = item.system ?? {};
  const domain = text(system.domain);
  const type = text(system.type);
  return {
    id: text(item.id), name: text(item.name), img: text(item.img),
    domain, domainLabel: domain ? domainRecord(domain).label : "",
    level: Math.max(0, Math.trunc(number(system.level))),
    type, typeLabel: type ? label(`DAGGERHEART.CONFIG.DomainCardTypes.${type}`, CARD_TYPE_FALLBACKS[type] ?? humanize(type)) : "",
    recallCost: Math.max(0, Math.trunc(number(system.recallCost))),
    inVault: system.inVault === true,
    loadoutIgnore: system.loadoutIgnore === true,
    description: text(system.description),
    actions: collectionValues(system.actions).map(actionRecord(item, actor)).filter(action => action.id),
    resource: trackerRecord(system.resource, actor)
  };
};

const featureRecord = actor => item => {
  const system = item.system ?? {};
  return {
    id: text(item.id), name: text(item.name), img: text(item.img),
    description: text(system.description),
    form: text(system.featureForm, "passive"),
    identifier: text(system.identifier),
    multiclass: system.multiclassOrigin === true,
    actions: collectionValues(system.actions).map(actionRecord(item, actor)).filter(action => action.id),
    resource: trackerRecord(system.resource, actor)
  };
};

const stackRecord = actor => item => {
  const system = item.system ?? {};
  return {
    id: text(item.id), name: text(item.name), img: text(item.img),
    quantity: Math.max(0, Math.trunc(number(system.quantity))),
    description: text(system.description),
    actions: collectionValues(system.actions).map(actionRecord(item, actor)).filter(action => action.id)
  };
};

// Action names are stored text, except the system's own defaults, which are label keys.
// `blocked` and `uses` follow the same rule the gateway checks when the action is used.
const actionRecord = (item, actor) => action => {
  const name = text(action?.name);
  const facts = actionFacts(action, item, actor);
  return {
    id: actionId(action), name: name ? localizeFoundry(name, name) : "", type: text(action?.type), unavailable: actionUnavailable(action),
    blocked: actionBlock(actor, item, facts),
    uses: facts.uses ? { value: facts.uses.value, max: facts.uses.max } : null
  };
};

function trackerRecord(resource, actor) {
  if (!resource || typeof resource !== "object") return null;
  const maxFormula = text(resource.max).trim();
  return {
    type: text(resource.type, "simple"),
    value: Math.max(0, Math.trunc(number(resource.value))),
    max: formulaNumber(maxFormula, actor),
    maxFormula,
    icon: text(resource.icon),
    recovery: text(resource.recovery),
    progression: text(resource.progression, "increasing"),
    dieFaces: text(resource.dieFaces),
    dice: Object.entries(plainObject(resource.diceStates)).map(([index, die]) => ({ index, value: Math.max(1, Math.trunc(number(die?.value)) || 1), used: die?.used === true }))
  };
}

// The Hit Points part of an attack; `parts` is keyed by resource and iterable at runtime.
function damagePart(attack) {
  const parts = attack?.damage?.parts;
  if (!parts) return null;
  return parts.hitPoints ?? collectionValues(parts).find(part => part && typeof part === "object") ?? null;
}

/** The dice a weapon rolls, written the way the system's own label is (DHActionDiceData.getFormula
 * with `@prof` and friends replaced): the multiplier is the number of dice. */
function damageFormula(value, actor) {
  if (!value || typeof value !== "object") return "";
  if (value.custom?.enabled) return text(value.custom.formula).trim();
  const dice = text(value.dice).trim();
  if (!dice) return "";
  let count = 1;
  // The cast and tier getters read other documents and a world setting, and may throw.
  try { count = Math.trunc(number(multiplierValue(value, actor?.system ?? {}))) || 1; } catch { count = 1; }
  const bonus = Math.trunc(number(value.bonus));
  return `${count}${dice}${bonus ? (bonus < 0 ? ` - ${Math.abs(bonus)}` : ` + ${bonus}`) : ""}`;
}

function multiplierValue(value, system) {
  switch (text(value.multiplier, "prof")) {
    case "flat": return value.flatMultiplier ?? 1;
    case "cast": return system.spellcastModifier ?? 1;
    case "tier": return system.tier ?? 1;
    case "prof": return system.proficiency ?? 1;
    // Cost scaling and roll results are only known when the action is used.
    default: return 1;
  }
}

/** Subclass features exist on the character from the start; the subclass's featureState says
 * which ones count (character.mjs:454-478). */
function featureAvailable(item, subclass, multiclassSubclass) {
  if (item.system?.originItemType !== "subclass") return true;
  if (!subclass) return false;
  const state = number((item.system?.multiclassOrigin ? multiclassSubclass : subclass)?.system?.featureState);
  if (!state) return false;
  const identifier = item.system?.identifier;
  return identifier === "foundation" || (identifier === "specialization" && state >= 2) || (identifier === "mastery" && state >= 3);
}

const featureOrigin = item => FEATURE_ORIGINS.includes(item.system?.originItemType) ? item.system.originItemType : "other";

// Every effect that applies to the actor, read without the system's display helper (it needs a canvas).
function effectRecords(actor) {
  let effects;
  try {
    effects = typeof actor.allApplicableEffects === "function" ? Array.from(actor.allApplicableEffects()) : collectionValues(actor.effects);
  } catch { effects = collectionValues(actor.effects); }
  return effects.filter(effect => effect?.id).map(effect => ({
    id: text(effect.id), name: text(effect.name), img: text(effect.img),
    disabled: effect.disabled === true,
    suppressed: effect.isSuppressed === true,
    sourceItemId: effect.parent && effect.parent !== actor ? text(effect.parent.id) : "",
    statuses: collectionValues(effect.statuses).map(status => text(status)).filter(Boolean)
  }));
}

function classItems(actor) {
  if (!isCharacter(actor)) return [];
  const classes = collectionValues(actor?.items).filter(item => item?.type === "class");
  // The primary class leads, so the chooser and the theme read it first.
  return classes.sort((a, b) => Number(a.system?.isMulticlass === true) - Number(b.system?.isMulticlass === true));
}

function themeKeys(actor, classes) {
  if (!isCharacter(actor)) return ["neutral"];
  const keys = classes.map(item => daggerheartClassThemeKey(daggerheartClassSlug(item.name, item._stats?.compendiumSource)));
  return keys.length ? [...new Set(keys)] : ["neutral"];
}

function actorLevel(actor) {
  return Math.max(1, Math.trunc(number(actor?.system?.levelData?.level?.current)) || 1);
}

// The tier getter reads the LevelTiers world setting and throws when no tier covers the level.
function actorTier(system, level) {
  try {
    const tier = Math.trunc(number(system.tier));
    if (tier >= 1) return tier;
  } catch { /* fall through to the SRD tiers */ }
  return level <= 1 ? 1 : level <= 4 ? 2 : level <= 7 ? 3 : 4;
}

// The actor's folders from the root down, in the shape the chooser builds its tree from.
function folderPath(actor) {
  const path = [];
  const seen = new Set();
  let folder = actor?.folder ?? null;
  while (folder && !seen.has(folder)) {
    seen.add(folder);
    const id = text(folder.id);
    if (!id) break;
    path.unshift({ id, name: text(folder.name, localizeFoundry("VEMOBILE.Character.ActorView.UnnamedFolder", "Unnamed folder")), sort: number(folder.sort) });
    folder = folder.folder ?? null;
  }
  return path;
}

const plainObject = value => value && typeof value === "object" && !Array.isArray(value) ? value : {};
const stringList = value => collectionValues(value).map(entry => text(entry)).filter(Boolean);
const humanize = value => text(value).replace(/([a-z])([A-Z])/gu, "$1 $2").replace(/[-_]+/gu, " ").replace(/^./u, letter => letter.toUpperCase());
const byName = (a, b) => a.name.localeCompare(b.name);
const byLevelThenName = (a, b) => a.level - b.level || a.name.localeCompare(b.name);
const weaponSlot = weapon => !weapon.equipped ? 2 : weapon.secondary ? 1 : 0;
const byWeaponSlot = (a, b) => weaponSlot(a) - weaponSlot(b) || a.name.localeCompare(b.name);

function deepFreeze(value) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const entry of Object.values(value)) deepFreeze(entry);
  }
  return value;
}
