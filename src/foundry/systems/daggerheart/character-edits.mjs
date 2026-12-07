import { invalid, fail, text } from "./system-data.mjs";

// The character's biography fields (data/actor/character.mjs: system.biography).
const sections = Object.freeze({
  characteristics: Object.freeze({ pronouns: "text", age: "text", faith: "text" }),
  background: Object.freeze({ background: "rich" }),
  connections: Object.freeze({ connections: "rich" })
});
export const BIOGRAPHY_SECTIONS = Object.freeze(Object.keys(sections));
const path = (section, key) => section === "characteristics" ? `system.biography.characteristics.${key}` : `system.biography.${key}`;

/** Return the stored text for one biography section, or null when the section is unknown. */
export function biographyEditorData(actor, section) {
  if (actor?.type !== "character" || !Object.hasOwn(sections, section)) return null;
  const biography = actor._source?.system?.biography ?? actor.system?.biography ?? {};
  const source = section === "characteristics" ? biography.characteristics ?? {} : biography;
  return Object.entries(sections[section]).map(([key, kind]) => ({ key, kind, value: text(source[key]) }));
}

/** Save one biography section after checking the values the editor opened with. */
export function updateBiography(actor, payload, context) {
  const fields = biographyEditorData(actor, payload?.section);
  if (!fields || typeof actor.update !== "function") invalid();
  const keys = fields.map(field => field.key);
  for (const record of [payload.values, payload.originalValues]) {
    if (!record || typeof record !== "object" || Array.isArray(record) || Object.keys(record).length !== keys.length || Object.keys(record).some(key => !keys.includes(key))) invalid();
  }
  const update = {};
  for (const field of fields) {
    if (field.value !== payload.originalValues[field.key]) {
      fail("STALE_VALUE", "VEMOBILE.Character.BiographyGateway.TheBiographyChangedWhileItWasLoading", "The biography changed while it was loading.");
    }
    const value = payload.values[field.key];
    if (typeof value !== "string" || value.length > (field.kind === "rich" ? 200000 : 500)) invalid();
    update[path(payload.section, field.key)] = field.kind === "rich" ? value : value.trim();
  }
  context?.assertCurrent?.();
  return actor.update(update);
}
