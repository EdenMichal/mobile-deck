// The nine SRD Daggerheart classes: a theme key, an accent and a stand-in banner scene each.
// A homebrew class takes the neutral theme. Run: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DAGGERHEART_CLASS_ACCENTS, DAGGERHEART_CLASS_APPEARANCES, daggerheartClassSlug, daggerheartClassThemeKey, resolveDaggerheartHeaderBanner
} from "../src/kernel/daggerheart-class-appearance.mjs";
import { THEME_ACCENTS, resolveCharacterThemeProfile } from "../src/kernel/character-theme.mjs";

const SRD_CLASSES = ["bard", "druid", "guardian", "ranger", "rogue", "seraph", "sorcerer", "warrior", "wizard"];

test("the nine SRD classes each have a theme key, an accent and a banner scene", () => {
  assert.deepEqual(Object.keys(DAGGERHEART_CLASS_APPEARANCES), SRD_CLASSES);
  for (const slug of SRD_CLASSES) {
    const appearance = DAGGERHEART_CLASS_APPEARANCES[slug];
    assert.equal(appearance.themeKey, `daggerheart-${slug}`);
    assert.match(appearance.accent.deep, /^#[0-9a-f]{6}$/u);
    assert.match(appearance.accent.bright, /^#[0-9a-f]{6}$/u);
    assert.ok(appearance.banner && appearance.sourceId && appearance.label, slug);
    assert.equal(DAGGERHEART_CLASS_ACCENTS[appearance.themeKey], appearance.accent);
    assert.equal(THEME_ACCENTS[appearance.themeKey], appearance.accent, "registered with the shared theme table");
    assert.equal(resolveCharacterThemeProfile([appearance.themeKey]).theme, appearance.themeKey);
  }
  assert.equal(new Set(SRD_CLASSES.map(slug => DAGGERHEART_CLASS_APPEARANCES[slug].sourceId)).size, 9);
  assert.ok(Object.isFrozen(DAGGERHEART_CLASS_APPEARANCES) && Object.isFrozen(DAGGERHEART_CLASS_ACCENTS));
});

test("a class is known by its SRD source or its name, and anything else is neutral", () => {
  assert.equal(daggerheartClassSlug("Ranger"), "ranger");
  assert.equal(daggerheartClassSlug("  SERAPH "), "seraph");
  assert.equal(daggerheartClassSlug("Renamed", "Compendium.daggerheart.classes.Item.5ZnlJ5bEoyOTkUJv"), "seraph", "a renamed SRD class keeps its look");
  for (const name of ["Stormcaller", "", null, undefined, "constructor", "toString"]) assert.equal(daggerheartClassSlug(name), "", String(name));
  assert.equal(daggerheartClassThemeKey("ranger"), "daggerheart-ranger");
  for (const slug of ["", "stormcaller", "constructor", null, undefined, "fighter"]) assert.equal(daggerheartClassThemeKey(slug), "neutral", String(slug));
  assert.equal(resolveCharacterThemeProfile(["neutral"]).theme, "neutral");
});

test("a known class draws its stand-in scene, and an unknown one the general scene", () => {
  const record = slug => ({ type: "character", name: "Wren", classes: [{ name: "Fighter" }], daggerheart: { class: slug ? { slug } : null } });
  const seraph = resolveDaggerheartHeaderBanner(record("seraph"), "automatic");
  assert.deepEqual([seraph.choice, seraph.candidates.map(candidate => [candidate.id, candidate.kind, candidate.label])],
    ["automatic", [["daggerheart-class-seraph", "class", "Seraph"]]]);
  assert.match(seraph.candidates[0].url, /^data:image\/svg\+xml/u);
  // A homebrew class never borrows a D&D5e class scene through a matching name.
  const homebrew = resolveDaggerheartHeaderBanner(record(""), "automatic");
  assert.deepEqual(homebrew.candidates.map(candidate => candidate.kind), ["procedural"]);
  // Artwork is off unless the player chose it.
  assert.deepEqual(resolveDaggerheartHeaderBanner(record("seraph")), { choice: "off", candidates: [] });
  assert.doesNotThrow(() => resolveDaggerheartHeaderBanner(null, "automatic"));
});
