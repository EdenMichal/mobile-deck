/** Daggerheart chat cards and enriched text reach for the canvas when touched. Inline `[[/dr]]` and
 * `[[/fr]]` buttons call getCommandTarget, which reads `game.canvas.tokens.controlled` first and
 * throws on a client with no canvas (helpers/utils.mjs:37-39). Target rows call `canvas.tokens.get`
 * on hover and click (documents/chatMessage.mjs:144-160). Foundryborne 2.2.1.
 *
 * One set of capture listeners on the document covers the Chat tab, native journals and native
 * sheets at once. A capture listener on an ancestor runs before the element's own listeners, so
 * stopping the event there means the system's handlers never fire. They act only while Mobile Deck
 * is showing and the canvas is not ready; with a canvas, everything is native.
 *
 * Not yet run against a live table: set CHAT_GUARDS_ENABLED to false to switch every guard off. */
import { localizeFoundry } from "../../localization.mjs";
import { TRAIT_KEYS, isCharacter, text } from "./system-data.mjs";
import { rollDuality, rollFate } from "./trait-roll.mjs";

export const CHAT_GUARDS_ENABLED = true;

// Rows that only highlight or select a token: nothing to do without one.
const SILENT = ".roll-target, .token-target-container";
// Buttons that need tokens on a scene: a reaction roll for a token, picking targets, placing an area.
const NEEDS_SCENE = ".target-save, .button-target-selection, .action-areas";
const DUALITY = ".duality-roll-button";
const FATE = ".fate-roll-button";
const EVENTS = Object.freeze(["click", "pointerover", "pointerout", "mouseenter", "mouseleave"]);
// Mobile Deck's own inert copies in the action card have no listeners to stop.
const INERT = "ve-dh-inert";

const ADVANTAGE = Object.freeze({ "1": 1, true: 1, "-1": -1 });

/** The roll an inline duality button asks for, read from its dataset (enrichers/DualityRollEnricher.mjs:39-52).
 * `trait` is "" when the button names none. */
export function dualityButtonRoll(dataset = {}) {
  const trait = text(dataset.trait).toLowerCase();
  const difficulty = Number.parseInt(text(dataset.difficulty), 10);
  const advantage = ADVANTAGE[text(dataset.advantage)] ?? (dataset.disadvantage === "true" ? -1 : 0);
  return Object.freeze({
    trait: TRAIT_KEYS.includes(trait) ? trait : "",
    difficulty: Number.isFinite(difficulty) ? difficulty : null,
    advantage,
    reaction: dataset.reaction === "true",
    title: text(dataset.title).trim()
  });
}

/**
 * @param {object} options
 * @param {() => boolean} options.isActive               Mobile Deck is showing on this client.
 * @param {() => string} options.selectedActorUuid       The character the Mobile Deck sheet shows, "" for none.
 */
export function createDaggerheartChatGuards({
  getDocument = () => globalThis.document,
  getCanvas = () => globalThis.canvas,
  isActive = () => false,
  selectedActorUuid = () => "",
  resolveUuid = uuid => (globalThis.foundry?.utils?.fromUuidSync ?? globalThis.fromUuidSync)?.(uuid) ?? null,
  notify = message => globalThis.ui?.notifications?.warn?.(message, { console: false }),
  duality = rollDuality,
  fate = rollFate,
  report = error => console.warn("Mobile Deck | A Daggerheart chat roll failed", error),
  enabled = CHAT_GUARDS_ENABLED
} = {}) {
  const guarding = () => {
    try { return isActive() && getCanvas()?.ready !== true; } catch { return false; }
  };

  const ownCharacter = () => {
    const uuid = text(selectedActorUuid());
    if (!uuid) return null;
    let actor = null;
    try { actor = resolveUuid(uuid); } catch { actor = null; }
    return isCharacter(actor) && actor.isOwner === true ? actor : null;
  };

  const failed = error => {
    report(error);
    notify(text(error?.message) || localizeFoundry("VEMOBILE.DAGGERHEART.ChatRollFailed", "That roll could not be made."));
  };

  async function rollFromButton(button) {
    const request = dualityButtonRoll(button.dataset);
    const actor = ownCharacter();
    if (!request.trait || !actor) {
      notify(localizeFoundry("VEMOBILE.DAGGERHEART.ChatRollFromSheet", "Roll this from your sheet."));
      return;
    }
    try { await duality(actor, request); } catch (error) { failed(error); }
  }

  async function fateFromButton(button) {
    try {
      await fate(ownCharacter(), { fateType: text(button.dataset?.fatetype) || "Hope", title: text(button.dataset?.title), headerTitle: text(button.dataset?.label) });
    } catch (error) { failed(error); }
  }

  const handle = event => {
    const target = event?.target;
    if (typeof target?.closest !== "function" || !guarding()) return;
    const stop = () => { event.stopPropagation(); event.stopImmediatePropagation?.(); };
    const hit = selector => {
      const element = target.closest(selector);
      return element && !element.classList?.contains?.(INERT) ? element : null;
    };
    if (event.type === "click") {
      const roll = hit(DUALITY);
      if (roll) { stop(); event.preventDefault?.(); void rollFromButton(roll); return; }
      const fateButton = hit(FATE);
      if (fateButton) { stop(); event.preventDefault?.(); void fateFromButton(fateButton); return; }
      if (hit(NEEDS_SCENE)) {
        stop();
        event.preventDefault?.();
        notify(localizeFoundry("VEMOBILE.DAGGERHEART.ChatNeedsScene", "This needs the scene."));
        return;
      }
    }
    if (hit(SILENT)) stop();
  };

  return Object.freeze({
    /** Listen for the life of `scope`. False when switched off or there is no document. */
    install(scope) {
      const document = getDocument();
      if (!enabled || typeof document?.addEventListener !== "function") return false;
      for (const type of EVENTS) document.addEventListener(type, handle, { capture: true });
      scope.own(() => { for (const type of EVENTS) document.removeEventListener(type, handle, { capture: true }); });
      return true;
    }
  });
}
