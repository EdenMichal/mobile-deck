// The Daggerheart character sheet. It renders from the snapshot's selected Actor record
// (record.daggerheart) and talks to Foundry through named commands only. One screen is retained
// across updates: the header, tab bar and scroller stay mounted while the pane is redrawn.
import { icon, node } from "../../../../ui/dom.mjs";
import { localizedText } from "../../../../ui/localized-text.mjs";
import { actionResultsDeferred, renderActionSessionModal } from "../../../../ui/action-session-modal.mjs";
import { renderRollResultOverlay } from "../../../../ui/roll-result-overlay.mjs";
import { renderImageViewer } from "../../../../ui/image-viewer.mjs";
import { resolveCharacterTheme } from "../../../../kernel/character-theme.mjs";
import { createCharacterMenuController } from "../../character-menu.mjs";
import { sheetTabIcon } from "../../sheet-icons.mjs";
import {
  arrangeCharacterSheetShell, characterSheetLayout, sheetPageForLayout, sheetTabsForLayout, SHEET_LAYOUT_STANDARD, SHEET_LAYOUT_WIDE,
  watchCharacterSheetLayout
} from "../../sheet-layout.mjs";
import { DAGGERHEART_TABS, presentationTab, selectedSheetTab } from "./sheet-model.mjs";
import { daggerheartRailPages, daggerheartRailTabs } from "./sheet-sections.mjs";
import { characterSelector, setupNotice } from "./header.mjs";
import { overviewPanel, statsRailCards } from "./overview-panel.mjs";
import { actionsPanel, featuresPanel } from "./play-panels.mjs";
import { cardsPanel, inventoryPanel } from "./collection-panels.mjs";
import { biographyPanel } from "./biography-panel.mjs";
import { partyPanel, partySheetModal } from "./party-panel.mjs";
import { emptyLine, t } from "./controls.mjs";
import { attachDamageFollowUp } from "./damage-follow-up.mjs";
import { bindDaggerheartShortcuts } from "./shortcut-hold.mjs";

const SCREEN_CLASS = "ve-character-screen ve-character-shared-shell ve-daggerheart-character-screen";
const PANELS = Object.freeze({
  overview: (actor, commands, scope, layout) => overviewPanel(actor, commands, scope, layout),
  actions: actionsPanel,
  cards: cardsPanel,
  features: featuresPanel,
  inventory: inventoryPanel,
  biography: biographyPanel,
  party: partyPanel
});

function selectedActor(state) {
  const actors = state?.snapshot?.actors ?? [];
  const actor = Object.hasOwn(state?.snapshot ?? {}, "selectedActor")
    ? state.snapshot.selectedActor
    : actors.find((entry) => entry.id === state?.selectedActorId) ?? null;
  return { actors, actor };
}

// No character selected: the shared chooser screen, with nothing retained.
function chooserScreen(actors, commands, scope) {
  const chooser = createCharacterMenuController({ actors, selectedActor: null, commands, onClose: () => {}, scope, embedded: true,
    describeActor: (entry) => (entry.classes ?? []).map((item) => item.name).filter(Boolean).join(" / ") || entry.type || "" });
  chooser.mount();
  return node("section", { className: "ve-character-screen ve-character-unselected", children: [
    node("header", { className: "ve-character-selection-notice", children: [icon("fa-user"),
      node("h2", { text: localizedText(commands.localize, "VEMOBILE.Character.Presenter.PleaseSelectACharacter", "Please select a character") })] }),
    actors.length ? chooser.element : node("p", { className: "ve-empty",
      text: localizedText(commands.localize, "VEMOBILE.Character.Presenter.NoSupportedCharactersAreAvailableToThisUser", "No supported characters are available to this user.") })
  ] });
}

