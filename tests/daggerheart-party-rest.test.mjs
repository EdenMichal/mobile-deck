// A GM's party rest on a player's phone: Mobile Deck's rest prompt for a character the player owns,
// the system's own Downtime dialog in every other case. Run: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { createScope } from "./fixtures/fake-dom.mjs";
import { fakeCharacter, fakeGame, fakeHomebrew } from "./fixtures/daggerheart-character.mjs";
import { createDaggerheartPartyRest } from "../src/foundry/systems/daggerheart/party-rest.mjs";

const REST_MOVES = { shortRest: { nrChoices: 2, moves: { nap: { name: "Nap", actions: [] } } }, longRest: { nrChoices: 2, moves: { sleep: { name: "Sleep", actions: [] } } } };

function setup({ version = "2.2.1", isGM = false, active = true, owner = true, withParty = true } = {}) {
  const log = [];
  const actor = fakeCharacter({ log });
  actor.isOwner = owner;
  actor.system.bonuses = { rest: { shortRest: { shortMoves: 0, longMoves: 0 }, longRest: { shortMoves: 0, longMoves: 0 } } };
  const game = fakeGame({ actors: [actor], isGM, homebrew: { ...fakeHomebrew(), restMoves: REST_MOVES } });
  class Downtime { static async takeDowntime() {} }
  const Party = { downtimeMoveQuery(data) { log.push({ native: data, self: this === Party }); } };
  game.system = { id: "daggerheart", version, api: { applications: { dialogs: { Downtime }, sheets: { actors: withParty ? { Party } : {} } } } };
  globalThis.game = game;
  const prompts = [];
  const taken = [];
  const gateway = createDaggerheartPartyRest({
    getGame: () => game, isActive: () => active,
    prompt: async (request) => { prompts.push(request); return true; },
    resolveUuid: async (uuid) => (uuid === actor.uuid ? actor : null),
    take: async (subject, payload, context) => { taken.push({ subject, payload, context }); return { type: payload.type, moves: [] }; }
  });
  return { actor, log, Party, prompts, taken, gateway, scope: createScope() };
}

test("an owned character's party rest shows Mobile Deck's rest prompt, which takes the rest", async () => {
  const { gateway, scope, Party, prompts, taken, log, actor } = setup();
  assert.equal(gateway.install(scope), true);
  await Party.downtimeMoveQuery({ actorId: actor.uuid, downtimeType: "longRest" });
  assert.deepEqual(log, []);
  assert.equal(prompts.length, 1);
  assert.deepEqual([prompts[0].kind, prompts[0].type, prompts[0].actorName], ["daggerheart-rest", "long", "Wren"]);
  assert.deepEqual(prompts[0].rest.long.moves.map((move) => move.key), ["sleep"]);
  await prompts[0].take({ type: "long", moves: [] });
  assert.deepEqual(taken, [{ subject: actor, payload: { type: "long", moves: [] }, context: null }]);
});

test("the system's dialog opens for a GM, another owner's character, an unknown rest or Mobile Deck hidden", async () => {
  for (const [options, data] of [
    [{ isGM: true }, { downtimeType: "shortRest" }],
    [{ owner: false }, { downtimeType: "shortRest" }],
    [{ active: false }, { downtimeType: "shortRest" }],
    [{}, { downtimeType: "nap" }],
    [{}, { downtimeType: "shortRest", actorId: "Actor.gone" }]
  ]) {
    const { gateway, scope, Party, prompts, log, actor } = setup(options);
    gateway.install(scope);
    const payload = { actorId: actor.uuid, ...data };
    await Party.downtimeMoveQuery(payload);
    assert.deepEqual([prompts.length, log], [0, [{ native: payload, self: true }]], JSON.stringify(options));
  }
});

test("it wraps only a 2.2 system that has the handler, and puts the original back with its scope", async () => {
  assert.equal(setup({ version: "2.3.0" }).gateway.install(createScope()), false);
  assert.equal(setup({ withParty: false }).gateway.install(createScope()), false);
  const { gateway, scope, Party } = setup();
  const original = Party.downtimeMoveQuery;
  gateway.install(scope);
  assert.notEqual(Party.downtimeMoveQuery, original);
  scope.dispose();
  assert.equal(Party.downtimeMoveQuery, original);
});

test("the switch turns the wrap off", () => {
  const { Party } = setup();
  const original = Party.downtimeMoveQuery;
  const off = createDaggerheartPartyRest({ getGame: () => game, enabled: false });
  assert.equal(off.install(createScope()), false);
  assert.equal(Party.downtimeMoveQuery, original);
});
