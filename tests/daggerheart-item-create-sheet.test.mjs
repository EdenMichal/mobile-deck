// Create item on the Daggerheart Inventory tab: the "+" in the heading, the type picker, each type's
// form, the draft it sends, its field errors, the discard question, and the new row opening afterwards.
// Rendered from the gateway's record for the fixture character. Run: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { all, createScope, element, fire } from "./fixtures/fake-dom.mjs";
import { fakeCharacter, fakeGame } from "./fixtures/daggerheart-character.mjs";

const { createActorViewRecord } = await import("../src/foundry/systems/daggerheart/actor-view.mjs");
const { daggerheartActorActions } = await import("../src/foundry/systems/daggerheart/actor-actions.mjs");
const { ACTOR_COMMANDS } = await import("../src/kernel/command-names.mjs");
const { renderDaggerheartCharacters } = await import("../src/features/characters/systems/daggerheart/presenter.mjs");

const ICONS = "systems/daggerheart/assets/icons/documents/items";
const OPTIONS = {
  types: [
    { value: "weapon", label: "Weapon", img: `${ICONS}/battered-axe.svg` }, { value: "armor", label: "Armor", img: `${ICONS}/chest-armor.svg` },
    { value: "consumable", label: "Consumable", img: `${ICONS}/round-potion.svg` }, { value: "loot", label: "Loot", img: `${ICONS}/open-treasure-chest.svg` }
  ],
  tiers: [1, 2, 3, 4],
  traits: [{ value: "agility", label: "Agility" }, { value: "finesse", label: "Finesse" }],
  ranges: [{ value: "melee", label: "Melee" }, { value: "far", label: "Far" }],
  burdens: [{ value: "oneHanded", label: "One-Handed" }, { value: "twoHanded", label: "Two-Handed" }],
  damageTypes: [{ value: "physical", label: "Physical" }, { value: "magical", label: "Magical" }],
  dice: ["d4", "d6", "d8", "d10", "d12"],
  icons: {
    weapon: [`${ICONS}/battered-axe.svg`, "icons/weapons/bows/longbow-gold-pink.webp"], armor: [`${ICONS}/chest-armor.svg`],
    consumable: [`${ICONS}/round-potion.svg`], loot: [`${ICONS}/open-treasure-chest.svg`]
  }
};

/** The gateway's record for Wren, who may create items. */
function wren(change = () => {}) {
  const actor = fakeCharacter();
  actor.createEmbeddedDocuments = async () => [];
  const game = fakeGame({ actors: [actor] });
  globalThis.game = game;
  const record = structuredClone(createActorViewRecord(actor, game.user, (subject, user) => daggerheartActorActions.capabilitiesForActor(subject, user), []));
  change(record, record.daggerheart);
  return record;
}

function sheet(actor, { execute = async () => ({}), commands = {} } = {}) {
  const calls = [];
  const notices = [];
  const reads = [];
  const supplied = {
    locale: "en",
    localize: (_key, fallback) => fallback,
    execute: async (name, payload) => { calls.push({ name, payload: structuredClone(payload) }); return execute(name, payload); },
    readCharacterItemCreator: (sourceUuid) => { reads.push(sourceUuid); return OPTIONS; },
    selectCharacterTab: () => {},
    readCharacterPreferences: () => ({}),
    notifyCharacterStatus: (notice) => { notices.push(notice); return true; },
    showRollResult: () => 1,
    ...commands
  };
  const stateFor = (record) => ({ status: "ready", route: "characters", formFactor: "phone", characterTab: "inventory",
    snapshot: { world: { systemId: "daggerheart" }, actors: [record], selectedActor: record } });
  const scope = createScope();
  const screen = renderDaggerheartCharacters({ state: stateFor(actor), commands: supplied, scope });
  return { screen, calls, notices, reads, update: (record) => screen.__veUpdateCharacter({ state: stateFor(record), commands: supplied }) };
}

const one = (root, selector) => { const found = all(root, selector); assert.equal(found.length, 1, `one ${selector}`); return found[0]; };
const texts = (root, selector) => all(root, selector).map((element) => element.textContent);
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

