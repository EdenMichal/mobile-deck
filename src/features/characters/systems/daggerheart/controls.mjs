// Building blocks the Daggerheart panels share: localized text, capability checks, command
// dispatch with the standard failure notification, cards, expandable rows and description text.
// The markup reuses the shared sheet classes (cards, collections, item rows) so the sheet reads
// like the others; only what Daggerheart adds carries a ve-dh- class.
import { icon, node } from "../../../../ui/dom.mjs";
import { localizedNumber, localizedText } from "../../../../ui/localized-text.mjs";
import { ACTOR_COMMANDS } from "../../../../kernel/command-names.mjs";
import { characterErrorMessage, notifyCharacter } from "../../notifications.mjs";
import { plainTextBlocks, trackerSummary } from "./sheet-model.mjs";

const SHEET_KEY = "VEMOBILE.DAGGERHEART.Sheet";
// Above this many pips a read-only tracker shows its numbers only.
const MAX_TRACKER_DOTS = 12;

/** A Daggerheart sheet string: `key` is relative to VEMOBILE.DAGGERHEART.Sheet. */
export function t(commands, key, fallback, data) {
  return localizedText(commands?.localize, `${SHEET_KEY}.${key}`, fallback, data);
}

/** A string another part of Mobile Deck already owns, by its full key. */
export function shared(commands, key, fallback, data) {
  return localizedText(commands?.localize, key, fallback, data);
}

export function number(commands, value) {
  return localizedNumber(Number(value ?? 0), commands?.locale ?? "en");
}

/** Read one published capability. A list capability (rollTrait) is narrowed to one key. */
export function can(actor, capability, key = null) {
  const value = actor?.capabilities?.[capability];
  return Array.isArray(value) ? (key === null ? value.length > 0 : value.includes(key)) : value === true;
}

/** True while the sheet still shows the Actor a command was sent for. */
export function current(commands, actor, scope) {
  return commands.daggerheartCurrent?.(actor.sourceUuid) ?? !scope.disposed;
}

function setPending(button, pending) {
  if (!button) return;
  button.disabled = pending;
  button.classList.toggle("is-pending", pending);
  if (pending) button.setAttribute("aria-busy", "true");
  else button.removeAttribute("aria-busy");
}

/** Run one named command for this Actor. The next snapshot redraws the sheet, so nothing here
 * assumes the outcome; a refusal becomes the standard notification. Resolves to the command
 * output, or null when it failed. */
export async function issueCommand({ button = null, actor, command, payload = {}, commands, scope, failure = "" }) {
  if (scope.disposed || button?.disabled) return null;
  setPending(button, true);
  try {
    return await commands.execute(command, { actorSourceUuid: actor.sourceUuid, ...payload }) ?? {};
  } catch (error) {
    if (current(commands, actor, scope)) {
      const fallback = failure || t(commands, "ActionFailed", "That action could not be completed.");
      notifyCharacter(commands, actor.sourceUuid, characterErrorMessage(commands, error, fallback, { readOnly: command === ACTOR_COMMANDS.OPEN_ITEM_SHEET }), "error");
    }
    return null;
  } finally {
    if (button && !scope.disposed && button.isConnected !== false) setPending(button, false);
  }
}

export function sectionHeading(title, iconName, action = null) {
  return node("header", { className: "ve-sheet-card-heading", children: [icon(iconName), node("h3", { text: title }), action] });
}

export function sheetCard(title, iconName, children, { className = "", action = null } = {}) {
  return node("section", { className: `ve-sheet-card${className ? ` ${className}` : ""}`, children: [sectionHeading(title, iconName, action), ...children] });
}

export function emptyLine(message) {
  return node("p", { className: "ve-sheet-empty", text: message });
}

/** A collapsible group inside a collection card. `key` keeps it open or closed across redraws. */
export function collectionSection(key, label, count, children, open = true) {
  return node("details", {
    className: "ve-sheet-collection-section",
    attrs: { open },
    dataset: { section: key, dhDisclosure: `section:${key}` },
    children: [
      node("summary", { children: [icon("fa-chevron-right"), node("span", { text: label }), node("b", { text: count })] }),
      node("div", { className: "ve-sheet-collection-list", children })
    ]
  });
}

function itemArt(img) {
  return node("span", { className: "ve-sheet-item-art", children: [img ? node("img", { attrs: { src: img, alt: "", loading: "lazy" } }) : icon("fa-circle")] });
}

/** One expandable row: art, name over a subtitle, an optional trailing readout, then the body. */
export function itemRow({ id, group, img, name, subtitle = "", trailing = null, body = [], className = "" }) {
  return node("details", {
    className: `ve-sheet-item-detail ve-dh-item${className ? ` ${className}` : ""}`,
    dataset: { itemId: id, dhDisclosure: `${group}:${id}` },
    children: [
      node("summary", { className: "ve-sheet-item-row", children: [
        itemArt(img),
        node("span", { className: "ve-sheet-item-middle", children: [
          node("span", { className: "ve-sheet-item-copy", children: [node("strong", { text: name }), subtitle ? node("small", { text: subtitle }) : null] }),
          trailing
        ] }),
        icon("fa-chevron-right")
      ] }),
      node("div", { className: "ve-sheet-item-inline", children: body })
    ]
  });
}

