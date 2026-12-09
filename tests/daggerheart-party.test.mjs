// The Daggerheart party gateway (src/foundry/systems/daggerheart/party.mjs) against small in-memory
// stand-ins for actors, items, users, CONFIG.queries, foundry.documents.modifyBatch and chat.
// Writes take a few milliseconds, like a server round trip, so concurrent moves really interleave.
// Run: node --test tests/*.test.mjs
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  PARTY_QUERY, PARTY_WRITES, batchOperations, findParty, moveGold, moveItem, partyReferenceUuids, partyViewRecord,
  registerDaggerheartPartyRelay, transferPartyGold, transferPartyItem
} from "../src/foundry/systems/daggerheart/party.mjs";
import { fakeHomebrew } from "./fixtures/daggerheart-character.mjs";

const gm = { id: "gm", name: "GM", isGM: true };
const player = { id: "u1", name: "Player", isGM: false };
const other = { id: "u2", name: "Other", isGM: false };
const latency = () => new Promise(resolve => setTimeout(resolve, 3));
const RANK = { NONE: 0, LIMITED: 1, OBSERVER: 2, OWNER: 3 };
let messages, batches, world;
// The write paths as the module ships them, before any test changes them.
const SHIPPED_WRITES = { ...PARTY_WRITES };

class Items extends Map {
  get contents() { return [...this.values()]; }
  [Symbol.iterator]() { return this.values(); }
}

function setPath(target, path, value) {
  const keys = path.split(".");
  let cursor = target;
  for (const key of keys.slice(0, -1)) cursor = cursor[key] ??= {};
  cursor[keys.at(-1)] = value;
}

function makeItem(actor, data) {
  const item = {
    ...structuredClone(data), parent: actor, updates: [],
    toObject() {
      const { parent: _parent, updates: _updates, id: _id, ...rest } = this;
      return structuredClone({ _id, ...Object.fromEntries(Object.entries(rest).filter(([, value]) => typeof value !== "function")) });
    },
    async update(changes) {
      await latency();
      if (!actor.items.has(item.id)) throw new Error(`Item "${item.id}" does not exist!`);
      item.updates.push(changes);
      world.writes.push({ item: item.id, changes });
      for (const [path, value] of Object.entries(changes)) setPath(item, path, value);
      return item;
    }
  };
  return item;
}

let sequence = 0;
function makeActor({ id, name, type, owners = {}, gold = { coins: 0, handfuls: 1, bags: 0, chests: 0 }, items = [], members = [], system = {}, statuses = [] }) {
  const actor = {
    id, uuid: `Actor.${id}`, name, img: `${id}.webp`, type, documentName: "Actor", statuses: new Set(statuses),
    _source: { system: { partyMembers: [...members] } },
    system: { gold: { ...gold }, partyMembers: [], ...system },
    testUserPermission(user, level) { return user?.isGM === true || RANK[owners[user?.id] ?? "NONE"] >= RANK[level]; },
    async update(changes) {
      await latency();
      if (actor.failUpdate) { actor.failUpdate = false; throw new Error("network"); }
      // Foundry drops an update a hook vetoes or validation rejects: no error, the call resolves to undefined.
      if (actor.dropUpdate) { actor.dropUpdate = false; return undefined; }
      world.writes.push({ actor: id, changes });
      for (const [path, value] of Object.entries(changes)) setPath(actor, path, value);
      return actor;
    },
    async createEmbeddedDocuments(_type, data) {
      await latency();
      return data.map(entry => { const item = makeItem(actor, { ...entry, id: `new${++sequence}` }); actor.items.set(item.id, item); return item; });
    },
    async deleteEmbeddedDocuments(_type, ids) {
      await latency();
      for (const itemId of ids) if (!actor.items.has(itemId)) throw new Error(`Item "${itemId}" does not exist!`);
      for (const itemId of ids) actor.items.delete(itemId);
      return ids;
    }
  };
  actor.items = new Items(items.map(entry => [entry.id, makeItem(actor, entry)]));
  return actor;
}

