// Commands that edit the sheet in view only run while the Characters route (and for a few,
// one tab) shows their Actor. The gated set must stay exactly what it was. Run: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { ACTOR_COMMANDS, SHEET_GATED_COMMANDS, isSheetGatedCommand, sheetGatedCommandTab } from "../src/kernel/command-names.mjs";

// The names the kernel gated inline before the set was named, written out as their stable strings.
const GATED_BEFORE = [
  "actor.add-experience", "actor.update-currency", "actor.set-spell-slot-value", "actor.set-item-equipped",
  "actor.set-item-attuned", "actor.set-item-favorite", "actor.set-spell-prepared", "actor.edit-pf2e-spell-preparation",
  "actor.edit-pf2e-play", "actor.edit-pf2e-inventory", "actor.edit-pf2e-effect", "actor.edit-pf2e-persistent-damage",
  "actor.edit-pf2e-spells", "actor.edit-pf2e-crafting", "actor.edit-pf2e-society", "actor.open-item-sheet",
  "actor.create-item", "actor.delete-item", "actor.transfer-party-item", "actor.transfer-party-currency",
  "actor.update-biography-section", "actor.update-identity", "actor.set-exhaustion-level"
];
// Daggerheart's own sheet edits, added with its integration.
const GATED_DAGGERHEART = ["actor.set-daggerheart-resource", "actor.move-daggerheart-domain-card", "actor.set-daggerheart-item-quantity",
  "actor.set-daggerheart-condition", "actor.take-daggerheart-death-move", "actor.settle-daggerheart-risk"];
// Add from compendiums (dnd5e).
const GATED_LIBRARY = ["actor.add-library-item"];
const GATED = [...GATED_BEFORE, ...GATED_DAGGERHEART, ...GATED_LIBRARY];
// The gated names that also needed one tab showing.
const TABS_BEFORE = {
  "actor.update-biography-section": "biography",
  "actor.update-identity": "biography",
  "actor.edit-pf2e-crafting": "crafting",
  "actor.edit-pf2e-society": "society"
};

test("the gated set is exactly the commands the kernel gated before", () => {
  const gated = Object.values(SHEET_GATED_COMMANDS).flatMap((group) => Object.keys(group));
  assert.equal(new Set(gated).size, gated.length, "no command sits in two groups");
  assert.deepEqual([...gated].sort(), [...GATED].sort());
  for (const name of Object.values(ACTOR_COMMANDS)) {
    assert.equal(isSheetGatedCommand(name), GATED.includes(name), name);
  }
});

test("only the same four commands need a tab, and the same one", () => {
  for (const name of Object.values(ACTOR_COMMANDS)) {
    assert.equal(sheetGatedCommandTab(name), TABS_BEFORE[name] ?? "", name);
  }
});

test("names that are not commands are never gated", () => {
  for (const name of ["", "actor.unknown", "constructor", "toString", "__proto__", undefined, null, 0]) {
    assert.equal(isSheetGatedCommand(name), false, String(name));
    assert.equal(sheetGatedCommandTab(name), "", String(name));
  }
});

test("the groups are frozen, name real commands and keep each system's commands together", () => {
  assert.deepEqual(Object.keys(SHEET_GATED_COMMANDS), ["shared", "dnd5e", "pf2e", "daggerheart"]);
  assert.deepEqual(Object.keys(SHEET_GATED_COMMANDS.daggerheart).sort(), [...GATED_DAGGERHEART].sort());
  assert.ok(Object.isFrozen(SHEET_GATED_COMMANDS) && Object.values(SHEET_GATED_COMMANDS).every(Object.isFrozen));
  const known = new Set(Object.values(ACTOR_COMMANDS));
  for (const group of Object.values(SHEET_GATED_COMMANDS)) {
    for (const name of Object.keys(group)) assert.ok(known.has(name), name);
  }
  assert.ok(Object.keys(SHEET_GATED_COMMANDS.pf2e).every((name) => name.includes("pf2e")));
  assert.ok(![...Object.keys(SHEET_GATED_COMMANDS.shared), ...Object.keys(SHEET_GATED_COMMANDS.dnd5e)].some((name) => name.includes("pf2e")));
});

test("the kernel asks the named set instead of keeping its own list", () => {
  const kernel = fs.readFileSync(new URL("../src/kernel/app-kernel.mjs", import.meta.url), "utf8");
  assert.match(kernel, /if \(isSheetGatedCommand\(name\)\) \{\s+const sourceUuid = String\(payload\?\.actorSourceUuid \?\? ""\);\s+const requiredTab = sheetGatedCommandTab\(name\);/u);
  assert.doesNotMatch(kernel, /\]\.includes\(name\)/u, "no inline command list is left in the kernel");
});
