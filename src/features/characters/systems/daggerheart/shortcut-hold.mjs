// Hold a trait or an action button to put it on the Character Quickbar. Adapted from the pf2e
// sheet's shortcut-hold.mjs (left as it is, by the working rule of not editing pf2e files): the
// candidates carry `data-dh-shortcut`, and there is no Foundry hotbar path, because the
// Daggerheart hotbar gets no item macros. Offered only while the Character Quickbar is shown.
import { characterErrorMessage } from "../../notifications.mjs";
import { bindLongPress } from "../../../../ui/long-press.mjs";
import { icon, node } from "../../../../ui/dom.mjs";
import { ACTION_BAR_SLOT_COUNT } from "../../../../kernel/action-bar-model.mjs";
import { shared, t } from "./controls.mjs";

const CANDIDATE_SELECTOR = "[data-dh-shortcut]";

/** The `data-dh-shortcut` value for a trait button. */
export function traitShortcut(trait) {
  return JSON.stringify({ kind: "skill", skill: trait.key, label: trait.label });
}

/** The `data-dh-shortcut` value for an action button: "Item: Action", or the item name when they match. */
export function actionShortcut(owner, action) {
  const label = owner.name && owner.name !== action.name ? `${owner.name}: ${action.name}` : action.name || owner.name;
  return JSON.stringify({ kind: "item", itemId: owner.itemId, activityId: action.id, label, ...(owner.img ? { img: owner.img } : {}) });
}

/** Bind hold-to-add to every shortcut candidate under `root`, for this Actor and pane scope. */
export function bindDaggerheartShortcuts(root, actor, commands, scope) {
  if (!root || !actor?.capabilities?.owner || !actor.sourceUuid || scope?.disposed) return;
  if (!canAdd(actor, commands, readPreferences(commands))) return;

  let prompt = null;
  let promptScope = null;
  let anchor = null;

  // Remove the prompt and release its scope whenever focus moves away.
  const dismiss = () => {
    prompt?.remove();
    prompt = null;
    anchor = null;
    promptScope?.dispose();
    promptScope = null;
  };
  const show = (candidate) => {
    const descriptor = readDescriptor(candidate);
    if (!descriptor || !canAdd(actor, commands, readPreferences(commands)) || !isCurrent(commands, actor, scope)) return;
    dismiss();
    const full = Array.isArray(actor.quickbar) && Array.from({ length: ACTION_BAR_SLOT_COUNT }, (_, index) => actor.quickbar[index]).every(Boolean);
    const addLabel = shared(commands, "VEMOBILE.Character.Labels.AddtoQuickbar", "Add to Quickbar");
    const fullLabel = shared(commands, "VEMOBILE.Character.Presenter.QuickbarFull", "Quickbar full");
    const currentScope = scope.child("daggerheart-shortcut-prompt");
    promptScope = currentScope;
    anchor = candidate;
    prompt = node("button", {
      className: `ve-quickbar-add-prompt${full ? " is-full" : ""}`,
      attrs: { type: "button", disabled: full, "aria-label": full ? fullLabel : `${addLabel}: ${descriptor.label}` },
      on: full ? undefined : { click: async (event) => {
        event.preventDefault?.();
        const current = prompt;
        if (!current || current.disabled || scope.disposed) return;
        if (!canAdd(actor, commands, readPreferences(commands)) || !isCurrent(commands, actor, scope)) {
          showError(current, t(commands, "Quickbar.ShortcutUnavailable", "This shortcut is no longer available."));
          return;
        }
        current.disabled = true;
        current.setAttribute("aria-busy", "true");
        try {
          await commands.addQuickbarAction(actor.sourceUuid, descriptor);
          if (!isCurrent(commands, actor, scope)) { dismiss(); return; }
          globalThis.navigator?.vibrate?.(5);
          if (prompt === current) dismiss();
        } catch (error) {
          if (prompt !== current || scope.disposed || !isCurrent(commands, actor, scope)) return;
          showError(current, characterErrorMessage(commands, error, shared(commands, "VEMOBILE.Character.Errors.ShortcutFailed", "The shortcut could not be added.")));
        }
      } },
      children: [icon(full ? "fa-lock" : "fa-plus"), node("span", { text: full ? fullLabel : shared(commands, "VEMOBILE.Character.Presenter.AddToQuickbar2", "Add to Quickbar?") })]
    }, currentScope);
    root.append(prompt);
    positionPrompt(root, candidate, prompt);
  };

  for (const candidate of root.querySelectorAll(CANDIDATE_SELECTOR)) {
    bindLongPress(candidate, scope, () => show(candidate), { claimPointer: true });
  }
  scope.listen(document, "pointerdown", (event) => {
    if (!prompt || prompt.contains?.(event.target) || anchor?.contains?.(event.target)) return;
    dismiss();
  }, { capture: true, passive: true });
  scope.listen(document, "scroll", dismiss, { capture: true, passive: true });
  scope.own(dismiss);
}