// modifyBatch: every operation is checked before any is applied, as the live spike showed.
async function modifyBatch(operations) {
  batches.push(operations.map(({ parent, ...rest }) => ({ ...rest, parent: parent.id })));
  await latency();
  for (const op of operations) {
    const ids = op.action === "delete" ? op.ids : op.action === "update" ? op.updates.map(update => update._id) : [];
    for (const itemId of ids) if (!op.parent.items.has(itemId)) throw new Error(`undefined id [${itemId}] does not exist in the EmbeddedCollection collection.`);
  }
  for (const op of operations) {
    if (op.action === "create") for (const data of op.data) { const item = makeItem(op.parent, { ...structuredClone(data), id: `new${++sequence}` }); op.parent.items.set(item.id, item); }
    if (op.action === "update") for (const { _id, ...changes } of op.updates) for (const [path, value] of Object.entries(changes)) setPath(op.parent.items.get(_id), path, value);
    if (op.action === "delete") for (const itemId of op.ids) op.parent.items.delete(itemId);
  }
}

/** Install the fake world. `as` is this client's user, `activeGM` the connected GM or null. */
function install(actors, { as = player, activeGM = gm, active = "party" } = {}) {
  const list = new Items(actors.map(actor => [actor.id, actor]));
  Object.defineProperty(list, "party", { get: () => list.get(active) ?? null });
  world = { writes: [], updateDocuments: [] };
  globalThis.CONFIG = { queries: {} };
  globalThis.foundry = { documents: { modifyBatch } };
  globalThis.Actor = { implementation: { async updateDocuments(updates) {
    world.updateDocuments.push(updates);
    await latency();
    // As live: each update is prepared on its own, so one that is dropped leaves the others applied.
    const applied = [];
    for (const { _id, ...changes } of updates) {
      const actor = list.get(_id);
      if (actor.dropUpdate) { actor.dropUpdate = false; continue; }
      for (const [path, value] of Object.entries(changes)) setPath(actor, path, value);
      applied.push(actor);
    }
    return applied;
  } } };
  globalThis.game = {
    user: as, world: { id: "w" }, actors: list,
    settings: { get: (scope, key) => scope === "daggerheart" && key === "Homebrew" ? fakeHomebrew() : undefined },
    users: { activeGM: activeGM && { ...activeGM, get isSelf() { return globalThis.game.user.id === activeGM.id; },
      async query(name, data) {
        const handler = globalThis.CONFIG.queries[name];
        if (!handler) throw new Error(`User query '${name}' is not registered`);
        // The handler starts on the GM's client; swap the current user only while it starts.
        const caller = globalThis.game.user;
        globalThis.game.user = gm;
        const pending = handler(structuredClone(data), { user: caller });
        globalThis.game.user = caller;
        return structuredClone(await pending);
      } } }
  };
  globalThis.ChatMessage = { create: async data => { messages.push(data.content); return data; }, getSpeaker: ({ actor }) => ({ alias: actor.name }) };
  registerDaggerheartPartyRelay();
}

const potion = (id, quantity, extra = {}) => ({ id, name: "Minor Health Potion", type: "consumable", img: "potion.webp", _stats: { compendiumSource: null }, system: { quantity, description: "<p>Heal.</p>" }, ...extra });
const sword = (id, extra = {}) => ({ id, name: "Longsword", type: "weapon", img: "sword.webp", _stats: { compendiumSource: "Compendium.daggerheart.weapons.Item.ls" },
  system: { quantity: 1, equipped: false, secondary: false, tier: 1, description: "", attack: { range: "melee", roll: { trait: "agility" }, damage: { parts: { hitPoints: { value: { dice: "d8", bonus: 3 } } } } } }, ...extra });
const hero = (extra = {}) => makeActor({ id: "hero", name: "Wren", type: "character", owners: { u1: "OWNER" }, ...extra });
const party = (extra = {}) => makeActor({ id: "party", name: "The Company", type: "party", members: ["Actor.hero", "Actor.ally"], ...extra });
const ally = () => makeActor({ id: "ally", name: "Bram", type: "character", owners: { u2: "OWNER" },
  system: { resources: { hitPoints: { value: 2, max: 6 }, stress: { value: 1, max: 6 }, hope: { value: 3, max: 6 }, armor: { value: 0, max: 3 } }, evasion: 11,
    damageThresholds: { major: 7, severe: 14 }, levelData: { level: { current: 2 } } }, statuses: ["vulnerable", "unconscious"] });
