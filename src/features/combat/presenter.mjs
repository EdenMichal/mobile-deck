import { localizedText, localizedCount, localizedNumber } from "../../ui/localized-text.mjs";
import { icon, node } from "../../ui/dom.mjs";
import { LONG_PRESS_DURATION_MS, LONG_PRESS_MOVEMENT_THRESHOLD } from "../../ui/long-press.mjs";
import { pulseHoldHaptic } from "../../ui/haptics.mjs";
import { combatPresentation, currentFirstCombatants, spotlightOrder } from "./model.mjs";
import { tokenPortraitFit, tokenPortraitStyle } from "../../ui/token-portrait.mjs";

// Render initiative state and current-user combat actions from published records.
export function renderCombat({ state, commands, scope }) {
  const combat = state.snapshot?.combat;
  // A system's table-wide strip (Daggerheart's Fear and countdowns); null for the others.
  const tableStrip = commands.renderTableStrip?.(state.snapshot?.table) ?? null;
  if (!combat) {
    const empty = emptyCombat(localizedText(commands.localize, "VEMOBILE.Interface.Presenter.NoActiveCombat", "No active combat"), localizedText(commands.localize, "VEMOBILE.Interface.Presenter.JoinAnEncounterToSeeItsTurnOrderHere", "Join an encounter to see its turn order here."));
    return tableStrip ? node("section", { className: "ve-combat-screen has-table-strip", children: [tableStrip, empty] }) : empty;
  }
  const presentation = combatPresentation(combat);
  const status = node("p", { className: "ve-combat-status", attrs: { role: "status", "aria-live": "polite" } });
  // A spotlight system lists the holder first and the waiting requests next; a turn order keeps its own.
  const rows = presentation.turnOrderControls ? combat.combatants : spotlightOrder(combat);
  const gmControls = state.snapshot?.combatControls ?? null;
  const list = node("ol", {
    className: "ve-combat-list",
    attrs: { "aria-label": localizedText(commands.localize, "VEMOBILE.Interface.Presenter.CombatTurnOrder", "Combat turn order") },
    children: rows.map((combatant) => combatantRow(combat, combatant, commands, status, scope, presentation, gmControls))
  });
  const endTurn = presentation.turnOrderControls && combat.canEndTurn ? node("button", {
    className: "ve-combat-end-turn ve-scene-combat-end-turn",
    attrs: { type: "button", "aria-label": localizedText(commands.localize, "VEMOBILE.Interface.Presenter.EndTurn", "End Turn"), title: localizedText(commands.localize, "VEMOBILE.Interface.Presenter.EndTurn", "End Turn") },
    on: { /* Finish the current turn once and keep a rejected native action visible in this surviving combat control. */ click: async (event) => {
      const button = event.currentTarget;
      if (button.disabled) return;
      button.disabled = true;
      status.classList.remove("is-error");
      status.textContent = localizedText(commands.localize, "VEMOBILE.Interface.Presenter.EndingTurn", "Ending turn…");
      try {
        await commands.endCombatTurn(combat.id);
        if (!scope.disposed) status.textContent = localizedText(commands.localize, "VEMOBILE.Interface.Presenter.TurnEnded", "Turn ended.");
      } catch (error) {
        if (!scope.disposed) {
          status.classList.add("is-error");
          status.textContent = error?.message ?? localizedText(commands.localize, "VEMOBILE.Interface.Presenter.FoundryCouldNotEndTheTurn", "Foundry could not end the turn.");
          button.disabled = false;
        }
      }
    } },
    children: endTurnContents(commands)
  }, scope) : null;

  return node("section", { className: "ve-combat-screen", children: [
    node("header", { className: "ve-combat-heading", children: [
      presentation.showsRound ? node("span", { className: "ve-combat-round", children: [node("small", { text: localizedText(commands.localize, "VEMOBILE.Interface.Presenter.Round", "Round") }), node("strong", { text: combat.round || "—" })] }) : null,
      node("div", { className: "ve-combat-heading-copy", children: [node("h2", { text: localizedText(commands.localize, "VEMOBILE.Interface.Presenter.Combat", "Combat") }), node("p", { text: combat.started ? localizedCount(commands.localize, "VEMOBILE.Combat.Count", { one: "{count} combatant", other: "{count} combatants" }, combat.combatants.length, commands.readLocale?.() ?? "en") : localizedText(commands.localize, "VEMOBILE.Interface.Presenter.WaitingToBegin", "Waiting to begin") })] }),
      endTurn
    ].filter(Boolean) }),
    status,
    tableStrip,
    combat.combatants.length ? list : emptyCombat(localizedText(commands.localize, "VEMOBILE.Interface.Presenter.NoVisibleCombatants", "No visible combatants"), localizedText(commands.localize, "VEMOBILE.Interface.Presenter.TheEncounterHasNoCombatantsYouCanView", "The encounter has no combatants you can view."))
  ].filter(Boolean) });
}