// Only the Character Quickbar takes Daggerheart shortcuts.
function canAdd(actor, commands, preferences) {
  return Boolean(preferences?.quickbarEnabled && preferences.quickbarSource !== "foundry"
    && actor?.capabilities?.owner && typeof commands.addQuickbarAction === "function");
}

// Treat an unreadable preference as off rather than guessing a source.
function readPreferences(commands) {
  try { return commands.readCharacterPreferences?.() ?? null; }
  catch { return null; }
}

// Delayed work stops once the pane is replaced or another Actor is shown.
function isCurrent(commands, actor, scope) {
  return !scope?.disposed && commands.daggerheartCurrent?.(actor.sourceUuid) === true;
}

// Parse and bound the inert DOM descriptor before it crosses into a command.
function readDescriptor(candidate) {
  let value;
  try { value = JSON.parse(candidate?.dataset?.dhShortcut ?? ""); }
  catch { return null; }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const label = typeof value.label === "string" ? value.label.trim().slice(0, 100) : "";
  const img = typeof value.img === "string" ? value.img.slice(0, 1000) : "";
  if (!label) return null;
  if (value.kind === "item" && typeof value.itemId === "string" && /^[A-Za-z0-9_-]{1,128}$/u.test(value.itemId)
    && typeof value.activityId === "string" && /^[A-Za-z0-9_-]{1,128}$/u.test(value.activityId)) {
    return Object.freeze({ kind: "item", itemId: value.itemId, activityId: value.activityId, label, img });
  }
  if (value.kind === "skill" && typeof value.skill === "string" && /^[a-z0-9_-]{1,32}$/u.test(value.skill)) {
    return Object.freeze({ kind: "skill", skill: value.skill, label, img });
  }
  return null;
}

// Replace the add affordance with the reason until the prompt closes.
function showError(prompt, message) {
  prompt.disabled = false;
  prompt.removeAttribute("aria-busy");
  prompt.replaceChildren(icon("fa-triangle-exclamation"), node("span", { text: message }));
  prompt.classList.add("is-error");
}

// Place the prompt by its button and keep it inside the character screen.
function positionPrompt(root, candidate, prompt) {
  const rootRect = root.getBoundingClientRect();
  const anchorRect = candidate.getBoundingClientRect();
  const promptRect = prompt.getBoundingClientRect();
  const halfWidth = promptRect.width / 2;
  const desiredLeft = anchorRect.left - rootRect.left + anchorRect.width / 2;
  const left = Math.max(halfWidth + 6, Math.min(rootRect.width - halfWidth - 6, desiredLeft));
  const above = anchorRect.top - rootRect.top - promptRect.height - 8;
  const preferredTop = above >= 4 ? above : anchorRect.bottom - rootRect.top + 8;
  const top = Math.max(4, Math.min(rootRect.height - promptRect.height - 4, preferredTop));
  prompt.style.left = `${Number.isFinite(left) ? left : 6}px`;
  prompt.style.top = `${Number.isFinite(top) ? top : 4}px`;
}
