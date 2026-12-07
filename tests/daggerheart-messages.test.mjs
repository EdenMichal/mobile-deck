// Daggerheart chat messages and the duality roll description.
// Run: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeCharacter, fakeDualityRoll, fakeGame } from "./fixtures/daggerheart-character.mjs";
import { daggerheartActionMessages, describeDaggerheartRoll, messageFromActor } from "../src/foundry/systems/daggerheart/action-messages.mjs";
import { rollResultRecord } from "../src/foundry/command-gateway.mjs";

globalThis.game = fakeGame();

test("a roll with Hope is described with its winning die and both die labels", () => {
  assert.deepEqual(describeDaggerheartRoll(fakeDualityRoll({ hope: 9, fear: 4 })), { outcome: "With Hope", tone: "hope", dieLabels: ["Hope", "Fear"] });
});

test("a roll with Fear is described as such", () => {
  assert.deepEqual(describeDaggerheartRoll(fakeDualityRoll({ hope: 3, fear: 11 })), { outcome: "With Fear", tone: "fear", dieLabels: ["Hope", "Fear"] });
});

test("matching dice are a critical success", () => {
  assert.deepEqual(describeDaggerheartRoll(fakeDualityRoll({ hope: 7, fear: 7 })), { outcome: "Critical Success", tone: "critical", dieLabels: ["Hope", "Fear"] });
});

test("an advantage or disadvantage die gets a third label", () => {
  assert.deepEqual(describeDaggerheartRoll(fakeDualityRoll({ hope: 9, fear: 4, advantage: 3 })).dieLabels, ["Hope", "Fear", "Advantage"]);
  assert.deepEqual(describeDaggerheartRoll(fakeDualityRoll({ hope: 2, fear: 4, advantage: -5 })), { outcome: "With Fear", tone: "fear", dieLabels: ["Hope", "Fear", "Disadvantage"] });
});

test("a reaction roll keeps its tone and die labels and drops the Hope or Fear phrase, unless it is a critical", () => {
  assert.deepEqual(describeDaggerheartRoll(fakeDualityRoll({ hope: 9, fear: 4, reaction: true })), { tone: "hope", dieLabels: ["Hope", "Fear"] });
  assert.equal(describeDaggerheartRoll(fakeDualityRoll({ hope: 6, fear: 6, reaction: true })).outcome, "Critical Success");
});

test("a roll made against a difficulty or a target says whether it succeeded", () => {
  assert.deepEqual(describeDaggerheartRoll(fakeDualityRoll({ hope: 9, fear: 4, success: true })), { outcome: "Success with Hope", tone: "hope", dieLabels: ["Hope", "Fear"] });
  assert.deepEqual(describeDaggerheartRoll(fakeDualityRoll({ hope: 3, fear: 8, success: false })), { outcome: "Failure with Fear", tone: "fear", dieLabels: ["Hope", "Fear"] });
  assert.equal(describeDaggerheartRoll(fakeDualityRoll({ hope: 9, fear: 4, success: false })).outcome, "Failure with Hope");
  assert.equal(describeDaggerheartRoll(fakeDualityRoll({ hope: 3, fear: 8, success: true })).outcome, "Success with Fear");
  // A critical stays a critical, and a reaction roll names the result without Hope or Fear.
  assert.deepEqual(describeDaggerheartRoll(fakeDualityRoll({ hope: 7, fear: 7, success: true })), { outcome: "Critical Success", tone: "critical", dieLabels: ["Hope", "Fear"] });
  assert.deepEqual(describeDaggerheartRoll(fakeDualityRoll({ hope: 9, fear: 4, reaction: true, success: false })), { outcome: "Failure", tone: "hope", dieLabels: ["Hope", "Fear"] });
  assert.equal(describeDaggerheartRoll(fakeDualityRoll({ hope: 9, fear: 4, reaction: true, success: true })).outcome, "Success");
});

test("rolls that are not duality rolls are left undescribed", () => {
  const d20 = { total: 14, formula: "1d20 + 3", dice: [{ faces: 20 }], isCritical: false };
  // A Fate roll has the duality getters and a single die (dice/fateRoll.mjs).
  const fate = { ...fakeDualityRoll({ hope: 5, fear: 0 }), fateDie: "Hope" };
  const unevaluated = { dHope: {}, dFear: {}, isCritical: undefined, withHope: undefined, withFear: undefined };
  for (const roll of [d20, fate, unevaluated, { total: 4, formula: "1d8" }, null, undefined, "1d12", 7]) {
    assert.equal(describeDaggerheartRoll(roll), null, JSON.stringify(roll ?? null));
  }
});

