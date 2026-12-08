// The Daggerheart identity header. It keeps the shared compact header's structure (identity band,
// vitals group, four vitals), so the frame collapses it on scroll and the wide tablet column
// styles it like the other sheets. Hit Points and Stress count marks; the track shows what is left.
import { icon, node } from "../../../../ui/dom.mjs";
import { DEFAULT_HEADER_ARTWORK } from "../../../../kernel/header-banner.mjs";
import { resolveDaggerheartHeaderBanner } from "../../../../kernel/daggerheart-class-appearance.mjs";
import { loadCustomHeaderArtwork } from "../../../../ui/custom-header-artwork.mjs";
import { applyBannerArtwork } from "../../../../ui/header-banner-artwork.mjs";
import { createCharacterMenuController } from "../../character-menu.mjs";
import { bindActorPlacementHold } from "../../portrait-token-gesture.mjs";
import { classLine, heritageLine, hitPointsRemainingPercent, resourceText } from "./sheet-model.mjs";
import { can, number, shared, t } from "./controls.mjs";

function describeActor(entry) {
  return (entry.classes ?? []).map((item) => item.name).filter(Boolean).join(" / ") || entry.type || "";
}

// Try the banner candidates in order; a result that arrives after this header was replaced is dropped.
function loadBannerArtwork(header, candidates, scope) {
  if (!candidates.length || typeof Image !== "function") return;
  let cancelled = false;
  scope.own(() => { cancelled = true; });
  const tryCandidate = (index) => {
    const candidate = candidates[index];
    if (!candidate || cancelled) return;
    const image = new Image();
    image.onload = () => { if (!cancelled) applyBannerArtwork(header, candidate, image, scope); };
    image.onerror = () => tryCandidate(index + 1);
    image.src = candidate.url;
  };
  tryCandidate(0);
}

function vital(key, label, value, iconName) {
  return node("span", { className: `ve-character-header-vital ve-dh-vital is-${key}`, dataset: { vital: key }, children: [
    node("small", { text: label }),
    node("span", { className: "ve-header-vital-value", children: [icon(iconName), node("strong", { text: value })] })
  ] });
}

function headerVitals(actor, commands) {
  const daggerheart = actor.daggerheart ?? {};
  const resources = daggerheart.resources ?? {};
  const thresholds = daggerheart.damageThresholds ?? {};
  const shown = (value) => Number.isFinite(Number(value)) ? number(commands, value) : "—";
  return node("div", { className: "ve-character-header-vitals", attrs: { "aria-label": shared(commands, "VEMOBILE.Character.Presenter.CharacterVitals", "Character vitals") }, children: [
    vital("evasion", t(commands, "Evasion", "Evasion"), shown(daggerheart.evasion), "fa-wind"),
    vital("armor", resources.armor?.label || t(commands, "Resources.armor", "Armor"), resources.armor?.itemId ? resourceText(resources.armor) : "—", "fa-shield-halved"),
    vital("hope", resources.hope?.label || t(commands, "Resources.hope", "Hope"), resources.hope ? resourceText(resources.hope) : "—", "fa-sun"),
    vital("thresholds", t(commands, "Thresholds.Short", "Thresholds"), `${shown(thresholds.major)}/${shown(thresholds.severe)}`, "fa-heart-crack")
  ] });
}