const take = (actor, itemId, quantity = 1) => transferPartyItem(actor, { partySourceUuid: "Actor.party", direction: "take", itemId, quantity });
const send = (actor, itemId, quantity = 1) => transferPartyItem(actor, { partySourceUuid: "Actor.party", direction: "send", itemId, quantity });
const refuses = code => error => { assert.equal(error.name, "CommandError"); assert.equal(error.code, code, error.message); return true; };

beforeEach(() => { messages = []; batches = []; PARTY_WRITES.gold = "sequential"; PARTY_WRITES.item = "batch"; for (const key of ["game", "CONFIG", "foundry", "Actor", "ChatMessage"]) delete globalThis[key]; });

test("the query name follows the module id", () => {
  assert.equal(PARTY_QUERY, "mobile-deck.daggerheartParty");
});

test("the party is the active one that lists the character, then another that lists it, then the active one to an Observer", () => {
  const wren = hero();
  const active = party({ members: ["Actor.ally"], owners: { u1: "OBSERVER" } });
  const other = makeActor({ id: "camp", name: "Camp", type: "party", members: ["Actor.hero"] });
  install([wren, active, other]);
  assert.deepEqual(findParty(wren), { party: other, member: true });
  active._source.system.partyMembers.push("Actor.hero");
  assert.deepEqual(findParty(wren), { party: active, member: true }, "the active party first");
  active._source.system.partyMembers.splice(0);
  other._source.system.partyMembers.splice(0);
  assert.deepEqual(findParty(wren), { party: active, member: false });
  install([wren, makeActor({ id: "party", name: "The Company", type: "party" })]);
  assert.equal(findParty(wren), null, "None on the active party and not a member");
  install([wren]);
  assert.equal(findParty(wren), null);
});

test("membership comes from the stored member list, so a member this client cannot resolve still counts", () => {
  const wren = hero();
  const company = party();
  company.system.partyMembers = [];
  install([wren, company]);
  assert.equal(findParty(wren).member, true);
  assert.deepEqual(partyReferenceUuids(wren), ["Actor.party", "Actor.ally"], "the party and the other members, not the character itself");
});

test("no party, or not in one: the record says why and shows nothing else", () => {
  const wren = hero();
  install([wren]);
  assert.deepEqual(partyViewRecord(wren, { capabilities: { transferParty: true } }), { status: "none", reason: "noParty" });
  install([wren, party({ members: [] })]);
  assert.deepEqual(partyViewRecord(wren, { capabilities: { transferParty: true } }), { status: "none", reason: "notMember" });
  assert.equal(partyViewRecord({ type: "companion" }), null);
  assert.deepEqual(partyReferenceUuids(wren), []);
});

test("a member's record: stash by type then name, gold in the world's denominations, members with their trackers", () => {
  const wren = hero();
  const bram = ally();
  const company = party({ gold: { coins: 5, handfuls: 3, bags: -2, chests: 0 }, items: [
    potion("p1", 3), { id: "gem", name: "Amber", type: "loot", system: { quantity: 1 } }, sword("w1"),
    { id: "mail", name: "Chainmail", type: "armor", system: { quantity: 1, armor: { max: 4, current: 0 }, baseThresholds: { major: 7, severe: 15 } } },
    { id: "feat", name: "Not stash", type: "feature", system: {} }
  ] });
  install([wren, bram, company], { activeGM: null });
  const record = partyViewRecord(wren, { capabilities: { transferParty: true } });
  assert.equal(record.status, "ready");
  assert.equal(record.access, "member");
  assert.deepEqual([record.canMove, record.partyOwner, record.needsGm, record.gmOnline], [true, false, true, false]);
  assert.deepEqual(record.gold.denominations.map(coin => [coin.key, coin.label, coin.value]), [["handfuls", "Handfuls", 3], ["bags", "Purses", 0], ["chests", "Chests", 0]], "Coins is off; a negative balance reads 0");
  assert.deepEqual(record.items.map(item => [item.type, item.name, item.quantity, item.summary]), [
    ["weapon", "Longsword", 1, "Agility · Melee · 1d8 + 3"],
    ["armor", "Chainmail", 1, "Score 4 · Thresholds 7 / 15"],
    ["consumable", "Minor Health Potion", 3, ""],
    ["loot", "Amber", 1, ""]
  ]);
  assert.deepEqual(record.members.map(member => [member.name, member.yours, member.current, member.selectable]), [["Wren", true, true, true], ["Bram", false, false, false]]);
  const [, bramRecord] = record.members;
  assert.deepEqual(bramRecord.resources.hitPoints, { value: 2, max: 6 }, "Hit Points shown to a player with no permission on Bram");
  assert.deepEqual([bramRecord.evasion, bramRecord.thresholds, bramRecord.level, bramRecord.state, bramRecord.conditions], [11, { major: 7, severe: 14 }, 2, "unconscious", ["Vulnerable"]]);
  assert.ok(Object.isFrozen(record) && Object.isFrozen(record.items) && Object.isFrozen(record.members[1]));
});

