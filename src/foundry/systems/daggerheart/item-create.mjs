/** Daggerheart player item creation, Foundry side: the form's choices read from the system config, and the
 * ACTOR_COMMANDS.CREATE_ITEM handler. The command gateway has already re-resolved the Actor and checked OWNER.
 * This re-validates the draft with the same pure rules the form uses, creates the Item on the character
 * directly (no GM approval, as the native sheet allows an owner) and whispers the GMs a one-line note.
 *
 * Foundryborne 2.2.1 refuses a weapon created with partial `system` data, or stores a broken attack. So every item
 * starts from the system's own default source (`new DHItem({ name, type }).toObject()`), and the form's values are
 * merged over it. A weapon also gets a fresh attack id: the schema computes its default id once per session. */
import { CommandError } from "../../command-support.mjs";
import { localizeFoundry } from "../../localization.mjs";
import { CREATABLE_TYPES, LIMITS, itemChangesFromDraft, itemCreateErrorMessage } from "../../../kernel/daggerheart-item-create-rules.mjs";
import { ITEM_ICON_PRESETS } from "../dnd5e/item-create-icons.mjs";
import { whisperItemCreated } from "../dnd5e/item-create-actions.mjs";
import { TRAIT_KEYS, fail, isCharacter, label } from "./system-data.mjs";

