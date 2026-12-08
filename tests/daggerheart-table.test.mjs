// Daggerheart's Fear and countdowns: the read-only table record, the hooks that refresh it, and the
// Combat tab strip and sheet chip that draw it. Run: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { all, createScope } from "./fixtures/fake-dom.mjs";

const { countdownLevel, tableSnapshot } = await import("../src/foundry/systems/daggerheart/table-state.mjs");
const { daggerheartIntegration } = await import("../src/foundry/systems/daggerheart/integration.mjs");
const { selectSystemIntegration } = await import("../src/foundry/system-integration.mjs");
const { sessionInvalidationForHook } = await import("../src/foundry/session-gateway.mjs");
const { fearChip, tableStrip } = await import("../src/features/characters/systems/daggerheart/table-strip.mjs");
const { renderCombat } = await import("../src/features/combat/presenter.mjs");
const { characterSheetFor } = await import("../src/features/characters/system-sheets.mjs");
const { companionPaneChanged, snapshotPresentationChangedForRoute } = await import("../src/ui/app-frame.mjs");

const countdown = (name, ownership = {}, progress = {}) => ({
  type: "narrative", name, img: `${name}.webp`, ownership,
  progress: { current: 3, start: 6, startFormula: "6", looping: "noLooping", type: "custom", ...progress }
});

/** A world: Fear 4 of 12, three countdowns (default, NONE for the player, OWNER for the player). */
function world({ isGM = false, settings = {}, appearance = { displayFear: "token", displayCountdownUI: true }, throws = [] } = {}) {
  const values = {
    ResourcesFear: 4,
    Homebrew: { maxFear: 12 },
    Appearance: appearance,
    Countdowns: {
      defaultOwnership: 2,
      countdowns: {
        open: countdown("Ritual"),
        hidden: countdown("Ambush", { player1: 0 }),
        owned: countdown("Escape", { player1: 3 }, { looping: "looping", current: 0 })
      }
    },
    ...settings
  };
  return {
    user: { id: "player1", isGM },
    settings: { get(scope, key) {
      if (scope !== "daggerheart") return undefined;
      if (throws.includes(key)) throw new Error(`${key} is not registered`);
      return values[key];
    } }
  };
}

test("Fear and its maximum are read for everyone", () => {
  assert.deepEqual({ ...tableSnapshot(world()).fear }, { value: 4, max: 12 });
  assert.deepEqual({ ...tableSnapshot(world({ settings: { ResourcesFear: 15, Homebrew: { maxFear: 8 } } })).fear }, { value: 8, max: 8 });
  assert.deepEqual({ ...tableSnapshot(world({ settings: { Homebrew: {} } })).fear }, { value: 4, max: 12 }, "12 by default");
});

test("a user who hides Fear on their own screen gets none", () => {
  assert.equal(tableSnapshot(world({ appearance: { displayFear: "hide", displayCountdownUI: true } })).fear, null);
  assert.ok(tableSnapshot(world({ appearance: { displayFear: "bar", displayCountdownUI: true } })).fear);
});

test("a player sees a countdown unless its ownership for them, or the default, is NONE", () => {
  const record = tableSnapshot(world());
  assert.deepEqual(record.countdowns.map(entry => entry.id), ["open", "owned"]);
  assert.ok(!JSON.stringify(record).includes("Ambush"), "a hidden countdown never reaches the record");
  assert.deepEqual({ ...record.countdowns[1] }, { id: "owned", name: "Escape", img: "Escape.webp", type: "narrative", current: 0, start: 6, looping: true });
  assert.equal(countdownLevel(countdown("x"), 2, { id: "player1" }), 2, "no entry: the default");
  assert.equal(countdownLevel(countdown("x", { player1: -1 }), 0, { id: "player1" }), 0, "INHERIT: the default");
  assert.equal(countdownLevel(countdown("x", { player1: 3 }), 0, { id: "player1" }), 3);
  assert.equal(countdownLevel(countdown("x", { player1: 0 }), 3, { id: "player1" }), 0);
  const hiddenByDefault = world({ settings: { Countdowns: { defaultOwnership: 0, countdowns: { a: countdown("A"), b: countdown("B", { player1: 1 }) } } } });
  assert.deepEqual(tableSnapshot(hiddenByDefault).countdowns.map(entry => entry.id), ["b"]);
});

test("a GM sees every countdown", () => {
  assert.deepEqual(tableSnapshot(world({ isGM: true })).countdowns.map(entry => entry.id), ["open", "hidden", "owned"]);
  assert.equal(countdownLevel(countdown("x", { player1: 0 }), 0, { id: "gm", isGM: true }), 3);
});

test("countdowns switched off in the user's appearance, or unreadable settings, give an empty table", () => {
  assert.deepEqual(tableSnapshot(world({ appearance: { displayFear: "token", displayCountdownUI: false } })).countdowns, []);
  const broken = tableSnapshot(world({ throws: ["ResourcesFear", "Countdowns", "Appearance", "Homebrew"] }));
  assert.deepEqual({ ...broken }, { fear: null, countdowns: [] });
  assert.deepEqual({ ...tableSnapshot(null) }, { fear: null, countdowns: [] });
});