export function tagList(tags) {
  const shown = tags.filter(Boolean);
  return shown.length ? node("div", { className: "ve-sheet-item-inline-tags", children: shown.map((tag) => node("span", { text: tag })) }) : null;
}

export function factList(facts) {
  const shown = facts.filter(([, value]) => value !== "" && value !== null && value !== undefined);
  return shown.length ? node("dl", { className: "ve-sheet-item-inline-facts", children: shown.flatMap(([label, value]) => [node("dt", { text: label }), node("dd", { text: value })]) }) : null;
}

/** Stored description HTML shown as plain paragraphs. Nothing from the record is parsed as HTML. */
export function descriptionNode(html, commands) {
  const blocks = plainTextBlocks(html);
  return node("div", { className: "ve-sheet-item-inline-description ve-dh-description", children: blocks.length
    ? blocks.map((block) => node("p", { text: block }))
    : [node("p", { className: "ve-dh-muted", text: shared(commands, "VEMOBILE.Character.Presenter.NoDescriptionIsAvailableForThisItem", "No description is available for this item.") })] });
}

/** A feature or card tracker, read-only: dots for a small count, the value on a die, or a row of dice. */
export function trackerNode(resource, commands) {
  const summary = trackerSummary(resource);
  if (!summary) return null;
  const label = t(commands, "Resource", "Resource");
  if (summary.kind === "dice") {
    return node("div", { className: "ve-dh-tracker is-dice", attrs: { "aria-label": `${label}: ${summary.dice.map((die) => die.value).join(", ")}` }, children: [
      node("small", { text: summary.faces || label }),
      ...summary.dice.map((die) => node("b", { className: die.used ? "is-used" : "", text: number(commands, die.value) }))
    ] });
  }
  if (summary.kind === "die") {
    return node("div", { className: "ve-dh-tracker is-die", attrs: { "aria-label": `${label}: ${summary.text}` }, children: [
      node("small", { text: summary.faces || label }), node("b", { text: summary.text })
    ] });
  }
  const dots = summary.max !== null && summary.max > 0 && summary.max <= MAX_TRACKER_DOTS
    ? node("span", { className: "ve-capacity-dots", children: Array.from({ length: summary.max }, (_, index) => node("i", { className: index < summary.value ? "is-filled" : "" })) })
    : null;
  return node("div", { className: "ve-dh-tracker is-count", attrs: { "aria-label": `${label}: ${summary.text}` }, children: [dots, node("b", { text: summary.text })] });
}

/** One button per action. They are wired to USE_ITEM and stay disabled until the gateway offers it. */
export function actionButtons(owner, actor, commands, scope) {
  const enabled = can(actor, "useItem", owner.itemId);
  return (owner.actions ?? []).map((action) => node("button", {
    className: "ve-dh-action-button",
    attrs: { type: "button", disabled: !enabled, "aria-label": t(commands, "UseAction", "Use {action} ({item})", { action: action.name, item: owner.name }) },
    dataset: { itemId: owner.itemId, actionId: action.id, actionType: action.type ?? "" },
    on: { click: (event) => issueCommand({
      button: event.currentTarget, actor, command: ACTOR_COMMANDS.USE_ITEM, payload: { itemId: owner.itemId, actionId: action.id }, commands, scope,
      failure: shared(commands, "VEMOBILE.Character.Errors.ItemUseFailed", "The item could not be used.")
    }) },
    children: [icon(action.type === "attack" ? "fa-burst" : "fa-play"), node("span", { text: action.name })]
  }, scope));
}

/** The one line that explains why the action buttons are off. Nothing when they work. */
export function useUnavailableNote(actor, commands) {
  return can(actor, "useItem") ? null : node("p", { className: "ve-section-intro ve-dh-use-note", text: t(commands, "UseUnavailable", "Use actions from the Foundry sheet for now.") });
}

/** "Open sheet" for one item, when this user may open it. */
export function openSheetButton(item, actor, commands, scope) {
  if (!can(actor, "openItemSheet")) return null;
  return node("button", {
    className: "ve-dh-open-sheet",
    attrs: { type: "button", "aria-label": t(commands, "OpenSheetFor", "Open the Foundry sheet for {name}", { name: item.name }) },
    dataset: { itemId: item.id },
    on: { click: (event) => issueCommand({
      button: event.currentTarget, actor, command: ACTOR_COMMANDS.OPEN_ITEM_SHEET, payload: { itemId: item.id }, commands, scope,
      failure: shared(commands, "VEMOBILE.Character.Errors.ItemLoadFailed", "The item details could not be loaded.")
    }) },
    children: [icon("fa-up-right-from-square"), node("span", { text: t(commands, "OpenSheet", "Open sheet") })]
  }, scope);
}

/** The button row under an expanded item. Nothing when there are no buttons. */
export function inlineActions(buttons) {
  const shown = buttons.filter(Boolean);
  return shown.length ? node("div", { className: "ve-sheet-item-inline-actions", children: shown }) : null;
}
