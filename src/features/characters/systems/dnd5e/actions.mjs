import { localizedText } from "../../../../ui/localized-text.mjs";
import { economyKindForActivation } from "../../../../kernel/turn-economy.mjs";

// The Actions tab: a character's weapons, spells, features and potions grouped by
// the turn resource they spend, like D&D Beyond's Actions list.

export const ACTION_SECTIONS = Object.freeze(["action", "bonus", "reaction", "other"]);
export const ACTION_FILTERS = Object.freeze(["all", ...ACTION_SECTIONS]);
const ACTION_GROUPS = Object.freeze(["attacks", "spells", "features", "items"]);
// Activation types that mean "not something you do on a turn".
const NO_ACTIVATION = new Set(["", "none"]);
// Origin items describe a character rather than something it does.
const ORIGIN_TYPES = new Set(["class", "subclass", "background", "race", "species"]);

// Which section an activation type belongs to; null when the item isn't an action at all.
export function actionSectionFor(activationType) {
  const key = String(activationType ?? "").trim();
  if (NO_ACTIVATION.has(key.toLowerCase())) return null;
  return economyKindForActivation(key) ?? "other";
}

// Inventory items appear when they can be used now: equipped weapons and gear, and potions.
function inventoryItemListed(item) {
  if (item.type === "weapon" || item.type === "equipment" || item.type === "tool") return item.equipped !== false;
  if (item.type === "consumable") return String(item.subtype ?? "").toLowerCase() === "potion";
  return false;
}

// Spells appear when they can be cast now: cantrips, prepared spells and spells that need no preparation.
function spellListed(spell) {
  return !(spell?.preparationEligible && Number(spell.preparationState) === 0);
}

// The section-and-activity pairs an item contributes: one row per section, using the
// first Activity that spends that section's resource.
function itemSections(item) {
  const found = new Map();
  for (const activity of item.activities ?? []) {
    const section = actionSectionFor(activity?.activationType);
    if (section && !found.has(section)) found.set(section, String(activity.id ?? ""));
  }
  if (!found.size && !(item.activities ?? []).length) {
    const section = actionSectionFor(item.activationType);
    if (section) found.set(section, "");
  }
  return found;
}

// Which part of a section a row belongs in.
function groupFor(item) {
  if (item.type === "weapon") return "attacks";
  if (item.type === "spell") return "spells";
  if (["equipment", "consumable", "tool"].includes(item.type)) return "items";
  return "features";
}

// Group a character's usable rows into Action, Bonus Action, Reaction and Other sections.
// Each row is the item record with `activityId` set to the Activity that section uses.
export function groupActions(actor = {}) {
  const candidates = [
    ...(actor.inventory ?? []).filter(inventoryItemListed),
    ...(actor.spells ?? []).filter(spellListed),
    ...(actor.features ?? []).filter((item) => !ORIGIN_TYPES.has(item.type))
  ];
  const sections = new Map(ACTION_SECTIONS.map((key) => [key, new Map(ACTION_GROUPS.map((group) => [group, []]))]));
  const seen = new Set();
  for (const item of candidates) {
    if (!item?.id || seen.has(item.id)) continue;
    seen.add(item.id);
    for (const [section, activityId] of itemSections(item)) {
      sections.get(section).get(groupFor(item)).push(Object.freeze({ ...item, ...(activityId ? { activityId } : {}) }));
    }
  }
  const compare = (first, second) => spellLevel(first) - spellLevel(second)
    || (Number(first.sort) || 0) - (Number(second.sort) || 0)
    || String(first.name).localeCompare(String(second.name), undefined, { numeric: true, sensitivity: "base" });
  return Object.freeze(ACTION_SECTIONS.map((key) => {
    const groups = ACTION_GROUPS.map((group) => Object.freeze({ key: group, items: Object.freeze(sections.get(key).get(group).sort(compare)) }))
      .filter((group) => group.items.length);
    return Object.freeze({ key, count: groups.reduce((total, group) => total + group.items.length, 0), groups: Object.freeze(groups) });
  }));
}

// Order spells by level inside the Spells group; other rows have no level.
function spellLevel(item) {
  return item.type === "spell" ? Math.max(0, Math.trunc(Number(item.level) || 0)) : 0;
}

