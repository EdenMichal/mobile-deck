// The Daggerheart sheet's small dialogs: gold, one biography section, and moving a vault card
// into the loadout. The roll sheet (roll-sheet.mjs) mounts through the same layer. They reuse the shared editor and confirm-card markup, belong to the
// retained sheet's scope (a redraw of the pane does not close them) and close with their Actor.
import { icon, node } from "../../../../ui/dom.mjs";
import { ACTOR_COMMANDS } from "../../../../kernel/command-names.mjs";
import { isBlankHtml } from "../../../../kernel/player-journal-rules.mjs";
import { sanitizeHtml } from "../../../journals/page-writer.mjs";
import { characterErrorMessage, notifyCharacter } from "../../notifications.mjs";
import { loadoutCountText, recallChoice } from "./sheet-model.mjs";
import { number, shared, t } from "./controls.mjs";

const MAX_GOLD = 999999;
const BLOCK_TAGS = /^(P|DIV|H[1-6]|UL|OL|BLOCKQUOTE|SECTION|TABLE|PRE|HR|FIGURE|ASIDE)$/u;
let sequence = 0;

/** Mount one dialog layer over the sheet. Back, Escape and a backdrop tap close it unless a save is running.
 * `stillValid(actor)` is asked again with each new record of the same Actor: the layer closes when it
 * says no (the card it was opened for left the loadout). `host` mounts it somewhere other than the sheet. */
export function mountLayer(commands, scope, name, className, build, { stillValid = null, host: hostOverride = null } = {}) {
  const owner = commands.characterShellScope ?? scope;
  const host = hostOverride ?? commands.daggerheartLayerHost?.();
  if (!host || !owner || owner.disposed) return null;
  for (const closeOther of [...(commands.daggerheartLayers ?? [])]) closeOther();
  const layerScope = owner.child(`daggerheart-${name}`);
  const state = { pending: false };
  const close = () => { if (!layerScope.disposed) layerScope.dispose(); };
  if (typeof stillValid === "function") close.stillValid = stillValid;
  // A dialog that asks before it drops typed values sets `state.onDismiss(reason)`: "back" for the back
  // gesture and Escape, "backdrop" for a tap outside, "close" for its own close button.
  const dismiss = (reason) => {
    if (state.pending) return;
    if (typeof state.onDismiss === "function") return state.onDismiss(typeof reason === "string" ? reason : "close");
    close();
  };
  const layer = node("div", {
    className: `${className} ve-daggerheart-layer${host.classList?.contains("ve-character-screen") ? "" : " is-pane-scoped"}`,
    attrs: { role: "presentation" }, dataset: { daggerheartLayer: name }
  });
  layer.append(build({ scope: layerScope, state, close, dismiss, layer }));
  layerScope.listen(layer, "ve-close", () => dismiss("back"));
  layerScope.listen(layer, "pointerdown", (event) => { if (event.target === layer) dismiss("backdrop"); });
  // Stop Escape here: Foundry would also take it, open its main menu and pull focus out of the dialog.
  layerScope.listen(layer, "keydown", (event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); dismiss("back"); } });
  layerScope.own(() => { layer.remove(); commands.daggerheartLayers?.delete(close); });
  commands.daggerheartLayers?.add(close);
  host.append(layer);
  return { layer, close };
}

function editorHeader(iconName, eyebrow, title, closeLabel, dismiss, scope, titleId) {
  return node("header", { children: [
    node("span", { className: "ve-hp-editor-heading-icon", children: [icon(iconName)] }),
    node("div", { children: [node("small", { text: eyebrow }), node("h2", { attrs: { id: titleId }, text: title })] }),
    node("button", { className: "ve-hp-editor-close", attrs: { type: "button", "aria-label": closeLabel }, on: { click: dismiss }, children: [icon("fa-xmark")] }, scope)
  ] });
}

function failed(commands, actor, error, fallback) {
  notifyCharacter(commands, actor.sourceUuid, characterErrorMessage(commands, error, fallback), "error");
}