async function open(screen, type) {
  await fire(one(screen, ".ve-dh-inventory-card .ve-item-create-open"), "click");
  const form = one(screen, ".ve-dh-item-create");
  if (type) await fire(all(form, ".ve-item-create-type").find((tile) => tile.dataset.itemType === type), "click");
  return form;
}
const input = (form, name) => one(form, `[name=${name}]`);
const press = (form, field, value) => fire(all(form, `[data-field=${field}] .ve-item-create-coin`).find((button) => button.dataset.value === String(value)), "click");

test("the Inventory heading has Create item, which opens the four types with their hints", async () => {
  const { screen, reads } = sheet(wren());
  const button = one(screen, ".ve-dh-inventory-card .ve-sheet-card-heading .ve-item-create-open");
  assert.equal(button.getAttribute("aria-label"), "Create item");
  const form = await open(screen);
  assert.deepEqual(reads, ["Actor.hero"]);
  assert.equal(form.dataset.step, "type");
  assert.equal(one(form, "h2").textContent, "Create item");
  assert.deepEqual(texts(form, ".ve-item-create-type"), [
    "WeaponSwords, bows, staves", "ArmorWorn protection", "ConsumablePotions, food, ammo", "LootGems, keys, trade goods"]);
});

test("no Create item button without the capability", () => {
  const { screen } = sheet(wren((record) => { record.capabilities.createItem = false; }));
  assert.equal(all(screen, ".ve-item-create-open").length, 0);
});

test("a weapon form sends the draft, shows a live line, then closes, says so and opens the new row", async () => {
  const actor = wren();
  const { screen, calls, notices, update } = sheet(actor, { execute: async () => ({ itemId: "newbow", itemName: "Moon Bow", type: "weapon" }) });
  const form = await open(screen, "weapon");
  assert.equal(form.dataset.itemType, "weapon");
  assert.equal(one(form, "h2").textContent, "New weapon");
  assert.equal(one(form, "legend").textContent, "Weapon details");
  assert.equal(one(form, ".ve-dh-item-create-preview").textContent, "Melee · d8 · Physical");
  input(form, "name").value = "Moon Bow";
  input(form, "trait").value = "finesse";
  input(form, "range").value = "far";
  input(form, "damageDie").value = "d6";
  input(form, "damageBonus").value = "3";
  await fire(one(form, ".ve-item-create-fields"), "change", { target: input(form, "damageBonus") });
  assert.equal(one(form, ".ve-dh-item-create-preview").textContent, "Finesse · Far · d6+3 · Physical");
  await press(form, "tier", 2);
  await press(form, "slot", "secondary");
  await press(form, "burden", "twoHanded");
  await fire(one(form, ".ve-item-create-picture"), "click");
  await fire(all(form, ".ve-item-create-picture-choice")[1], "click");
  await fire(form, "submit");
  assert.deepEqual(calls, [{ name: ACTOR_COMMANDS.CREATE_ITEM, payload: { actorSourceUuid: "Actor.hero", draft: {
    type: "weapon", name: "Moon Bow", img: "icons/weapons/bows/longbow-gold-pink.webp", description: "",
    tier: "2", slot: "secondary", burden: "twoHanded", trait: "finesse", range: "far", damageDie: "d6", damageBonus: "3", damageType: "physical",
    armorScore: "", major: "", severe: "", quantity: 1
  } } }]);
  assert.equal(all(screen, ".ve-dh-item-create").length, 0);
  assert.deepEqual(notices.map((notice) => [notice.type, notice.message]), [["info", "Moon Bow added to Wren."]]);
  // The next snapshot brings the new weapon; its row opens.
  const next = structuredClone(actor);
  next.daggerheart.weapons.push({ ...actor.daggerheart.weapons[0], id: "newbow", name: "Moon Bow", equipped: false });
  update(next);
  const row = all(screen, ".ve-dh-item").find((details) => details.dataset.itemId === "newbow");
  assert.equal(row.open, true);
});

