/** What the whole table sees in a Daggerheart world: the GM's Fear and the countdowns, read-only.
 *
 * Fear is the world setting `ResourcesFear`, out of `Homebrew.maxFear`; each user may hide it on
 * their own screen (client setting `Appearance.displayFear`, "hide"). Countdowns are the world
 * setting `Countdowns`, and a player sees one unless its ownership for them, or the default when
 * they have none or INHERIT, is NONE (module/applications/ui/countdowns.mjs:83-91, 139-146 in
 * Foundryborne 2.2.1). Every client holds the hidden ones too, so they are filtered here and never
 * reach the record. */
import { SYSTEM_ID, text } from "./system-data.mjs";

const NONE = 0;
const INHERIT = -1;
const OWNER = 3;
const DEFAULT_MAX_FEAR = 12;

function setting(game, key) {
  try { return { value: game?.settings?.get?.(SYSTEM_ID, key), ok: true }; } catch { return { value: undefined, ok: false }; }
}

const whole = (value, fallback = 0) => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.trunc(number) : fallback;
};

/** This user's ownership of one countdown: OWNER for a GM, else their own entry or the default. */
export function countdownLevel(countdown, defaultOwnership, user) {
  if (user?.isGM === true) return OWNER;
  const own = countdown?.ownership?.[user?.id];
  const level = own === undefined || own === null || Number(own) === INHERIT ? defaultOwnership : own;
  const number = Number(level);
  return Number.isFinite(number) ? number : NONE;
}

function fearState(game) {
  const appearance = setting(game, "Appearance").value;
  if (appearance?.displayFear === "hide") return null;
  const fear = setting(game, "ResourcesFear");
  if (!fear.ok || fear.value === undefined || fear.value === null) return null;
  const max = Math.max(0, whole(setting(game, "Homebrew").value?.maxFear, DEFAULT_MAX_FEAR)) || DEFAULT_MAX_FEAR;
  return Object.freeze({ value: Math.min(Math.max(0, whole(fear.value)), max), max });
}

function countdownList(game) {
  if (setting(game, "Appearance").value?.displayCountdownUI === false) return [];
  const data = setting(game, "Countdowns").value;
  const entries = data?.countdowns && typeof data.countdowns === "object" ? Object.entries(data.countdowns) : [];
  const user = game?.user;
  return entries
    .filter(([, countdown]) => countdown && countdownLevel(countdown, data.defaultOwnership, user) > NONE)
    .map(([id, countdown]) => Object.freeze({
      id: text(id),
      name: text(countdown.name),
      img: text(countdown.img),
      type: countdown.type === "encounter" ? "encounter" : "narrative",
      current: Math.max(0, whole(countdown.progress?.current)),
      start: Math.max(0, whole(countdown.progress?.start)),
      looping: Boolean(countdown.progress?.looping) && countdown.progress.looping !== "noLooping"
    }));
}

/** snapshot.table: `{ fear, countdowns }`, each part empty when its settings cannot be read. */
export function tableSnapshot(game = globalThis.game) {
  return Object.freeze({
    fear: fearState(game),
    countdowns: Object.freeze(countdownList(game))
  });
}

/** Client settings that change what this user's table record shows. */
export function tableClientSettingChanged(key) {
  return key === `${SYSTEM_ID}.Appearance`;
}
