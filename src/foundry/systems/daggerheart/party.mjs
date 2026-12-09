/** The Daggerheart party: the system's own `party` actor as the shared stash, its gold and its members.
 * Storage is the party's own items and `system.gold`, so the desktop party sheet shows the same stash.
 *
 * Nobody owns a party by default (the system sets no ownership, Foundry's default is None), so a
 * character's membership is what lets its owner move things. The writes run on the active GM's client
 * through the neutral relay (../../party-relay.mjs), one at a time per party. A player with Owner on
 * the party writes from their own client when no GM is online. The system's DhGMUpdate socket is never
 * used: it applies any update anyone sends.
 *
 * Paths follow Foundryborne 2.2.1: module/data/actor/party.mjs (partyMembers, gold),
 * module/applications/sheets/api/base-actor.mjs (#transferItem), module/data/fields/actorField.mjs (GoldField). */
import { localizeFoundry } from "../../localization.mjs";
import { actorSourceUuid, resolveActorSource } from "../../character-source.mjs";
import { identifier } from "../../command-support.mjs";
import { MODULE_ID } from "../../preferences.mjs";
import { answerSafely, registerRelay, relay, relayError } from "../../party-relay.mjs";
import { createKeyedQueue, planCurrencyTransfer } from "../../../kernel/party-stash-rules.mjs";
import {
  PARTY_ITEM_TYPES, STACKS, chooseDaggerheartParty, findStack, goldText, isPartyItemType, partyAccessFor, planTransferBatch
} from "../../../kernel/daggerheart-party-rules.mjs";
import { collectionValues, currencyDenominations, currencyTitle, damageFormula, isCharacter, label, number, resourceState, text } from "./system-data.mjs";

const PREFIX = "VEMOBILE.DAGGERHEART.Party";
const t = (key, fallback, data) => localizeFoundry(`${PREFIX}.${key}`, fallback, data);
const partyError = (code, key, fallback, data = {}, cause) => relayError(PREFIX, code, key, fallback, data, cause);
// dev-install rewrites MODULE_ID, so the dev copy registers "mobile-deck-dev.daggerheartParty".
export const PARTY_QUERY = `${MODULE_ID}.daggerheartParty`;

/** How each move writes. QA can switch a path here without touching anything else.
 * gold "sequential": credit, re-read, debit, undo the credit on failure. "single": one
 *   Actor.updateDocuments call for both actors. It is not all or nothing: live in Foundry 14, an update
 *   one actor's hook vetoes or its validation rejects is dropped without an error and the other lands.
 *   Both paths check each write landed (a dropped update resolves to nothing) and undo the other half.
 * item "batch": one foundry.documents.modifyBatch, which was all or nothing in the live spike.
 *   "sequential": deliver, take from the source, undo the delivery on failure. */
export const PARTY_WRITES = Object.seal({ gold: "sequential", item: "batch" });

const queue = createKeyedQueue();
const CONDITIONS = Object.freeze(["vulnerable", "hidden", "restrained"]);
const CONDITION_FALLBACKS = Object.freeze({ vulnerable: "Vulnerable", hidden: "Hidden", restrained: "Restrained" });
// Most to least final, as on the character sheet.
const DEFEATED_STATUSES = Object.freeze(["dead", "unconscious", "defeated", "deathMove"]);
const MEMBER_TYPES = Object.freeze(["character", "companion", "adversary"]);
const TYPE_FALLBACKS = Object.freeze({ weapon: "Weapon", armor: "Armor", consumable: "Consumable", loot: "Loot" });
const TRAIT_FALLBACKS = Object.freeze({ agility: "Agility", strength: "Strength", finesse: "Finesse", instinct: "Instinct", presence: "Presence", knowledge: "Knowledge" });
const RANGE_FALLBACKS = Object.freeze({ self: "Self", melee: "Melee", veryClose: "Very Close", close: "Close", far: "Far", veryFar: "Very Far" });

