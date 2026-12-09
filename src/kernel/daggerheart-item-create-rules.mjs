/**
 * Daggerheart player item creation: the pure rules shared by the phone form and the command handler.
 * A draft is the flat record the form edits. `itemChangesFromDraft` turns it into the changes the handler merges
 * over the type's cleaned default source (never a whole `system` object), or into per-field error codes. The
 * handler runs it again on whatever the client sent, so the form's checks are a courtesy.
 *
 * Why partial changes: Foundryborne 2.2.1 refuses a weapon created with any `system` data but no complete
 * `system.attack`, and stores a partial attack raw, which leaves a broken action. Merging these changes over the
 * system's own default source keeps the attack whole, its `prof` damage multiplier included.
 *
 * `options` is the plain record the gateway reads from the system config (item-create.mjs, readItemCreator):
 * { types: [{ value, label, img }], tiers: number[], traits, ranges, burdens, damageTypes: [{ value, label }],
 *   dice: string[], icons: { [type]: string[] } }. No Foundry globals here.
 */

/** The inventory types a player may create, in picker order. Features, cards and the rest stay with Foundry. */
export const CREATABLE_TYPES = Object.freeze(["weapon", "armor", "consumable", "loot"]);

export const LIMITS = Object.freeze({ name: 100, description: 5000, quantity: 9999, tier: 4, armorScore: 12, threshold: 99, bonus: 99 });

const SLOTS = Object.freeze(["primary", "secondary"]);

/** The picker entry for a type ({ value, label, img }), or null for a type players can't create. */
export function typeOption(type, options) {
  if (!CREATABLE_TYPES.includes(type)) return null;
  return (options?.types ?? []).find(entry => entry.value === type) ?? null;
}

/** The image paths a player may pick for a type: the presets, else only the type's default. */
export function iconChoices(type, options) {
  const presets = options?.icons?.[type];
  if (Array.isArray(presets) && presets.length) return presets.map(String);
  const fallback = typeOption(type, options)?.img;
  return fallback ? [fallback] : [];
}

/** The form's starting values: the system's default weapon (melee, d8, physical, one-handed), except the trait,
 * which the player chooses. Armor numbers start blank: there is no sensible default. */
export function emptyDraft(type, options) {
  const first = (list, preferred) => {
    const values = choiceValues(list);
    return values.includes(preferred) ? preferred : values[0] ?? "";
  };
  return {
    type, name: "", img: iconChoices(type, options)[0] ?? "", description: "",
    tier: 1, slot: "primary", burden: first(options?.burdens, "oneHanded"), trait: "",
    range: first(options?.ranges, "melee"), damageDie: (options?.dice ?? []).includes("d8") ? "d8" : String(options?.dice?.[0] ?? ""),
    damageBonus: 0, damageType: first(options?.damageTypes, "physical"),
    armorScore: "", major: "", severe: "", quantity: 1
  };
}

/**
 * Validate a draft and build the changes to merge over the type's default source.
 * @returns {{ ok: true, type: string, changes: object } | { ok: false, errors: Record<string, string> }}
 *   Error codes: required, tooLong, choice, wholeNumber, order.
 */
export function itemChangesFromDraft(draft, options) {
  if (!draft || typeof draft !== "object") return { ok: false, errors: { type: "choice" } };
  const type = String(draft.type ?? "");
  if (!typeOption(type, options)) return { ok: false, errors: { type: "choice" } };
  const errors = {};

  const name = String(draft.name ?? "").trim();
  if (!name) errors.name = "required";
  else if (name.length > LIMITS.name) errors.name = "tooLong";

  // Only a preset path: the list doubles as the allowlist, so a client can't point the item at any other file.
  const img = isBlank(draft.img) ? iconChoices(type, options)[0] ?? "" : String(draft.img);
  if (img && !iconChoices(type, options).includes(img)) errors.img = "choice";

  const descriptionText = typeof draft.description === "string" ? draft.description : "";
  if (descriptionText.length > LIMITS.description) errors.description = "tooLong";

  const system = { description: descriptionHtml(descriptionText) };
  if (type === "weapon" || type === "armor") {
    const tier = readWhole(draft.tier, { fallback: 1, min: 1, max: LIMITS.tier });
    if (tier === null) errors.tier = "wholeNumber";
    else system.tier = tier;
  }
  if (type === "weapon") Object.assign(system, weaponFields(draft, options, errors));
  if (type === "armor") Object.assign(system, armorFields(draft, errors));
  if (type === "consumable" || type === "loot") {
    const quantity = readWhole(draft.quantity, { fallback: 1, min: 1, max: LIMITS.quantity });
    if (quantity === null) errors.quantity = "wholeNumber";
    else system.quantity = quantity;
  }

  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, type, changes: { name, ...(img ? { img } : {}), system } };
}

