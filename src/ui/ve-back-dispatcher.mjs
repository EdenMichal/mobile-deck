import { routeVisible } from "../kernel/tablet-layout.mjs";
import { characterSheetFor } from "../features/characters/system-sheets.mjs";

const ROUTE_HISTORY_LIMIT = 16;

/**
 * Resolve one logical VE Back action without delegating to browser navigation.
 * State-owned surfaces are closed before transient DOM-owned surfaces so a
 * single physical Back press always unwinds exactly one visible layer.
 */
export function createVeBackDispatcher({
  getState,
  commands,
  nativeApplications = null,
  getRoot = () => null,
  // A surface that must be answered with its own buttons (a game system's prompt) holds Back.
  blocked = () => false
}) {
  // Choose one highest-priority dismiss/navigation action without executing it during inspection.
  const next = () => {
    const state = getState?.() ?? {};
    if (blocked?.()) return ["blocked"];
    const guide = getRoot?.()?.querySelector?.(".ve-controls-guide:not([hidden])");
    if (guide) return ["controls-guide", () => closeTransient(guide)];
    const admitted = nativeApplications?.topmost?.();
    if (admitted) return ["native-application", () => {
      if (nativeApplications?.closeTopmost) nativeApplications.closeTopmost();
      else if (typeof admitted.application?.close === "function") void Promise.resolve(admitted.application.close()).catch(() => {});
      else closeTransient(admitted.element);
    }];
    if (state.nativeTokenPlacement) return ["native-token-placement", () => commands.cancelNativeTokenPlacement?.()];
    if (state.actorTokenPlacement) return ["actor-token-placement", () => commands.cancelActorTokenPlacement?.()];
    if (state.modeTransition || state.reconnect || state.templatePlacement) return ["blocked"];
    // A native dialog sits above Character detail and other VE-owned sheets.
    // Dismiss its own close control before navigating or closing an item.
    const nativeDialog = topmostTransient(getRoot?.(), true);
    if (nativeDialog) return ["native-dialog", () => closeTransient(nativeDialog)];
    if (state.actionSession) return ["action-session", () => commands.dismissActionSession?.()];
    if (state.hitPointEditor) return ["hit-point-editor", () => commands.closeHitPointEditor?.()];
    if (state.restEditor) return ["rest-editor", () => commands.closeRestEditor?.()];
    if (state.spellSlotEditor) return ["spell-slot-editor", () => commands.closeSpellSlotEditor?.()];
    if (state.xpEditor) return ["experience-editor", () => commands.closeExperienceEditor?.()];
    if (state.partySheet) return ["party-sheet", () => commands.closePartySheet?.()];
    if (state.portraitImage) return ["portrait-viewer", () => commands.closeCharacterPortrait?.()];
    if (state.journalImage) return ["journal-image-viewer", () => commands.closeJournalImage?.()];
    if (state.journalMenuOpen) return ["journal-page-menu", () => commands.closeJournalMenu?.()];
    if (state.characterItemId) return ["item-detail", () => commands.closeCharacterItem?.()];

    const transient = topmostTransient(getRoot?.());
    if (transient) return [
      transient.dataset?.veBackKind || (transient.classList?.contains?.("ve-mobile-dialog") ? "native-dialog" : "transient-surface"),
      () => closeTransient(transient)
    ];

    if (state.sceneChooserOpen) return ["scene-chooser", () => commands.closeSceneChooser?.()];
    if (state.journal && routeVisible(state, "journals")) return ["journal-detail", () => commands.closeJournal?.()];
    if (state.route === "characters" && state.characterNavigation?.length) return ["actor-origin", () => commands.returnToActorOrigin?.()];
    if (state.route !== "characters") return ["character-home", () => commands.returnToCharacter?.()];
    if (characterHomeBackTarget(state)) return ["character-overview", () => commands.selectCharacterTab?.(characterBackTab(state))];
    return ["root"];
  };
  return Object.freeze({
    peek: () => next()[0],
    // Execute only the single highest-priority logical Back action selected from current state.
    back() {
      const [name, action] = next();
      action?.();
      return name;
    }
  });
}

// Find the last visible dismissable DOM surface inside VE's current root.
function topmostTransient(root, dialogsOnly = false) {
  if (!root?.querySelectorAll) return null;
  const selectors = dialogsOnly ? [".ve-mobile-dialog:not([hidden])"] : [
    ".ve-biography-editor-layer",
    ".ve-currency-editor-layer",
    ".ve-character-item-menu",
    ".ve-settings-report-modal:not([hidden])",
    ".ve-mobile-dialog:not([hidden])",
    "[data-ve-back-dismissable='true']:not([hidden])"
  ];
  const matches = Array.from(root.querySelectorAll(selectors.join(",")))
    .filter((element) => element?.isConnected !== false && element?.hidden !== true
      && (!dialogsOnly || element.classList?.contains?.("ve-mobile-dialog")));
  return matches.at(-1) ?? null;
}

// Let native dialogs use their own close control; VE-owned surfaces receive the ve-close event.
function closeTransient(element) {
  if (element?.classList?.contains?.("ve-mobile-dialog")) {
    const control = element.querySelector?.([
      "[data-action='close']",
      ".window-header button.close",
      ".window-header .header-control.close",
      "button[aria-label='Close']"
    ].join(","));
    if (control?.click) {
      control.click();
      return;
    }
  }
  element?.dispatchEvent?.(closeEvent(element));
}

// Create the close event in the element's own document realm for browser fixtures and embedded surfaces.
function closeEvent(element) {
  const EventClass = element?.ownerDocument?.defaultView?.Event ?? globalThis.Event;
  return typeof EventClass === "function" ? new EventClass("ve-close") : { type: "ve-close" };
}

// Append a non-empty route while keeping the navigation history bounded.
export function pushRouteHistory(history = [], route, limit = ROUTE_HISTORY_LIMIT) {
  const next = [...history, String(route ?? "")].filter(Boolean);
  return Object.freeze(next.slice(-Math.max(1, Number(limit) || ROUTE_HISTORY_LIMIT)));
}

// Read the last route and return a new history array without modifying the old one.
export function popRouteHistory(history = []) {
  if (!history.length) return Object.freeze({ route: "", history: Object.freeze([]) });
  return Object.freeze({ route: history.at(-1), history: Object.freeze(history.slice(0, -1)) });
}

/** The sheet tab Back returns to before leaving the character, or "".
 * Each system's sheet entry states its own rule: PF2e returns to its Character
 * tab from any other tab, D&D5e from its secondary pages to their parent tab
 * (Party → Inventory, Abilities and Effects → Overview). */
export function characterBackTab(state = {}) {
  if (state.route !== "characters" || !state.characterTab || state.characterTab === "overview") return "";
  return characterSheetFor(state.snapshot?.world?.systemId)?.backTab(state.characterTab) ?? "";
}

/** Whether Back has an in-sheet tab to return to (see characterBackTab). */
export function characterHomeBackTarget(state = {}) {
  return Boolean(characterBackTab(state));
}
