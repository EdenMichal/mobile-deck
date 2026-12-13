/**
 * Player feedback (fork): attunement slots for the Inventory tab and the Attune command.
 *
 * dnd5e 5.3.2 adds one to system.attributes.attunement.value for each attuned item while it prepares
 * data (EquippableItemTemplate#prepareFinalEquippableData) and keeps the limit in .max, 3 by default.
 * Its own sheet only shows the count. Mobile Deck refuses an Attune past the limit; the GM can still
 * raise the limit or attune the item from Foundry.
 */

const ATTUNABLE = new Set(["required", "optional"]);

/** Used and maximum attunement slots, or null when this actor does not track attunement. */
export function attunementSlots(actor) {
  const record = actor?.system?.attributes?.attunement;
  if (!record || typeof record !== "object") return null;
  const max = Number(record.max);
  if (!Number.isFinite(max) || max < 0) return null;
  const derived = Number(record.value);
  const used = Number.isFinite(derived) ? derived : attunedItemCount(actor);
  return Object.freeze({ value: Math.max(0, Math.trunc(used)), max: Math.trunc(max) });
}

/** True when every slot is in use, so attuning one more item would go past the limit. */
export function attunementFull(actor) {
  const slots = attunementSlots(actor);
  return Boolean(slots && slots.value >= slots.max);
}

// Fallback count when the derived value is missing: attuned items that can be attuned.
function attunedItemCount(actor) {
  return Array.from(actor?.items ?? []).filter(item => item?.system?.attuned === true
    && ATTUNABLE.has(String(item.system.attunement ?? ""))).length;
}
