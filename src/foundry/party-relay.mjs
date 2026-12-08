/** A small, system-neutral relay that runs a request on the active GM's client (Foundry's
 * CONFIG.queries). Every client registers the handler; only the active GM is ever asked, and a
 * GM's own client answers itself. Answers are plain `{ ok, result }` or
 * `{ ok: false, code, key, fallback, data }`, so the asking client shows the message in its own language.
 *
 * Lifted from the dnd5e party stash (systems/dnd5e/party-stash.mjs) without its dnd5e checks.
 * Only Daggerheart uses it for now; moving dnd5e onto it is a separate refactor. */
import { CommandError } from "./command-support.mjs";
import { localizeFoundry } from "./localization.mjs";

export const RELAY_TIMEOUT = 30_000;

/** Register `name` in CONFIG.queries. `answer(data, user)` gets the asking user from Foundry. */
export function registerRelay(name, answer, { config = globalThis.CONFIG } = {}) {
  if (!config?.queries || typeof answer !== "function") return false;
  config.queries[name] = (data, context) => answer(data, context?.user);
  return true;
}

/** Player side. Runs the request on the active GM's client (`answerHere(data)` when this client is
 * that GM). With no GM online it runs `offline()` when given, else throws `errors.offline()`.
 * `answerHere` and `offline` resolve to the same answer shape a remote GM sends back.
 * @returns {Promise<object>} the frozen result. */
export async function relay(name, data, { game = globalThis.game, timeout = RELAY_TIMEOUT, offline = null, answerHere = null, errors = {} } = {}) {
  const failed = cause => errors.failed?.(cause) ?? relayError("", "RELAY_FAILED", "VEMOBILE.Party.Errors.Relay", "The GM's client did not answer. Check before trying again.", {}, cause);
  const activeGM = game?.users?.activeGM ?? null;
  let response;
  if (!activeGM) {
    if (typeof offline !== "function") throw errors.offline?.() ?? relayError("", "GM_OFFLINE", "VEMOBILE.Party.Errors.NoGm", "A GM needs to be online.");
    response = await offline();
  } else if ((activeGM.isSelf ?? activeGM.id === game?.user?.id) && typeof answerHere === "function") {
    response = await answerHere(data);
  } else {
    try { response = await activeGM.query(name, data, { timeout }); }
    catch (error) { throw failed(error); }
  }
  if (!response?.ok) {
    if (!response?.key) throw failed();
    throw relayError("", response.code ?? "COMMAND_FAILED", response.key, response.fallback ?? "", response.data ?? {});
  }
  return Object.freeze(response.result ?? {});
}

/** GM side: run the request and always resolve to a plain answer. A relay error keeps its key;
 * anything else is reported under `key` with its reason, and logged. */
export async function answerSafely(run, { key = "VEMOBILE.Party.Errors.MoveFailed", fallback = "The move could not be finished: {reason}" } = {}) {
  try {
    return { ok: true, result: await run() };
  } catch (error) {
    if (error?.relay) return { ok: false, code: error.code, key: error.relay.key, fallback: error.relay.fallback, data: error.relay.data };
    console.error("Mobile Deck | Party relay request failed", error);
    return { ok: false, code: "COMMAND_FAILED", key, fallback, data: { reason: String(error?.message ?? error ?? "") } };
  }
}

/** A CommandError that carries its full locale key (`prefix.key`), so another client can re-localize it. */
export function relayError(prefix, code, key, fallback, data = {}, cause) {
  const fullKey = prefix ? `${prefix}.${key}` : key;
  const error = new CommandError(code, localizeFoundry(fullKey, fallback, data), cause ? { cause } : {});
  error.relay = Object.freeze({ key: fullKey, fallback, data: plainData(data) });
  return error;
}

// Only strings and numbers cross the socket.
function plainData(data) {
  return Object.fromEntries(Object.entries(data ?? {}).map(([key, value]) => [key, typeof value === "number" ? value : String(value ?? "")]));
}