/**
 * @typedef {object} DaggerheartParty
 * @property {"none" | "ready"} status      "none": no party to show; `reason` says why.
 * @property {"" | "notMember" | "noParty"} reason
 * @property {string} sourceUuid
 * @property {string} name
 * @property {string} img
 * @property {"member" | "owner" | "observer"} access
 * @property {boolean} canMove              access is member or owner, and capabilities.transferParty.
 * @property {boolean} partyOwner           This user has Owner on the party: moves still work with no GM.
 * @property {boolean} needsGm              Moves go through the GM (canMove without Owner on the party).
 * @property {boolean} gmOnline             An active GM was connected when the record was built.
 * @property {{ title: string, denominations: { key: string, label: string, icon: string, value: number }[] }} gold
 * @property {DaggerheartPartyItem[]} items  Weapons, armor, consumables, loot, each by name.
 * @property {DaggerheartPartyMember[]} members  In the party's own order.
 *
 * @typedef {object} DaggerheartPartyItem
 * @property {string} id
 * @property {string} name
 * @property {string} img
 * @property {"weapon" | "armor" | "consumable" | "loot"} type
 * @property {string} typeLabel
 * @property {number} quantity
 * @property {string} summary   Weapon "Finesse · Far · d6+3", armor "Score 4 · Thresholds 7 / 15", else "".
 *
 * @typedef {object} DaggerheartPartyMember
 * @property {string} sourceUuid
 * @property {string} name
 * @property {string} img
 * @property {"character" | "companion" | "adversary"} type
 * @property {boolean} yours        This user owns the member.
 * @property {boolean} current      The character this sheet shows.
 * @property {boolean} selectable   A character this user may open in Mobile Deck.
 * @property {string} subtitle      "Community Ancestry · Subclass Class", "" when any part is missing.
 * @property {number} level         0 when the actor has none.
 * @property {{ hitPoints, stress, hope, armor } | null} resources   `{ value, max }` or null each. null for an adversary.
 * @property {number | null} evasion
 * @property {{ major: number, severe: number } | null} thresholds
 * @property {"" | "deathMove" | "unconscious" | "dead" | "defeated"} state
 * @property {string[]} conditions  Labels of Vulnerable, Hidden and Restrained when on.
 */

/** Register the GM-side handler. Every client registers; only the active GM is ever asked. */
export function registerDaggerheartPartyRelay({ config = globalThis.CONFIG } = {}) {
  return registerRelay(PARTY_QUERY, (data, user) => answerDaggerheartParty(data, user), { config });
}

/** Every party actor in world order. */
export function partyActors(game = globalThis.game) {
  try { return collectionValues(game?.actors).filter(actor => actor?.type === "party"); } catch { return []; }
}

/** The party's member UUIDs from its stored source, so a member this client cannot resolve still counts. */
export function memberUuids(party) {
  const stored = party?._source?.system?.partyMembers;
  const list = Array.isArray(stored) ? stored : collectionValues(party?.system?.partyMembers);
  return list.map(entry => typeof entry === "string" ? entry : text(entry?.uuid)).filter(Boolean);
}

/** The party this character's sheet shows, and whether the character is in it, or null. */
export function findParty(character, { game = globalThis.game, user = game?.user } = {}) {
  if (!isCharacter(character)) return null;
  const parties = partyActors(game);
  if (!parties.length) return null;
  const candidates = parties.map(actor => ({ actor, uuid: actorSourceUuid(actor), memberUuids: memberUuids(actor), level: levelOf(actor, user) }));
  const chosen = chooseDaggerheartParty(candidates, { activeUuid: activePartyUuid(game), characterUuid: actorSourceUuid(character) });
  return chosen ? { party: chosen.party.actor, member: chosen.member } : null;
}

/** What the selected character's snapshot depends on: the party, so a stash change refreshes it, and
 * the other members, so their Hit Points and Stress follow. */
export function partyReferenceUuids(character, game = globalThis.game) {
  try {
    const found = findParty(character, { game });
    if (!found) return [];
    const self = actorSourceUuid(character);
    return [actorSourceUuid(found.party), ...memberUuids(found.party).filter(uuid => uuid !== self)];
  } catch { return []; }
}