// Render GM encounter controls with per-action pending and error feedback.
export function renderGmCombatControls({ controls, commands, scope }) {
  if (!controls?.isGM) return null;
  const combatExists = Boolean(controls.combatId);
  const presentation = combatPresentation(controls);
  // Before the start this pair rolls initiative, afterwards it walks the turn order; a system
  // without one of those gets no button there rather than one that does nothing.
  const sideControls = controls.started ? presentation.turnOrderControls : presentation.usesInitiative;
  // Capture stable IDs and selected values; command execution rechecks authority.
  const request = () => ({
    combatId: controls.combatId,
    combatInstanceRevision: controls.combatInstanceRevision,
    round: controls.round,
    turn: controls.turn,
    currentCombatantId: controls.currentCombatantId
  });
  const status = node("span", { className: "ve-gm-combat-controls-status", attrs: { role: "status", "aria-live": "polite" } });
  // Disable duplicate combat actions until their named command settles.
  const run = async (button, action) => {
    if (button.disabled) return;
    button.disabled = true;
    status.textContent = "";
    status.textContent = "";
    try { await action(request()); }
    catch (error) {
      if (!scope.disposed && status.isConnected) status.textContent = error?.message ?? localizedText(commands.localize, "VEMOBILE.Interface.CombatGateway.FoundryRefusedTheCombatAction", "Foundry refused the combat action.");
    }
    finally { if (!scope.disposed && button.isConnected) button.disabled = button.dataset.available !== "true"; }
  };
  // Keep visible, enabled, and accessible states derived from current permissions.
  const button = ({ className, visible, accessible, enabled, iconName, invoke, reason }) => node("button", {
    className,
    attrs: {
      type: "button",
      "aria-label": accessible,
      title: enabled ? accessible : reason,
      "aria-disabled": String(!enabled),
      disabled: !enabled,
      "data-available": String(enabled)
    },
    on: { click: (event) => { void run(event.currentTarget, invoke); } },
    children: [icon(iconName), node("span", { text: visible })]
  }, scope);
  const noCombat = localizedText(commands.localize, "VEMOBILE.Interface.AppFrame.NoActiveCombatForProgression", "No active combat");
  const waiting = localizedText(commands.localize, "VEMOBILE.Interface.AppFrame.StartCombatBeforeProgressing", "Start combat before changing turns");
  const noTurn = localizedText(commands.localize, "VEMOBILE.Interface.AppFrame.NoAppropriateCombatTurn", "No appropriate combat turn");
  const previous = !sideControls ? null : !controls.started ? button({
    className: "ve-gm-combat-control ve-gm-combat-roll-all",
    visible: localizedText(commands.localize, "VEMOBILE.Combat.RollAll", "Roll All"),
    accessible: localizedText(commands.localize, "VEMOBILE.Combat.RollAll", "Roll All"),
    enabled: Boolean(combatExists && controls.canRollAll),
    iconName: "fa-dice-d20",
    reason: !combatExists ? noCombat : localizedText(commands.localize, "VEMOBILE.Combat.NoInitiativeAvailable", "No initiative rolls available"),
    invoke: commands.rollAllCombatInitiative
  }) : button({
    className: "ve-gm-combat-control ve-gm-combat-previous",
    visible: localizedText(commands.localize, "VEMOBILE.Interface.AppFrame.PreviousShort", "Previous"),
    accessible: localizedText(commands.localize, "VEMOBILE.Interface.AppFrame.PreviousTurn", "Previous Turn"),
    enabled: Boolean(combatExists && controls.canPrevious),
    iconName: "fa-chevron-left",
    reason: !combatExists ? noCombat : !controls.started ? waiting : noTurn,
    invoke: commands.previousCombatTurn
  });
  const centerEnabled = Boolean(combatExists && (controls.started ? controls.canEnd : controls.canStart));
  const center = button({
    className: "ve-gm-combat-control ve-gm-combat-center",
    visible: localizedText(commands.localize, controls.started ? "VEMOBILE.Interface.AppFrame.EndCombat" : "VEMOBILE.Interface.AppFrame.StartCombat", controls.started ? "End Combat" : "Start Combat"),
    accessible: localizedText(commands.localize, controls.started ? "VEMOBILE.Interface.AppFrame.EndCombat" : "VEMOBILE.Interface.AppFrame.StartCombat", controls.started ? "End Combat" : "Start Combat"),
    enabled: centerEnabled,
    iconName: controls.started ? "fa-stop" : "fa-play",
    reason: !combatExists ? noCombat : noTurn,
    invoke: controls.started ? commands.endCombat : commands.startCombat
  });
  const next = !sideControls ? null : !controls.started ? button({
    className: "ve-gm-combat-control ve-gm-combat-roll-npcs",
    visible: localizedText(commands.localize, "VEMOBILE.Combat.RollNPCs", "Roll NPCs"),
    accessible: localizedText(commands.localize, "VEMOBILE.Combat.RollNPCs", "Roll NPCs"),
    enabled: Boolean(combatExists && controls.canRollNPCs),
    iconName: "fa-dice-d20",
    reason: !combatExists ? noCombat : localizedText(commands.localize, "VEMOBILE.Combat.NoInitiativeAvailable", "No initiative rolls available"),
    invoke: commands.rollNPCCombatInitiative
  }) : button({
    className: "ve-gm-combat-control ve-gm-combat-next",
    visible: localizedText(commands.localize, "VEMOBILE.Interface.AppFrame.NextShort", "Next"),
    accessible: localizedText(commands.localize, "VEMOBILE.Interface.AppFrame.NextTurn", "Next Turn"),
    enabled: Boolean(combatExists && controls.canNext),
    iconName: "fa-chevron-right",
    reason: !combatExists ? noCombat : !controls.started ? waiting : noTurn,
    invoke: commands.nextCombatTurn
  });
  // A spotlight system with a hand-over (Daggerheart) clears the spotlight from the third slot.
  const spotlightBar = !presentation.turnOrderControls && typeof controls.canClearSpotlight === "boolean";
  const clear = spotlightBar && controls.started ? button({
    className: "ve-gm-combat-control ve-gm-combat-clear-spotlight",
    visible: localizedText(commands.localize, "VEMOBILE.DAGGERHEART.Combat.ClearSpotlight", "Clear spotlight"),
    accessible: localizedText(commands.localize, "VEMOBILE.DAGGERHEART.Combat.ClearSpotlight", "Clear spotlight"),
    enabled: Boolean(combatExists && controls.canClearSpotlight),
    iconName: "fa-moon",
    reason: !combatExists ? noCombat : localizedText(commands.localize, "VEMOBILE.DAGGERHEART.Combat.NoSpotlight", "Nobody has the spotlight"),
    invoke: commands.clearSpotlight
  }) : null;
  // Keep the centre button in the middle column when the side slots are empty.
  const spacer = spotlightBar && !previous ? node("span", { className: "ve-gm-combat-spacer", attrs: { "aria-hidden": "true" } }) : null;
  return node("div", {
    className: "ve-gm-combat-controls",
    attrs: { role: "group", "aria-label": localizedText(commands.localize, "VEMOBILE.Interface.AppFrame.GMCombatControls", "GM combat controls") },
    children: [previous ?? spacer, center, next ?? clear, status]
  });
}

