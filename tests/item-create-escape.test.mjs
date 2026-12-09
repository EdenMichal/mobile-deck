// The dnd5e Create item sheet keeps Escape to itself: Foundry would otherwise open its main menu
// and pull focus out of the Discard question. Run: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { all, createScope, element, fire } from "./fixtures/fake-dom.mjs";

const { openItemCreator } = await import("../src/features/characters/systems/dnd5e/item-create.mjs");

const OPTIONS = {
  types: [{ value: "loot", label: "Loot", img: "icons/svg/item-bag.svg" }],
  currencies: [{ value: "gp", label: "gp" }],
  icons: { loot: ["icons/svg/item-bag.svg"] }
};

function creator() {
  const screen = element("div");
  screen.className = "ve-character-screen";
  const anchor = element("button");
  screen.append(anchor);
  const commands = {
    localize: (_key, fallback) => fallback,
    readCharacterItemCreator: () => OPTIONS,
    notifyCharacterStatus: () => true,
    execute: async () => ({})
  };
  openItemCreator(anchor, { sourceUuid: "Actor.mira", name: "Mira" }, commands, createScope());
  const one = (selector) => { const found = all(screen, selector); assert.equal(found.length, 1, `one ${selector}`); return found[0]; };
  return { screen, one };
}

test("Escape on the type picker closes the sheet and stops there", async () => {
  const { screen, one } = creator();
  let stopped = 0;
  const escape = await fire(one(".ve-item-create-layer"), "keydown", { key: "Escape", stopPropagation() { stopped += 1; } });
  assert.equal(escape.defaultPrevented, true);
  assert.equal(stopped, 1);
  assert.equal(all(screen, ".ve-item-create").length, 0);
});

test("Escape asks before dropping typed values, a second Escape keeps editing, and focus goes back to the field", async () => {
  const { one } = creator();
  await fire(one(".ve-item-create-type"), "click");
  const form = one(".ve-item-create");
  const name = one(".ve-item-create [name=name]");
  name.value = "Moon gem";
  const focused = [];
  name.focus = () => focused.push("name");
  const layer = one(".ve-item-create-layer");
  let stopped = 0;
  const savedActive = globalThis.document.activeElement;
  globalThis.document.activeElement = name;
  try {
    await fire(layer, "keydown", { key: "Escape", target: name, stopPropagation() { stopped += 1; } });
    assert.equal(one(".ve-item-create-confirm h3").textContent, "Discard this item?");
    // Only the focus that Keep editing gives back counts, not the form's first focus on the name.
    focused.length = 0;
    await fire(layer, "keydown", { key: "Escape", target: one(".ve-item-create-confirm .is-secondary"), stopPropagation() { stopped += 1; } });
  } finally {
    globalThis.document.activeElement = savedActive;
  }
  assert.equal(stopped, 2);
  assert.equal(all(form, ".ve-item-create-confirm").length, 0);
  assert.equal(form.dataset.step, "form");
  assert.deepEqual(focused, ["name"]);
});