/** The party record for a character's sheet (`record.daggerheart.party`). */
export function partyViewRecord(character, { user = globalThis.game?.user, game = globalThis.game, capabilities = null } = {}) {
  if (!isCharacter(character)) return null;
  let found = null;
  try { found = findParty(character, { game, user }); } catch { found = null; }
  const none = reason => Object.freeze({ status: "none", reason });
  if (!found) return none(partyActors(game).length ? "notMember" : "noParty");
  const { party, member } = found;
  const partyLevel = levelOf(party, user);
  const access = partyAccessFor({ member, ownsCharacter: permitted(character, user, "OWNER"), partyLevel });
  if (access === "none") return none("notMember");
  const canMove = ["member", "owner"].includes(access) && capabilities?.transferParty === true;
  const partyOwner = partyLevel === "owner";
  const currentUuid = actorSourceUuid(character);
  return Object.freeze({
    status: "ready",
    reason: "",
    sourceUuid: actorSourceUuid(party),
    name: text(party.name),
    img: text(party.img),
    access,
    canMove,
    partyOwner,
    needsGm: canMove && !partyOwner,
    gmOnline: Boolean(game?.users?.activeGM),
    gold: Object.freeze({
      title: currencyTitle(game),
      denominations: Object.freeze(currencyDenominations(game).map(coin => Object.freeze({ ...coin, value: Math.max(0, Math.trunc(number(party.system?.gold?.[coin.key]))) })))
    }),
    items: Object.freeze(collectionValues(party.items).filter(item => isPartyItemType(item?.type)).map(partyItemRecord)
      .sort((a, b) => PARTY_ITEM_TYPES.indexOf(a.type) - PARTY_ITEM_TYPES.indexOf(b.type) || a.name.localeCompare(b.name))),
    members: Object.freeze(memberUuids(party).map(uuid => resolveMember(uuid, game)).filter(Boolean)
      .map(actor => memberRecord(actor, { user, currentUuid })))
  });
}

/** ACTOR_COMMANDS.TRANSFER_PARTY_ITEM: `{ partySourceUuid, direction: "take" | "send", itemId, quantity }`. */
export async function transferPartyItem(actor, payload, context) {
  if (!["take", "send"].includes(payload?.direction)) throw partyError("INVALID_INPUT", "Errors.Direction", "Choose whether to take or send the item.");
  return requestMove(actor, { kind: "item", partySourceUuid: String(payload.partySourceUuid ?? ""), direction: payload.direction,
    itemId: identifier(payload.itemId, "itemId"), quantity: payload.quantity }, context);
}

/** ACTOR_COMMANDS.TRANSFER_PARTY_CURRENCY: `{ partySourceUuid, direction: "deposit" | "withdraw", amounts: { handfuls: 2, ... } }`.
 * Each denomination moves as stored; nothing is converted. */
export async function transferPartyGold(actor, payload, context) {
  if (!["deposit", "withdraw"].includes(payload?.direction)) throw partyError("INVALID_INPUT", "Errors.GoldDirection", "Choose whether to deposit or withdraw.");
  const amounts = payload.amounts && typeof payload.amounts === "object" && !Array.isArray(payload.amounts) ? { ...payload.amounts } : payload.amounts;
  return requestMove(actor, { kind: "gold", partySourceUuid: String(payload.partySourceUuid ?? ""), direction: payload.direction, amounts }, context);
}

