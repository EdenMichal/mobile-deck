/** Read-side helpers shared by the Daggerheart actor record and its command handlers.
 * Paths follow Foundryborne 2.2.1 (module/data/actor/character.mjs, module/data/settings/Homebrew.mjs).
 * Everything here reads prepared data or a world setting and returns plain values. */
import { CommandError } from "../../command-support.mjs";
import { localizeFoundry } from "../../localization.mjs";

export const SYSTEM_ID = "daggerheart";
// The six traits in the system's own order (module/config/actorConfig.mjs).
export const TRAIT_KEYS = Object.freeze(["agility", "strength", "finesse", "instinct", "presence", "knowledge"]);
export const GOLD_KEYS = Object.freeze(["coins", "handfuls", "bags", "chests"]);
// Marks count up on these; Hope is a pool that counts down.
export const RESOURCE_KEYS = Object.freeze(["hitPoints", "stress", "hope", "armor"]);
// The system default when the Homebrew setting cannot be read.
const DEFAULT_LOADOUT_LIMIT = 5;
const DEFAULT_CURRENCY = Object.freeze({
  coins: Object.freeze({ label: "Coins", icon: "fa-solid fa-coin-front" }),
  handfuls: Object.freeze({ label: "Handfuls", icon: "fa-solid fa-coins" }),
  bags: Object.freeze({ label: "Bags", icon: "fa-solid fa-sack" }),
  chests: Object.freeze({ label: "Chests", icon: "fa-solid fa-treasure-chest" })
});

// Raise a localized Daggerheart command error.
export const fail = (code, key, fallback, data) => { throw new CommandError(code, localizeFoundry(key, fallback, data)); };
export const unavailable = () => fail("CAPABILITY_UNAVAILABLE", "VEMOBILE.DAGGERHEART.Unavailable", "This Daggerheart action is unavailable.");
export const invalid = () => fail("INVALID_INPUT", "VEMOBILE.DAGGERHEART.InvalidInput", "This Daggerheart action is invalid or has changed. Refresh and try again.");
export const stale = () => fail("STALE_VALUE", "VEMOBILE.DAGGERHEART.ValueChanged", "This value changed. Refresh and try again.");

// Convert Foundry collections, typed objects and arrays to a safe list.
export function collectionValues(collection) {
  if (!collection) return [];
  if (Array.isArray(collection)) return collection;
  if (Array.isArray(collection.contents)) return collection.contents;
  if (collection instanceof Map) return [...collection.values()];
  if (typeof collection[Symbol.iterator] === "function") {
    try { return Array.from(collection); } catch { return []; }
  }
  return typeof collection === "object" ? Object.values(collection) : [];
}

export const text = (value, fallback = "") => typeof value === "string" ? value : value == null ? fallback : String(value);
export const number = value => {
  const parsed = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
  return Number.isFinite(parsed) ? parsed : 0;
};
// A system label key through Foundry's localizer, with an English fallback.
export const label = (key, fallback) => localizeFoundry(text(key), fallback);
// Homebrew labels are literal user text, which the localizer hands back unchanged (as the native templates rely on).
export const literal = (value, fallback) => {
  const raw = text(value).trim();
  return raw ? localizeFoundry(raw, raw) : fallback;
};

// Resolve the exact embedded Item; never a same-ID world item or another Actor's document.
export function embeddedItem(actor, id) {
  if (typeof id !== "string" || !id || id.length > 128) invalid();
  const item = actor?.items?.get?.(id) ?? collectionValues(actor?.items).find(entry => entry?.id === id) ?? null;
  if (!item || (item.parent && item.parent !== actor)) {
    fail("TARGET_MISSING", "VEMOBILE.DAGGERHEART.ItemMissing", "This item is no longer available.");
  }
  return item;
}

/** The world's Homebrew setting, or null when it cannot be read (tests, a failed migration). */
export function homebrewSettings(game = globalThis.game) {
  try { return game?.settings?.get?.(SYSTEM_ID, "Homebrew") ?? null; } catch { return null; }
}

/** How many domain cards the loadout holds, or null for no limit. The system turns
 * a stored 0 into Infinity when the setting initializes (Homebrew.mjs:199-203). */
export function loadoutLimit(game = globalThis.game) {
  const homebrew = homebrewSettings(game);
  if (!homebrew) return DEFAULT_LOADOUT_LIMIT;
  const limit = Number(homebrew.maxLoadout);
  return Number.isSafeInteger(limit) && limit > 0 ? limit : null;
}

