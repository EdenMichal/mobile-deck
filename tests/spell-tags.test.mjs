// Unit tests for spell row badges: V/S/M components, concentration and ritual. Run: node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { spellTagRecord } from "../src/foundry/systems/dnd5e/actor-view.mjs";
import { spellTagEntries } from "../src/features/characters/systems/dnd5e/collections.mjs";
import { spellFacts } from "../src/foundry/systems/dnd5e/builder/spell-step.mjs";

test("reads components and flags from D&D5e 5.x system.properties", () => {
  const tags = spellTagRecord({ system: { properties: new Set(["vocal", "somatic", "material", "concentration"]), materials: { value: " a pinch of sulfur " } } });
  assert.deepEqual({ ...tags }, { verbal: true, somatic: true, material: true, concentration: true, ritual: false, materials: "a pinch of sulfur" });
});

test("accepts the older system.components object", () => {
  const tags = spellTagRecord({ system: { components: { vocal: true, somatic: false, material: false, ritual: true, concentration: false } } });
  assert.equal(tags.verbal, true);
  assert.equal(tags.somatic, false);
  assert.equal(tags.ritual, true);
  assert.equal(tags.concentration, false);
});

test("a spell with no data has no tags", () => {
  assert.deepEqual({ ...spellTagRecord({}) }, { verbal: false, somatic: false, material: false, concentration: false, ritual: false, materials: "" });
});

test("badges come out in V, S, M, C, R order with full names", () => {
  const spellTags = { verbal: true, somatic: true, material: true, concentration: true, ritual: true, materials: "" };
  const entries = spellTagEntries({ type: "spell", spellTags });
  assert.deepEqual(entries.map((entry) => entry.text), ["V", "S", "M", "C", "R"]);
  assert.deepEqual(entries.map((entry) => entry.label), ["Verbal", "Somatic", "Material", "Concentration", "Ritual"]);
  assert.deepEqual(entries.map((entry) => entry.className), ["is-component", "is-component", "is-component", "is-concentration", "is-ritual"]);
});

test("only present tags show, and the material label names the materials", () => {
  const entries = spellTagEntries({ type: "spell", spellTags: { verbal: false, somatic: true, material: true, concentration: false, ritual: false, materials: "a feather" } });
  assert.deepEqual(entries.map((entry) => entry.id), ["somatic", "material"]);
  assert.equal(entries[1].label, "Material: a feather");
});

test("non-spell items get no badges", () => {
  assert.equal(spellTagEntries({ type: "weapon", spellTags: { verbal: true } }).length, 0);
  assert.equal(spellTagEntries({ type: "spell" }).length, 0);
});

test("Character Builder spell options (compendium index arrays) get the same badges", () => {
  const option = spellFacts("Detect Magic", "", { level: 1, properties: ["vocal", "somatic", "concentration", "ritual"] });
  assert.deepEqual(spellTagEntries(option).map((entry) => entry.text), ["V", "S", "C", "R"]);
});