function hitPoints(actor, commands, scope) {
  const resources = actor.daggerheart?.resources ?? {};
  const hpLabel = resources.hitPoints?.label || t(commands, "Resources.hitPoints", "Hit Points");
  const stressLabel = resources.stress?.label || t(commands, "Resources.stress", "Stress");
  const hp = { value: Number(resources.hitPoints?.value) || 0, max: Number(resources.hitPoints?.max) || 0 };
  const stress = { value: Number(resources.stress?.value) || 0, max: Number(resources.stress?.max) || 0 };
  const marked = (label, resource) => t(commands, "MarkedOf", "{label}: {value} of {max} marked", { label, value: resource.value, max: resource.max });
  // The trackers themselves are on the Overview tab (or beside the header in the wide layout).
  const showTrackers = () => commands.selectCharacterTab?.("overview");
  const fill = node("i", { className: "ve-character-health-current" });
  fill.style.width = `${hitPointsRemainingPercent(resources.hitPoints)}%`;
  return node("div", { className: "ve-character-vitals-group", children: [
    node("section", { className: "ve-character-header-hp ve-dh-header-marks", attrs: { "aria-label": `${marked(hpLabel, hp)}; ${marked(stressLabel, stress)}` }, children: [
      node("button", { className: "ve-character-header-hp-main", attrs: { type: "button", "aria-label": marked(hpLabel, hp) }, on: { click: showTrackers }, children: [
        node("small", { text: hpLabel }),
        node("div", { className: "ve-character-header-hp-value", children: [node("i", { className: "fa-sharp fa-solid fa-heart", attrs: { "aria-hidden": "true" } }),
          node("strong", { text: number(commands, hp.value) }), node("span", { text: `/ ${number(commands, hp.max)}` })] })
      ] }, scope),
      node("button", { className: "ve-character-header-temp-hp", attrs: { type: "button", "aria-label": marked(stressLabel, stress) }, on: { click: showTrackers }, children: [
        node("small", { text: stressLabel }),
        // Drawn as the Hit Points value is: the marks large, the maximum small beside them.
        node("div", { className: "ve-character-header-hp-value", children: [node("i", { className: "fa-sharp fa-solid fa-bolt", attrs: { "aria-hidden": "true" } }),
          node("strong", { text: number(commands, stress.value) }), node("span", { text: `/ ${number(commands, stress.max)}` })] })
      ] }, scope)
    ] }),
    node("div", { className: `ve-character-header-health-track${hp.max > 0 ? "" : " is-neutral"}`, attrs: { role: "img", "aria-label": marked(hpLabel, hp) }, children: [fill] })
  ] });
}

function levelBadge(actor, commands) {
  const daggerheart = actor.daggerheart ?? {};
  const levelLabel = actor.header?.labels?.level || shared(commands, "VEMOBILE.Character.Header.level", "Level");
  const tierLabel = t(commands, "TierLabel", "Tier");
  return node("div", { className: "ve-character-level-badge", attrs: { "aria-label": `${levelLabel} ${daggerheart.level ?? ""}, ${tierLabel} ${daggerheart.tier ?? ""}` }, children: [
    node("strong", { text: number(commands, daggerheart.level) }),
    node("small", { className: "ve-character-proficiency", children: [node("span", { text: `${tierLabel} ` }), node("b", { text: number(commands, daggerheart.tier) })] })
  ] });
}