// Player side: a fast local refusal, then the move on the GM's client, or here for a party Owner with no GM.
async function requestMove(actor, request, context) {
  const game = globalThis.game;
  const user = game?.user;
  if (!isCharacter(actor)) throw partyError("CAPABILITY_UNAVAILABLE", "Errors.CharacterOnly", "Only player characters can use the party.");
  const party = resolveParty(request.partySourceUuid, game);
  if (!party || !permitted(party, user, "OBSERVER") && !memberUuids(party).includes(actorSourceUuid(actor))) {
    throw partyError("TARGET_MISSING", "Errors.PartyMissing", "The party is no longer available.");
  }
  const partyOwner = permitted(party, user, "OWNER");
  if (!partyOwner && !memberUuids(party).includes(actorSourceUuid(actor))) {
    throw partyError("FORBIDDEN", "Errors.NotMember", "Ask your GM to add {actor} to {party}.", { actor: actor.name, party: party.name });
  }
  context?.assertCurrent?.();
  const data = { ...request, actorSourceUuid: actorSourceUuid(actor) };
  return relay(PARTY_QUERY, data, {
    game,
    answerHere: request => answerDaggerheartParty(request, user, { game }),
    offline: partyOwner ? () => answerDaggerheartParty(data, user, { game, local: true }) : null,
    errors: {
      offline: () => partyError("GM_OFFLINE", "Errors.NoGm", "Moving things needs a GM online."),
      failed: cause => partyError("RELAY_FAILED", "Errors.Relay", "The GM's client did not answer. Check the party before trying again.", {}, cause)
    }
  });
}

/** Run one move after re-checking who asked: on the GM's client, or (`local`) on a party Owner's own
 * client while no GM is online. Always resolves to a plain answer for the relay. */
export async function answerDaggerheartParty(data, requester, { game = globalThis.game, local = false } = {}) {
  return answerSafely(async () => {
    if (!local && game?.user?.isGM !== true) throw partyError("FORBIDDEN", "Errors.NotGm", "Only a GM's client can move party things.");
    const character = resolveActor(data?.actorSourceUuid, game);
    const party = resolveParty(data?.partySourceUuid, game);
    authorizeRequester(requester, character, party, { local });
    const run = data.kind === "gold" ? () => moveGold(character, party, data, { game }) : () => moveItem(character, party, data);
    return queue.run(actorSourceUuid(party), run);
  }, { key: `${PREFIX}.Errors.MoveFailed`, fallback: "The move could not be finished: {reason}" });
}

/** The asking user must own the character, and the character must be in the party or the user must
 * own the party. A local write (no GM) also needs Owner on the party, since the user writes it. */
export function authorizeRequester(requester, character, party, { local = false } = {}) {
  if (!requester) throw partyError("FORBIDDEN", "Errors.NoUser", "The move did not say who asked for it.");
  if (!isCharacter(character)) throw partyError("CAPABILITY_UNAVAILABLE", "Errors.CharacterOnly", "Only player characters can use the party.");
  if (!permitted(character, requester, "OWNER")) throw partyError("FORBIDDEN", "Errors.NotCharacterOwner", "You no longer own {actor}.", { actor: character.name });
  if (party?.type !== "party") throw partyError("TARGET_MISSING", "Errors.PartyMissing", "The party is no longer available.");
  const owner = permitted(party, requester, "OWNER");
  if (local && !owner) throw partyError("GM_OFFLINE", "Errors.NoGm", "Moving things needs a GM online.");
  if (!owner && !memberUuids(party).includes(actorSourceUuid(character))) {
    throw partyError("FORBIDDEN", "Errors.NotMember", "Ask your GM to add {actor} to {party}.", { actor: character.name, party: party.name });
  }
}

/** Move one item, or part of a stack, between the character and the party. */
export async function moveItem(character, party, data, { write = PARTY_WRITES.item } = {}) {
  const take = data.direction === "take";
  const [source, target] = take ? [party, character] : [character, party];
  const item = source.items?.get?.(data.itemId) ?? null;
  if (!item) throw goneError(source);
  if (!isPartyItemType(item.type)) throw partyError("CAPABILITY_UNAVAILABLE", "Errors.NotInventory", "Only weapons, armor, consumables and loot go in the party.");
  const stacks = STACKS[target.type]?.includes(item.type);
  const stackId = stacks ? findStack(stackKey(item), collectionValues(target.items).filter(entry => entry !== item).map(stackKey)) : null;
  const stack = stackId ? target.items.get(stackId) : null;
  const plan = itemPlan(planTransferBatch({
    itemId: String(item.id), type: item.type, available: Number(item.system?.quantity), requested: data.quantity, targetType: target.type,
    stack: stack ? { id: String(stack.id), quantity: number(stack.system?.quantity) } : null
  }), item);
  // Unequip on the character first, so the system takes off what the item attached (attachableItem.mjs).
  if (!take && item.system?.equipped === true && typeof item.update === "function") await item.update({ "system.equipped": false });
  const copies = plan.target.kind === "create" ? Array.from({ length: plan.target.count }, () => transferCopy(item, plan.target.quantity)) : [];
  if (write === "sequential") await writeItemSequentially(plan, { source, target, item, copies });
  else await writeItemBatch(plan, { source, target, copies });
  await postNote(character, t(take ? "Chat.Took" : "Chat.Sent", take ? "{actor} took {quantity} {item} from {party}." : "{actor} put {quantity} {item} in {party}.", {
    actor: character.name, quantity: plan.moved, item: item.name, party: party.name
  }));
  return Object.freeze({ direction: data.direction, itemId: String(item.id), moved: plan.moved, name: String(item.name ?? "") });
}