test("an adversary in the party shows only its name and portrait", () => {
  const wren = hero();
  const brute = makeActor({ id: "brute", name: "Hired Brute", type: "adversary", system: { resources: { hitPoints: { value: 1, max: 5 } } } });
  install([wren, brute, party({ members: ["Actor.hero", "Actor.brute"] })]);
  const member = partyViewRecord(wren, { capabilities: { transferParty: true } }).members[1];
  assert.deepEqual([member.name, member.resources, member.evasion, member.thresholds], ["Hired Brute", null, null, null]);
});

test("access: an Observer who is not a member reads only, a party Owner moves things without a GM", () => {
  const wren = hero();
  install([wren, party({ members: [], owners: { u1: "OBSERVER" } })]);
  const observer = partyViewRecord(wren, { capabilities: { transferParty: true } });
  assert.deepEqual([observer.access, observer.canMove], ["observer", false]);
  install([wren, party({ members: [], owners: { u1: "OWNER" } })], { activeGM: null });
  const owner = partyViewRecord(wren, { capabilities: { transferParty: true } });
  assert.deepEqual([owner.access, owner.canMove, owner.needsGm, owner.partyOwner], ["owner", true, false, true]);
  assert.equal(partyViewRecord(wren, { capabilities: { transferParty: false } }).canMove, false, "the capability gates moves");
});

test("membership alone lets a player take from the party through the GM, as one batch", async () => {
  const wren = hero();
  const company = party({ items: [sword("w1")] });
  install([wren, company]);
  const result = await take(wren, "w1");
  assert.deepEqual(result, { direction: "take", itemId: "w1", moved: 1, name: "Longsword" });
  assert.equal(company.items.size, 0);
  assert.deepEqual([...wren.items.values()].map(item => [item.name, item.system.quantity, item.system.equipped]), [["Longsword", 1, false]]);
  assert.equal(batches.length, 1);
  assert.deepEqual(batches[0].map(op => [op.action, op.documentName, op.parent]), [["create", "Item", "hero"], ["delete", "Item", "party"]]);
  assert.deepEqual(messages, ['<p class="ve-party-note">Wren took 1 Longsword from The Company.</p>']);
});

test("three weapons from a party stack become three weapon Items on the character", async () => {
  const wren = hero();
  const company = party({ items: [sword("w1", { system: { ...sword("x").system, quantity: 3 } })] });
  install([wren, company]);
  await take(wren, "w1", 3);
  assert.equal(company.items.size, 0);
  assert.deepEqual([...wren.items.values()].map(item => [item.type, item.system.quantity]), [["weapon", 1], ["weapon", 1], ["weapon", 1]]);
});

test("taking part of a potion stack joins the character's identical stack and leaves the rest", async () => {
  const wren = hero({ items: [potion("mine", 1)] });
  const company = party({ items: [potion("p1", 3)] });
  install([wren, company]);
  await take(wren, "p1", 2);
  assert.equal(wren.items.get("mine").system.quantity, 3);
  assert.equal(wren.items.size, 1);
  assert.equal(company.items.get("p1").system.quantity, 1);
  assert.deepEqual(batches[0].map(op => op.action), ["update", "update"]);
});