export function renderDaggerheartCharacters({ state, commands, scope, overlayHost = null, retained = null }) {
  const { actors, actor } = selectedActor(state);
  if (!actor) return chooserScreen(actors, commands, scope);

  const ownerScope = scope;
  const shell = retained ?? { panelState: new Map(), layers: new Set() };
  const suppliedCommands = commands;
  // An editor belongs to the Actor it was opened for.
  if (shell.actorSourceUuid !== undefined && shell.actorSourceUuid !== (actor.sourceUuid ?? "")) {
    for (const close of [...shell.layers]) close();
  }
  shell.actorSourceUuid = actor.sourceUuid ?? "";
  // A dialog opened for something that has since gone (a card moved to the vault) closes with it.
  if (shell.actor && shell.actor !== actor) {
    for (const close of [...shell.layers]) {
      try { if (typeof close.stillValid === "function" && !close.stillValid(actor)) close(); }
      catch (error) { console.error("Mobile Deck | Could not check a Daggerheart dialog", error); }
    }
  }
  shell.actor = actor;
  shell.lastState = state;
  shell.lastCommands = suppliedCommands;
  const screen = shell.screen ??= node("section", { className: SCREEN_CLASS });
  shell.scroller ??= node("div", { className: "ve-character-content-scroller", attrs: { tabindex: "0" } });
  if (!shell.panelHost) {
    shell.panelHost = node("div", { className: "ve-sheet-panel ve-dh-sheet-panel" });
    shell.scroller.append(shell.panelHost);
  }
  // Scope the sheet's own conveniences to this retained screen before the panels use them.
  commands = Object.create(suppliedCommands, {
    daggerheartCurrent: { value: (source) => !ownerScope.disposed && shell.actorSourceUuid === source },
    characterShellScope: { value: ownerScope },
    daggerheartLayerHost: { value: () => overlayHost ?? shell.screen },
    daggerheartLayers: { value: shell.layers },
    // The GM's Fear for the Resources heading (snapshot.table), read-only.
    daggerheartTable: { value: state.snapshot?.table ?? null },
    // After Create item: open the new row, now if it is drawn, else on the redraw that brings it.
    daggerheartRevealItem: { value: (group, itemId) => {
      if (ownerScope.disposed || !group || !itemId) return;
      shell.revealItem = { sourceUuid: shell.actorSourceUuid, key: `${group}:${itemId}` };
      revealPendingItem(shell, ownerScope);
    } },
    daggerheartBiographySaved: { value: () => {
      if (ownerScope.disposed || presentationTab(shell.lastState?.characterTab) !== "biography") return;
      screen.__veUpdateCharacter?.({ state: shell.lastState, commands: shell.lastCommands });
    } }
  });

  const settings = suppliedCommands.readCharacterPreferences?.() ?? {};
  const resultsDeferred = actionResultsDeferred(state);
  syncOverlays(shell, { state, commands, ownerScope, overlayHost, resultsDeferred });
  syncPartySheet(shell, { actor, state, commands, ownerScope, overlayHost, resultsDeferred });
  const layout = characterSheetLayout(state, actor);
  const tab = sheetPageForLayout(presentationTab(state.characterTab), layout, daggerheartRailPages(actor));
  const visibleTabs = sheetTabsForLayout(DAGGERHEART_TABS, layout, daggerheartRailTabs(actor));
  const context = `${shell.actorSourceUuid}:${tab}`;
  if (shell.activePanelContext) captureDisclosures(shell, shell.activePanelContext);

  syncTabs(shell, visibleTabs, selectedSheetTab(tab), commands, ownerScope);
  const headerChanged = syncHeader(shell, { actors, actor, state, commands, settings, ownerScope, overlayHost });
  // A window resize across the wide threshold switches standard <-> wide on this retained screen: the
  // header, tab bar and scroller move between the heading and the two columns rather than being rebuilt.
  arrangeCharacterSheetShell(shell, layout, { localize: commands.localize });
  updateStatsRail(shell, { actor, commands, ownerScope, layout, force: headerChanged });

  const ownActionSession = Boolean(state.actionSession && state.actionSessionOrigin !== "scene" && !resultsDeferred);
  screen.className = `${SCREEN_CLASS}${layout === SHEET_LAYOUT_WIDE ? " ve-sheet-wide" : ""}${state.rollResult && !resultsDeferred ? " has-roll-result" : ""}${ownActionSession ? " has-action-session" : ""}`;
  screen.dataset.characterTheme = resolveCharacterTheme(actor.themeClassKey ?? "neutral", settings.colorScheme);
  screen.dataset.actorType = actor.type ?? "";
  screen.dataset.daggerheartView = tab;
  screen.__veCharacterOverlayHost = overlayHost;

  shell.paneScope?.dispose();
  const paneScope = shell.paneScope = ownerScope.child("daggerheart-character-pane");
  shell.activePanelContext = context;
  const body = actor.daggerheart
    ? PANELS[tab](actor, commands, paneScope, layout)
    : emptyLine(t(commands, "Unsupported", "This Actor has no Daggerheart character sheet."));
  shell.panelHost.replaceChildren(...[actor.daggerheart ? setupNotice(actor, commands, paneScope) : null, body].filter(Boolean));
  restoreDisclosures(shell, context);
  revealPendingItem(shell, ownerScope);
  // Hold a trait or an action to add it to the quickbar. The stats rail's traits are on the screen too.
  if (actor.daggerheart) bindDaggerheartShortcuts(screen, actor, commands, paneScope);

  screen.__veUpdateCharacter = (next) => renderDaggerheartCharacters({ ...next, scope: ownerScope, overlayHost, retained: shell });
  // Form factor changes remount the screen, so only a tablet screen needs to watch for a resize.
  if (state.formFactor === "tablet") watchCharacterSheetLayout(shell, ownerScope, {
    overlayHost,
    readLayout: () => characterSheetLayout(shell.lastState, shell.actor),
    rerender: () => {
      const top = shell.scroller.scrollTop;
      try { screen.__veUpdateCharacter({ state: shell.lastState, commands: shell.lastCommands }); }
      catch (error) { console.error("Mobile Deck | Could not change the Character sheet layout", error); return; }
      shell.scroller.scrollTop = top;
    }
  });
  return screen;
}

