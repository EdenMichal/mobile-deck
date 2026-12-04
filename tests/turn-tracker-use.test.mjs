// Using an item marks its turn resource, and the Actions tab redraws even with a row open. Run: node --test tests/*.test.mjs
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { dnd5eActorActions } from "../src/foundry/systems/dnd5e/actor-actions.mjs";
import { ACTOR_COMMANDS } from "../src/kernel/command-names.mjs";
import { actionsTrackerChanged } from "../src/ui/app-frame.mjs";

const useItem = dnd5eActorActions.handlers[ACTOR_COMMANDS.USE_ITEM];
const originalGame = globalThis.game;
afterEach(() => { globalThis.game = originalGame; });

// A started combat where the hero's combatant goes first, holding its flags in memory.
function setup(activities) {
  const flags = {};
  const actor = { id: "hero", type: "character", isToken: false };
  const combatant = {
    id: "c1", actorId: "hero", actor, isOwner: true,
    getFlag: (scope, key) => flags[scope]?.[key],
    setFlag: async (scope, key, value) => { (flags[scope] ??= {})[key] = value; }
  };
  const combat = { active: true, started: true, round: 2, turn: 0, turns: [combatant], combatants: [combatant] };
  globalThis.game = { combat, combats: [combat] };
  const used = [];
  const item = {
    id: "item1",
    system: { activities: { contents: activities } },
    use: async () => {
      const chosen = activities.at(-1);
      used.push(chosen.id);
      return { message: { flags: { dnd5e: { activity: { id: chosen.id, type: "utility" } } } } };
    }
  };
  for (const activity of activities) activity.use ??= async () => { used.push(activity.id); return { message: {} }; };
  actor.items = { get: (id) => (id === item.id ? item : null) };
  return { actor, used, spent: () => flags["mobile-deck"]?.turnEconomy?.used ?? {} };
}

test("using an item's Activity marks the resource that Activity spends", async () => {
  const { actor, spent } = setup([{ id: "a1", canUse: true, activation: { type: "bonus" } }]);
  await useItem(actor, { itemId: "item1", activityId: "a1" });
  assert.deepEqual(spent(), { action: false, bonus: true, reaction: false });
});

test("using an item with several Activities marks the one the player picked", async () => {
  const { actor, spent } = setup([
    { id: "a1", canUse: true, activation: { type: "action" } },
    { id: "a2", canUse: true, activation: { type: "reaction" } }
  ]);
  await useItem(actor, { itemId: "item1" });
  assert.deepEqual(spent(), { action: false, bonus: false, reaction: true });
});

test("a cancelled use marks nothing", async () => {
  const { actor, spent } = setup([{ id: "a1", canUse: true, activation: { type: "action" }, use: async () => undefined }]);
  await useItem(actor, { itemId: "item1", activityId: "a1" });
  assert.deepEqual(spent(), {});
});

test("the Actions tab sees a tracker change even while an item row is open", () => {
  const combat = (used) => ({ id: "c", started: true, round: 2, turn: 0, combatants: [{ id: "c1", actorId: "hero", tokenId: "t", turnEconomy: { round: 2, used } }] });
  const state = (characterTab, used) => ({ route: "characters", characterTab, expandedCharacterItemId: "item1", snapshot: { combat: combat(used) } });
  const ready = { action: false, bonus: false, reaction: false };
  const spentAction = { ...ready, action: true };
  assert.equal(actionsTrackerChanged(state("actions", ready), state("actions", spentAction)), true);
  assert.equal(actionsTrackerChanged(state("actions", spentAction), state("actions", spentAction)), false);
  assert.equal(actionsTrackerChanged(state("inventory", ready), state("inventory", spentAction)), false);
});