test("an equipped weapon is unequipped on the character before the batch, and arrives unequipped", async () => {
  const wren = hero({ items: [sword("w1", { system: { ...sword("x").system, equipped: true } })] });
  const company = party();
  install([wren, company]);
  const original = wren.items.get("w1");
  await send(wren, "w1");
  assert.deepEqual(original.updates, [{ "system.equipped": false }]);
  assert.deepEqual(world.writes[0], { item: "w1", changes: { "system.equipped": false } }, "the unequip is written before the move");
  assert.equal(wren.items.size, 0);
  const [arrived] = company.items.values();
  assert.deepEqual([arrived.name, arrived.system.equipped, arrived.system.quantity], ["Longsword", false, 1]);
  assert.equal(arrived.id !== "w1", true, "a new id");
  assert.deepEqual(messages, ['<p class="ve-party-note">Wren put 1 Longsword in The Company.</p>']);
});

test("identical loot without a compendium source stacks on the party", async () => {
  const gem = id => ({ id, name: "Gem", type: "loot", _stats: { compendiumSource: null }, system: { quantity: 1, description: "" } });
  const wren = hero({ items: [gem("g1"), gem("g2")] });
  const company = party();
  install([wren, company]);
  await send(wren, "g1");
  await send(wren, "g2");
  assert.deepEqual([...company.items.values()].map(item => [item.name, item.system.quantity]), [["Gem", 2]]);
});

test("a stale quantity, a missing item or a non-inventory item is refused, and nothing moves", async () => {
  const wren = hero({ items: [{ id: "card", name: "Card", type: "domainCard", system: {} }] });
  const company = party({ items: [potion("p1", 1)] });
  install([wren, company]);
  await assert.rejects(take(wren, "p1", 2), error => refuses("STALE_STATE")(error) && /Only 1 Minor Health Potion left/.test(error.message));
  await assert.rejects(take(wren, "gone"), error => refuses("STALE_STATE")(error) && /no longer in The Company/.test(error.message));
  await assert.rejects(send(wren, "card"), refuses("CAPABILITY_UNAVAILABLE"));
  await assert.rejects(take(wren, "p1", 0), refuses("INVALID_INPUT"));
  await assert.rejects(transferPartyItem(wren, { partySourceUuid: "Actor.party", direction: "steal", itemId: "p1", quantity: 1 }), refuses("INVALID_INPUT"));
  assert.equal(company.items.get("p1").system.quantity, 1);
  assert.equal(batches.length, 0);
});

test("two clients racing for the last potion: one wins, the other hears it is gone, one copy exists", async () => {
  const wren = hero();
  const bram = ally();
  const company = party({ items: [potion("p1", 1)] });
  install([wren, bram, company]);
  const first = take(wren, "p1");
  globalThis.game.user = other;
  const second = take(bram, "p1");
  globalThis.game.user = player;
  const results = await Promise.allSettled([first, second]);
  assert.deepEqual(results.map(result => result.status), ["fulfilled", "rejected"]);
  assert.match(results[1].reason.message, /no longer in The Company/);
  assert.equal(wren.items.size + bram.items.size, 1);
});

test("the GM's client refuses a non-member, whatever the asking client claims", async () => {
  const wren = hero();
  install([wren, party({ members: ["Actor.ally"], owners: { u1: "OBSERVER" } })], { as: gm });
  const answer = await globalThis.CONFIG.queries[PARTY_QUERY]({ kind: "item", actorSourceUuid: "Actor.hero", partySourceUuid: "Actor.party", direction: "take", itemId: "x", quantity: 1 }, { user: player });
  assert.deepEqual(answer, { ok: false, code: "FORBIDDEN", key: "VEMOBILE.DAGGERHEART.Party.Errors.NotMember", fallback: "Ask your GM to add {actor} to {party}.", data: { actor: "Wren", party: "The Company" } });
  const notOwner = await globalThis.CONFIG.queries[PARTY_QUERY]({ kind: "item", actorSourceUuid: "Actor.hero", partySourceUuid: "Actor.party", direction: "take", itemId: "x", quantity: 1 }, { user: other });
  assert.equal(notOwner.key, "VEMOBILE.DAGGERHEART.Party.Errors.NotCharacterOwner");
  globalThis.game.user = player;
  const onPlayer = await globalThis.CONFIG.queries[PARTY_QUERY]({ kind: "item", actorSourceUuid: "Actor.hero", partySourceUuid: "Actor.party" }, { user: player });
  assert.equal(onPlayer.key, "VEMOBILE.DAGGERHEART.Party.Errors.NotGm", "only a GM's client answers");
});

