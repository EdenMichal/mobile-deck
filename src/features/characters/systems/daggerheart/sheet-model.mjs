// Rules the Daggerheart sheet draws from, as plain functions over record.daggerheart.
// No DOM and no commands here, so each rule can be tested on its own.

/** Tab key, sheet icon name, English label, locale key. */
export const DAGGERHEART_TABS = Object.freeze([
  Object.freeze(["overview", "overview", "Overview", "VEMOBILE.Character.Tabs.Overview"]),
  Object.freeze(["actions", "actions", "Actions", "VEMOBILE.Character.Tabs.Actions"]),
  Object.freeze(["cards", "spells", "Cards", "VEMOBILE.DAGGERHEART.Sheet.Tabs.Cards"]),
  Object.freeze(["features", "features", "Features", "VEMOBILE.Character.Tabs.Features"]),
  Object.freeze(["inventory", "inventory", "Inventory", "VEMOBILE.Character.Tabs.Inventory"]),
  Object.freeze(["biography", "biography", "Biography", "VEMOBILE.Character.Tabs.Biography"])
]);

export const RESOURCE_KEYS = Object.freeze(["hitPoints", "stress", "hope", "armor"]);
export const MAX_QUANTITY = 9999;

const whole = (value) => { const n = Math.trunc(Number(value)); return Number.isFinite(n) ? n : 0; };
const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

/** Pages without a tab of their own, and the tab each keeps highlighted. */
const SHEET_PAGES = Object.freeze({ party: "inventory" });

/** Fall back to the overview when restored state names a tab or page this sheet does not have. */
export function presentationTab(tab) {
  return DAGGERHEART_TABS.some(([key]) => key === tab) || Object.hasOwn(SHEET_PAGES, tab ?? "") ? tab : "overview";
}

/** The tab the tab bar marks for a page: the page itself, or the tab a secondary page belongs to. */
export function selectedSheetTab(page) {
  return Object.hasOwn(SHEET_PAGES, page ?? "") ? SHEET_PAGES[page] : page;
}

/** A signed modifier: "+2", "+0", "-1". A missing value is a dash. */
export function signed(value) {
  const n = Number(value);
  return value === null || value === undefined || value === "" || !Number.isFinite(n) ? "—" : `${n >= 0 ? "+" : ""}${n}`;
}

/** The pips of one tracker. `reversed` resources count marks made (Hit Points, Stress, Armor);
 * the others are a pool that is spent (Hope). Either way `value` pips are on, from the first. */
export function resourcePips(resource) {
  const max = Math.max(0, whole(resource?.max));
  const value = clamp(whole(resource?.value), 0, max);
  return {
    mode: resource?.reversed ? "marks" : "pool",
    value,
    max,
    pips: Array.from({ length: max }, (_, index) => ({ n: index + 1, on: index < value }))
  };
}

/** The value a tap on pip `n` asks for: `n`, or one less when `n` is the last pip that is on. */
export function pipTapValue(resource, n) {
  const { value, max } = resourcePips(resource);
  const target = clamp(whole(n), 0, max);
  return target === value ? Math.max(0, value - 1) : target;
}

/** "2/6" for a tracker. */
export function resourceText(resource) {
  const { value, max } = resourcePips(resource);
  return `${value}/${max}`;
}

/** The share of Hit Points not yet marked, 0 to 100, for the header track. */
export function hitPointsRemainingPercent(resource) {
  const { value, max } = resourcePips(resource);
  return max > 0 ? Math.round((max - value) / max * 100) : 0;
}

/** The band the native sheet shows: Minor | major | Major | severe | Severe.
 * Damage below `major` marks 1 Hit Point, from `major` 2, from `severe` 3. */
export function thresholdBand(thresholds) {
  const major = Number(thresholds?.major);
  const severe = Number(thresholds?.severe);
  const shown = (value) => Number.isFinite(value) ? String(value) : "—";
  return [
    { kind: "band", key: "minor", marks: 1 },
    { kind: "threshold", key: "major", value: shown(major) },
    { kind: "band", key: "major", marks: 2 },
    { kind: "threshold", key: "severe", value: shown(severe) },
    { kind: "band", key: "severe", marks: 3 }
  ];
}

/** The same band as one sentence for assistive technology: "Minor 1–7, Major 8–14, Severe 15+". */
export function thresholdBandText(thresholds, labels = {}) {
  const major = Number(thresholds?.major);
  const severe = Number(thresholds?.severe);
  const name = (key, fallback) => labels[key] || fallback;
  if (!Number.isFinite(major) || !Number.isFinite(severe)) return `${name("minor", "Minor")}, ${name("major", "Major")}, ${name("severe", "Severe")}`;
  const minorRange = major > 1 ? `1–${major - 1}` : "—";
  const majorRange = severe - 1 > major ? `${major}–${severe - 1}` : String(major);
  return `${name("minor", "Minor")} ${minorRange}, ${name("major", "Major")} ${majorRange}, ${name("severe", "Severe")} ${severe}+`;
}

/** "Ranger / Beastbound", with a multiclass after a plus. */
export function classLine(daggerheart) {
  const pair = (entry, subclass) => [entry?.name, subclass?.name].filter(Boolean).join(" / ");
  return [pair(daggerheart?.class, daggerheart?.subclass), pair(daggerheart?.multiclass, daggerheart?.multiclass?.subclass)].filter(Boolean).join(" + ");
}