// Rebuild the identity header only when its Actor record, the directory or the header preferences change.
function syncHeader(shell, { actors, actor, state, commands, settings, ownerScope, overlayHost }) {
  const preferences = [settings.headerArtwork, settings.colorScheme, settings.customHeader?.scope, settings.customHeader?.image].join("|");
  if (shell.selector && shell.headerActor === actor && shell.headerActors === actors && shell.headerPreferences === preferences) return false;
  shell.headerScope?.dispose();
  shell.headerScope = ownerScope.child("daggerheart-character-header");
  const selector = characterSelector({ actors, actor, state, commands, scope: shell.headerScope, settings, overlayHost });
  shell.selector?.replaceWith(selector);
  shell.selector = selector;
  shell.headerActor = actor;
  shell.headerActors = actors;
  shell.headerPreferences = preferences;
  // The frame measures the collapsing header again when this changes.
  if (shell.heading) shell.heading.dataset.headerRevision = String((Number(shell.heading.dataset.headerRevision) || 0) + 1);
  return true;
}

// Reuse the tab bar and update its selected state from the current route.
function syncTabs(shell, visibleTabs, selectedTab, commands, ownerScope) {
  const keys = visibleTabs.map(([key]) => key).join(":");
  shell.tabBar ??= node("div", { className: "ve-sheet-tabs ve-dh-tabs", attrs: { role: "tablist",
    "aria-label": localizedText(commands.localize, "VEMOBILE.Character.Presenter.CharacterSheetSections", "Character sheet sections") } });
  if (shell.tabsKey !== keys) {
    shell.tabScope?.dispose();
    shell.tabScope = ownerScope.child("daggerheart-character-tabs");
    shell.tabsKey = keys;
    shell.tabBar.dataset.count = String(visibleTabs.length);
    shell.tabButtons = new Map(visibleTabs.map(([key, iconName, fallback, labelKey]) => {
      const label = localizedText(commands.localize, labelKey, fallback);
      return [key, node("button", {
        attrs: { type: "button", role: "tab", "data-character-tab": key, "aria-label": label, title: label, "aria-selected": "false" },
        on: { click: () => shell.lastCommands.selectCharacterTab(key) },
        children: [sheetTabIcon(iconName), node("span", { text: label })]
      }, shell.tabScope)];
    }));
    shell.tabBar.replaceChildren(...shell.tabButtons.values());
  }
  for (const [key, button] of shell.tabButtons) {
    const active = key === selectedTab;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-selected", String(active));
  }
}

// Wide tablet layout: rebuild the stats column cards with the identity header, so resource and
// trait changes reach it. Leaving the wide layout releases them.
function updateStatsRail(shell, { actor, commands, ownerScope, layout, force }) {
  if (layout !== SHEET_LAYOUT_WIDE) {
    if (!shell.railScope) return;
    shell.railScope.dispose();
    shell.railScope = null;
    shell.railActor = null;
    shell.railBody?.replaceChildren();
    return;
  }
  if (!force && shell.railScope && shell.railActor === actor) return;
  shell.railScope?.dispose();
  const scope = shell.railScope = ownerScope.child("daggerheart-stats-rail");
  const top = shell.rail?.scrollTop ?? 0;
  shell.railBody.replaceChildren(...statsRailCards(actor, commands, scope));
  if (shell.rail && top) shell.rail.scrollTop = top;
  shell.railActor = actor;
}

