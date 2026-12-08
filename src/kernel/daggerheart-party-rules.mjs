/** Pure rules for the Daggerheart party (the system's own `party` actor as a shared stash).
 * No Foundry globals here: the gateway in foundry/systems/daggerheart/party.mjs reads documents
 * and passes plain values. Stacking follows Foundryborne 2.2.1 (base-actor.mjs#transferItem,
 * helpers/utils.mjs itemIsIdentical, each actor type's metadata.quantifiable). */
import { planItemMove } from "./party-stash-rules.mjs";

export const PARTY_ITEM_TYPES = Object.freeze(["weapon", "armor", "consumable", "loot"]);
/** Types each actor type stacks (the system's metadata.quantifiable). */
export const STACKS = Object.freeze({ party: PARTY_ITEM_TYPES, character: Object.freeze(["consumable", "loot"]) });
// The system's default denomination labels, with their singular for "1 bag".
const DEFAULT_SINGULAR = Object.freeze({ coins: "coin", handfuls: "handful", bags: "bag", chests: "chest" });

/** The only item types a party holds and Mobile Deck moves. */
export function isPartyItemType(type) {
  return PARTY_ITEM_TYPES.includes(String(type ?? ""));
}

/** Pick the party for a character. Candidates are plain `{ uuid, memberUuids, level }` records in world
 * order, `level` being this user's permission on that party (owner, observer, limited or none).
 * 1. The active party, if it lists the character. 2. The first party that lists it.
 * 3. The active party, if this user may at least observe it. 4. None.
 * @returns {{ party: object, member: boolean } | null} */
export function chooseDaggerheartParty(candidates, { activeUuid = "", characterUuid = "" } = {}) {
  const list = (candidates ?? []).filter(Boolean);
  const active = activeUuid ? list.find(candidate => candidate.uuid === activeUuid) ?? null : null;
  const lists = candidate => Boolean(characterUuid) && (candidate.memberUuids ?? []).includes(characterUuid);
  if (active && lists(active)) return { party: active, member: true };
  const listed = list.find(lists);
  if (listed) return { party: listed, member: true };
  if (active && ["owner", "observer"].includes(active.level)) return { party: active, member: false };
  return null;
}

/** What this user may do with the party.
 * "member": the character is in the party and this user owns the character (moves through the GM).
 * "owner": not a member, but the user has Owner on the party.
 * "observer": read only (Observer on the party, or a member this user does not own).
 * "none": nothing shown. */
export function partyAccessFor({ member = false, ownsCharacter = false, partyLevel = "none" } = {}) {
  if (member && ownsCharacter) return "member";
  if (partyLevel === "owner") return "owner";
  if (partyLevel === "observer" || member) return "observer";
  return "none";
}

/** Where a move runs. "gm": the active GM's client (always, when one is online, so its queue
 * serializes every move). "local": this client, for a party Owner while no GM is online.
 * "blocked": a member alone, with no GM to write for them. "none": this user cannot move things. */
export function partyMoveRoute({ canMove = false, partyOwner = false, gmOnline = false } = {}) {
  if (!canMove) return "none";
  if (gmOnline) return "gm";
  return partyOwner ? "local" : "blocked";
}

/** The system's itemIsIdentical, plus the type: same compendium source (none on both counts),
 * same name and same description. Records are plain `{ type, name, sourceId, description }`. */
export function sameStack(a, b) {
  const source = value => value ? String(value) : null;
  return Boolean(a && b) && a.type === b.type && a.name === b.name
    && source(a.sourceId) === source(b.sourceId) && String(a.description ?? "") === String(b.description ?? "");
}

/** The id of the first candidate the moved item would join, or null. */
export function findStack(moved, candidates) {
  return (candidates ?? []).find(candidate => sameStack(moved, candidate))?.id ?? null;
}

/** Plan one move as the two halves of a single batch, from plain values.
 * `available` is the freshly read source quantity, `stack` the target's identical stack (or null).
 * Target: "update-stack" (join the stack), or "create" `count` Items of `quantity` each: one Item
 * with the moved quantity when the target stacks the type, else one Item per moved unit.
 * Source: "delete" when the whole stack moves, else "decrement" to `quantity`. */
export function planTransferBatch({ itemId, type, available, requested, targetType, stack = null } = {}) {
  if (!isPartyItemType(type) || !Object.hasOwn(STACKS, targetType)) return { ok: false, code: "NOT_INVENTORY" };
  const move = planItemMove({ available, requested });
  if (!move.ok) return move;
  const stacks = STACKS[targetType].includes(type);
  const target = stacks && stack
    ? { kind: "update-stack", id: stack.id, quantity: Math.max(0, Math.trunc(Number(stack.quantity) || 0)) + move.moved }
    : stacks ? { kind: "create", count: 1, quantity: move.moved } : { kind: "create", count: move.moved, quantity: 1 };
  const source = move.mode === "delete" ? { kind: "delete", id: itemId } : { kind: "decrement", id: itemId, quantity: move.remaining };
  return { ok: true, moved: move.moved, target, source };
}

/** "3 handfuls, 1 bag": amounts in the world's denomination order and labels, lower case.
 * `coins` is `[{ key, label }]`; a default English label reads singular for one. */
export function goldText(amounts, coins) {
  return (coins ?? []).filter(coin => amounts?.[coin.key] > 0).map(coin => {
    const amount = amounts[coin.key];
    const label = String(coin.label ?? coin.key);
    const singular = amount === 1 && label.toLowerCase() === coin.key ? DEFAULT_SINGULAR[coin.key] : null;
    return `${amount} ${singular ?? label.toLocaleLowerCase()}`;
  }).join(", ");
}
