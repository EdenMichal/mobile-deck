/** Short and long rests from the phone. The moves and their counts come from the world's Homebrew
 * setting (`restMoves`) and the character's rest bonuses, as the system's Downtime dialog reads them
 * (Foundryborne 2.2.1, applications/dialogs/downtime.mjs:6-31). Taking the rest runs the dialog's
 * own `takeDowntime` on an instance that is never rendered: it posts the rest card, resets action
 * uses and item trackers, and expires effects. The constructor stores `shortrest` while the expiry
 * reads `shortRest` (downtime.mjs:10 and :268), so every rest expired effects as a long rest; the
 * instance gets the missing property first.
 *
 * The card's move buttons do nothing on their own (ui/chatLog.mjs:207-230). Each chosen move with an
 * action is run here the same way, headless, and healing aimed at the character itself is applied:
 * through the message with a GM online, directly without one. Healing aimed at an ally is left on
 * the card for the GM or the ally's owner. Any version other than 2.2.x publishes no rest at all,
 * because the refresh rules would be guesses. */
import { applyOwnResources } from "./roll-support.mjs";
import {
  SYSTEM_ID, appClassesSupported, collectionValues, fail, gmConnected, homebrewSettings, invalid, isCharacter,
  literal, number, resourceState, text, unavailable
} from "./system-data.mjs";

export const REST_TYPES = Object.freeze(["short", "long"]);
const CATEGORIES = Object.freeze(["shortRest", "longRest"]);
const MAX_MOVES = 24;
const SETTLE_STEP_MS = 50;
const SETTLE_LIMIT_MS = 1500;
// Healing clears marks on Hit Points, Stress and Armor, and adds Hope.
const HEALING_SIGN = Object.freeze({ hitPoints: -1, stress: -1, armor: -1, hope: 1 });
const running = new Set();

const whole = value => Math.max(0, Math.trunc(number(value)));

/**
 * @typedef {object} DaggerheartRestMove
 * @property {"shortRest" | "longRest"} category
 * @property {string} key
 * @property {string} name
 * @property {string} description   HTML as stored.
 * @property {string} img
 * @property {{ index: number, name: string, target: "" | "self" | "friendly" }[]} actions   May be empty.
 *
 * @typedef {object} DaggerheartRestKind
 * @property {{ shortRest: number, longRest: number }} choices   Moves to pick from each list.
 * @property {DaggerheartRestMove[]} moves
 * @property {{ item: string, name: string }[]} refreshes        Action uses and item trackers this rest resets.
 *
 * @typedef {object} DaggerheartRest
 * @property {DaggerheartRestKind} short
 * @property {DaggerheartRestKind} long
 * @property {{ uuid: string, name: string, img: string }[]} allies   Other characters a friendly move can target.
 */

/** The system's Downtime dialog class, when this version's is the one this file was written against. */
export function downtimeClass(game = globalThis.game) {
  if (!appClassesSupported(game)) return null;
  const Downtime = game?.system?.api?.applications?.dialogs?.Downtime;
  return typeof Downtime === "function" && typeof Downtime.takeDowntime === "function" ? Downtime : null;
}

function actionData(action) {
  try { return typeof action?.toObject === "function" ? action.toObject() : { ...action }; } catch { return null; }
}

// "" for no target, "self", or "friendly" for anything that asks whom (the dialog's needsTarget).
function targetKind(data) {
  const type = text(data?.target?.type);
  return !type ? "" : type === "self" ? "self" : "friendly";
}

function moveRecord(category, key, move) {
  const name = literal(move?.name, key);
  return {
    category, key, name,
    description: text(move?.description),
    img: text(move?.img),
    actions: collectionValues(move?.actions).map((action, index) => {
      const data = actionData(action) ?? {};
      return { index, name: literal(data.name, name), target: targetKind(data) };
    })
  };
}

function itemAvailable(actor, item) {
  try { return typeof actor.system?.isItemAvailable === "function" ? actor.system.isItemAvailable(item) !== false : true; }
  catch { return true; }
}

// downtime.mjs getRefreshables with helpers/utils.mjs refreshIsAllowed: a short rest resets what
// recovers on a short rest, a long rest what recovers on either.
function refreshes(actor, short) {
  const allowed = short ? ["shortRest"] : ["shortRest", "longRest"];
  const list = [];
  for (const item of collectionValues(actor?.items)) {
    if (itemAvailable(actor, item)) {
      for (const action of collectionValues(item?.system?.actions)) {
        if (allowed.includes(text(action?.uses?.recovery))) list.push({ item: text(item.name), name: text(action.name) });
      }
    }
    const resource = item?.system?.resource;
    if (resource?.type && allowed.includes(text(resource.recovery))) list.push({ item: text(item.name), name: "" });
  }
  return list;
}