// Render the compact initiative rail for combatants shown in the current Scene.
export function renderSceneCombatCarousel({ combat, commands, scope, carouselState = createCombatCarouselUiState(), getSceneViewport = () => null }) {
  const collapsed = carouselState.synchronize(combat);
  const presentation = combatPresentation(combat);
  const status = node("span", { className: "ve-scene-combat-status", attrs: { role: "status", "aria-live": "polite" } });
  const combatants = currentFirstCombatants(combat);
  const strip = node("div", {
    className: "ve-scene-combatants",
    attrs: { "aria-label": localizedText(commands.localize, "VEMOBILE.Interface.Presenter.CombatantsDragHorizontallyToInspectTurnOrder", "Combatants; drag horizontally to inspect turn order") },
    children: combatants.map((entry) => node("div", {
      className: `ve-scene-combatant${entry.current ? " is-current" : ""}${entry.defeated ? " is-defeated" : ""}${!presentation.turnOrderControls && entry.spotlightRequested ? " is-requesting" : ""}`,
      attrs: {
        title: entry.name,
        "aria-label": entry.current && entry.defeated ? localizedText(commands.localize, "VEMOBILE.Combat.CurrentDefeated", "{name}, current turn, defeated", { name: entry.name }) : entry.current ? localizedText(commands.localize, "VEMOBILE.Combat.Current", "{name}, current turn", { name: entry.name }) : entry.defeated ? localizedText(commands.localize, "VEMOBILE.Combat.DefeatedName", "{name}, defeated", { name: entry.name }) : entry.name,
        "aria-current": entry.current ? "step" : undefined,
        "data-ve-combatant-id": entry.id,
        "data-ve-scene-control": true
      },
      children: [
        entry.tokenImg || entry.img ? node("span", {
          className: "ve-combat-portrait ve-scene-combatant-portrait",
          attrs: { style: tokenPortraitStyle(entry.portrait), "data-token-fit": tokenPortraitFit(entry.portrait) },
          children: [node("img", { attrs: { src: entry.tokenImg || entry.img, alt: "", draggable: "false" } })]
        }) : icon("fa-user"),
        !presentation.usesInitiative || entry.initiative === null ? null : node("strong", { text: formatInitiative(entry.initiative, combat.initiativeDecimals, commands.readLocale?.() ?? "en") }),
        entry.defeated ? node("i", { className: "fa-solid fa-skull ve-scene-combatant-defeated", attrs: { "aria-hidden": "true" } }) : null,
        !presentation.turnOrderControls && entry.spotlightRequested ? node("i", { className: "fa-solid fa-hand ve-scene-combatant-requesting", attrs: { "aria-hidden": "true" } }) : null
      ].filter(Boolean)
    }))
  });
  const viewport = node("div", {
    className: "ve-scene-combatant-viewport",
    attrs: { "data-ve-scene-control": true },
    children: [strip]
  });
  const round = node("button", {
    className: "ve-scene-combat-round",
    attrs: {
      type: "button",
      title: presentation.showsRound ? localizedText(commands.localize, "VEMOBILE.Interface.Presenter.Round2", "Round {round}", { round: (combat.round) }) : undefined,
      "aria-label": collapsed ? localizedText(commands.localize, "VEMOBILE.Interface.Presenter.ExpandCombatCarousel", "Expand Combat Carousel") : localizedText(commands.localize, "VEMOBILE.Interface.Presenter.CollapseCombatCarousel", "Collapse Combat Carousel"),
      "aria-pressed": String(!collapsed),
      "data-ve-scene-control": true
    },
    // The round button is also the collapse control, so it stays when the round is not shown.
    children: [
      presentation.showsRound ? node("span", { className: "ve-scene-combat-round-label", text: localizedText(commands.localize, "VEMOBILE.Interface.Presenter.Round", "Round") }) : null,
      presentation.showsRound ? node("strong", { className: "ve-scene-combat-round-value", text: combat.round }) : null,
      node("i", { className: `fa-solid ${collapsed ? "fa-chevron-right" : "fa-chevron-left"} ve-scene-combat-round-chevron`, attrs: { "aria-hidden": "true" } })
    ]
  }, scope);
  const endTurn = !presentation.turnOrderControls ? null : node("button", {
    className: "ve-scene-combat-end-turn",
    attrs: {
      type: "button",
      "aria-label": localizedText(commands.localize, "VEMOBILE.Interface.Presenter.EndTurn", "End Turn"),
      title: combat.canEndTurn ? localizedText(commands.localize, "VEMOBILE.Interface.Presenter.EndTurn", "End Turn") : localizedText(commands.localize, "VEMOBILE.Interface.Presenter.YouCannotEndThisTurn", "You cannot end this turn"),
      "aria-disabled": String(!combat.canEndTurn),
      disabled: !combat.canEndTurn,
      "data-ve-scene-control": true
    },
    on: { /* Lock End Turn during the native request and release its busy state only while the control remains owned. */ click: async (event) => {
      const button = event.currentTarget;
      if (button.disabled) return;
      button.disabled = true;
      button.setAttribute("aria-busy", "true");
      try { await commands.endCombatTurn(combat.id); }
      catch (error) {
        if (!scope.disposed) {
          status.textContent = error?.message ?? localizedText(commands.localize, "VEMOBILE.Interface.Presenter.CouldNotEndTurn", "Could not end turn.");
          button.disabled = false;
        }
      } finally {
        if (!scope.disposed) button.removeAttribute("aria-busy");
      }
    } },
    children: endTurnContents(commands)
  }, scope);
  const carousel = node("aside", {
    className: "ve-scene-combat-carousel",
    attrs: { "aria-label": presentation.showsRound ? localizedText(commands.localize, "VEMOBILE.Interface.Presenter.RoundCombatTurnOrder", "Round {round} combat turn order", { round: (combat.round) }) : localizedText(commands.localize, "VEMOBILE.Interface.Presenter.CombatTurnOrder", "Combat turn order"), "data-ve-scene-control": true },
    children: [
      round,
      viewport,
      endTurn,
      status
    ]
  });
  // Reflect the saved collapsed state in the rail and its control label.
  const applyCollapsed = (value) => {
    carousel.classList.toggle("is-collapsed", value);
    round.setAttribute("aria-label", value ? localizedText(commands.localize, "VEMOBILE.Interface.Presenter.ExpandCombatCarousel", "Expand Combat Carousel") : localizedText(commands.localize, "VEMOBILE.Interface.Presenter.CollapseCombatCarousel", "Collapse Combat Carousel"));
    round.setAttribute("aria-pressed", String(!value));
    round.classList.toggle("is-expanded", !value);
    const chevron = round.querySelector(".ve-scene-combat-round-chevron");
    chevron?.classList.toggle("fa-chevron-left", !value);
    chevron?.classList.toggle("fa-chevron-right", value);
    if (endTurn) endTurn.hidden = value;
    for (const combatant of strip.children) combatant.hidden = value && !combatant.classList.contains("is-current");
    if (!value) drag.reset();
  };
  scope.listen(round, "click", () => applyCollapsed(carouselState.toggle()));
  // Build an action only when its current combatant record grants that capability.
  const actionFor = (combatantId, capability, action, fallback) => {
    const combatant = combatants.find((entry) => entry.id === combatantId);
    if (!combatant?.[capability]) return;
    void Promise.resolve(action(combatantId)).catch((error) => {
      if (!scope.disposed) status.textContent = error?.message ?? fallback;
    });
  };
  const drag = bindCombatantCarouselDrag(viewport, scope, {
    rail: strip,
    onTap: (combatantId) => actionFor(combatantId, "canFocus", (id) => commands.centerCombatant(combat.id, id, getSceneViewport()), localizedText(commands.localize, "VEMOBILE.Interface.Presenter.CouldNotCenterThatCombatant", "Could not center that combatant.")),
    onLongPress: (combatantId) => actionFor(combatantId, "canTarget", (id) => commands.targetCombatant(combat.id, id), localizedText(commands.localize, "VEMOBILE.Interface.Presenter.CouldNotChangeThatTarget", "Could not change that target."))
  });
  applyCollapsed(collapsed);
  return carousel;
}

