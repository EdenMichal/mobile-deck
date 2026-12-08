import { PF2E_CLASS_ACCENTS } from "./pf2e-class-appearance.mjs";
import { DAGGERHEART_CLASS_ACCENTS } from "./daggerheart-class-appearance.mjs";

/** Each game system's own class accents, keyed by theme key. The shared table in
 * character-theme.mjs is merged over these, so a system adds keys of its own
 * (PF2e prefixes them) and never recolours a shared one. Adding a system's
 * table is one entry here. */
export const SYSTEM_THEME_ACCENTS = Object.freeze([
  PF2E_CLASS_ACCENTS,
  DAGGERHEART_CLASS_ACCENTS
]);