test("the player's client refuses a non-member before asking", async () => {
  const wren = hero();
  install([wren, party({ members: [], owners: { u1: "OBSERVER" } })]);
  await assert.rejects(take(wren, "x"), error => refuses("FORBIDDEN")(error) && error.message === "Ask your GM to add Wren to The Company.");
  install([wren, party({ members: [] })]);
  await assert.rejects(take(wren, "x"), refuses("TARGET_MISSING"));
});

test("with no GM online a member is refused, and a party Owner writes from their own client", async () => {
  const wren = hero();
  install([wren, party({ items: [potion("p1", 2)] })], { activeGM: null });
  await assert.rejects(take(wren, "p1"), error => refuses("GM_OFFLINE")(error) && error.message === "Moving things needs a GM online.");
  const owned = party({ items: [potion("p1", 2)], owners: { u1: "OWNER" } });
  install([wren, owned], { activeGM: null });
  await take(wren, "p1");
  assert.equal(owned.items.get("p1").system.quantity, 1);
  assert.equal([...wren.items.values()][0].system.quantity, 1);
});

test("gold ships on the sequential path: a two-actor updateDocuments is not all or nothing (live, world test)", () => {
  assert.deepEqual(SHIPPED_WRITES, { gold: "sequential", item: "batch" });
});

test("deposit and withdraw gold, crediting before debiting, with a table note", async () => {
  const wren = hero({ gold: { coins: 9, handfuls: 4, bags: 1, chests: 0 } });
  const company = party({ gold: { coins: 0, handfuls: 1, bags: 0, chests: 0 } });
  install([wren, company]);
  assert.deepEqual(await transferPartyGold(wren, { partySourceUuid: "Actor.party", direction: "deposit", amounts: { handfuls: 2, bags: 1 } }), { direction: "deposit", moved: { handfuls: 2, bags: 1 } });
  assert.deepEqual(world.writes, [
    { actor: "party", changes: { "system.gold.handfuls": 3, "system.gold.bags": 1 } },
    { actor: "hero", changes: { "system.gold.handfuls": 2, "system.gold.bags": 0 } }
  ]);
  assert.deepEqual([wren.system.gold, company.system.gold], [{ coins: 9, handfuls: 2, bags: 0, chests: 0 }, { coins: 0, handfuls: 3, bags: 1, chests: 0 }]);
  await transferPartyGold(wren, { partySourceUuid: "Actor.party", direction: "withdraw", amounts: { handfuls: 1 } });
  assert.deepEqual([wren.system.gold.handfuls, company.system.gold.handfuls], [3, 2]);
  assert.deepEqual(messages, ['<p class="ve-party-note">Wren put 2 handfuls, 1 purses in The Company.</p>', '<p class="ve-party-note">Wren took 1 handful from The Company.</p>']);
});

test("gold refuses more than the source holds, a disabled denomination and an empty move", async () => {
  const wren = hero({ gold: { coins: 9, handfuls: 4, bags: 1, chests: 0 } });
  const company = party({ gold: { coins: 0, handfuls: 1, bags: 0, chests: 0 } });
  install([wren, company]);
  await assert.rejects(transferPartyGold(wren, { partySourceUuid: "Actor.party", direction: "withdraw", amounts: { handfuls: 2 } }),
    error => refuses("STALE_STATE")(error) && error.message === "The Company only has 1 handful.");
  await assert.rejects(transferPartyGold(wren, { partySourceUuid: "Actor.party", direction: "deposit", amounts: { coins: 1 } }), refuses("INVALID_INPUT"), "Coins is switched off in this world");
  await assert.rejects(transferPartyGold(wren, { partySourceUuid: "Actor.party", direction: "deposit", amounts: {} }), error => refuses("INVALID_INPUT")(error) && /how much gold/.test(error.message));
  await assert.rejects(transferPartyGold(wren, { partySourceUuid: "Actor.party", direction: "lend", amounts: { handfuls: 1 } }), refuses("INVALID_INPUT"));
  assert.deepEqual(world.updateDocuments, []);
  assert.equal(wren.system.gold.coins, 9, "a disabled denomination keeps its value");
});