// Return the compact label used for the current combatant's end-turn action.
function endTurnContents(commands) {
  return [
    node("span", { className: "ve-scene-combat-end-turn-copy ve-scene-combat-end-turn-line", text: localizedText(commands.localize, "VEMOBILE.Interface.Presenter.EndTurn", "End Turn") }),
    node("span", { className: "ve-scene-combat-end-turn-chevron", children: [icon("fa-chevron-right")] })
  ];
}

/** Scene-lifetime UI state; intentionally separate from authoritative Combat state. */
// Retain carousel scroll and collapse preferences between renders.
export function createCombatCarouselUiState() {
  let combatId = "";
  let collapsed = false;
  return Object.freeze({
    // Reset carousel collapse state when a different encounter replaces the currently remembered combat.
    synchronize(combat) {
      const nextCombatId = String(combat?.id ?? "");
      if (!nextCombatId || nextCombatId !== combatId) collapsed = false;
      combatId = nextCombatId;
      return collapsed;
    },
    toggle() {
      collapsed = !collapsed;
      return collapsed;
    },
    reset() {
      combatId = "";
      collapsed = false;
    },
    get collapsed() { return collapsed; }
  });
}

/** Shared 500ms press, tap, and horizontal-drag arbitration for the portrait rail. */
// Bind long-press rail dragging and click suppression to the carousel owner scope.
export function bindCombatantCarouselDrag(viewport, scope, {
  rail = viewport,
  movementThreshold = LONG_PRESS_MOVEMENT_THRESHOLD,
  longPressMs = LONG_PRESS_DURATION_MS,
  onTap = () => {},
  onLongPress = () => {},
  getCombatantId = combatantIdFromPointer,
  getWindow = () => globalThis.window,
  getDocument = () => globalThis.document,
  setTimeoutFn = globalThis.setTimeout,
  clearTimeoutFn = globalThis.clearTimeout,
  haptic = pulseHoldHaptic
} = {}) {
  const eventWindow = getWindow() ?? viewport;
  const eventDocument = getDocument();
  let drag = null;
  let suppressTap = false;
  let railOffset = 0;
  // Release pointer capture and reset the active drag without changing rail state.
  const cancel = () => {
    const active = drag;
    drag = null;
    if (active?.timer !== null && active?.timer !== undefined) clearTimeoutFn(active.timer);
    if (active?.captured) viewport.releasePointerCapture?.(active.pointerId);
  };
  // Arm dragging after the hold delay only while the pressed row remains mounted.
  const armLongPress = (interaction) => {
    if (!interaction.combatantId) return;
    interaction.timer = setTimeoutFn(() => {
      if (drag !== interaction || interaction.dragged || interaction.longPressed || scope.disposed) return;
      interaction.timer = null;
      interaction.longPressed = true;
      suppressTap = true;
      haptic?.();
      onLongPress(interaction.combatantId);
    }, Math.max(0, Number(longPressMs) || LONG_PRESS_DURATION_MS));
  };
  // Record the pressed combatant and schedule its scoped long-press timer.
  const pointerDown = (event) => {
    if (event.button !== undefined && event.button !== 0) return;
    cancel();
    let captured = false;
    try {
      if (typeof viewport.setPointerCapture === "function") {
        viewport.setPointerCapture(event.pointerId);
        captured = true;
      }
    } catch { /* Pointer capture is an optional enhancement. */ }
    drag = {
      pointerId: event.pointerId,
      x: Number(event.clientX),
      offset: railOffset,
      combatantId: String(getCombatantId(event) ?? ""),
      dragged: false,
      longPressed: false,
      timer: null,
      captured
    };
    armLongPress(drag);
    event.preventDefault?.();
    event.stopPropagation?.();
  };
  // Move the rail after arming and cancel if its screen geometry has changed.
  const pointerMove = (event) => {
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (drag.longPressed) {
      event.preventDefault?.();
      event.stopPropagation?.();
      return;
    }
    const delta = Number(event.clientX) - drag.x;
    if (!drag.dragged && Math.abs(delta) < movementThreshold) return;
    drag.dragged = true;
    if (drag.timer !== null && drag.timer !== undefined) clearTimeoutFn(drag.timer);
    drag.timer = null;
    railOffset = clampCarouselRailOffset(drag.offset - delta, viewport, rail);
    rail.style.transform = `translate3d(${-railOffset}px, 0, 0)`;
    event.preventDefault?.();
    event.stopPropagation?.();
  };
  // End the gesture and suppress the synthetic click produced by a drag.
  const pointerEnd = (event, cancelled = false) => {
    if (!drag || drag.pointerId !== event.pointerId) return;
    const active = drag;
    suppressTap ||= active.dragged || active.longPressed;
    cancel();
    if (!cancelled && active.combatantId && !active.dragged && !active.longPressed) onTap(active.combatantId);
  };
  // Consume only a post-drag click, leaving ordinary row selection available.
  const click = (event) => {
    if (!suppressTap) return;
    suppressTap = false;
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  // Cancel pending gesture state and remove temporary drag presentation.
  const reset = () => {
    railOffset = 0;
    rail.style.transform = "";
    cancel();
  };
  scope.listen(viewport, "pointerdown", pointerDown, { passive: false });
  scope.listen(eventWindow, "pointermove", pointerMove, { passive: false });
  scope.listen(eventWindow, "pointerup", pointerEnd, { passive: true });
  scope.listen(eventWindow, "pointercancel", (event) => pointerEnd(event, true), { passive: true });
  scope.listen(viewport, "lostpointercapture", (event) => pointerEnd(event, true), { passive: true });
  scope.listen(eventWindow, "pagehide", cancel, { passive: true });
  scope.listen(eventWindow, "blur", cancel, { passive: true });
  if (eventDocument) scope.listen(eventDocument, "visibilitychange", () => {
    if (eventDocument.hidden) cancel();
  }, { passive: true });
  scope.listen(viewport, "click", click, { capture: true });
  scope.own(reset);
  return Object.freeze({ reset });
}

// Resolve the nearest rail row to its stable combatant ID.
function combatantIdFromPointer(event) {
  return event.target?.closest?.("[data-ve-combatant-id]")?.getAttribute?.("data-ve-combatant-id") ?? "";
}

// Clamp the rail's horizontal offset to its current measured content bounds.
function clampCarouselRailOffset(offset, viewport, rail) {
  const visibleWidth = Number(viewport.clientWidth ?? viewport.offsetWidth ?? 0);
  const railWidth = Number(rail.scrollWidth ?? rail.offsetWidth ?? 0);
  const maximum = visibleWidth > 0 && railWidth > visibleWidth ? railWidth - visibleWidth : Number.MAX_SAFE_INTEGER;
  return Math.min(Math.max(0, Number(offset) || 0), maximum);
}

// Render one combatant's initiative, health, and currently permitted controls.
function combatantRow(combat, combatant, commands, status, scope, presentation = combatPresentation(combat), gmControls = null) {
  // Prevent duplicate row actions and report failures while this row is mounted.
  const run = async (button, action) => {
    button.disabled = true;
    status.classList.remove("is-error");
    status.textContent = "";
    try { await action(); }
    catch (error) {
      if (!scope.disposed) {
        status.classList.add("is-error");
        status.textContent = error?.message ?? localizedText(commands.localize, "VEMOBILE.Interface.Presenter.TheCombatActionFailed", "The combat action failed.");
      }
    } finally {
      if (!scope.disposed) button.disabled = false;
    }
  };
  const controls = [];
  if (presentation.usesInitiative && combatant.canRollInitiative) controls.push(node("button", {
    className: "ve-combat-roll-initiative",
    attrs: { type: "button", "aria-label": localizedText(commands.localize, "VEMOBILE.Interface.Presenter.RollInitiativeFor", "Roll initiative for {name}", { name: (combatant.name) }), title: localizedText(commands.localize, "VEMOBILE.Interface.Presenter.RollInitiative", "Roll initiative") },
    on: { click: (event) => run(event.currentTarget, () => commands.rollCombatInitiative(combat.id, combatant.id)) },
    children: [icon("fa-dice-d20")]
  }, scope));
  if (combatant.canTarget) controls.push(node("button", {
    attrs: { type: "button", "aria-label": localizedText(commands.localize, "VEMOBILE.Interface.Presenter.Target", "Target {name}", { name: (combatant.name) }), title: localizedText(commands.localize, "VEMOBILE.Interface.Presenter.Target2", "Target") },
    on: { click: (event) => run(event.currentTarget, () => commands.targetCombatant(combat.id, combatant.id)) },
    children: [icon("fa-bullseye")]
  }, scope));
  if (combatant.canFocus) controls.push(node("button", {
    attrs: { type: "button", "aria-label": localizedText(commands.localize, "VEMOBILE.Interface.Presenter.Focus", "Focus {name}", { name: (combatant.name) }), title: localizedText(commands.localize, "VEMOBILE.Interface.Presenter.Focus2", "Focus") },
    on: { click: (event) => run(event.currentTarget, () => commands.focusCombatant(combat.id, combatant.id)) },
    children: [icon("fa-arrows-to-eye")]
  }, scope));
  // Spotlight systems: who holds or wants the spotlight, the owner's ask and the GM's hand-over.
  const spotlight = presentation.turnOrderControls ? null : spotlightRowParts(combat, combatant, commands, scope, run, gmControls);
  return node("li", {
    className: `${combatant.current ? "is-current" : ""}${combatant.defeated ? " is-defeated" : ""}${spotlight ? " is-spotlight" : ""}${spotlight?.actions ? " has-spotlight-actions" : ""}${combatant.spotlightRequested && spotlight ? " is-requesting" : ""}`,
    attrs: { "aria-current": combatant.current ? "step" : undefined },
    children: [
      node("span", { className: "ve-combat-portrait", children: [combatant.tokenImg || combatant.img ? node("span", {
        className: "ve-token-portrait-footprint",
        attrs: { style: tokenPortraitStyle(combatant.portrait), "data-token-fit": tokenPortraitFit(combatant.portrait) },
        children: [node("img", { attrs: { src: combatant.tokenImg || combatant.img, alt: "" } })]
      }) : icon("fa-user")] }),
      node("div", { className: "ve-combat-name", children: [node("strong", { text: combatant.name }), combatant.defeated ? node("small", { text: localizedText(commands.localize, "VEMOBILE.Interface.Presenter.Defeated", "Defeated") }) : null, ...(spotlight?.details ?? [])].filter(Boolean) }),
      !presentation.usesInitiative ? null : combatant.initiative === null ? node("span", { className: "ve-combat-initiative is-empty", text: "—" }) : node("span", { className: "ve-combat-initiative", text: formatInitiative(combatant.initiative, combat.initiativeDecimals, commands.readLocale?.() ?? "en") }),
      controls.length ? node("div", { className: "ve-combat-row-controls", children: controls }) : null,
      spotlight?.actions ?? null
    ].filter(Boolean)
  });
}

const DH_COMBAT = "VEMOBILE.DAGGERHEART.Combat";

// The GM request captured from the published controls, as the GM bar sends it.
function gmCombatRequest(controls) {
  return {
    combatId: controls.combatId,
    combatInstanceRevision: controls.combatInstanceRevision,
    round: controls.round,
    turn: controls.turn,
    currentCombatantId: controls.currentCombatantId
  };
}

// The spotlight state line, the action tokens and the row's buttons for a spotlight system.
function spotlightRowParts(combat, combatant, commands, scope, run, gmControls) {
  const text = (key, fallback, data) => localizedText(commands.localize, `${DH_COMBAT}.${key}`, fallback, data);
  const locale = commands.readLocale?.() ?? "en";
  const waiting = combat.combatants.filter((entry) => entry.spotlightRequested).length;
  const state = combatant.current
    ? node("small", { className: "ve-combat-spotlight-state is-holder", children: [icon("fa-sun"), node("span", { text: text("HasSpotlight", "Has the spotlight") })] })
    : combatant.spotlightRequested
      ? node("small", { className: "ve-combat-spotlight-state is-requesting", children: [icon("fa-hand"), node("span", {
        text: combat.spotlight?.requestQueue === true && waiting > 1 && combatant.spotlightRequestOrder > 0
          ? `${text("WantsSpotlight", "Wants the spotlight")} · ${text("QueuePlace", "{place} of {count} in the queue", { place: localizedNumber(combatant.spotlightRequestOrder, locale), count: localizedNumber(waiting, locale) })}`
          : text("WantsSpotlight", "Wants the spotlight")
      })] })
      : null;
  const tokens = Number.isInteger(combatant.actionTokens) && Number.isInteger(combat.spotlight?.actionTokens) ? (() => {
    const max = combat.spotlight.actionTokens;
    const left = Math.min(Math.max(0, combatant.actionTokens), max);
    return node("span", {
      className: "ve-combat-action-tokens",
      attrs: { role: "img", "aria-label": text("ActionTokens", "{count} of {max} action tokens", { count: localizedNumber(left, locale), max: localizedNumber(max, locale) }) },
      children: Array.from({ length: max }, (_, index) => node("i", { className: `fa-solid fa-bolt${index < left ? "" : " is-spent"}`, attrs: { "aria-hidden": "true" } }))
    });
  })() : null;

  const buttons = [];
  if (combatant.canRequestSpotlight && (!combatant.current || combatant.spotlightRequested) && typeof commands.requestSpotlight === "function") {
    const asking = combatant.spotlightRequested === true;
    buttons.push(node("button", {
      className: `ve-combat-spotlight-request${asking ? " is-active" : ""}`,
      attrs: { type: "button", "aria-pressed": String(asking), "aria-label": text("RequestFor", "Ask for the spotlight for {name}", { name: combatant.name }) },
      on: { click: (event) => run(event.currentTarget, () => commands.requestSpotlight(combat.id, combatant.id, !asking)) },
      children: [icon(asking ? "fa-hand-sparkles" : "fa-hand"), node("span", { text: asking ? text("CancelRequest", "Cancel request") : text("RequestSpotlight", "Request spotlight") })]
    }, scope));
  }
  if (gmControls?.isGM && gmControls.canGiveSpotlight === true && gmControls.combatId === combat.id && !combatant.current && typeof commands.giveSpotlight === "function") {
    buttons.push(node("button", {
      className: "ve-combat-spotlight-give",
      attrs: { type: "button", "aria-label": text("GiveSpotlightTo", "Give the spotlight to {name}", { name: combatant.name }) },
      on: { click: (event) => run(event.currentTarget, () => commands.giveSpotlight({ ...gmCombatRequest(gmControls), combatantId: combatant.id })) },
      children: [icon("fa-sun"), node("span", { text: text("GiveSpotlight", "Give spotlight") })]
    }, scope));
  }
  return {
    details: [state, tokens].filter(Boolean),
    actions: buttons.length ? node("div", { className: "ve-combat-spotlight-actions", children: buttons }) : null
  };
}

// Explain why this combat view has no active combat rows to show.
function emptyCombat(title, detail) {
  return node("div", { className: "ve-combat-empty", children: [icon("fa-shield-halved"), node("h2", { text: title }), node("p", { text: detail })] });
}

// Format initiative using localized digits and the requested decimal precision.
export function formatInitiative(value, decimals = 0, locale = "en") {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return "—";
  return localizedNumber(Number(value), locale, Number(decimals) === 2 ? 2 : 0);
}
