// Spell component, concentration and ritual flags, shared by the character
// sheet rows and the Character Builder's spell lists.

// Read verbal, somatic and material components plus the concentration and
// ritual flags. D&D5e 5.x stores them in system.properties (a Set on documents,
// an array in compendium indexes); older data used a system.components object.
export function spellTagRecord(item) {
  const system = item?.system ?? {};
  let properties = [];
  try {
    properties = Array.from(system.properties ?? []).map((entry) => String(entry));
  } catch {
    properties = [];
  }
  const legacy = system.components && typeof system.components === "object" ? system.components : {};
  const has = (key) => properties.includes(key) || legacy[key] === true;
  const materials = typeof system.materials?.value === "string" ? system.materials.value.trim() : "";
  return Object.freeze({
    verbal: has("vocal"),
    somatic: has("somatic"),
    material: has("material"),
    concentration: has("concentration"),
    ritual: has("ritual"),
    materials
  });
}
