// Pure rules for the Daggerheart party: which party, who may move things, how an item move is
// planned (the system's stacking rules) and how gold moves. Run: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PARTY_ITEM_TYPES, STACKS, chooseDaggerheartParty, findStack, goldText, isPartyItemType, partyAccessFor, partyMoveRoute,
  planTransferBatch, sameStack
} from "../src/kernel/daggerheart-party-rules.mjs";
import { PARTY_CURRENCY, planCurrencyTransfer } from "../src/kernel/party-stash-rules.mjs";

const GOLD = ["coins", "handfuls", "bags", "chests"];

test("only weapons, armor, consumables and loot go in the party", () => {
  assert.deepEqual([...PARTY_ITEM_TYPES], ["weapon", "armor", "consumable", "loot"]);
  for (const type of PARTY_ITEM_TYPES) assert.equal(isPartyItemType(type), true, type);
  for (const type of ["feature", "domainCard", "class", "subclass", "ancestry", "community", "", undefined]) assert.equal(isPartyItemType(type), false, String(type));
  assert.deepEqual([...STACKS.party], ["weapon", "armor", "consumable", "loot"]);
  assert.deepEqual([...STACKS.character], ["consumable", "loot"]);
});

test("the party: the active one that lists the character, then the first that lists it, then the active one by permission", () => {
  const active = { uuid: "Actor.active", memberUuids: ["Actor.other"], level: "observer" };
  const second = { uuid: "Actor.second", memberUuids: ["Actor.hero"], level: "none" };
  const third = { uuid: "Actor.third", memberUuids: ["Actor.hero"], level: "none" };
  assert.deepEqual(chooseDaggerheartParty([second, active, third], { activeUuid: "Actor.active", characterUuid: "Actor.hero" }), { party: second, member: true });
  const listed = { ...active, memberUuids: ["Actor.hero"] };
  assert.deepEqual(chooseDaggerheartParty([second, listed], { activeUuid: "Actor.active", characterUuid: "Actor.hero" }), { party: listed, member: true }, "the active party first");
  assert.deepEqual(chooseDaggerheartParty([active], { activeUuid: "Actor.active", characterUuid: "Actor.hero" }), { party: active, member: false }, "Observer on the active party");
  assert.deepEqual(chooseDaggerheartParty([{ ...active, level: "owner" }], { activeUuid: "Actor.active", characterUuid: "Actor.hero" }).member, false);
  assert.equal(chooseDaggerheartParty([{ ...active, level: "limited" }], { activeUuid: "Actor.active", characterUuid: "Actor.hero" }), null, "Limited sees nothing");
  assert.equal(chooseDaggerheartParty([{ ...active, level: "none" }], { activeUuid: "Actor.active", characterUuid: "Actor.hero" }), null);
  assert.equal(chooseDaggerheartParty([second], { activeUuid: "", characterUuid: "Actor.nobody" }), null);
  assert.equal(chooseDaggerheartParty([], { activeUuid: "Actor.active", characterUuid: "Actor.hero" }), null);
});

test("access: members' owners and party Owners move things, Observers look, the rest see nothing", () => {
  assert.equal(partyAccessFor({ member: true, ownsCharacter: true, partyLevel: "none" }), "member", "membership is enough, without Owner on the party");
  assert.equal(partyAccessFor({ member: true, ownsCharacter: true, partyLevel: "owner" }), "member");
  assert.equal(partyAccessFor({ member: false, ownsCharacter: true, partyLevel: "owner" }), "owner");
  assert.equal(partyAccessFor({ member: false, ownsCharacter: true, partyLevel: "observer" }), "observer");
  assert.equal(partyAccessFor({ member: true, ownsCharacter: false, partyLevel: "none" }), "observer", "someone else's member is read only");
  assert.equal(partyAccessFor({ member: false, ownsCharacter: true, partyLevel: "limited" }), "none");
  assert.equal(partyAccessFor({ member: false, ownsCharacter: true, partyLevel: "none" }), "none");
});

test("a move goes to the GM when one is online, runs here for a party Owner, and is blocked for a member alone", () => {
  assert.equal(partyMoveRoute({ canMove: true, partyOwner: false, gmOnline: true }), "gm");
  assert.equal(partyMoveRoute({ canMove: true, partyOwner: true, gmOnline: true }), "gm", "the GM's queue still serializes an Owner's moves");
  assert.equal(partyMoveRoute({ canMove: true, partyOwner: true, gmOnline: false }), "local");
  assert.equal(partyMoveRoute({ canMove: true, partyOwner: false, gmOnline: false }), "blocked");
  assert.equal(partyMoveRoute({ canMove: false, partyOwner: true, gmOnline: true }), "none");
});

test("same stack: same compendium source (none counts), name and description", () => {
  const base = { type: "consumable", name: "Health Potion", sourceId: "", description: "<p>Heal.</p>" };
  assert.equal(sameStack(base, { ...base }), true);
  assert.equal(sameStack(base, { ...base, sourceId: null }), true, "no source on either side");
  assert.equal(sameStack({ ...base, sourceId: "Compendium.a" }, { ...base, sourceId: "Compendium.a" }), true);
  assert.equal(sameStack({ ...base, sourceId: "Compendium.a" }, base), false);
  assert.equal(sameStack(base, { ...base, name: "Stamina Potion" }), false);
  assert.equal(sameStack(base, { ...base, description: "" }), false);
  assert.equal(sameStack(base, { ...base, type: "loot" }), false, "a different type never stacks");
  assert.equal(findStack(base, [{ ...base, id: "x", name: "Other" }, { ...base, id: "y" }, { ...base, id: "z" }]), "y");
  assert.equal(findStack(base, []), null);
});

