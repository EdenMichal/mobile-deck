/** Who an action can be aimed at from a phone. Daggerheart's only canvas-free targeting is one
 * actor uuid handed to action.use (fields/action/targetField.mjs:30-32), so the candidates are
 * actors: the active combat first, then the active scene's tokens, then the party. A hidden
 * token or combatant is never listed, and a candidate says nothing beyond a name and an image. */
import { resolveActiveCombat } from "../../active-combat.mjs";
import { collectionValues, fail, invalid, text } from "./system-data.mjs";

const TARGET_TYPES = Object.freeze(["character", "adversary", "companion"]);
const MAX_CANDIDATES = 60;
// World actors and a token's own actor, the forms the gateway accepts everywhere else (character-source.mjs).
const ACTOR_UUID = /^Actor\.[^.]+$|^Scene\.[^.]+\.Token\.[^.]+\.Actor\.[^.]+$/u;
const actorUuid = value => typeof value === "string" && value.length <= 512 && ACTOR_UUID.test(value);

/**
 * @typedef {object} DaggerheartTargetCandidate
 * @property {string} uuid      The actor to target; an unlinked token's own actor.
 * @property {string} name      The token's name where there is one.
 * @property {string} img
 * @property {"self" | "character" | "adversary" | "companion"} kind
 * @property {boolean} inCombat
 */

/** @returns {DaggerheartTargetCandidate[]} */
export function targetCandidates(actor, { includeSelf = false } = {}, game = globalThis.game) {
  const own = text(actor?.uuid);
  const seen = new Set([own]);
  const list = [];
  const add = (target, name, img, inCombat, kind = "") => {
    const uuid = text(target?.uuid);
    if (!actorUuid(uuid) || !TARGET_TYPES.includes(target.type)) return;
    if (!kind && seen.has(uuid)) return;
    seen.add(uuid);
    list.push(Object.freeze({ uuid, name: text(name || target.name).slice(0, 100), img: text(img || target.img), kind: kind || target.type, inCombat }));
  };
  const combatants = collectionValues(resolveActiveCombat(game)?.combatants);
  if (includeSelf) add(actor, actor.name, actor.img, combatants.some(combatant => text(combatant?.actor?.uuid) === own), "self");
  for (const combatant of combatants) {
    if (combatant?.hidden || combatant?.token?.hidden) continue;
    add(combatant?.actor, combatant.name, combatant.img ?? combatant.token?.texture?.src, true);
  }
  for (const token of collectionValues(game?.scenes?.active?.tokens)) {
    if (token?.hidden) continue;
    add(token?.actor, token.name, token.texture?.src, false);
  }
  for (const member of collectionValues(game?.actors?.party?.system?.partyMembers)) add(member, member?.name, member?.img, false);
  return Object.freeze(list.slice(0, MAX_CANDIDATES));
}

/** Check a requested target against the current candidates. Returns "" for no target.
 * The system throws on a uuid it cannot resolve, so nothing unchecked reaches it. */
export function resolveTarget(actor, facts, value, game = globalThis.game) {
  if (value === undefined || value === null || value === "") return "";
  if (!actorUuid(value)) invalid();
  // A self-targeted or untargeted action picks its own target; a stray uuid is ignored.
  if (!facts.targeted) return "";
  const missing = () => fail("TARGET_MISSING", "VEMOBILE.DAGGERHEART.TargetUnavailable", "That target is no longer available.");
  if (!targetCandidates(actor, { includeSelf: facts.friendly }, game).some(candidate => candidate.uuid === value)) missing();
  if (typeof globalThis.fromUuidSync === "function") {
    let found = null;
    try { found = globalThis.fromUuidSync(value); } catch { found = null; }
    if (!found || !(found.token ?? found.prototypeToken)) missing();
  }
  return value;
}