/** Edit the enabled gold denominations. The gateway receives every one of them, with the values the editor opened on. */
export function openGoldEditor(actor, commands, scope) {
  const denominations = actor.daggerheart?.gold?.denominations ?? [];
  if (!denominations.length) return null;
  const title = actor.daggerheart.gold.title || t(commands, "Gold", "Gold");
  const original = Object.fromEntries(denominations.map((coin) => [coin.key, Math.max(0, Math.trunc(Number(coin.value) || 0))]));
  return mountLayer(commands, scope, "gold", "ve-currency-editor-layer", ({ scope: editorScope, state, close, dismiss }) => {
    const inputs = {};
    const controls = [];
    const rows = denominations.map((coin) => {
      const input = node("input", { attrs: { type: "number", inputmode: "numeric", min: "0", max: String(MAX_GOLD), step: "1", value: original[coin.key],
        "aria-label": shared(commands, "VEMOBILE.Character.Presenter.Value", "{denomination} value", { denomination: coin.label }) }, dataset: { coin: coin.key } });
      inputs[coin.key] = input;
      const step = (delta) => { input.value = String(Math.min(MAX_GOLD, Math.max(0, Math.trunc(Number(input.value) || 0) + delta))); };
      const less = node("button", { attrs: { type: "button", "aria-label": shared(commands, "VEMOBILE.Character.Presenter.Decrease", "Decrease {denomination}", { denomination: coin.label }) }, on: { click: () => step(-1) }, children: [icon("fa-minus")] }, editorScope);
      const more = node("button", { attrs: { type: "button", "aria-label": shared(commands, "VEMOBILE.Character.Presenter.Increase", "Increase {denomination}", { denomination: coin.label }) }, on: { click: () => step(1) }, children: [icon("fa-plus")] }, editorScope);
      controls.push(less, input, more);
      return node("label", { className: "ve-currency-editor-row ve-dh-gold-row", dataset: { coin: coin.key }, children: [
        node("span", { children: [coin.icon ? node("i", { className: coin.icon, attrs: { "aria-hidden": "true" } }) : icon("fa-coins"), node("strong", { text: coin.label })] }),
        less, input, more
      ] });
    });
    const submit = node("button", { className: "ve-currency-editor-submit", attrs: { type: "submit" }, children: [icon("fa-check"), node("span", { text: shared(commands, "VEMOBILE.Character.Presenter.SaveChanges", "Save Changes") })] });
    controls.push(submit);
    return node("form", {
      className: "ve-currency-editor ve-dh-gold-editor",
      attrs: { role: "dialog", "aria-modal": "true", "aria-label": t(commands, "EditGold", "Edit {title}", { title }) },
      on: { submit: async (event) => {
        event.preventDefault();
        if (state.pending) return;
        const values = {};
        for (const coin of denominations) {
          const value = Number(inputs[coin.key].value);
          if (!Number.isSafeInteger(value) || value < 0 || value > MAX_GOLD) {
            notifyCharacter(commands, actor.sourceUuid, shared(commands, "VEMOBILE.Character.Presenter.MustBeANonNegativeWholeNumber", "{denomination} must be a non-negative whole number.", { denomination: coin.label }), "error");
            return;
          }
          values[coin.key] = value;
        }
        if (denominations.every((coin) => values[coin.key] === original[coin.key])) return close();
        state.pending = true;
        for (const control of controls) control.disabled = true;
        try {
          await commands.execute(ACTOR_COMMANDS.UPDATE_CURRENCY, { actorSourceUuid: actor.sourceUuid, values, originalValues: original });
          close();
        } catch (error) {
          if (editorScope.disposed) return;
          state.pending = false;
          for (const control of controls) control.disabled = false;
          failed(commands, actor, error, shared(commands, "VEMOBILE.Character.Presenter.CurrencyCouldNotBeUpdated", "Currency could not be updated."));
        }
      } },
      children: [
        editorHeader("fa-coins", shared(commands, "VEMOBILE.Character.Tabs.Inventory", "Inventory"), t(commands, "EditGold", "Edit {title}", { title }),
          shared(commands, "VEMOBILE.Character.Presenter.CloseCurrencyEditor", "Close currency editor"), dismiss, editorScope),
        node("div", { className: "ve-currency-editor-rows", children: rows }),
        submit
      ]
    }, editorScope);
  });
}

// Browsers leave the first line typed into an empty editor as bare text: wrap loose runs in <p>, then clean.
function richValue(composer) {
  const doc = composer.ownerDocument;
  let run = null;
  for (const child of [...composer.childNodes]) {
    if (child.nodeType === 1 && BLOCK_TAGS.test(child.nodeName)) { run = null; continue; }
    if (!run) {
      if (child.nodeType === 3 && !child.textContent.trim()) continue;
      run = doc.createElement("p");
      composer.insertBefore(run, child);
    }
    run.append(child);
  }
  const html = sanitizeHtml(composer.innerHTML);
  return isBlankHtml(html) ? "" : html;
}

/** Edit one biography section the service marked editable. `section.editorFields` holds the stored
 * values; they go back as `originalValues`, so the gateway refuses a save over someone else's edit. */