test("a Fear or countdown change refreshes the combat domain, and so does this user's own Appearance", () => {
  for (const key of ["ResourcesFear", "Countdowns"]) {
    const invalidation = sessionInvalidationForHook("updateSetting", { key: `daggerheart.${key}` }, {}, daggerheartIntegration);
    assert.ok(invalidation.domains.includes("combat"), key);
  }
  assert.deepEqual([...sessionInvalidationForHook("clientSettingChanged", "daggerheart.Appearance", {}, daggerheartIntegration).domains], ["combat"]);
  // A setting saved for the first time (createSetting) refreshes like a change.
  assert.ok(sessionInvalidationForHook("createSetting", { key: "daggerheart.SpotlightRequestQueue" }, {}, daggerheartIntegration).domains.includes("combat"));
  assert.equal(daggerheartIntegration.settingsInvalidateOnCreate, true);
  assert.deepEqual([...sessionInvalidationForHook("clientSettingChanged", "core.language", {}, daggerheartIntegration).domains], []);
  // Other systems leave client settings alone.
  for (const id of ["dnd5e", "pf2e"]) {
    const integration = selectSystemIntegration(id);
    assert.equal(integration.clientSettingsInvalidation, undefined, id);
    assert.equal(integration.table, undefined, id);
    assert.equal(integration.settingsInvalidateOnCreate, undefined, id);
    assert.deepEqual([...sessionInvalidationForHook("clientSettingChanged", "daggerheart.Appearance", {}, integration).domains], []);
  }
  assert.equal(daggerheartIntegration.table.snapshot, tableSnapshot);
});

const commands = { localize: key => key };
const record = () => tableSnapshot(world());

test("the Combat tab strip: Fear with pips, then one row per countdown", () => {
  const strip = tableStrip(record(), commands);
  assert.ok(strip.classList.contains("ve-dh-table-strip"));
  const fear = strip.querySelector(".ve-dh-fear");
  assert.equal(fear.getAttribute("aria-label"), "Fear: 4 of 12");
  assert.equal(all(strip, ".ve-dh-fear-pips i").length, 12);
  assert.equal(all(strip, ".ve-dh-fear-pips i.is-on").length, 4);
  const rows = all(strip, ".ve-dh-countdown");
  assert.deepEqual(rows.map(row => row.dataset.countdownId), ["open", "owned"]);
  assert.match(rows[0].textContent, /Ritual.*Narrative.*3 \/ 6/u);
  assert.ok(rows[1].classList.contains("is-done"));
  assert.ok(rows[1].querySelector(".ve-dh-countdown-loop"));
  assert.equal(tableStrip({ fear: null, countdowns: [] }, commands), null);
  assert.equal(tableStrip(null, commands), null);
  assert.equal(tableStrip({ fear: { value: 2, max: 30 }, countdowns: [] }, commands).querySelector(".ve-dh-fear-pips"), null, "too many for pips");
});

test("the sheet's Fear chip, unless Fear is hidden", () => {
  const chip = fearChip(record(), commands);
  assert.equal(chip.getAttribute("aria-label"), "Fear: 4 of 12");
  assert.match(chip.textContent, /Fear4/u);
  assert.equal(fearChip({ fear: null, countdowns: [] }, commands), null);
  assert.equal(fearChip(undefined, commands), null);
});

test("the combat presenter draws the strip above the list and above 'No active combat', and only when supplied", () => {
  const scope = createScope();
  const strip = { tableStrip: (table) => tableStrip(table, commands) };
  const withHook = { ...commands, renderTableStrip: (table) => table ? strip.tableStrip(table) : null };
  const empty = renderCombat({ state: { snapshot: { combat: null, table: record() } }, commands: withHook, scope });
  assert.deepEqual(empty.children.map(child => child.className), ["ve-dh-table-strip", "ve-combat-empty"]);
  // Without the hook, or with nothing to show, the screen is what it was.
  assert.equal(renderCombat({ state: { snapshot: { combat: null, table: record() } }, commands, scope }).className, "ve-combat-empty");
  assert.equal(renderCombat({ state: { snapshot: { combat: null } }, commands: withHook, scope }).className, "ve-combat-empty");
  const combat = { id: "c1", started: true, round: 1, turn: null, combatants: [{ id: "a", name: "Wren", img: "", isOwner: true, isNPC: false, hidden: false, defeated: false, initiative: null }],
    usesInitiative: false, turnControls: "spotlight", showsRound: false, spotlight: { holderId: "", requestQueue: false, actionTokens: null } };
  const screen = renderCombat({ state: { snapshot: { combat, table: record() } }, commands: withHook, scope });
  const classes = screen.children.map(child => child.className);
  assert.ok(classes.indexOf("ve-dh-table-strip") < classes.indexOf("ve-combat-list"));
  assert.ok(classes.indexOf("ve-dh-table-strip") > classes.indexOf("ve-combat-status"));
  assert.equal(characterSheetFor("daggerheart").tableStrip, tableStrip);
  assert.equal(characterSheetFor("dnd5e").tableStrip, undefined);
  scope.dispose();
});

test("a table change redraws the Combat tab and the sheet; other systems have no table to change", () => {
  const table = record();
  const base = { route: "combat", snapshot: { combat: null, table } };
  assert.equal(snapshotPresentationChangedForRoute(base, { ...base, snapshot: { combat: null, table: record() } }), true);
  assert.equal(snapshotPresentationChangedForRoute(base, { ...base, snapshot: { combat: null, table } }), false);
  const actor = { id: "a" };
  const sheet = { route: "characters", snapshot: { selectedActor: actor, actors: [actor], table } };
  assert.equal(snapshotPresentationChangedForRoute(sheet, { ...sheet, snapshot: { ...sheet.snapshot, table: record() } }), true);
  const plain = { route: "characters", snapshot: { selectedActor: actor, actors: [actor] } };
  assert.equal(snapshotPresentationChangedForRoute(plain, { ...plain, snapshot: { ...plain.snapshot } }), false);
  assert.equal(companionPaneChanged({ route: "combat", snapshot: { combat: null, table } }, { route: "combat", snapshot: { combat: null, table: record() } }), true);
});