// Slot, burden and the attack's trait, range and Hit Points damage. The attack stays partial: no id, no multiplier.
function weaponFields(draft, options, errors) {
  const choose = (field, list) => {
    const value = String(draft[field] ?? "");
    if (!choiceValues(list).includes(value)) errors[field] = "choice";
    return value;
  };
  const slot = String(draft.slot ?? "primary");
  if (!SLOTS.includes(slot)) errors.slot = "choice";
  const burden = choose("burden", options?.burdens);
  const trait = String(draft.trait ?? "");
  if (!trait) errors.trait = "required";
  else if (!choiceValues(options?.traits).includes(trait)) errors.trait = "choice";
  const range = choose("range", options?.ranges);
  const dice = String(draft.damageDie ?? "");
  if (!(options?.dice ?? []).map(String).includes(dice)) errors.damageDie = "choice";
  const damageType = choose("damageType", options?.damageTypes);
  const bonus = readWhole(draft.damageBonus, { fallback: 0, min: 0, max: LIMITS.bonus });
  if (bonus === null) errors.damageBonus = "wholeNumber";
  return {
    secondary: slot === "secondary",
    burden,
    attack: {
      range,
      roll: { trait },
      // The system stores "no bonus" as null.
      damage: { parts: { hitPoints: { type: [damageType], value: { dice, bonus: bonus || null } } } }
    }
  };
}

// Armor score and base thresholds, all required; major must be below severe.
function armorFields(draft, errors) {
  const required = (field, min, max) => {
    if (isBlank(draft[field])) { errors[field] = "required"; return null; }
    const value = readWhole(draft[field], { fallback: null, min, max });
    if (value === null) errors[field] = "wholeNumber";
    return value;
  };
  const score = required("armorScore", 0, LIMITS.armorScore);
  const major = required("major", 1, LIMITS.threshold);
  const severe = required("severe", 1, LIMITS.threshold);
  if (major !== null && severe !== null && major >= severe) errors.major = "order";
  return { armor: { max: score }, baseThresholds: { major, severe } };
}

/** The weapon's live summary line, as the sheet's row reads: "Finesse · Far · d6+3 · Physical". */
export function weaponPreview(draft, options) {
  const label = (list, value) => (list ?? []).find(entry => String(entry.value) === String(value))?.label ?? "";
  const bonus = readWhole(draft?.damageBonus, { fallback: 0, min: 0, max: LIMITS.bonus }) || 0;
  const dice = draft?.damageDie ? `${draft.damageDie}${bonus ? `+${bonus}` : ""}` : "";
  return [label(options?.traits, draft?.trait), label(options?.ranges, draft?.range), dice, label(options?.damageTypes, draft?.damageType)]
    .filter(Boolean).join(" · ");
}

// One plain sentence per field (or code). Keys live in locales/*.json under VEMOBILE.DAGGERHEART.ItemCreate.Errors.
const ERROR_MESSAGES = Object.freeze({
  NameRequired: "Give it a name.",
  NameTooLong: `Keep the name under ${LIMITS.name} characters.`,
  Description: `Keep the description under ${LIMITS.description} characters.`,
  Image: "Pick one of the pictures shown.",
  Tier: `Tier is a whole number from 1 to ${LIMITS.tier}.`,
  Trait: "Choose a trait.",
  DamageBonus: `Damage bonus is a whole number from 0 to ${LIMITS.bonus}.`,
  ArmorScore: `Armor score is a whole number from 0 to ${LIMITS.armorScore}.`,
  Major: `Major is a whole number from 1 to ${LIMITS.threshold}.`,
  Severe: `Severe is a whole number from 1 to ${LIMITS.threshold}.`,
  Order: "Major must be below severe.",
  Quantity: `Quantity is a whole number from 1 to ${LIMITS.quantity}.`,
  Choice: "Pick one of the listed options."
});
const ERROR_FIELDS = Object.freeze({
  description: "Description", img: "Image", tier: "Tier", trait: "Trait", damageBonus: "DamageBonus",
  armorScore: "ArmorScore", major: "Major", severe: "Severe", quantity: "Quantity"
});

/** The localization key and English fallback for one field's error code. */
export function itemCreateErrorMessage(field, code) {
  const name = field === "name" ? (code === "tooLong" ? "NameTooLong" : "NameRequired")
    : code === "order" ? "Order"
      : field === "trait" && code === "choice" ? "Choice" : ERROR_FIELDS[field] ?? "Choice";
  return { key: `VEMOBILE.DAGGERHEART.ItemCreate.Errors.${name}`, fallback: ERROR_MESSAGES[name] };
}

/** Every error key the rules can produce, for the locale test. */
export const ERROR_KEYS = Object.freeze(Object.keys(ERROR_MESSAGES));

/** Plain textarea text as escaped HTML paragraphs (blank lines split paragraphs, single newlines become <br>). */
export function descriptionHtml(text) {
  const normalized = String(text ?? "").replace(/\r\n?/gu, "\n").trim();
  if (!normalized) return "";
  return normalized.split(/\n\s*\n/u)
    .map(paragraph => paragraph.trim())
    .filter(Boolean)
    .map(paragraph => `<p>${paragraph.split("\n").map(line => escapeHtml(line.trim())).join("<br>")}</p>`)
    .join("");
}

/** Escape text for insertion into HTML. */
export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/gu, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
}

function choiceValues(list) {
  return Array.isArray(list) ? list.map(entry => String(entry?.value ?? entry)) : [];
}

function isBlank(value) {
  return value === undefined || value === null || String(value).trim() === "";
}

// A whole number within bounds, the fallback when blank, or null when invalid.
function readWhole(value, { fallback, min, max }) {
  if (isBlank(value)) return fallback;
  if (typeof value !== "number" && typeof value !== "string") return null;
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > max) return null;
  return number;
}