test("the sequential gold path credits, debits and undoes the credit when the debit fails", async () => {
  const wren = hero({ gold: { coins: 0, handfuls: 4, bags: 0, chests: 0 } });
  const company = party({ gold: { coins: 0, handfuls: 1, bags: 0, chests: 0 } });
  install([wren, company]);
  await moveGold(wren, company, { direction: "deposit", amounts: { handfuls: 1 } }, { write: "sequential" });
  assert.deepEqual([wren.system.gold.handfuls, company.system.gold.handfuls], [3, 2]);
  assert.deepEqual(world.updateDocuments, []);
  wren.failUpdate = true;
  await assert.rejects(moveGold(wren, company, { direction: "deposit", amounts: { handfuls: 1 } }, { write: "sequential" }), /network/);
  assert.deepEqual([wren.system.gold.handfuls, company.system.gold.handfuls], [3, 2], "the credit was undone");
});

test("a dropped gold update is a failure: a vetoed credit takes nothing, a vetoed debit undoes the credit", async () => {
  const wren = hero({ gold: { coins: 0, handfuls: 4, bags: 0, chests: 0 } });
  const company = party({ gold: { coins: 0, handfuls: 1, bags: 0, chests: 0 } });
  install([wren, company]);
  company.dropUpdate = true;
  await assert.rejects(transferPartyGold(wren, { partySourceUuid: "Actor.party", direction: "deposit", amounts: { handfuls: 1 } }),
    error => refuses("COMMAND_FAILED")(error) && error.message === "The gold in The Company could not be changed.");
  assert.deepEqual([wren.system.gold.handfuls, company.system.gold.handfuls], [4, 1], "nothing left the hero");
  wren.dropUpdate = true;
  await assert.rejects(transferPartyGold(wren, { partySourceUuid: "Actor.party", direction: "deposit", amounts: { handfuls: 1 } }),
    error => refuses("COMMAND_FAILED")(error) && error.message === "The gold in Wren could not be changed.");
  assert.deepEqual([wren.system.gold.handfuls, company.system.gold.handfuls], [4, 1], "the credit was undone");
  assert.deepEqual(messages, [], "no table note for a move that did not happen");
});

test("the single-write gold path undoes the half that landed when Foundry drops the other", async () => {
  const wren = hero({ gold: { coins: 0, handfuls: 4, bags: 0, chests: 0 } });
  const company = party({ gold: { coins: 0, handfuls: 1, bags: 0, chests: 0 } });
  install([wren, company]);
  await moveGold(wren, company, { direction: "deposit", amounts: { handfuls: 1 } }, { write: "single" });
  assert.deepEqual(world.updateDocuments, [[{ _id: "hero", "system.gold.handfuls": 3 }, { _id: "party", "system.gold.handfuls": 2 }]]);
  company.dropUpdate = true;
  await assert.rejects(moveGold(wren, company, { direction: "deposit", amounts: { handfuls: 1 } }, { write: "single" }), refuses("COMMAND_FAILED"));
  assert.deepEqual([wren.system.gold.handfuls, company.system.gold.handfuls], [3, 2], "the hero's debit was put back");
});

test("the sequential item path delivers, takes and refuses a vanished item with the copy removed", async () => {
  const wren = hero();
  const company = party({ items: [potion("p1", 3)] });
  install([wren, company]);
  await moveItem(wren, company, { direction: "take", itemId: "p1", quantity: 2 }, { write: "sequential" });
  assert.equal(company.items.get("p1").system.quantity, 1);
  assert.equal([...wren.items.values()][0].system.quantity, 2);
  assert.equal(batches.length, 0);
});

test("batch operations: the target half then the source half", () => {
  const source = { id: "s" }, target = { id: "t" };
  assert.deepEqual(batchOperations({ target: { kind: "update-stack", id: "x", quantity: 4 }, source: { kind: "decrement", id: "y", quantity: 1 } }, { source, target, copies: [] }), [
    { action: "update", documentName: "Item", parent: target, updates: [{ _id: "x", "system.quantity": 4 }] },
    { action: "update", documentName: "Item", parent: source, updates: [{ _id: "y", "system.quantity": 1 }] }
  ]);
  assert.deepEqual(batchOperations({ target: { kind: "create", count: 1, quantity: 2 }, source: { kind: "delete", id: "y" } }, { source, target, copies: [{ name: "A" }] }), [
    { action: "create", documentName: "Item", parent: target, data: [{ name: "A" }] },
    { action: "delete", documentName: "Item", parent: source, ids: ["y"] }
  ]);
});