/** The modifyBatch operations for a planned move: the target half, then the source half.
 * Shape as Foundry v14's batched database operations: `{ action, documentName, parent, data | updates | ids }`. */
export function batchOperations(plan, { source, target, copies }) {
  const targetOp = plan.target.kind === "update-stack"
    ? { action: "update", documentName: "Item", parent: target, updates: [{ _id: plan.target.id, "system.quantity": plan.target.quantity }] }
    : { action: "create", documentName: "Item", parent: target, data: copies };
  const sourceOp = plan.source.kind === "delete"
    ? { action: "delete", documentName: "Item", parent: source, ids: [plan.source.id] }
    : { action: "update", documentName: "Item", parent: source, updates: [{ _id: plan.source.id, "system.quantity": plan.source.quantity }] };
  return [targetOp, sourceOp];
}

// One batch: all or nothing, so no undo. A missing source item, however the server words it, is "no longer in".
async function writeItemBatch(plan, { source, target, copies }) {
  const modifyBatch = globalThis.foundry?.documents?.modifyBatch;
  if (typeof modifyBatch !== "function") return writeItemSequentially(plan, { source, target, item: source.items.get(plan.source.id), copies });
  try {
    await modifyBatch(batchOperations(plan, { source, target, copies }));
  } catch (error) {
    if (!source.items?.get?.(plan.source.id)) throw goneError(source, error);
    throw error;
  }
}

// Fallback: deliver, then take from the source, and undo the delivery if the take fails.
async function writeItemSequentially(plan, { source, target, item, copies }) {
  let delivered;
  if (plan.target.kind === "update-stack") {
    const stack = target.items.get(plan.target.id);
    const before = number(stack.system?.quantity);
    await stack.update({ "system.quantity": plan.target.quantity });
    delivered = async () => { const current = target.items?.get?.(plan.target.id); if (current) await current.update({ "system.quantity": before }); };
  } else {
    const created = await target.createEmbeddedDocuments("Item", copies);
    const ids = Array.from(created ?? [], entry => String(entry?.id ?? entry?._id ?? "")).filter(Boolean);
    delivered = async () => { const present = ids.filter(id => target.items?.get?.(id)); if (present.length) await target.deleteEmbeddedDocuments("Item", present); };
  }
  try {
    const current = source.items?.get?.(plan.source.id);
    if (!current) throw goneError(source);
    if (plan.source.kind === "delete") await source.deleteEmbeddedDocuments("Item", [plan.source.id]);
    else await current.update({ "system.quantity": plan.source.quantity });
  } catch (error) {
    try { await delivered(); } catch (undoError) {
      console.error("Mobile Deck | Daggerheart party copy could not be removed", undoError);
      throw partyError("RESTORE_FAILED", "Errors.ItemDoubled", "{item} reached {target} but could not be taken out of {source}. Tell your GM so one copy can be removed.", {
        item: item?.name, target: target.name, source: source.name }, error);
    }
    if (!source.items?.get?.(plan.source.id)) throw goneError(source, error);
    throw error;
  }
}