// Retain, replace or remove the result overlays according to current state and result timing.
function syncOverlays(shell, { state, commands, ownerScope, overlayHost, resultsDeferred }) {
  const sceneSession = state.actionSessionOrigin === "scene";
  const next = { session: state.actionSession, roll: state.rollResult, deferred: resultsDeferred, sceneSession, portrait: state.portraitImage };
  const previous = shell.overlayState;
  if (previous && Object.keys(next).every((key) => previous[key] === next[key])) return;
  shell.overlayScope?.dispose();
  shell.overlayScope = ownerScope.child("daggerheart-character-overlays");
  const sessionModal = resultsDeferred || sceneSession ? null : renderActionSessionModal(state.actionSession, commands, shell.overlayScope);
  // The modal mounts its cards in a microtask, so the follow-up bar is listening before the gateway draws them.
  if (sessionModal) attachDamageFollowUp(sessionModal, shell.actor, commands, shell.overlayScope);
  const overlays = resultsDeferred ? [] : [
    sessionModal,
    renderRollResultOverlay(state.rollResult, commands, shell.overlayScope),
    renderImageViewer(state.portraitImage, commands.closeCharacterPortrait, shell.overlayScope, { localize: commands.localize })
  ].filter(Boolean);
  shell.overlayScope.own(() => overlays.forEach((element) => element.remove()));
  if (overlays.length) (overlayHost ?? shell.screen).append(...overlays);
  shell.overlayState = next;
}

// The party's quantity or gold sheet (state.partySheet), drawn again with each record so its maxima follow
// the live stash. The typed values live in the party panel's draft, so a redraw keeps them.
function syncPartySheet(shell, { actor, state, commands, ownerScope, overlayHost, resultsDeferred }) {
  shell.partySheetScope?.dispose();
  shell.partySheetScope = null;
  if (resultsDeferred || !actor.daggerheart) return;
  const scope = shell.partySheetScope = ownerScope.child("daggerheart-party-sheet");
  const layer = partySheetModal(actor, state.partySheet ?? null, commands, scope);
  if (!layer) return;
  scope.own(() => layer.remove());
  (overlayHost ?? shell.screen).append(layer);
}

function disclosures(shell) {
  return Array.from(shell.panelHost?.querySelectorAll?.("details") ?? []).filter((details) => details.dataset?.dhDisclosure);
}

// Remember which rows and groups are open before the pane is replaced.
function captureDisclosures(shell, context) {
  const open = new Map(disclosures(shell).map((details) => [details.dataset.dhDisclosure, Boolean(details.open)]));
  shell.panelState.delete(context);
  shell.panelState.set(context, open);
  while (shell.panelState.size > 24) shell.panelState.delete(shell.panelState.keys().next().value);
}

// Open the row Create item asked for, with the groups around it, once it is on the pane.
function revealPendingItem(shell, scope) {
  const pending = shell.revealItem;
  // A redraw while the late scroll waits restores the old position again: start the wait over.
  if (!pending) { if (shell.revealScroll) scrollAfterRestore(shell, shell.revealScroll.key, scope); return; }
  if (pending.sourceUuid !== shell.actorSourceUuid) { shell.revealItem = null; return; }
  const row = disclosures(shell).find((details) => details.dataset.dhDisclosure === pending.key);
  if (!row) return;
  shell.revealItem = null;
  for (let details = row; details; details = details.parentElement?.closest?.("details") ?? null) details.open = true;
  row.scrollIntoView?.({ block: "nearest" });
  scrollAfterRestore(shell, pending.key, scope);
}

// The app frame puts the remembered scroll position back for up to 12 frames after a redraw
// (app-frame.mjs, restoreCharacterScroll), which undoes the scroll above. Scroll to the row again after that,
// unless the player scrolls first.
const RESTORE_FRAMES = 14;
function scrollAfterRestore(shell, key, scope) {
  shell.revealScroll?.dispose();
  const wait = scope.child("daggerheart-reveal-scroll");
  shell.revealScroll = { key, dispose: () => wait.dispose() };
  const request = globalThis.requestAnimationFrame?.bind(globalThis) ?? ((callback) => setTimeout(callback, 16));
  const cancel = globalThis.cancelAnimationFrame?.bind(globalThis) ?? clearTimeout;
  let frame = null;
  const handle = shell.revealScroll;
  wait.own(() => { if (frame !== null) cancel(frame); if (shell.revealScroll === handle) shell.revealScroll = null; });
  for (const type of ["touchmove", "wheel", "keydown"]) wait.listen(shell.scroller, type, () => wait.dispose(), { passive: true });
  let left = RESTORE_FRAMES;
  const tick = () => {
    frame = null;
    if (wait.disposed) return;
    if (--left > 0) { frame = request(tick); return; }
    const row = disclosures(shell).find((details) => details.dataset.dhDisclosure === key);
    if (row?.isConnected) row.scrollIntoView?.({ block: "nearest" });
    wait.dispose();
  };
  frame = request(tick);
}

// Reopen them on the new pane for the same Actor and tab.
function restoreDisclosures(shell, context) {
  const saved = shell.panelState.get(context);
  if (!saved) return;
  for (const details of disclosures(shell)) {
    if (saved.has(details.dataset.dhDisclosure)) details.open = saved.get(details.dataset.dhDisclosure);
  }
}