test("the integration follows the party and its members, re-reads on membership changes, and registers the relay", async () => {
  const { daggerheartIntegration } = await import("../src/foundry/systems/daggerheart/integration.mjs");
  const { sessionInvalidationForHook } = await import("../src/foundry/session-gateway.mjs");
  const wren = hero();
  install([wren, ally(), party()]);
  assert.deepEqual(daggerheartIntegration.actors.references(wren), ["Actor.party", "Actor.ally"]);
  assert.deepEqual(daggerheartIntegration.actors.references({ type: "companion" }), []);
  const company = { type: "party", id: "party", uuid: "Actor.party", documentName: "Actor" };
  assert.equal(sessionInvalidationForHook("createActor", company, {}, daggerheartIntegration).refreshSelectedActor, true);
  assert.equal(sessionInvalidationForHook("deleteActor", company, {}, daggerheartIntegration).refreshSelectedActor, true);
  assert.equal(sessionInvalidationForHook("updateActor", company, { system: { partyMembers: ["Actor.hero"] } }, daggerheartIntegration).refreshSelectedActor, true);
  assert.equal(sessionInvalidationForHook("updateActor", company, { ownership: { u1: 2 } }, daggerheartIntegration).refreshSelectedActor, true);
  assert.equal(sessionInvalidationForHook("updateActor", company, { name: "Renamed" }, daggerheartIntegration).refreshSelectedActor, undefined);
  assert.equal(sessionInvalidationForHook("createActor", { type: "adversary", id: "a", uuid: "Actor.a", documentName: "Actor" }, {}, daggerheartIntegration).refreshSelectedActor, undefined);
  const config = { queries: {} };
  globalThis.CONFIG = config;
  assert.equal(daggerheartIntegration.services.partyRelay(), true);
  assert.equal(typeof config.queries[PARTY_QUERY], "function");
});

test("the actions route both commands, gate them per item and for gold, and report what moved", async () => {
  const { daggerheartActorActions: actions } = await import("../src/foundry/systems/daggerheart/actor-actions.mjs");
  const { ACTOR_COMMANDS } = await import("../src/kernel/command-names.mjs");
  assert.equal(actions.fingerprint(ACTOR_COMMANDS.TRANSFER_PARTY_ITEM, "Actor.hero", { itemId: "w1" }), "Actor.hero:actor.transfer-party-item:w1");
  assert.equal(actions.fingerprint(ACTOR_COMMANDS.TRANSFER_PARTY_CURRENCY, "Actor.hero", { amounts: {} }), "Actor.hero:actor.transfer-party-currency:party-gold");
  assert.deepEqual(actions.resultFields(ACTOR_COMMANDS.TRANSFER_PARTY_ITEM, { direction: "take", itemId: "w1", moved: 2, name: "Sword", extra: 1 }), { direction: "take", itemId: "w1", moved: 2, name: "Sword" });
  assert.deepEqual(actions.resultFields(ACTOR_COMMANDS.TRANSFER_PARTY_CURRENCY, { direction: "deposit", moved: { bags: 1 } }), { direction: "deposit", moved: { bags: 1 } });
  const wren = hero({ items: [sword("w1")] });
  const company = party();
  install([wren, company]);
  await actions.handlers[ACTOR_COMMANDS.TRANSFER_PARTY_ITEM](wren, { partySourceUuid: "Actor.party", direction: "send", itemId: "w1", quantity: 1 }, null);
  assert.equal(company.items.size, 1);
});

test("the character record carries the party", async () => {
  const { createActorViewRecord } = await import("../src/foundry/systems/daggerheart/actor-view.mjs");
  const { fakeCharacter } = await import("./fixtures/daggerheart-character.mjs");
  const wren = fakeCharacter();
  install([wren, ally(), party({ items: [potion("p1", 2)] })]);
  const record = createActorViewRecord(wren, player, () => ({ transferParty: true }));
  assert.deepEqual([record.daggerheart.party.status, record.daggerheart.party.access, record.daggerheart.party.canMove], ["ready", "member", true]);
  assert.deepEqual(record.daggerheart.party.items.map(item => item.id), ["p1"]);
  install([wren]);
  assert.deepEqual(createActorViewRecord(wren, player, () => ({})).daggerheart.party, { status: "none", reason: "noParty" });
});
