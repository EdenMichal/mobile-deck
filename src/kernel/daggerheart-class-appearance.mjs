import { DEFAULT_HEADER_ARTWORK, normalizedHeaderArtwork, resolveHeaderBanner } from "./header-banner.mjs";
import { seededClassCandidate } from "./seeded-class-banner.mjs";

// The nine SRD classes. Daggerheart class Items carry no slug, so a class is known by its
// SRD compendium id (which survives a rename) or by its English name. `banner` names the
// existing seeded class scene that stands in until Daggerheart has scenes of its own.
export const DAGGERHEART_CLASS_APPEARANCES = Object.freeze({
  bard: Object.freeze({ label: "Bard", themeKey: "daggerheart-bard", banner: "bard", sourceId: "vegl3bFOq3pcFTWT",
    accent: Object.freeze({ deep: "#8a3f7c", bright: "#d07abf" }) }),
  druid: Object.freeze({ label: "Druid", themeKey: "daggerheart-druid", banner: "druid", sourceId: "ZNwUTCyGCEcidZFv",
    accent: Object.freeze({ deep: "#4d7f3a", bright: "#8cc46a" }) }),
  guardian: Object.freeze({ label: "Guardian", themeKey: "daggerheart-guardian", banner: "guardian", sourceId: "nRAyoC0fOzXPDa4z",
    accent: Object.freeze({ deep: "#3f6f8f", bright: "#7fb2d4" }) }),
  ranger: Object.freeze({ label: "Ranger", themeKey: "daggerheart-ranger", banner: "ranger", sourceId: "BTyfve69LKqoOi9S",
    accent: Object.freeze({ deep: "#2f7d6b", bright: "#6fc4ad" }) }),
  rogue: Object.freeze({ label: "Rogue", themeKey: "daggerheart-rogue", banner: "rogue", sourceId: "CvHlkHZfpMiCz5uT",
    accent: Object.freeze({ deep: "#4a4f6e", bright: "#8f96c4" }) }),
  seraph: Object.freeze({ label: "Seraph", themeKey: "daggerheart-seraph", banner: "paladin", sourceId: "5ZnlJ5bEoyOTkUJv",
    accent: Object.freeze({ deep: "#a8842e", bright: "#ecc766" }) }),
  sorcerer: Object.freeze({ label: "Sorcerer", themeKey: "daggerheart-sorcerer", banner: "sorcerer", sourceId: "DchOzHcWIJE9FKcR",
    accent: Object.freeze({ deep: "#8a3fb0", bright: "#c67fe8" }) }),
  warrior: Object.freeze({ label: "Warrior", themeKey: "daggerheart-warrior", banner: "fighter", sourceId: "xCUWwJz4WSthvLfy",
    accent: Object.freeze({ deep: "#9c4326", bright: "#dd7a52" }) }),
  wizard: Object.freeze({ label: "Wizard", themeKey: "daggerheart-wizard", banner: "wizard", sourceId: "5LwX4m8ziY3F1ZGC",
    accent: Object.freeze({ deep: "#3a5fa6", bright: "#6f95e0" }) })
});

export const DAGGERHEART_CLASS_ACCENTS = Object.freeze(Object.fromEntries(
  Object.values(DAGGERHEART_CLASS_APPEARANCES).map(entry => [entry.themeKey, entry.accent])
));

const slugBySourceId = new Map(Object.entries(DAGGERHEART_CLASS_APPEARANCES).map(([slug, entry]) => [entry.sourceId, slug]));

/** The SRD class a class Item stands for, or "" for a homebrew class. `sourceUuid` is
 * the Item's compendium source (`Compendium.daggerheart.classes.Item.<id>`). */
export function daggerheartClassSlug(name, sourceUuid = "") {
  const sourceId = String(sourceUuid ?? "").split(".").pop();
  if (slugBySourceId.has(sourceId)) return slugBySourceId.get(sourceId);
  const slug = String(name ?? "").trim().toLowerCase();
  return Object.hasOwn(DAGGERHEART_CLASS_APPEARANCES, slug) ? slug : "";
}

// Resolve a class slug to its theme, using the neutral fallback for an unknown or homebrew class.
export function daggerheartClassThemeKey(slug) {
  const key = String(slug ?? "").toLowerCase();
  return Object.hasOwn(DAGGERHEART_CLASS_APPEARANCES, key) ? DAGGERHEART_CLASS_APPEARANCES[key].themeKey : "neutral";
}

// Draw the class's stand-in scene for Procedural SVG; every other choice and actor shares the common resolver.
export function resolveDaggerheartHeaderBanner(actor, headerArtwork = DEFAULT_HEADER_ARTWORK, customHeader = null) {
  const classSlug = String(actor?.daggerheart?.class?.slug ?? "").toLowerCase();
  const appearance = Object.hasOwn(DAGGERHEART_CLASS_APPEARANCES, classSlug) ? DAGGERHEART_CLASS_APPEARANCES[classSlug] : null;
  const choice = normalizedHeaderArtwork(headerArtwork);
  if (choice === "automatic" && actor?.type === "character" && appearance) {
    const banner = seededClassCandidate(Object.freeze({ id: `daggerheart-class-${classSlug}`, kind: "class", label: appearance.label }), appearance.banner, actor.name);
    if (banner?.url) return Object.freeze({ choice, candidates: Object.freeze([banner]) });
  }
  // Class names never pick a D&D5e class scene by coincidence: an unmapped class gets the general scene.
  return resolveHeaderBanner({ ...actor, classes: [] }, choice, customHeader);
}