function restKind(actor, settings, short) {
  const bonus = actor?.system?.bonuses?.rest?.[short ? "shortRest" : "longRest"] ?? {};
  const choices = {
    shortRest: (short ? whole(settings?.shortRest?.nrChoices) : 0) + whole(bonus.shortMoves),
    longRest: (short ? 0 : whole(settings?.longRest?.nrChoices)) + whole(bonus.longMoves)
  };
  const moves = CATEGORIES.filter(category => choices[category] > 0)
    .flatMap(category => Object.entries(settings?.[category]?.moves ?? {}).map(([key, move]) => moveRecord(category, key, move)));
  return { choices, moves, refreshes: refreshes(actor, short) };
}

function allies(actor, game) {
  return collectionValues(game?.actors)
    .filter(other => isCharacter(other) && other.uuid !== actor.uuid)
    .filter(other => { try { return other.testUserPermission?.(game.user, "LIMITED") === true; } catch { return false; } })
    .map(other => ({ uuid: text(other.uuid), name: text(other.name), img: text(other.img) }));
}

/** @returns {DaggerheartRest | null} null unless this character can rest from Mobile Deck. */
export function restRecord(actor, game = globalThis.game) {
  if (!isCharacter(actor) || !downtimeClass(game)) return null;
  const settings = homebrewSettings(game)?.restMoves;
  if (!settings) return null;
  return { short: restKind(actor, settings, true), long: restKind(actor, settings, false), allies: allies(actor, game) };
}

const restUnavailable = () => fail("CAPABILITY_UNAVAILABLE", "VEMOBILE.DAGGERHEART.RestFromFoundrySheet", "Rest from the Foundry sheet.");

// Each requested move checked against the world's list, the counts and the allowed targets.
function chosenMoves(actor, payload, record, settings, type) {
  const kind = record[type];
  const counts = { shortRest: 0, longRest: 0 };
  const chosen = payload.moves.map(entry => {
    const category = entry?.category;
    const key = entry?.key;
    if (!CATEGORIES.includes(category) || kind.choices[category] < 1 || typeof key !== "string" || !Object.hasOwn(settings[category]?.moves ?? {}, key)) invalid();
    counts[category] += 1;
    const move = settings[category].moves[key];
    const actions = collectionValues(move?.actions);
    let actionIndex = null;
    if (actions.length) {
      actionIndex = entry.actionIndex ?? (actions.length === 1 ? 0 : null);
      if (!Number.isSafeInteger(actionIndex) || actionIndex < 0 || actionIndex >= actions.length) invalid();
    } else if (entry.actionIndex !== undefined && entry.actionIndex !== null) invalid();
    const data = actionIndex === null ? null : actionData(actions[actionIndex]);
    const target = targetKind(data);
    let targetUuid = "";
    if (target === "friendly") {
      targetUuid = typeof entry.targetUuid === "string" && entry.targetUuid ? entry.targetUuid : actor.uuid;
      if (targetUuid !== actor.uuid && !record.allies.some(ally => ally.uuid === targetUuid)) invalid();
    } else if (entry.targetUuid) invalid();
    return { category, key, move, actionIndex, data, targetUuid };
  });
  if (CATEGORIES.some(category => counts[category] !== kind.choices[category])) {
    fail("INVALID_INPUT", "VEMOBILE.DAGGERHEART.RestChoicesLeft", "Choose every rest move before you rest.");
  }
  return chosen;
}

async function settled(done) {
  for (let waited = 0; waited < SETTLE_LIMIT_MS && !done(); waited += SETTLE_STEP_MS) {
    await new Promise(resolve => setTimeout(resolve, SETTLE_STEP_MS));
  }
  return done();
}

// The world applies healing as soon as it is rolled for this user's role (damageField.mjs getApplyAutomation).
function appliesOnRoll(game) {
  try {
    const apply = game?.settings?.get?.(SYSTEM_ID, "Automation")?.roll?.damageApply;
    return (game?.user?.isGM === true ? apply?.gm : apply?.players) === true;
  } catch { return false; }
}

async function resolveActor(uuid) {
  try { return await (globalThis.fromUuid ?? globalThis.foundry?.utils?.fromUuid)?.(uuid) ?? null; } catch { return null; }
}

const randomId = () => globalThis.foundry?.utils?.randomID?.() ?? Math.random().toString(36).slice(2, 18).padEnd(16, "0");

// The character's marks before the rest's healing lands, so each move can say what it really
// changed: a roll of 5 on 3 marked Stress clears 3. Read once, before anything is applied, because
// healing through the GM lands later than the next move runs.
function markState(actor) {
  return new Map(Object.keys(HEALING_SIGN).map(key => [key, resourceState(actor, key)]).filter(([, state]) => state).map(([key, state]) => [key, { ...state }]));
}