// The app frame puts the remembered scroll position back for a few frames after each redraw, so a scroll made
// during the redraw is lost. The new row is scrolled to again once that is over, unless the player scrolls first.
async function revealScrolls({ touchFirst = false } = {}) {
  const frames = new Map();
  let nextFrame = 0;
  const saved = { raf: globalThis.requestAnimationFrame, caf: globalThis.cancelAnimationFrame };
  globalThis.requestAnimationFrame = (callback) => { frames.set(++nextFrame, callback); return nextFrame; };
  globalThis.cancelAnimationFrame = (id) => frames.delete(id);
  const proto = Object.getPrototypeOf(element("div"));
  const scrolled = [];
  const savedScroll = Object.getOwnPropertyDescriptor(proto, "scrollIntoView");
  proto.scrollIntoView = function () { scrolled.push(this.dataset.itemId); };
  try {
    const actor = wren();
    const { screen, update } = sheet(actor, { execute: async () => ({ itemId: "newbow", itemName: "Moon Bow", type: "weapon" }) });
    const form = await open(screen, "weapon");
    input(form, "name").value = "Moon Bow";
    input(form, "trait").value = "finesse";
    await fire(form, "submit");
    const next = structuredClone(actor);
    next.daggerheart.weapons.push({ ...actor.daggerheart.weapons[0], id: "newbow", name: "Moon Bow", equipped: false });
    update(next);
    if (touchFirst) await fire(one(screen, ".ve-character-content-scroller"), "touchmove");
    const during = [...scrolled];
    for (let index = 0; index < 40 && frames.size; index += 1) {
      const batch = [...frames.values()];
      frames.clear();
      for (const callback of batch) callback();
    }
    return { during, after: scrolled.slice(during.length) };
  } finally {
    if (savedScroll) Object.defineProperty(proto, "scrollIntoView", savedScroll); else delete proto.scrollIntoView;
    globalThis.requestAnimationFrame = saved.raf;
    globalThis.cancelAnimationFrame = saved.caf;
  }
}

test("the new row is scrolled into view again after the app frame restores the old scroll position", async () => {
  const { during, after } = await revealScrolls();
  assert.deepEqual(during, ["newbow"]);
  assert.deepEqual(after, ["newbow"]);
});

test("the late scroll to the new row gives way when the player scrolls first", async () => {
  const { after } = await revealScrolls({ touchFirst: true });
  assert.deepEqual(after, []);
});

test("each field's problem shows on that field and nothing is sent", async () => {
  const { screen, calls } = sheet(wren());
  const form = await open(screen, "weapon");
  input(form, "damageBonus").value = "120";
  await fire(form, "submit");
  assert.deepEqual(calls, []);
  const error = (field) => one(form, `[data-field=${field}] .ve-item-create-error`).textContent;
  assert.equal(error("name"), "Give it a name.");
  assert.equal(error("trait"), "Choose a trait.");
  assert.equal(error("damageDie"), "Damage bonus is a whole number from 0 to 99.");
  assert.equal(input(form, "name").getAttribute("aria-invalid"), "true");
  // Editing a field clears its message.
  await fire(one(form, ".ve-item-create-fields"), "input", { target: input(form, "name") });
  assert.equal(error("name"), "");
});

test("armor asks for its score and thresholds, with major below severe", async () => {
  const { screen, calls } = sheet(wren());
  const form = await open(screen, "armor");
  assert.equal(all(form, "[data-field=trait]").length, 0);
  input(form, "name").value = "Scale Mail";
  input(form, "armorScore").value = "4";
  input(form, "major").value = "15";
  input(form, "severe").value = "15";
  await fire(form, "submit");
  assert.equal(one(form, "[data-field=major] .ve-item-create-error").textContent, "Major must be below severe.");
  assert.deepEqual(calls, []);
  input(form, "major").value = "7";
  await fire(form, "submit");
  assert.deepEqual(calls.map((call) => [call.payload.draft.type, call.payload.draft.armorScore, call.payload.draft.major, call.payload.draft.severe, call.payload.draft.tier]),
    [["armor", "4", "7", "15", "1"]]);
});

test("consumables and loot carry a quantity with a stepper", async () => {
  const { screen, calls } = sheet(wren());
  const form = await open(screen, "consumable");
  input(form, "name").value = "Tonic";
  const [less, more] = all(form, ".ve-item-create-stepper button");
  await fire(more, "click");
  await fire(more, "click");
  await fire(less, "click");
  await fire(form, "submit");
  assert.equal(calls[0].payload.draft.quantity, "2");
  assert.equal(calls[0].payload.draft.type, "consumable");
});