export function openBiographyEditor(actor, section, label, fieldLabels, commands, scope) {
  const fields = Array.isArray(section?.editorFields) ? section.editorFields : [];
  if (!fields.length) return null;
  // Rich text is only edited in place when the stored HTML can be cleaned first; otherwise its source is edited as text.
  const canCleanHtml = typeof globalThis.DOMParser === "function";
  const titleId = `ve-dh-biography-editor-title-${++sequence}`;
  return mountLayer(commands, scope, "biography", "ve-biography-editor-layer", ({ scope: editorScope, state, close, dismiss }) => {
    const readers = {};
    const controls = [];
    const single = [];
    const composers = [];
    for (const field of fields) {
      const fieldLabel = fieldLabels[field.key] ?? label;
      if (field.kind !== "rich") {
        const input = node("input", { attrs: { type: "text", maxlength: "500", autocomplete: "off", value: field.value ?? "" }, dataset: { biographyField: field.key } });
        readers[field.key] = () => input.value;
        controls.push(input);
        single.push(node("label", { children: [node("span", { text: fieldLabel }), input] }));
        continue;
      }
      const textLabel = shared(commands, "VEMOBILE.Character.Presenter.Text", "{label} text", { label: fieldLabel });
      let composer;
      if (canCleanHtml) {
        composer = node("div", { className: "ve-biography-rich-editor", attrs: { contenteditable: "true", role: "textbox", "aria-multiline": "true", spellcheck: "true", autocapitalize: "sentences", "aria-label": textLabel }, dataset: { biographyField: field.key } });
        composer.innerHTML = sanitizeHtml(String(field.value ?? ""));
        readers[field.key] = () => richValue(composer);
        // Paste as plain text: pasted pages bring styles and markup a phone cannot show well.
        editorScope.listen(composer, "paste", (event) => {
          const pasted = event.clipboardData?.getData?.("text/plain");
          if (typeof pasted !== "string") return;
          event.preventDefault();
          try { if (composer.ownerDocument.execCommand("insertText", false, pasted)) return; } catch { /* fall through */ }
          composer.append(pasted);
        });
      } else {
        composer = node("textarea", { attrs: { maxlength: "200000", rows: "8", spellcheck: "true", autocapitalize: "sentences", "aria-label": textLabel }, dataset: { biographyField: field.key } });
        composer.value = String(field.value ?? "");
        readers[field.key] = () => composer.value;
      }
      controls.push(composer);
      composers.push(node("label", { className: "ve-biography-editor-composer", children: [node("span", { text: fieldLabel }), composer] }));
    }
    const cancel = node("button", { className: "ve-modal-button is-secondary", attrs: { type: "button" }, on: { click: dismiss },
      children: [icon("fa-xmark"), node("span", { text: shared(commands, "VEMOBILE.Scene.Template.Cancel", "Cancel") })] }, editorScope);
    const save = node("button", { className: "ve-modal-button is-primary", attrs: { type: "submit" },
      children: [icon("fa-check"), node("span", { text: shared(commands, "VEMOBILE.Character.Presenter.Save", "Save") })] });
    controls.push(cancel, save);
    const form = node("form", {
      className: "ve-biography-editor ve-dh-biography-editor",
      attrs: { role: "dialog", "aria-modal": "true", "aria-labelledby": titleId },
      dataset: { section: section.id },
      on: { submit: async (event) => {
        event.preventDefault();
        if (state.pending) return;
        state.pending = true;
        form.classList.add("is-pending");
        form.setAttribute("aria-busy", "true");
        const values = Object.fromEntries(fields.map((field) => [field.key, readers[field.key]()]));
        const originalValues = Object.fromEntries(fields.map((field) => [field.key, String(field.value ?? "")]));
        for (const control of controls) control.disabled = true;
        try {
          await commands.execute(ACTOR_COMMANDS.UPDATE_BIOGRAPHY_SECTION, { actorSourceUuid: actor.sourceUuid, section: section.id, values, originalValues });
          if (editorScope.disposed) return;
          notifyCharacter(commands, actor.sourceUuid, shared(commands, "VEMOBILE.Character.Presenter.Saved", "{label} saved.", { label }));
          close();
          commands.daggerheartBiographySaved?.();
        } catch (error) {
          if (editorScope.disposed) return;
          state.pending = false;
          form.classList.remove("is-pending");
          form.removeAttribute("aria-busy");
          for (const control of controls) control.disabled = false;
          failed(commands, actor, error, shared(commands, "VEMOBILE.Character.Presenter.CouldNotBeSaved", "{label} could not be saved.", { label }));
        }
      } },
      children: [
        editorHeader("fa-feather", actor.name ?? "", shared(commands, "VEMOBILE.Character.Presenter.Edit", "Edit {label}", { label }),
          shared(commands, "VEMOBILE.Character.Presenter.CloseEditor", "Close {label} editor", { label }), dismiss, editorScope, titleId),
        single.length ? node("div", { className: "ve-biography-editor-fields", children: single }) : null,
        ...composers,
        node("div", { className: "ve-modal-actions", children: [cancel, save] })
      ]
    }, editorScope);
    queueMicrotask(() => { if (!editorScope.disposed) controls[0]?.focus?.({ preventScroll: true }); });
    return form;
  });
}