/** Move gold between the character and the party, denomination by denomination. */
export async function moveGold(character, party, data, { game = globalThis.game, write = PARTY_WRITES.gold } = {}) {
  const withdraw = data.direction === "withdraw";
  const [source, target] = withdraw ? [party, character] : [character, party];
  const coins = currencyDenominations(game);
  if (!coins.length || !source.system?.gold || !target.system?.gold) throw partyError("CAPABILITY_UNAVAILABLE", "Errors.NoGold", "There is no gold to move here.");
  const keys = coins.map(coin => coin.key);
  const moved = goldPlan(planCurrencyTransfer(source.system.gold, target.system.gold, data.amounts, keys), source, coins).moved;
  const changes = (actor, sign) => Object.fromEntries(Object.keys(moved).map(key => [`system.gold.${key}`, wholeNumber(actor.system.gold?.[key]) + sign * moved[key]]));
  const ActorClass = globalThis.Actor?.implementation ?? globalThis.CONFIG?.Actor?.documentClass;
  const single = write === "single" && typeof ActorClass?.updateDocuments === "function" && !source.isToken && !target.isToken;
  if (single) await writeGoldOnce(ActorClass, source, target, changes);
  else await writeGoldSequentially(source, target, moved, changes, coins);
  await postNote(character, t(withdraw ? "Chat.Withdrew" : "Chat.Deposited", withdraw ? "{actor} took {gold} from {party}." : "{actor} put {gold} in {party}.", {
    actor: character.name, gold: goldText(moved, coins), party: party.name
  }));
  return Object.freeze({ direction: data.direction, moved: Object.freeze(moved) });
}

// Credit the target, re-read the source, debit it; undo the credit on failure (the dnd5e path).
async function writeGoldSequentially(source, target, moved, changes, coins) {
  await updateGold(target, changes(target, 1));
  try {
    goldPlan(planCurrencyTransfer(source.system.gold, {}, moved, coins.map(coin => coin.key)), source, coins);
    await updateGold(source, changes(source, -1));
  } catch (error) {
    try { await updateGold(target, changes(target, -1)); } catch (undoError) {
      console.error("Mobile Deck | Daggerheart party gold could not be taken back", undoError);
      throw partyError("RESTORE_FAILED", "Errors.GoldDoubled", "{gold} reached {target} but could not be taken from {source}. Tell your GM.", {
        gold: goldText(moved, coins), target: target.name, source: source.name }, error);
    }
    throw error;
  }
}

// One call for both actors. Foundry applies each update on its own, so put back the half that landed
// when the other was dropped.
async function writeGoldOnce(ActorClass, source, target, changes) {
  const updated = await ActorClass.updateDocuments([{ _id: source.id, ...changes(source, -1) }, { _id: target.id, ...changes(target, 1) }]);
  const landed = new Set(Array.from(updated ?? [], actor => String(actor?.id ?? actor?._id ?? "")));
  const dropped = [source, target].find(actor => !landed.has(String(actor.id)));
  if (!dropped) return;
  const sign = actor => actor === source ? 1 : -1;
  for (const actor of [source, target].filter(entry => landed.has(String(entry.id)))) {
    try { await updateGold(actor, changes(actor, sign(actor))); } catch (undoError) { console.error("Mobile Deck | Daggerheart party gold could not be put back", undoError); }
  }
  throw goldWriteError(dropped);
}

// Foundry resolves an update that a hook vetoes or validation rejects to nothing, without an error.
// Every gold write changes a value, so nothing back means it did not land.
async function updateGold(actor, changes) {
  if (!await actor.update(changes)) throw goldWriteError(actor);
}

function goldWriteError(actor) {
  return partyError("COMMAND_FAILED", "Errors.GoldWrite", "The gold in {actor} could not be changed.", { actor: actor.name });
}