test("leaving a form with typed values asks first; an untouched one goes straight back", async () => {
  const { screen } = sheet(wren());
  const form = await open(screen, "loot");
  await fire(one(form, ".ve-item-create-back"), "click");
  assert.equal(form.dataset.step, "type", "nothing typed: back at once");
  await fire(all(form, ".ve-item-create-type").find((tile) => tile.dataset.itemType === "loot"), "click");
  input(form, "name").value = "Gem";
  await fire(one(form, ".ve-item-create-back"), "click");
  assert.equal(one(screen, ".ve-item-create-confirm h3").textContent, "Discard this item?");
  await fire(one(screen, ".ve-item-create-confirm .is-secondary"), "click");
  assert.equal(all(screen, ".ve-item-create-confirm").length, 0);
  assert.equal(form.dataset.step, "form");
  // The close button, then Discard: the sheet goes.
  await fire(one(form, ".ve-hp-editor-close"), "click");
  await fire(one(screen, ".ve-item-create-discard-confirm"), "click");
  assert.equal(all(screen, ".ve-dh-item-create").length, 0);
});

test("Escape asks before dropping typed values and stops there, so Foundry's main menu stays shut", async () => {
  const { screen } = sheet(wren());
  const form = await open(screen, "loot");
  input(form, "name").value = "Gem";
  const layer = one(screen, ".ve-dh-item-create-layer");
  const name = input(form, "name");
  const focused = [];
  name.focus = () => focused.push("name");
  let stopped = 0;
  const savedActive = globalThis.document.activeElement;
  globalThis.document.activeElement = name;
  try {
    const escape = await fire(layer, "keydown", { key: "Escape", target: name, stopPropagation() { stopped += 1; } });
    assert.equal(escape.defaultPrevented, true);
    assert.equal(stopped, 1);
    assert.equal(one(screen, ".ve-item-create-confirm h3").textContent, "Discard this item?");
    // A second Escape answers Keep editing, and the typing goes on where it was, not on the page behind.
    await fire(layer, "keydown", { key: "Escape", target: one(screen, ".ve-item-create-confirm .is-secondary"), stopPropagation() { stopped += 1; } });
  } finally {
    globalThis.document.activeElement = savedActive;
  }
  assert.equal(stopped, 2);
  assert.equal(all(screen, ".ve-item-create-confirm").length, 0);
  assert.equal(form.dataset.step, "form");
  assert.deepEqual(focused, ["name"]);
});

test("a focused field is scrolled into view once the keyboard has slid in", async () => {
  const { screen } = sheet(wren());
  const form = await open(screen, "weapon");
  const bonus = input(form, "damageBonus");
  const scrolled = [];
  bonus.scrollIntoView = (options) => scrolled.push(options);
  await fire(form, "focusin", { target: bonus });
  assert.deepEqual(scrolled, [], "not before the keyboard has its final height");
  await new Promise((resolve) => setTimeout(resolve, 360));
  assert.deepEqual(scrolled, [{ block: "nearest" }]);
});

test("a refused create keeps the form, says why and lets the player try again", async () => {
  const refusal = Object.assign(new Error("The item could not be created."), { name: "CommandError", code: "COMMAND_FAILED" });
  const { screen, notices } = sheet(wren(), { execute: async () => { throw refusal; } });
  const form = await open(screen, "loot");
  input(form, "name").value = "Gem";
  await fire(form, "submit");
  await settle();
  assert.equal(one(screen, ".ve-dh-item-create"), form);
  assert.equal(notices.at(-1).type, "error");
  assert.equal(notices.at(-1).message, "The item could not be created.");
  assert.equal(one(form, ".ve-item-create-submit").disabled, false);
  assert.equal(one(form, ".ve-item-create-submit span").textContent, "Create");
});

test("the creator stays open while the sheet redraws for the same character", async () => {
  const actor = wren();
  const { screen, update } = sheet(actor);
  const form = await open(screen, "loot");
  input(form, "name").value = "Gem";
  update(structuredClone(actor));
  assert.equal(one(screen, ".ve-dh-item-create"), form);
  assert.equal(input(form, "name").value, "Gem");
});