// What each healing roll on the character changes, given the marks the earlier moves left.
function appliedAmounts(rolled, marks) {
  return rolled.map(entry => {
    const state = marks.get(entry.resource);
    const sign = HEALING_SIGN[entry.resource];
    if (!state || !sign) return entry;
    const total = Math.max(0, entry.total);
    const amount = sign < 0 ? Math.min(total, state.value) : Math.min(total, Math.max(0, state.max - state.value));
    state.value += sign * amount;
    return Object.freeze({ ...entry, amount });
  });
}

// One move's action, run as the card's button would (chatLog.mjs actionUseButton), with no dialog.
async function runMove(actor, chosen, game, marks = markState(actor)) {
  const name = literal(chosen.move?.name, chosen.key);
  const own = !chosen.targetUuid || chosen.targetUuid === actor.uuid;
  const result = { name, action: "", target: own ? "self" : "", rolled: [], applied: false };
  if (!chosen.data) return Object.freeze(result);
  result.action = literal(chosen.data.name, name);
  const ActionClass = game?.system?.api?.models?.actions?.actionsTypes?.[chosen.data.type];
  const parent = own ? actor : await resolveActor(chosen.targetUuid);
  if (!own) result.target = text(parent?.name);
  if (typeof ActionClass !== "function" || !parent?.system) return Object.freeze(result);
  const action = new ActionClass({
    ...chosen.data,
    _id: randomId(),
    name: result.action,
    originItem: { type: globalThis.CONFIG?.DH?.ITEM?.originItemType?.restMove ?? "restMove", itemPath: `${chosen.category}.moves.${chosen.key}`, actionIndex: chosen.actionIndex },
    ...(chosen.targetUuid ? { targetUuid: chosen.targetUuid } : {})
  }, { parent: parent.system });
  // A no-canvas client finds no target for a friendly move unless it is handed one.
  const config = await action.use({ shiftKey: true }, chosen.targetUuid ? { targetUuid: chosen.targetUuid } : {});
  const message = config?.message ?? null;
  const rolledDamage = () => { const damage = message?.system?.damage; return damage && typeof damage === "object" && Object.keys(damage).length ? damage : null; };
  if (!message || !await settled(() => rolledDamage() !== null)) return Object.freeze(result);
  result.rolled = Object.entries(rolledDamage()).map(([resource, part]) => Object.freeze({ resource, total: Math.trunc(number(part?.total)) }));
  const healing = config.hasHealing === true || message.system?.hasHealing === true;
  if (!own || !healing) return Object.freeze(result);
  const rolled = result.rolled;
  result.rolled = appliedAmounts(rolled, marks);
  const gm = gmConnected(game);
  if (appliesOnRoll(game) && gm) result.applied = true;
  else if (gm && typeof message.onApplyDamage === "function") {
    await message.onApplyDamage({ stopPropagation() {}, preventDefault() {} });
    result.applied = true;
  } else {
    // No GM to write through: the character's own resources, directly.
    await applyOwnResources(actor, rolled.filter(entry => Object.hasOwn(HEALING_SIGN, entry.resource))
      .map(entry => ({ key: entry.resource, value: HEALING_SIGN[entry.resource] * entry.total })));
    result.applied = true;
  }
  return Object.freeze(result);
}

/** ACTOR_COMMANDS.TAKE_DAGGERHEART_REST: `{ type: "short" | "long", moves: [{ category, key, actionIndex?, targetUuid? }] }`.
 * Every choice must be used. Returns `{ type, moves: [{ name, action, target, rolled: [{ resource, total, amount? }], applied }] }`.
 * `amount` is what healing on the character itself really changed (a roll of 5 on 3 marks clears 3). */
export async function takeRest(actor, payload, context) {
  const game = globalThis.game;
  const type = payload?.type;
  if (!REST_TYPES.includes(type) || !Array.isArray(payload?.moves) || payload.moves.length > MAX_MOVES) invalid();
  if (!isCharacter(actor)) unavailable();
  const Downtime = downtimeClass(game);
  const record = Downtime ? restRecord(actor, game) : null;
  if (!record) restUnavailable();
  const settings = homebrewSettings(game).restMoves;
  const chosen = chosenMoves(actor, payload, record, settings, type);
  const key = text(actor.uuid);
  if (running.has(key)) fail("INVALID_STATE", "VEMOBILE.DAGGERHEART.RestRunning", "This rest is already under way.");
  context?.assertCurrent?.();
  running.add(key);
  try {
    const marks = markState(actor);
    const dialog = new Downtime(actor, type === "short");
    dialog.shortRest = dialog.shortrest;
    for (const entry of chosen) {
      const move = dialog.moveData?.[entry.category]?.moves?.[entry.key];
      if (!move) restUnavailable();
      move.selected = whole(move.selected) + 1;
    }
    await Downtime.takeDowntime.call(dialog);
    const moves = [];
    for (const entry of chosen) moves.push(await runMove(actor, entry, game, marks));
    return Object.freeze({ type, moves: Object.freeze(moves) });
  } finally {
    running.delete(key);
  }
}
