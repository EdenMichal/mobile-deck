/** A GM's party rest. The party sheet sends each member's client a DowntimeTrigger socket event,
 * which opens the native Downtime dialog through the static `Party.downtimeMoveQuery`
 * (Foundryborne 2.2.1, systemRegistration/socket.mjs:15-17, applications/sheets/actors/party.mjs:303-309).
 * While Mobile Deck shows on a player's client and the character is theirs, this wrapper shows
 * Mobile Deck's rest sheet as a prompt instead; every other case runs the system's own handler.
 * Not yet run live: PARTY_REST_ENABLED turns it off without touching anything else. */
import { takeRest, restRecord } from "./rest.mjs";
import { appClassesSupported, isCharacter } from "./system-data.mjs";

export const PARTY_REST_ENABLED = true;
const REST_TYPES = Object.freeze({ shortRest: "short", longRest: "long" });

/**
 * @param {object} options
 * @param {() => boolean} options.isActive                 Mobile Deck is showing on this client.
 * @param {(request: object) => Promise<any>} options.prompt   frame.showSystemPrompt.
 */
export function createDaggerheartPartyRest({
  getGame = () => globalThis.game,
  isActive = () => false,
  prompt = async () => undefined,
  resolveUuid = uuid => globalThis.fromUuid?.(uuid),
  take = takeRest,
  enabled = PARTY_REST_ENABLED
} = {}) {
  const resolve = async (uuid) => {
    if (typeof uuid !== "string" || !uuid) return null;
    try { return await resolveUuid(uuid) ?? null; } catch { return null; }
  };

  async function partyRest(original, data) {
    const game = getGame();
    const fallback = () => original(data);
    if (!isActive() || game?.user?.isGM === true) return fallback();
    const type = REST_TYPES[data?.downtimeType] ?? null;
    const actor = type ? await resolve(data?.actorId) : null;
    if (!isCharacter(actor) || actor.isOwner !== true) return fallback();
    const rest = restRecord(actor, game);
    if (!rest) return fallback();
    await prompt(Object.freeze({
      kind: "daggerheart-rest", type, actorName: String(actor.name ?? ""), rest,
      take: payload => take(actor, payload, null)
    }));
    return undefined;
  }

  return Object.freeze({
    /** Wrap the party's rest handler for the life of `scope`; the original comes back after it. */
    install(scope) {
      if (!enabled) return false;
      const game = getGame();
      const Party = game?.system?.api?.applications?.sheets?.actors?.Party;
      if (!appClassesSupported(game) || typeof Party?.downtimeMoveQuery !== "function") return false;
      const original = Party.downtimeMoveQuery;
      const wrapped = data => partyRest(args => original.call(Party, args), data);
      Party.downtimeMoveQuery = wrapped;
      scope.own(() => { if (Party.downtimeMoveQuery === wrapped) Party.downtimeMoveQuery = original; });
      return true;
    }
  });
}