function goldPlan(plan, source, coins) {
  if (plan.ok) return plan;
  if (plan.code === "INSUFFICIENT") {
    const coin = coins.find(entry => entry.key === plan.denomination);
    const denomination = (coin?.label ?? plan.denomination).toLocaleLowerCase();
    // goldText says "1 handful", not "1 handfuls"; it leaves out zero amounts.
    const amount = plan.available > 0 ? goldText({ [plan.denomination]: plan.available }, coins) : `0 ${denomination}`;
    throw partyError("STALE_STATE", "Errors.NotEnoughGold", "{source} only has {amount}.", { source: source.name, amount, available: plan.available, denomination });
  }
  if (plan.code === "EMPTY") throw partyError("INVALID_INPUT", "Errors.NoAmount", "Enter how much gold to move.");
  throw partyError("INVALID_INPUT", "Errors.GoldAmount", "Gold amounts must be whole numbers of 0 or more.");
}

function itemPlan(plan, item) {
  if (plan.ok) return plan;
  if (plan.code === "INSUFFICIENT") throw partyError("STALE_STATE", "Errors.NotEnough", "Only {available} {item} left. Someone may have just taken some.", { available: plan.available, item: item.name });
  if (plan.code === "NOT_INVENTORY") throw partyError("CAPABILITY_UNAVAILABLE", "Errors.NotInventory", "Only weapons, armor, consumables and loot go in the party.");
  throw partyError("INVALID_INPUT", "Errors.Quantity", "Choose how many to move (at least 1).");
}

function goneError(source, cause) {
  return partyError("STALE_STATE", "Errors.Gone", "That item is no longer in {source}. Someone may have just moved it.", { source: source.name }, cause);
}

// The moved copy: the item's own data, a new id, the moved quantity, never equipped.
function transferCopy(item, quantity) {
  const copy = typeof item.toObject === "function" ? item.toObject() : structuredClone({ name: item.name, type: item.type, img: item.img, system: item.system });
  delete copy._id;
  copy.system = { ...(copy.system ?? {}), quantity };
  if (["weapon", "armor"].includes(item.type) || Object.hasOwn(copy.system, "equipped")) copy.system.equipped = false;
  return copy;
}

// Plain stacking identity (sameStack in the rules).
function stackKey(item) {
  return { id: String(item?.id ?? ""), type: String(item?.type ?? ""), name: String(item?.name ?? ""),
    sourceId: item?._stats?.compendiumSource ?? null, description: item?.system?.description ?? "" };
}

// Post the public table note. A failed note never undoes a finished move.
async function postNote(actor, message) {
  const Message = globalThis.ChatMessage?.implementation ?? globalThis.ChatMessage;
  if (typeof Message?.create !== "function") return;
  try {
    await Message.create({ speaker: Message.getSpeaker?.({ actor }) ?? { alias: actor.name }, content: `<p class="ve-party-note">${escapeHtml(message)}</p>` });
  } catch (error) {
    console.warn("Mobile Deck | Daggerheart party chat note failed", error);
  }
}

function partyItemRecord(item) {
  const system = item.system ?? {};
  const quantity = Number(system.quantity);
  return Object.freeze({
    id: text(item.id), name: text(item.name), img: text(item.img), type: text(item.type),
    typeLabel: label(`TYPES.Item.${item.type}`, TYPE_FALLBACKS[item.type] ?? text(item.type)),
    quantity: Number.isFinite(quantity) ? Math.max(0, Math.trunc(quantity)) : 1,
    summary: itemSummary(item)
  });
}

// Weapon: trait, range and damage dice. Armor: score and base thresholds.
function itemSummary(item) {
  const system = item.system ?? {};
  if (item.type === "armor") {
    return t("ArmorSummary", "Score {score} · Thresholds {major} / {severe}", {
      score: Math.max(0, Math.trunc(number(system.armor?.max))), major: number(system.baseThresholds?.major), severe: number(system.baseThresholds?.severe) });
  }
  if (item.type !== "weapon") return "";
  const attack = system.attack ?? {};
  const trait = text(system.rules?.attack?.roll?.trait ?? attack.roll?.trait);
  const range = text(attack.range);
  const value = attack.damage?.parts?.hitPoints?.value ?? collectionValues(attack.damage?.parts).find(part => part?.value)?.value ?? null;
  // Written as the character sheet writes it; with no wielder, proficiency counts as 1.
  const damage = damageFormula(value, null);
  return [
    trait ? label(`DAGGERHEART.CONFIG.Traits.${trait}.name`, TRAIT_FALLBACKS[trait] ?? trait) : "",
    range ? label(`DAGGERHEART.CONFIG.Range.${range}.name`, RANGE_FALLBACKS[range] ?? range) : "",
    damage
  ].filter(Boolean).join(" · ");
}