test("the description uses the system's own words when Foundry has them", () => {
  const words = { "DAGGERHEART.GENERAL.hope": "Espoir", "DAGGERHEART.GENERAL.fear": "Peur", "DAGGERHEART.GENERAL.withThing": "Avec {thing}" };
  globalThis.game = { ...fakeGame(), i18n: { localize: key => words[key] ?? key } };
  try {
    assert.deepEqual(describeDaggerheartRoll(fakeDualityRoll({ hope: 9, fear: 4 })), { outcome: "Avec Espoir", tone: "hope", dieLabels: ["Espoir", "Peur"] });
  } finally { globalThis.game = fakeGame(); }
});

test("the gateway's roll record carries the description through its bounds", () => {
  const record = rollResultRecord(fakeDualityRoll({ hope: 9, fear: 4, advantage: 2, modifier: 2 }), { id: "msg1" }, daggerheartActionMessages.describeRoll);
  assert.deepEqual([record.total, record.messageId, record.formula], [17, "msg1", "1d12 + 1d12 + 1d6 + 2"]);
  assert.deepEqual(record.description, { outcome: "With Hope", tone: "hope", dieLabels: ["Hope", "Fear", "Advantage"] });
  assert.equal("description" in rollResultRecord({ total: 6, formula: "1d8" }, { id: "msg2" }, daggerheartActionMessages.describeRoll), false);
});

test("messages are matched by source actor, author, item and action", () => {
  const actor = fakeCharacter();
  const bow = actor.items.get("bow");
  const message = { id: "m1", speaker: { actor: "hero" }, author: { id: "user1" }, system: { source: { actor: "Actor.hero", item: "bow", action: "bowAtk" } }, rolls: [{}], visible: true };
  assert.equal(daggerheartActionMessages.referencesItem(message, "bow"), true);
  assert.equal(daggerheartActionMessages.referencesItem(message, "axe"), false);
  assert.equal(daggerheartActionMessages.referencesItem({ system: {} }, ""), false);
  assert.equal(daggerheartActionMessages.rootMatches(message, actor, bow), true);
  assert.equal(daggerheartActionMessages.rootMatches({ ...message, speaker: { actor: "other" }, system: { source: { item: "bow" } } }, actor, bow), false);
  assert.equal(daggerheartActionMessages.acceptsAction(message, actor, bow, "", {}, "user1"), true);
  assert.equal(daggerheartActionMessages.acceptsAction(message, actor, null, "", {}, "user1"), true, "a trait roll has rolls and no item");
  assert.equal(daggerheartActionMessages.acceptsAction({ ...message, rolls: [] }, actor, null, "", {}, "user1"), false);
  assert.equal(daggerheartActionMessages.acceptsAction(message, actor, bow, "", {}, "user2"), false, "another user's message");
  assert.equal(daggerheartActionMessages.acceptsAction(message, actor, bow, "", { actionId: "bowAtk" }, "user1"), true);
  assert.equal(daggerheartActionMessages.acceptsAction(message, actor, bow, "", { actionId: "other" }, "user1"), false, "another action of the same item");
  // An ability-use card is spoken by the user's assigned character; the source actor decides.
  const elsewhere = { ...message, speaker: { actor: "assigned" } };
  assert.equal(daggerheartActionMessages.rootMatches(elsewhere, actor, bow), true);
  assert.equal(messageFromActor(elsewhere, actor), true);
  assert.equal(messageFromActor({ ...message, system: { source: { actor: "Actor.other", item: "bow" } } }, actor), false, "spoken by this actor, used by another");
  assert.equal(messageFromActor({ speaker: { actor: "hero" }, system: {} }, actor), true, "no source: the speaker decides");
  assert.equal(daggerheartActionMessages.originatingMessageId(message), "");
  const usage = daggerheartActionMessages.watchItemUsage();
  assert.equal(usage.pending, false);
  assert.doesNotThrow(() => { usage.finish(); usage.dispose(); });
});

test("a blind or hidden message is not revealed to a player", () => {
  const { canReveal } = daggerheartActionMessages;
  assert.equal(canReveal({ visible: true }, { user: { isGM: false } }), true);
  assert.equal(canReveal({ visible: false }, { user: { isGM: true } }), false);
  assert.equal(canReveal({ isContentVisible: false }, { user: { isGM: false } }), false);
  assert.equal(canReveal({ blind: true }, { user: { isGM: false } }), false);
  assert.equal(canReveal({ blind: true }, { user: { isGM: true } }), true);
});
