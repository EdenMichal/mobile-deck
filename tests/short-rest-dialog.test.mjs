// D&D5e's Short Rest dialog opens on a die size that can be rolled. Run: node --test tests/*.test.mjs
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { registerShortRestDialog, withWorkingHitDice } from "../src/foundry/systems/dnd5e/short-rest-dialog.mjs";

afterEach(() => { delete globalThis.dnd5e; });

// What dnd5e 5.3.2 prepares for a Rogue 3 / Fighter 3 with no d8s left: the right size, in the field its template ignores.
class Native {
  constructor(context) { this.context = context; }
  async _prepareContext() { return this.context; }
  async _onRender() {}
}
const multiclass = () => ({ denomination: "d10", hitDice: { canRoll: true, options: [{ value: "d8", number: 0 }, { value: "d10", number: 3 }] } });

test("the Hit Dice menu selects the size dnd5e chose, not an empty first pool", async () => {
  const context = await new (withWorkingHitDice(Native))(multiclass())._prepareContext({});
  assert.equal(context.hitDice.denomination, "d10");
});

test("an NPC's own denomination and a dialog with no hit dice are left as they are", async () => {
  const Fixed = withWorkingHitDice(Native);
  assert.equal((await new Fixed({ hitDice: { denomination: "d6" }, denomination: "d10" })._prepareContext({})).hitDice.denomination, "d6");
  assert.deepEqual(await new Fixed({ fields: [] })._prepareContext({}), { fields: [] });
});

test("the Hit Points line stays when the last die is spent", async () => {
  const saved = globalThis.game;
  globalThis.game = { i18n: { localize: () => "Hit Points" } };
  try {
    const dialog = new (withWorkingHitDice(Native))({});
    const added = [];
    const spot = { ownerDocument: { createElement: () => ({}) }, after: line => added.push(line.textContent) };
    dialog.actor = { system: { attributes: { hp: { value: 26, max: 60 } } } };
    dialog.element = { querySelector: selector => (selector === ".note.warn" ? spot : null) };
    await dialog._onRender({ hitDice: { canRoll: false } }, {});
    await dialog._onRender({}, {});
    assert.deepEqual(added, ["Hit Points: 26 / 60"]);
  } finally { globalThis.game = saved; }
});

test("every short rest gets the working dialog; another module's dialog is kept and the rest is never cancelled", () => {
  let listener;
  const id = registerShortRestDialog({ hooks: { on: (name, fn) => { assert.equal(name, "dnd5e.preShortRest"); listener = fn; return 4; } } });
  assert.equal(id, 4);
  const config = { dialogClass: Native };
  assert.notEqual(listener({}, config), false, "before dnd5e's API is there");
  assert.equal(config.dialogClass, Native);
  globalThis.dnd5e = { applications: { actor: { ShortRestDialog: Native } } };
  assert.notEqual(listener({}, config), false);
  assert.ok(config.dialogClass.prototype instanceof Native);
  const again = { dialogClass: Native };
  listener({}, again);
  assert.equal(again.dialogClass, config.dialogClass, "one subclass, reused");
  class Other {}
  const custom = { dialogClass: Other };
  listener({}, custom);
  assert.equal(custom.dialogClass, Other);
});