function memberRecord(actor, { user, currentUuid }) {
  const type = text(actor.type);
  const sourceUuid = actorSourceUuid(actor);
  const base = { sourceUuid, name: text(actor.name), img: text(actor.img), type, yours: permitted(actor, user, "OWNER"), current: sourceUuid === currentUuid,
    selectable: type === "character" && permitted(actor, user, "OBSERVER") };
  // An adversary in a party shows its name and portrait only.
  if (type === "adversary") return Object.freeze({ ...base, subtitle: "", level: 0, resources: null, evasion: null, thresholds: null, state: "", conditions: Object.freeze([]) });
  const system = actor.system ?? {};
  const statuses = collectionValues(actor.statuses).map(status => text(status));
  const resource = key => { const state = resourceState(actor, key); return state ? Object.freeze({ value: state.value, max: state.max }) : null; };
  const thresholds = system.damageThresholds;
  return Object.freeze({
    ...base,
    subtitle: type === "character" ? memberSubtitle(actor) : "",
    level: Math.max(0, Math.trunc(number(system.levelData?.level?.current))),
    resources: Object.freeze({ hitPoints: resource("hitPoints"), stress: resource("stress"), hope: resource("hope"), armor: type === "character" ? resource("armor") : null }),
    evasion: system.evasion === undefined || system.evasion === null ? null : number(system.evasion),
    thresholds: thresholds && typeof thresholds === "object" ? Object.freeze({ major: number(thresholds.major), severe: number(thresholds.severe) }) : null,
    state: DEFEATED_STATUSES.find(status => statuses.includes(status)) ?? "",
    conditions: Object.freeze(CONDITIONS.filter(id => statuses.includes(id)).map(id => label(`DAGGERHEART.CONFIG.Condition.${id}.name`, CONDITION_FALLBACKS[id])))
  });
}

// The system's party sheet subtitle: "Community Ancestry · Subclass Class", shown only when complete.
function memberSubtitle(actor) {
  const items = collectionValues(actor.items);
  const find = type => items.find(item => item?.type === type && item.system?.isMulticlass !== true);
  const [community, ancestry, subclass, primary] = ["community", "ancestry", "subclass", "class"].map(type => text(find(type)?.name));
  if (![community, ancestry, subclass, primary].every(Boolean)) return "";
  return `${community} ${ancestry} · ${subclass} ${primary}`;
}

function resolveMember(uuid, game) {
  const actor = resolveActor(uuid, game);
  return actor && MEMBER_TYPES.includes(actor.type) ? actor : null;
}

function resolveActor(uuid, game) {
  try { return resolveActorSource(String(uuid ?? ""), { game }); } catch { return null; }
}

function resolveParty(uuid, game) {
  const party = resolveActor(uuid, game);
  return party?.type === "party" ? party : null;
}

// The world setting ActiveParty, through the system's own getter.
function activePartyUuid(game) {
  try {
    const party = game?.actors?.party;
    return party?.type === "party" ? actorSourceUuid(party) : "";
  } catch { return ""; }
}

// This user's permission on a party: owner, observer, limited or none.
function levelOf(actor, user) {
  if (permitted(actor, user, "OWNER")) return "owner";
  if (permitted(actor, user, "OBSERVER")) return "observer";
  return permitted(actor, user, "LIMITED") ? "limited" : "none";
}

// Fail closed when Foundry cannot confirm the permission.
function permitted(actor, user, level) {
  if (!actor || !user) return false;
  try { return Boolean(actor.testUserPermission?.(user, level) ?? false); } catch { return false; }
}

function wholeNumber(value) {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : 0;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
}