/** "Human · Wildborne". */
export function heritageLine(daggerheart) {
  return [daggerheart?.ancestry?.name, daggerheart?.community?.name].filter(Boolean).join(" · ");
}

/** The feature groups that have something in them, in the record's order. */
export function featureGroups(daggerheart) {
  return (daggerheart?.features ?? []).filter((group) => group?.items?.length);
}

/** Everything that carries actions, grouped by where it comes from. Only what is in play counts:
 * equipped weapons and armor, cards in the loadout, every feature and every consumable. */
export function actionGroups(daggerheart) {
  const sources = [
    ["weapons", (daggerheart?.weapons ?? []).filter((weapon) => weapon.equipped)],
    ["armor", (daggerheart?.armor ?? []).filter((armor) => armor.equipped)],
    ["cards", daggerheart?.domainCards?.loadout ?? []],
    ["features", (daggerheart?.features ?? []).flatMap((group) => group?.items ?? [])],
    ["consumables", daggerheart?.inventory?.consumables ?? []]
  ];
  return sources.map(([key, items]) => ({
    key,
    items: items.filter((item) => item?.actions?.length).map((item) => ({ itemId: item.id, name: item.name, img: item.img ?? "", actions: item.actions }))
  })).filter((group) => group.items.length);
}

/** What moving a vault card into the loadout offers. A full loadout blocks it unless the card ignores
 * the limit. `canPay` is false when marking the recall cost would go past the Stress maximum. */
export function recallChoice(card, domainCards, stress = null) {
  const cost = Math.max(0, whole(card?.recallCost));
  const canPay = !stress || cost === 0 || whole(stress.value) + cost <= whole(stress.max);
  return { cost, blocked: Boolean(domainCards?.loadoutFull) && !card?.loadoutIgnore, canPay };
}

/** "2 / 5", or just the count when the world sets no loadout limit. */
export function loadoutCountText(domainCards) {
  const count = Math.max(0, whole(domainCards?.loadoutCount));
  return domainCards?.loadoutLimit === null || domainCards?.loadoutLimit === undefined ? String(count) : `${count} / ${whole(domainCards.loadoutLimit)}`;
}

/** The quantity a stepper asks for, kept inside what the gateway accepts. */
export function steppedQuantity(quantity, delta) {
  return clamp(whole(quantity) + whole(delta), 0, MAX_QUANTITY);
}

/** A feature or card tracker as something to read. The system has three kinds: "simple" is a
 * count out of a maximum, "diceValue" a row of rolled dice (each may be used up) and "die" one die
 * that shows its current value. */
export function trackerSummary(resource) {
  if (!resource || typeof resource !== "object") return null;
  const value = whole(resource.value);
  if (resource.type === "diceValue") {
    return { kind: "dice", faces: String(resource.dieFaces ?? ""), dice: (resource.dice ?? []).map((die) => ({ value: whole(die.value), used: Boolean(die.used) })) };
  }
  if (resource.type === "die") return { kind: "die", faces: String(resource.dieFaces ?? ""), value, text: value > 0 ? String(value) : "—" };
  const max = resource.max === null || resource.max === undefined ? null : Math.max(0, whole(resource.max));
  return { kind: "count", value, max, text: max === null ? String(value) : `${value}/${max}` };
}

const ENTITIES = Object.freeze({ amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“" });

function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/giu, (match, body) => {
    if (body[0] !== "#") return Object.hasOwn(ENTITIES, body.toLowerCase()) ? ENTITIES[body.toLowerCase()] : match;
    const code = body[1].toLowerCase() === "x" ? Number.parseInt(body.slice(2), 16) : Number.parseInt(body.slice(1), 10);
    return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });
}

/** Stored description HTML as plain paragraphs. Tags are dropped, never interpreted: the result is
 * only ever set as text. Foundry enrichers keep their label ("@UUID[...]{Rope}" reads "Rope",
 * "[[/r 1d6]]" reads "1d6"); the native item sheet shows the full rich text. */
export function plainTextBlocks(html) {
  const source = String(html ?? "");
  if (!source.trim()) return [];
  const text = source
    .replace(/<!--[\s\S]*?-->/gu, "")
    .replace(/<(script|style|template|iframe|object)\b[\s\S]*?<\/\1\s*>/giu, "")
    .replace(/@[A-Za-z]+\[[^\]]*\]\{([^}]*)\}/gu, "$1")
    .replace(/@[A-Za-z]+\[[^\]]*\]/gu, "")
    .replace(/\[\[(?:\/[A-Za-z]+\s+)?([^\]]*?)\]\](?:\{([^}]*)\})?/gu, (_match, formula, label) => label || formula)
    .replace(/<br\s*\/?>/giu, "\n")
    .replace(/<li\b[^>]*>/giu, "\n• ")
    .replace(/<\/(?:p|div|h[1-6]|ul|ol|table|tr|blockquote|section|article|header|footer|pre)\s*>/giu, "\n\n")
    .replace(/<\/(?:td|th)\s*>/giu, " ")
    .replace(/<[^>]*>/gu, "");
  return decodeEntities(text)
    .split(/\n\s*\n/u)
    .map((block) => block.split("\n").map((line) => line.replace(/[ \t ]+/gu, " ").trim()).filter(Boolean).join("\n"))
    .filter(Boolean);
}