/** Move a vault card into the loadout. "Recall" marks the card's recall cost in Stress; "Move without
 * cost" is the free move made at a rest or between sessions. A full loadout blocks both, with the reason. */
export function openRecallSheet(card, actor, commands, scope) {
  const domainCards = actor.daggerheart?.domainCards ?? {};
  const { cost, blocked, canPay } = recallChoice(card, domainCards, actor.daggerheart?.resources?.stress);
  const id = ++sequence;
  const stillValid = (next) => (next.daggerheart?.domainCards?.vault ?? []).some((entry) => entry.id === card.id);
  return mountLayer(commands, scope, "recall", "ve-currency-editor-layer ve-item-delete-layer", ({ scope: sheetScope, state, close, dismiss }) => {
    const buttons = [];
    const move = async (payRecallCost) => {
      if (state.pending || blocked) return;
      state.pending = true;
      sheet.setAttribute("aria-busy", "true");
      for (const button of buttons) button.disabled = true;
      try {
        await commands.execute(ACTOR_COMMANDS.MOVE_DAGGERHEART_DOMAIN_CARD, { actorSourceUuid: actor.sourceUuid, itemId: card.id, inVault: false, payRecallCost });
        close();
      } catch (error) {
        failed(commands, actor, error, t(commands, "MoveFailed", "{name} could not be moved.", { name: card.name }));
        if (sheetScope.disposed) return;
        state.pending = false;
        sheet.removeAttribute("aria-busy");
        for (const button of buttons) button.disabled = false;
      }
    };
    const cancel = node("button", { className: "ve-modal-button is-secondary", attrs: { type: "button" }, dataset: { recall: "cancel" }, on: { click: dismiss },
      children: [node("span", { text: shared(commands, "VEMOBILE.Scene.Template.Cancel", "Cancel") })] }, sheetScope);
    const free = node("button", { className: `ve-modal-button ${cost > 0 ? "is-secondary" : "is-primary"}`, attrs: { type: "button", disabled: blocked }, dataset: { recall: "free" }, on: { click: () => move(false) },
      children: [icon("fa-arrow-up"), node("span", { text: cost > 0 ? t(commands, "MoveWithoutCost", "Move without cost") : t(commands, "MoveToLoadout", "Move to loadout") })] }, sheetScope);
    const recall = cost > 0 ? node("button", { className: "ve-modal-button is-primary", attrs: { type: "button", disabled: blocked || !canPay }, dataset: { recall: "pay" }, on: { click: () => { if (canPay) move(true); } },
      children: [icon("fa-bolt"), node("span", { text: t(commands, "RecallMarkStress", "Recall (mark {count} Stress)", { count: number(commands, cost) }) })] }, sheetScope) : null;
    buttons.push(...[cancel, free, recall].filter(Boolean));
    const line = blocked
      ? t(commands, "LoadoutFull", "Your loadout is full ({count}). Move a card to the vault first.", { count: loadoutCountText(domainCards) })
      : t(commands, "LoadoutCount", "Loadout: {count}", { count: loadoutCountText(domainCards) });
    const sheet = node("div", {
      className: "ve-item-create-confirm ve-item-delete-confirm ve-dh-recall-sheet",
      attrs: { role: "dialog", "aria-modal": "true", "aria-labelledby": `ve-dh-recall-title-${id}`, "aria-describedby": `ve-dh-recall-body-${id}` },
      dataset: { itemId: card.id, blocked: String(blocked) },
      children: [
        node("h3", { attrs: { id: `ve-dh-recall-title-${id}` }, text: t(commands, "MoveToLoadoutTitle", "Move {name} to your loadout?", { name: card.name }) }),
        node("p", { className: blocked ? "ve-dh-recall-blocked" : "", attrs: { id: `ve-dh-recall-body-${id}` }, text: line }),
        cost > 0 && !canPay && !blocked ? node("p", { className: "ve-dh-recall-blocked", dataset: { recallStress: "short" },
          text: t(commands, "RecallStressFull", "Not enough Stress to recall. Move it without cost at a rest.") }) : null,
        node("div", { className: "ve-modal-actions ve-dh-recall-actions", children: [recall, free, cancel] })
      ]
    });
    queueMicrotask(() => { if (!sheetScope.disposed) cancel.focus?.({ preventScroll: true }); });
    return sheet;
  }, { stillValid });
}
