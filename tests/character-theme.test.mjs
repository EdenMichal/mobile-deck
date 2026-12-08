// Class accents: the shared table plus each system's own, contributed through one list.
// The merged table and the theme profiles must stay what they were. Run: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { COLOR_SCHEME_CHOICES, THEME_ACCENTS, resolveCharacterTheme, resolveCharacterThemeProfile } from "../src/kernel/character-theme.mjs";
import { SYSTEM_THEME_ACCENTS } from "../src/kernel/system-theme-accents.mjs";
import { PF2E_CLASS_ACCENTS } from "../src/kernel/pf2e-class-appearance.mjs";
import { DAGGERHEART_CLASS_ACCENTS } from "../src/kernel/daggerheart-class-appearance.mjs";

// The merged accents as shipped before systems contributed their tables through a list.
const MERGED_ACCENTS = {
  "pf2e-alchemist": { deep: "#567b2e", bright: "#a5c85a" },
  "pf2e-animist": { deep: "#357f79", bright: "#75c5b6" },
  "pf2e-commander": { deep: "#8f3e49", bright: "#d77c83" },
  "pf2e-exemplar": { deep: "#ad7931", bright: "#efc56c" },
  "pf2e-guardian": { deep: "#496b7b", bright: "#8eb5c6" },
  "pf2e-gunslinger": { deep: "#96613a", bright: "#d9a26a" },
  "pf2e-inventor": { deep: "#8e6332", bright: "#d4a15b" },
  "pf2e-investigator": { deep: "#497a7c", bright: "#80b7b7" },
  "pf2e-kineticist": { deep: "#387f92", bright: "#75c4d2" },
  "pf2e-magus": { deep: "#555da3", bright: "#959be0" },
  "pf2e-necromancer": { deep: "#597e6a", bright: "#94bea5" },
  "pf2e-oracle": { deep: "#8b689f", bright: "#c8a0d8" },
  "pf2e-psychic": { deep: "#6653a8", bright: "#aa92df" },
  "pf2e-runesmith": { deep: "#a15c39", bright: "#e59b62" },
  "pf2e-summoner": { deep: "#3f8d91", bright: "#81d4ce" },
  "pf2e-swashbuckler": { deep: "#aa5343", bright: "#e68d72" },
  "pf2e-thaumaturge": { deep: "#8a536c", bright: "#c991ab" },
  "pf2e-witch": { deep: "#6b5787", bright: "#b69aca" },
  neutral: { deep: "#746348", bright: "#bea46f" },
  red: { deep: "#a60f2f", bright: "#cf2347" },
  bestiary: { deep: "#5b2025", bright: "#c57970" },
  wizard: { deep: "#3c5f9e", bright: "#668edb" },
  sorcerer: { deep: "#a844ba", bright: "#d866e6" },
  cleric: { deep: "#9e7b32", bright: "#e0ba63" },
  paladin: { deep: "#9e7b32", bright: "#e0ba63" },
  druid: { deep: "#5d8b2b", bright: "#8fbd52" },
  ranger: { deep: "#5d8b2b", bright: "#8fbd52" },
  bard: { deep: "#944c86", bright: "#cc6fbc" },
  fighter: { deep: "#4f7595", bright: "#7fa7c7" },
  rogue: { deep: "#67549a", bright: "#9b8ac7" },
  barbarian: { deep: "#9a3f25", bright: "#d26743" },
  monk: { deep: "#9b661e", bright: "#d49b45" },
  warlock: { deep: "#5e48a5", bright: "#8d72c9" },
  artificer: { deep: "#8c632a", bright: "#c79a55" },
  psion: { deep: "#5e51a9", bright: "#8e80dc" }
};

test("the merged accents are exactly the ones shipped before", () => {
  // Daggerheart's prefixed keys came later; set aside, the rest is serialized so a missing, extra, changed or reordered key fails.
  const before = Object.fromEntries(Object.entries(THEME_ACCENTS).filter(([key]) => !key.startsWith("daggerheart-")));
  assert.equal(JSON.stringify(before), JSON.stringify(MERGED_ACCENTS));
  assert.equal(Object.keys(THEME_ACCENTS).length, Object.keys(MERGED_ACCENTS).length + Object.keys(DAGGERHEART_CLASS_ACCENTS).length);
  assert.ok(Object.isFrozen(THEME_ACCENTS) && Object.values(THEME_ACCENTS).every(Object.isFrozen));
});

test("system accent tables are contributed through one frozen list", () => {
  assert.ok(Object.isFrozen(SYSTEM_THEME_ACCENTS));
  assert.deepEqual(SYSTEM_THEME_ACCENTS, [PF2E_CLASS_ACCENTS, DAGGERHEART_CLASS_ACCENTS]);
  for (const table of SYSTEM_THEME_ACCENTS) {
    for (const [key, accent] of Object.entries(table)) assert.equal(THEME_ACCENTS[key], accent, key);
  }
});

test("every known theme key resolves to its own accent", () => {
  for (const [key, accent] of Object.entries(MERGED_ACCENTS)) {
    const profile = resolveCharacterThemeProfile([key]);
    assert.equal(profile.theme, key);
    assert.deepEqual(profile.accents, [accent, accent, accent], key);
  }
});

test("theme profiles blend, fall back and override as before", () => {
  assert.equal(JSON.stringify(resolveCharacterThemeProfile(["pf2e-magus", "nope", "wizard", "rogue", "bard"])), JSON.stringify({
    theme: "pf2e-magus", multiclass: true,
    accents: [MERGED_ACCENTS["pf2e-magus"], MERGED_ACCENTS.wizard, MERGED_ACCENTS.rogue]
  }));
  const neutral = { theme: "neutral", multiclass: false, accents: [MERGED_ACCENTS.neutral, MERGED_ACCENTS.neutral, MERGED_ACCENTS.neutral] };
  assert.equal(JSON.stringify(resolveCharacterThemeProfile(["nope"])), JSON.stringify(neutral), "an unknown theme key is dropped");
  assert.equal(JSON.stringify(resolveCharacterThemeProfile()), JSON.stringify(neutral));
  assert.equal(JSON.stringify(resolveCharacterThemeProfile(["wizard", "pf2e-witch"], "red")), JSON.stringify({
    theme: "red", multiclass: false, accents: [MERGED_ACCENTS.red, MERGED_ACCENTS.red, MERGED_ACCENTS.red]
  }));
  const custom = { deep: "#112233", bright: "#112233" };
  assert.equal(JSON.stringify(resolveCharacterThemeProfile(["wizard"], "custom", { primary: "#112233", secondary: "#445566" })), JSON.stringify({
    theme: "custom", multiclass: false, accents: [custom, { deep: "#445566", bright: "#445566" }, custom]
  }));
});

test("the scheme choices and their theme keys are unchanged", () => {
  assert.deepEqual(COLOR_SCHEME_CHOICES, ["class", "red", "neutral", "bestiary", "custom"]);
  assert.equal(resolveCharacterTheme("pf2e-witch", "class"), "pf2e-witch");
  assert.equal(resolveCharacterTheme("", "class"), "neutral");
  assert.deepEqual(["red", "neutral", "bestiary", "custom", "unknown"].map((scheme) => resolveCharacterTheme("wizard", scheme)), ["red", "neutral", "bestiary", "custom", "neutral"]);
});