/** Loadout occupancy counted the way system.loadoutSlot does: every card out of the vault. */
export function loadoutState(actor, game = globalThis.game) {
  const count = collectionValues(actor?.items).filter(item => item?.type === "domainCard" && !item.system?.inVault).length;
  const limit = loadoutLimit(game);
  return Object.freeze({ count, limit, available: limit === null || count < limit });
}

/** The enabled currency denominations with the world's own labels and icons. */
export function currencyDenominations(game = globalThis.game) {
  const currency = homebrewSettings(game)?.currency ?? {};
  return Object.freeze(GOLD_KEYS.filter(key => currency[key]?.enabled !== false).map(key => Object.freeze({
    key,
    label: literal(currency[key]?.label, DEFAULT_CURRENCY[key].label),
    icon: text(currency[key]?.icon).trim() || DEFAULT_CURRENCY[key].icon
  })));
}

export function currencyTitle(game = globalThis.game) {
  return literal(homebrewSettings(game)?.currency?.title, "Gold");
}

/** The armor a character wears. The system getter returns the first equipped armor it finds. */
export function equippedArmor(actor) {
  return collectionValues(actor?.items).find(item => item?.type === "armor" && item.system?.equipped) ?? null;
}

/** Prepared value and max of one tracked resource as whole numbers, or null when the actor has none.
 * Armor is derived: marks live on the equipped armor Item and on armor effects, and only the
 * prepared resource (character.mjs:797-801) sums them. */
export function resourceState(actor, key) {
  const system = actor?.system ?? {};
  let source = system.resources?.[key];
  if (key === "armor" && !source) {
    const armor = equippedArmor(actor)?.system?.armor;
    source = system.armorScore ?? (armor ? { value: armor.current, max: armor.max } : null);
  }
  if (!source || typeof source !== "object") return null;
  const max = Math.max(0, Math.trunc(number(source.max)));
  return Object.freeze({ value: Math.min(Math.max(0, Math.trunc(number(source.value))), max), max });
}

/** A tracker's maximum is a deterministic formula over the actor's roll data. Resolve a plain
 * number or one `@path` reference here; anything richer goes to Foundry's own parser when it
 * is loaded, and stays null (unknown) otherwise. */
export function formulaNumber(formula, actor) {
  if (!formula) return null;
  if (/^\d+$/u.test(formula)) return Number(formula);
  try {
    const system = actor?.system ?? {};
    const reference = /^@([\w.]+)$/u.exec(formula);
    if (reference) {
      // The same names the system's roll data carries (documents/actor.mjs:597-606).
      const data = { system, prof: system.proficiency ?? 1, get cast() { return system.spellcastModifier ?? 1; } };
      const value = reference[1].split(".").reduce((current, key) => current?.[key], data);
      return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : null;
    }
    const Roll = globalThis.Roll;
    if (typeof Roll?.replaceFormulaData !== "function" || typeof Roll?.safeEval !== "function" || typeof actor?.getRollData !== "function") return null;
    const value = Number(Roll.safeEval(Roll.replaceFormulaData(formula, actor.getRollData())));
    return Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : null;
  } catch { return null; }
}

export const isCharacter = actor => actor?.type === "character";

/** True while the installed system is one whose application classes Mobile Deck has run against.
 * Every call into a system application class (the combat tracker, a dialog) checks this and the
 * shape of what it calls, and has a fallback. Widen the pattern only after a live check. */
export const appClassesSupported = (game = globalThis.game) => /^2\.2\.\d+$/u.test(String(game?.system?.version ?? ""));

/** Writes to an actor's resources go to a GM over the system socket, and are dropped when none is connected. */
export const gmConnected = (game = globalThis.game) => game?.user?.isGM === true || Boolean(game?.users?.activeGM);

/** The world's "roll automatically" setting for this user's role (settings/Automation.mjs, roll.roll).
 * The system inverts `dialog.configure` for action rolls while it is on (fields/action/rollField.mjs:144). */
export function rollAutomation(game = globalThis.game) {
  try {
    const roll = game?.settings?.get?.(SYSTEM_ID, "Automation")?.roll?.roll;
    return (game?.user?.isGM === true ? roll?.gm : roll?.players) === true;
  } catch { return false; }
}

/** The dice a weapon rolls, written the way the system's own label is (DHActionDiceData.getFormula
 * with `@prof` and friends replaced): the multiplier is the number of dice. */
export function damageFormula(value, actor) {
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