test("taking three weapons from a party gives the character three Items, and the party's stack goes", () => {
  const plan = planTransferBatch({ itemId: "w1", type: "weapon", available: 3, requested: 3, targetType: "character", stack: null });
  assert.deepEqual(plan, { ok: true, moved: 3, target: { kind: "create", count: 3, quantity: 1 }, source: { kind: "delete", id: "w1" } });
});

test("a consumable joins the character's identical stack, and the party keeps the rest", () => {
  const plan = planTransferBatch({ itemId: "p1", type: "consumable", available: 3, requested: 2, targetType: "character", stack: { id: "mine", quantity: 1 } });
  assert.deepEqual(plan, { ok: true, moved: 2, target: { kind: "update-stack", id: "mine", quantity: 3 }, source: { kind: "decrement", id: "p1", quantity: 1 } });
});

test("a stackable item with no stack on the target arrives as one Item with the moved quantity", () => {
  assert.deepEqual(planTransferBatch({ itemId: "g", type: "loot", available: 5, requested: 2, targetType: "party", stack: null }).target, { kind: "create", count: 1, quantity: 2 });
  // The party stacks weapons and armor too.
  assert.deepEqual(planTransferBatch({ itemId: "w", type: "weapon", available: 1, requested: 1, targetType: "party", stack: { id: "pw", quantity: 2 } }).target, { kind: "update-stack", id: "pw", quantity: 3 });
  assert.deepEqual(planTransferBatch({ itemId: "a", type: "armor", available: 1, requested: 1, targetType: "party", stack: null }).target, { kind: "create", count: 1, quantity: 1 });
  // A character never stacks weapons or armor, even when an identical one is there.
  assert.deepEqual(planTransferBatch({ itemId: "a", type: "armor", available: 2, requested: 2, targetType: "character", stack: { id: "mine", quantity: 1 } }).target, { kind: "create", count: 2, quantity: 1 });
});

test("a stale or bad quantity is refused", () => {
  assert.deepEqual(planTransferBatch({ itemId: "p", type: "consumable", available: 1, requested: 2, targetType: "character", stack: null }), { ok: false, code: "INSUFFICIENT", available: 1 });
  for (const requested of [0, -1, 1.5, "2", undefined]) {
    assert.equal(planTransferBatch({ itemId: "p", type: "consumable", available: 3, requested, targetType: "character", stack: null }).code, "INVALID_QUANTITY", String(requested));
  }
  assert.equal(planTransferBatch({ itemId: "f", type: "feature", available: 1, requested: 1, targetType: "party", stack: null }).code, "NOT_INVENTORY");
  assert.equal(planTransferBatch({ itemId: "w", type: "weapon", available: 1, requested: 1, targetType: "companion", stack: null }).code, "NOT_INVENTORY");
});

test("a missing quantity counts as one item", () => {
  assert.deepEqual(planTransferBatch({ itemId: "w", type: "weapon", available: NaN, requested: 1, targetType: "party", stack: null }).source, { kind: "delete", id: "w" });
});

test("gold moves with the Daggerheart denominations, never below zero, and a negative balance counts as zero", () => {
  const plan = planCurrencyTransfer({ coins: 0, handfuls: 3, bags: 1, chests: 0 }, { coins: 0, handfuls: 1, bags: 0, chests: 0 }, { handfuls: 2, bags: 1 }, GOLD);
  assert.deepEqual(plan, { ok: true, moved: { handfuls: 2, bags: 1 }, from: { coins: 0, handfuls: 1, bags: 0, chests: 0 }, to: { coins: 0, handfuls: 3, bags: 1, chests: 0 } });
  assert.deepEqual(planCurrencyTransfer({ handfuls: -4 }, {}, { handfuls: 1 }, GOLD), { ok: false, code: "INSUFFICIENT", denomination: "handfuls", available: 0 });
  assert.deepEqual(planCurrencyTransfer({ handfuls: 4 }, { handfuls: -2 }, { handfuls: 1 }, GOLD).to.handfuls, 1, "a negative target balance is read as zero");
  assert.equal(planCurrencyTransfer({ gp: 5 }, {}, { gp: 1 }, GOLD).code, "INVALID_AMOUNT", "dnd5e coins are not Daggerheart gold");
  assert.equal(planCurrencyTransfer({ handfuls: 5 }, {}, { handfuls: 0 }, GOLD).code, "EMPTY");
});

test("dnd5e coin plans are unchanged without the denominations argument", () => {
  assert.deepEqual([...PARTY_CURRENCY], ["pp", "gp", "ep", "sp", "cp"]);
  assert.deepEqual(planCurrencyTransfer({ gp: 5, sp: 2 }, { gp: 1 }, { gp: 2, sp: 2 }),
    { ok: true, moved: { gp: 2, sp: 2 }, from: { pp: 0, gp: 3, ep: 0, sp: 0, cp: 0 }, to: { pp: 0, gp: 3, ep: 0, sp: 2, cp: 0 } });
  assert.equal(planCurrencyTransfer({ handfuls: 5 }, {}, { handfuls: 1 }).code, "INVALID_AMOUNT");
});

test("gold text uses the world's labels in lower case, singular for one of a default label", () => {
  const coins = [{ key: "handfuls", label: "Handfuls" }, { key: "bags", label: "Bags" }, { key: "chests", label: "Strongboxes" }];
  assert.equal(goldText({ handfuls: 3, bags: 1 }, coins), "3 handfuls, 1 bag");
  assert.equal(goldText({ chests: 1, handfuls: 1 }, coins), "1 handful, 1 strongboxes");
  assert.equal(goldText({}, coins), "");
});