// The to-hit or save DC and damage a row shows, read from the Activity it uses.
export function actionRowMetadata(item) {
  const activity = (item.activityId ? item.activities?.find((candidate) => String(candidate.id) === String(item.activityId)) : null)
    ?? item.activities?.[0] ?? null;
  const detail = (key) => activity?.details?.find((entry) => (entry.key ?? entry.label) === key)?.value ?? "";
  const attack = String(detail("Attack") || "").trim();
  const save = String(detail("Save") || "").trim();
  const saveMatch = save.match(/^DC\s*(\d+)\s*(.*)$/u);
  const damage = String(activity?.damage?.[0] ?? "").trim();
  const damageMatch = damage.match(/^([\d\s+\-−×*/()dDkKhHlL]+?)\s+(\p{L}.*)$/u);
  return Object.freeze({
    hit: attack ? Object.freeze({ value: attack, note: "" })
      : saveMatch ? Object.freeze({ value: `DC ${saveMatch[1]}`, note: abilityShort(saveMatch[2]) }) : null,
    damage: damage ? Object.freeze({ value: (damageMatch?.[1] ?? damage).replace(/\s+/gu, ""), note: damageMatch?.[2] ?? "" }) : null,
    range: String(activity?.range || item.range || "").trim()
  });
}

// Shorten a save's ability names ("Constitution" or "Strength / Dexterity") to three letters each.
function abilityShort(text) {
  return String(text ?? "").split("/").map((part) => part.trim().slice(0, 3).toUpperCase()).filter(Boolean).join("/");
}

// Everyone's basic actions, with Sprint from the chase rules. Text is a short summary of the 2024 rules.
export const BASIC_ACTIONS = Object.freeze([
  ["attack", "action", "Attack", "Make one attack with a weapon or an Unarmed Strike. Extra Attack lets you make more."],
  ["dash", "action", "Dash", "Gain extra movement equal to your Speed for the rest of the turn."],
  ["disengage", "action", "Disengage", "Your movement doesn't provoke Opportunity Attacks for the rest of the turn."],
  ["dodge", "action", "Dodge", "Until your next turn, attacks against you have Disadvantage and you make Dexterity saves with Advantage. You lose this if you're Incapacitated or your Speed is 0."],
  ["help", "action", "Help", "Give an ally Advantage on one ability check you could help with, or on their next attack against an enemy within 5 feet of you."],
  ["hide", "action", "Hide", "While Heavily Obscured or behind cover and out of sight, make a DC 15 Dexterity (Stealth) check. On a success you have the Invisible condition until you're found or make noise."],
  ["influence", "action", "Influence", "Make a Charisma or Wisdom check to change how a creature feels about a request or about you."],
  ["magic", "action", "Magic", "Cast a spell, use a magic item, or use a magical feature."],
  ["ready", "action", "Ready", "Pick a trigger and an action or spell. When the trigger happens before your next turn, take it as your Reaction."],
  ["search", "action", "Search", "Make a Wisdom check (Insight, Medicine, Perception or Survival) to notice something."],
  ["study", "action", "Study", "Make an Intelligence check (Arcana, History, Investigation, Nature or Religion) to recall or work something out."],
  ["utilize", "action", "Utilize", "Use a nonmagical object, such as opening a door or pulling a lever."],
  ["offhand", "bonus", "Off-hand attack", "After you attack with a Light weapon, attack with a different Light weapon. Don't add your ability modifier to its damage unless it's negative."],
  ["opportunity", "reaction", "Opportunity Attack", "When a creature you can see leaves your reach, make one melee attack against it."],
  ["sprint", "action", "Sprint", "Chase rules. Move up to 3 times your Speed. At the end of your turn, make a DC 15 Constitution save or gain 1 level of Exhaustion. Every Sprint runs into a hazard."]
].map(([id, kind, name, text]) => Object.freeze({ id, kind, chase: id === "sprint", name, text })));

// Localized name and rule text for one basic action.
export function basicActionText(entry, localize = null) {
  const key = entry.id.charAt(0).toUpperCase() + entry.id.slice(1);
  return Object.freeze({
    name: localizedText(localize, `VEMOBILE.Character.Actions.Basic.${key}`, entry.name),
    text: localizedText(localize, `VEMOBILE.Character.Actions.Basic.${key}Text`, entry.text)
  });
}

// This character's combatant in the started combat, from the combat snapshot.
export function actorCombatant(combat, actor) {
  if (!combat?.started || !actor) return null;
  const tokenId = String(actor.sourceUuid ?? "").match(/\.Token\.([^.]+)/u)?.[1] ?? "";
  return (combat.combatants ?? []).find((combatant) => combatant.turnEconomy
    && (tokenId ? combatant.tokenId === tokenId : combatant.actorId === actor.id)) ?? null;
}