/** Compose the identity header and the Actor chooser it opens. Rebuilt whenever the Actor record changes. */
export function characterSelector({ actors, actor, state, commands, scope, settings, overlayHost = null }) {
  let open = false;
  let placementHold = null;
  const daggerheart = actor.daggerheart ?? {};
  const arrow = icon("fa-chevron-down");
  const menuController = createCharacterMenuController({ actors, selectedActor: actor, commands, onClose: () => setOpen(false), scope, describeActor });
  const menu = menuController.element;
  const trigger = node("button", {
    className: "ve-character-select-trigger",
    attrs: { type: "button", "aria-haspopup": "menu", "aria-expanded": "false",
      "aria-label": shared(commands, "VEMOBILE.Character.Presenter.SelectCharacterCurrentCharacter", "Select character. Current character: {name}", { name: actor.name }) },
    on: { click: () => setOpen(!open) },
    children: [arrow]
  }, scope);
  const portraitTitle = shared(commands, "VEMOBILE.Character.PortraitOf", "{name}'s portrait", { name: actor.name });
  const portraitButton = node("button", {
    className: "ve-character-portrait-button",
    attrs: { type: "button", "aria-label": shared(commands, "VEMOBILE.Character.ViewPortrait", "View {name} portrait", { name: actor.name }) },
    on: { click: () => { if (actor.img) commands.openCharacterPortrait?.({ src: actor.img, name: portraitTitle }); } },
    children: [node("img", { attrs: { src: actor.img || undefined, alt: portraitTitle } })]
  }, scope);
  const classes = classLine(daggerheart);
  const heritage = heritageLine(daggerheart);
  const levelLabel = actor.header?.labels?.level || shared(commands, "VEMOBILE.Character.Header.level", "Level");
  const header = node("article", { className: "ve-sheet-identity ve-compact-header ve-dh-header", dataset: { classArt: "fallback" }, children: [
    node("div", { className: "ve-character-identity-band", children: [
      node("div", { className: `ve-sheet-portrait-frame${daggerheart.death?.state ? " is-downed" : ""}`, children: [portraitButton] }),
      node("div", { className: "ve-sheet-identity-copy", children: [
        node("h2", { text: actor.name, attrs: { title: actor.name } }),
        classes ? node("p", { className: "ve-dh-class-line", children: [node("span", { text: classes })] }) : null,
        heritage ? node("p", { className: "ve-character-origin", children: [node("span", { className: "ve-character-origin-copy", text: heritage })] }) : null,
        node("p", { className: "ve-character-compact-summary", attrs: { "aria-hidden": "true" }, children: [
          node("span", { className: "ve-character-compact-level", text: [`${levelLabel} ${number(commands, daggerheart.level)}`, classes].filter(Boolean).join(" · ") })
        ] })
      ] }),
      node("div", { className: "ve-character-identity-controls", children: [trigger, node("div", { className: "ve-character-badge-group", children: [levelBadge(actor, commands)] })] })
    ] }),
    hitPoints(actor, commands, scope),
    headerVitals(actor, commands)
  ] });
  const banner = resolveDaggerheartHeaderBanner(actor, settings.headerArtwork ?? DEFAULT_HEADER_ARTWORK, settings.customHeader);
  if (banner.choice === "custom") loadCustomHeaderArtwork(header, banner.candidates, scope);
  else loadBannerArtwork(header, banner.candidates, scope);
  if (overlayHost) { overlayHost.append(menu); scope.own(() => menu.remove()); }
  const selector = node("div", { className: "ve-character-selector ve-dh-character-selector", children: [header, ...(overlayHost ? [] : [menu])] });
  if (portraitButton.ownerDocument) {
    placementHold = bindActorPlacementHold({ portrait: portraitButton, actor, actors, chooser: menu, menuHost: overlayHost ?? selector,
      state, commands, scope, closeChooser: () => setOpen(false) });
  }

  // Mount the lazy chooser on open and release its rows on close.
  function setOpen(next) {
    open = Boolean(next);
    if (!open) placementHold?.cancel();
    selector.classList.toggle("is-open", open);
    trigger.setAttribute("aria-expanded", String(open));
    arrow.classList.toggle("fa-chevron-down", !open);
    arrow.classList.toggle("fa-chevron-up", open);
    if (open) menuController.mount();
    else menuController.unmount();
    menu.toggleAttribute("hidden", !open);
  }

  scope.listen(document, "pointerdown", (event) => {
    if (open && !selector.contains(event.target) && !menu.contains(event.target)) setOpen(false);
  }, { passive: true });
  return selector;
}

/** One short line while the character still needs the native sheet: finishing setup, or a level-up. */
export function setupNotice(actor, commands, scope) {
  const daggerheart = actor.daggerheart ?? {};
  const kind = daggerheart.needsSetup ? "setup" : daggerheart.canLevelUp ? "levelup" : "";
  if (!kind) return null;
  const message = kind === "setup"
    ? t(commands, "NeedsSetup", "Finish this character on the Foundry sheet: choose a class, subclass, ancestry and community.")
    : t(commands, "CanLevelUp", "A level-up is waiting. Level up on the Foundry sheet.");
  const open = can(actor, "nativeEditor") && typeof commands.openNativeActorEditor === "function" ? node("button", {
    className: "ve-dh-notice-action", attrs: { type: "button" },
    on: { click: async (event) => {
      const button = event.currentTarget;
      if (button.disabled) return;
      button.disabled = true;
      try { await commands.openNativeActorEditor({ actorSourceUuid: actor.sourceUuid }); }
      catch (error) { commands.recordCharacterError?.(error); }
      finally { if (!scope.disposed) button.disabled = false; }
    } },
    children: [icon("fa-up-right-from-square"), node("span", { text: t(commands, "OpenFoundrySheet", "Open Foundry sheet") })]
  }, scope) : null;
  return node("div", { className: "ve-dh-notice", attrs: { role: "status" }, dataset: { notice: kind }, children: [
    icon(kind === "setup" ? "fa-circle-exclamation" : "fa-arrow-up-right-dots"), node("p", { text: message }), open
  ] });
}