const ITEM_ICONS = "systems/daggerheart/assets/icons/documents/items";
// The system's DEFAULT_ICON per type (2.2.1), used when its data models cannot be read.
const DEFAULT_ICONS = Object.freeze({
  weapon: `${ITEM_ICONS}/battered-axe.svg`, armor: `${ITEM_ICONS}/chest-armor.svg`,
  consumable: `${ITEM_ICONS}/round-potion.svg`, loot: `${ITEM_ICONS}/open-treasure-chest.svg`
});
const TYPE_FALLBACKS = Object.freeze({ weapon: "Weapon", armor: "Armor", consumable: "Consumable", loot: "Loot" });
const TRAIT_FALLBACKS = Object.freeze({ agility: "Agility", strength: "Strength", finesse: "Finesse", instinct: "Instinct", presence: "Presence", knowledge: "Knowledge" });
// CONFIG.DH.GENERAL's lists (config/generalConfig.mjs), for a world where it cannot be read.
const RANGE_FALLBACKS = Object.freeze({ melee: "Melee", veryClose: "Very Close", close: "Close", far: "Far", veryFar: "Very Far" });
const BURDEN_FALLBACKS = Object.freeze({ oneHanded: "One-Handed", twoHanded: "Two-Handed" });
const DAMAGE_TYPE_FALLBACKS = Object.freeze({ physical: "Physical", magical: "Magical" });
// The damage dice a weapon may roll here: the system's own list, without the d20.
const WEAPON_DICE = Object.freeze(["d4", "d6", "d8", "d10", "d12"]);
// Foundry core icons (dnd5e's checked list, without its own art). Daggerheart shields are secondary weapons.
const coreIcons = list => (list ?? []).filter(path => path.startsWith("icons/"));
const ICON_PRESETS = Object.freeze({
  weapon: Object.freeze([...coreIcons(ITEM_ICON_PRESETS.weapon), ...coreIcons(ITEM_ICON_PRESETS.equipment).filter(path => path.includes("/shield/"))]),
  armor: Object.freeze(coreIcons(ITEM_ICON_PRESETS.equipment).filter(path => /\/(chest|head|hand|feet|wrist|waist|back)\//u.test(path))),
  consumable: Object.freeze(coreIcons(ITEM_ICON_PRESETS.consumable)),
  loot: Object.freeze(coreIcons(ITEM_ICON_PRESETS.loot))
});

/** A character that can hold embedded Items. Ownership is the gateway's check (and capabilitiesForActor's). */
export function canCreateItem(actor) {
  return isCharacter(actor) && typeof actor?.createEmbeddedDocuments === "function";
}

/** The form's choices as plain records, labels localized through the system's own keys. */
export function readItemCreatorOptions(config = globalThis.CONFIG) {
  const general = config?.DH?.GENERAL ?? {};
  const models = config?.Item?.dataModels;
  const defined = type => !models || Object.hasOwn(models, type);
  // A config entry's label key, else the English fallback.
  const list = (record, fallbacks, skip = []) => {
    const entries = record && typeof record === "object" && Object.keys(record).length ? record : fallbacks;
    return Object.freeze(Object.entries(entries).filter(([value]) => !skip.includes(value)).map(([value, entry]) => Object.freeze({
      value, label: typeof entry?.label === "string" ? label(entry.label, fallbacks[value] ?? value) : String(fallbacks[value] ?? entry ?? value)
    })));
  };
  const types = CREATABLE_TYPES.filter(defined).map(value => Object.freeze({
    value,
    label: label(`TYPES.Item.${value}`, TYPE_FALLBACKS[value]),
    img: String(models?.[value]?.DEFAULT_ICON || DEFAULT_ICONS[value])
  }));
  const systemDice = Object.values(general.diceTypes ?? {}).map(String);
  return Object.freeze({
    types: Object.freeze(types),
    tiers: Object.freeze(Array.from({ length: LIMITS.tier }, (_, index) => index + 1)),
    traits: Object.freeze(TRAIT_KEYS.map(value => Object.freeze({ value, label: label(`DAGGERHEART.CONFIG.Traits.${value}.name`, TRAIT_FALLBACKS[value]) }))),
    // A weapon reaches something; Self is for actions and templates.
    ranges: list(general.range, RANGE_FALLBACKS, ["self"]),
    burdens: list(general.burden, BURDEN_FALLBACKS),
    damageTypes: list(general.damageTypes, DAMAGE_TYPE_FALLBACKS),
    dice: Object.freeze(systemDice.length ? WEAPON_DICE.filter(die => systemDice.includes(die)) : [...WEAPON_DICE]),
    icons: Object.freeze(Object.fromEntries(types.map(type => [type.value, Object.freeze([type.img, ...ICON_PRESETS[type.value]])])))
  });
}

const unavailable = () => fail("CAPABILITY_UNAVAILABLE", "VEMOBILE.ItemCreate.Unavailable", "Items can't be created on this actor.");

/** The form's choices for a character this user may create items on. */
export function readItemCreator(actor) {
  if (!canCreateItem(actor)) unavailable();
  return readItemCreatorOptions();
}

/** The command's refusal for an invalid draft: the first field's message. */
export function draftErrorText(errors) {
  const [field, code] = Object.entries(errors ?? {})[0] ?? ["type", "choice"];
  const { key, fallback } = itemCreateErrorMessage(field, code);
  return localizeFoundry(key, fallback);
}

// The system's own default source for a new Item of this type, without an id.
function defaultSource(type, name) {
  const ItemClass = globalThis.CONFIG?.Item?.documentClass;
  if (typeof ItemClass !== "function") return null;
  const source = new ItemClass({ name, type }).toObject();
  delete source._id;
  return source;
}

/** ACTOR_COMMANDS.CREATE_ITEM: `{ draft }`. Creates one Item on the character, then tells the GMs. */
export async function createItem(actor, payload, context) {
  if (!canCreateItem(actor)) unavailable();
  const options = readItemCreatorOptions();
  const result = itemChangesFromDraft(payload?.draft, options);
  if (!result.ok) throw new CommandError("INVALID_INPUT", draftErrorText(result.errors));
  const utils = globalThis.foundry?.utils;
  const source = typeof utils?.mergeObject === "function" ? defaultSource(result.type, result.changes.name) : null;
  if (!source) unavailable();
  utils.mergeObject(source, result.changes);
  if (result.type === "weapon") {
    if (!source.system?.attack || typeof utils.randomID !== "function") unavailable();
    source.system.attack._id = utils.randomID();
  }
  context?.assertCurrent?.();
  const [item] = await actor.createEmbeddedDocuments("Item", [source]) ?? [];
  // The system shows its own toast when its validation refuses the item.
  if (!item) fail("COMMAND_FAILED", "VEMOBILE.ItemCreate.Failed", "The item could not be created.");
  const typeLabel = options.types.find(entry => entry.value === result.type)?.label ?? result.type;
  await whisperItemCreated(actor, item, typeLabel).catch(error => console.warn("Mobile Deck | Item creation note failed", error));
  return Object.freeze({ itemId: String(item.id ?? ""), itemName: String(item.name ?? result.changes.name), type: result.type });
}
