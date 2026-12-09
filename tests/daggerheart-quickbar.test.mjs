// The Daggerheart quickbar: trait and item action slots, what makes a slot unavailable, and what a
// slot asks for before it runs. Run: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeCharacter, fakeGame } from "./fixtures/daggerheart-character.mjs";
import { ACTOR_COMMANDS } from "../src/kernel/command-names.mjs";
import { daggerheartIntegration } from "../src/foundry/systems/daggerheart/integration.mjs";

/** The fixture character with these quickbar slots saved, and its quickbar service. */
function hero(slots = [], change = () => {}) {
  const actor = fakeCharacter();
  const game = fakeGame({ actors: [actor] });
  globalThis.game = game;
  actor.flags = { "mobile-deck": { quickbar: { version: 2, slots } } };
  actor.getFlag = (scope, key) => actor.flags[scope]?.[key];
  actor.setFlag = async (scope, key, value) => { actor.flags[scope] = { ...actor.flags[scope], [key]: value }; return actor; };
  change(actor);
  const quickbar = daggerheartIntegration.services.quickbar({ getGame: () => game, isActive: () => true });
  return { actor, game, quickbar, read: () => quickbar.snapshotForActor(actor, game.user) };
}

const slot = (itemId, activityId, label = "Saved") => ({ kind: "item", itemId, ...(activityId ? { activityId } : {}), label });
const PROMPT = "daggerheart-roll";

test("an item slot carries its action id and asks before it runs", () => {
  const { read } = hero([slot("bow", "bowAtk"), slot("potion", "drinkAct"), slot("f-hope", "holdAct")]);
  const [attack, drink, feature] = read();
  assert.deepEqual(attack, {
    kind: "item", itemId: "bow", activityId: "bowAtk", label: "Longbow: Attack", img: "bow.webp", itemType: "weapon",
    available: true, prompt: PROMPT, command: ACTOR_COMMANDS.USE_ITEM, payload: { itemId: "bow", actionId: "bowAtk" }
  });
  assert.equal(drink.label, "Minor Health Potion: Drink");
  assert.equal(drink.available, true);
  // An action named after its item shows the item name once.
  assert.equal(feature.label, "Hold Them Off");
  assert.deepEqual(feature.payload, { itemId: "f-hope", actionId: "holdAct" });
});

test("an item slot is unavailable when its item or action is gone or out of play", () => {
  const { read } = hero([
    slot("ghost", "bowAtk"),
    slot("bow", "nope"),
    slot("bow"),
    slot("dagger", "dagAtk"),
    slot("card1", "trackAct"),
    slot("card1", "callAct")
  ], (actor) => {
    // Gifted Tracker goes to the vault and gains a summon, which needs the scene.
    actor.items.get("card1").system.inVault = true;
    actor.items.get("card1").system.actions.push({ id: "callAct", name: "Call", type: "summon" });
  });
  const slots = read();
  assert.deepEqual(slots.slice(0, 6).map((entry) => [entry.itemId, entry.available, entry.prompt]), [
    ["ghost", false, PROMPT], ["bow", false, PROMPT], ["bow", false, PROMPT],
    ["dagger", false, PROMPT], ["card1", false, PROMPT], ["card1", false, PROMPT]
  ]);
  assert.equal(slots[0].label, "Saved", "a missing item keeps its saved name");
});

test("a scene-only action on a card in play is unavailable", () => {
  const { read } = hero([slot("card1", "callAct")], (actor) => {
    actor.items.get("card1").system.actions.push({ id: "callAct", name: "Call", type: "summon" });
  });
  const [summon] = read();
  assert.equal(summon.available, false);
  assert.equal(summon.label, "Gifted Tracker: Call");
});

test("a trait slot opens the roll sheet and otherwise resolves as before", () => {
  const { read } = hero([{ kind: "skill", skill: "agility", label: "Agility" }]);
  assert.deepEqual(read()[0], {
    kind: "skill", skill: "agility", label: "Agility", img: "", available: true, prompt: PROMPT,
    command: ACTOR_COMMANDS.ROLL_ABILITY, payload: { ability: "agility" }
  });
});

test("adding an item action to the quickbar saves it in the first empty slot", async () => {
  const { actor, quickbar } = hero([{ kind: "skill", skill: "agility", label: "Agility" }]);
  const result = await quickbar.add({ actorSourceUuid: "Actor.hero", descriptor: { kind: "item", itemId: "bow", activityId: "bowAtk", label: "Longbow: Attack", img: "bow.webp" } });
  assert.equal(result.index, 1);
  assert.equal(result.slots[1].available, true);
  assert.deepEqual(actor.flags["mobile-deck"].quickbar.slots[1], { kind: "item", itemId: "bow", activityId: "bowAtk", label: "Longbow: Attack", img: "bow.webp" });
});

test("adding an action that is gone, out of play or needs the scene is refused", async () => {
  const { actor, quickbar } = hero([], (subject) => {
    subject.items.get("card1").system.actions.push({ id: "callAct", name: "Call", type: "summon" });
  });
  const add = (itemId, activityId) => quickbar.add({ actorSourceUuid: "Actor.hero", descriptor: { kind: "item", itemId, ...(activityId ? { activityId } : {}), label: "Name" } });
  await assert.rejects(add("ghost", "bowAtk"), { name: "QuickbarError", code: "TARGET_MISSING" });
  await assert.rejects(add("bow", "nope"), { name: "QuickbarError", code: "TARGET_MISSING" });
  await assert.rejects(add("bow"), { name: "QuickbarError", code: "TARGET_MISSING" });
  await assert.rejects(add("dagger", "dagAtk"), { name: "QuickbarError", code: "TARGET_MISSING" });
  await assert.rejects(add("card1", "callAct"), { name: "QuickbarError", code: "CAPABILITY_UNAVAILABLE" });
  assert.deepEqual(actor.flags["mobile-deck"].quickbar.slots, [], "nothing was written");
});
