// Create item on the Daggerheart Inventory tab: a bottom sheet in the dnd5e creator's style
// (ve-item-create.css) mounted through the sheet's own dialog layer, so it belongs to the retained
// character shell and a redraw from a GM's change does not lose what the player typed.
// Step one picks weapon, armor, consumable or loot; step two is that type's short form. The choices come
// from commands.readCharacterItemCreator (the system config via the gateway); Create runs
// ACTOR_COMMANDS.CREATE_ITEM, which validates the draft again and creates the item on the character.
import { icon, node } from "../../../../ui/dom.mjs";
import { localizedText } from "../../../../ui/localized-text.mjs";
import { ACTOR_COMMANDS } from "../../../../kernel/command-names.mjs";
import { emptyDraft, iconChoices, itemChangesFromDraft, itemCreateErrorMessage, LIMITS, weaponPreview } from "../../../../kernel/daggerheart-item-create-rules.mjs";
import { characterErrorMessage, notifyCharacter } from "../../notifications.mjs";
import { ensureItemCreateStyles } from "../dnd5e/item-create.mjs";
import { mountLayer } from "./editors.mjs";
import { can } from "./controls.mjs";

const KEY = "VEMOBILE.DAGGERHEART.ItemCreate";
const FALLBACK_ICONS = Object.freeze({ weapon: "fa-hand-fist", armor: "fa-shield-halved", consumable: "fa-flask", loot: "fa-gem" });
let sequence = 0;

/** An item creation string: `key` is relative to VEMOBILE.DAGGERHEART.ItemCreate. */
function c(commands, key, fallback, data) {
  return localizedText(commands?.localize, `${KEY}.${key}`, fallback, data);
}

const HINTS = (commands) => ({
  weapon: c(commands, "Hints.weapon", "Swords, bows, staves"),
  armor: c(commands, "Hints.armor", "Worn protection"),
  consumable: c(commands, "Hints.consumable", "Potions, food, ammo"),
  loot: c(commands, "Hints.loot", "Gems, keys, trade goods")
});
const TITLES = (commands) => ({
  weapon: c(commands, "Titles.weapon", "New weapon"),
  armor: c(commands, "Titles.armor", "New armor"),
  consumable: c(commands, "Titles.consumable", "New consumable"),
  loot: c(commands, "Titles.loot", "New loot")
});
const DETAILS = (commands) => ({
  weapon: c(commands, "Details.weapon", "Weapon details"),
  armor: c(commands, "Details.armor", "Armor details"),
  consumable: c(commands, "Details.consumable", "Consumable details"),
  loot: c(commands, "Details.loot", "Loot details")
});

/** The "+" in the Inventory heading, or null when this character cannot create items here. */
export function createItemButton(actor, commands, scope) {
  if (!can(actor, "createItem") || typeof commands?.readCharacterItemCreator !== "function") return null;
  ensureItemCreateStyles();
  const label = c(commands, "Button", "Create item");
  return node("div", { className: "ve-collection-controls ve-dh-item-create-controls", children: [node("button", {
    className: "ve-item-create-open",
    attrs: { type: "button", title: label, "aria-label": label, "aria-haspopup": "dialog" },
    on: { click: (event) => openItemCreator(actor, commands, scope, event.currentTarget) },
    children: [icon("fa-plus")]
  }, scope)] });
}

/** Open the creator over the sheet. Exported for the tests. */
export function openItemCreator(actor, commands, scope, anchor = null) {
  let options;
  try { options = commands.readCharacterItemCreator(actor.sourceUuid); }
  catch (error) {
    notifyCharacter(commands, actor.sourceUuid, characterErrorMessage(commands, error, c(commands, "Unavailable", "Items can't be created on this character.")), "error");
    return null;
  }
  if (!options?.types?.length) return null;
  ensureItemCreateStyles(anchor?.ownerDocument ?? globalThis.document);
  return mountLayer(commands, scope, "item-create", "ve-currency-editor-layer ve-item-create-layer ve-dh-item-create-layer",
    (context) => creatorForm(actor, options, commands, context, anchor),
    { stillValid: (next) => can(next, "createItem") });
}

function creatorForm(actor, options, commands, { scope, state, close, layer }, anchor) {
  let stepScope = null;
  let fields = null;
  let pristine = "";
  let confirming = null;
  const titleId = `ve-dh-item-create-title-${++sequence}`;
  const title = node("h2", { attrs: { id: titleId } });
  const headerArt = node("span", { className: "ve-hp-editor-heading-icon ve-item-create-heading-art", children: [icon("fa-plus")] });
  const back = node("button", { className: "ve-item-create-back", attrs: { type: "button", "aria-label": c(commands, "Back", "Back to item types"), hidden: true },
    on: { click: () => leave("back") }, children: [icon("fa-chevron-left")] }, scope);
  const body = node("div", { className: "ve-item-create-body" });
  const form = node("form", {
    className: "ve-currency-editor ve-item-create ve-dh-item-create",
    attrs: { role: "dialog", "aria-modal": "true", "aria-labelledby": titleId, tabindex: "-1", novalidate: true },
    children: [
      node("header", { children: [
        node("span", { className: "ve-item-create-lead", children: [back, headerArt] }),
        node("div", { children: [title] }),
        node("button", { className: "ve-hp-editor-close", attrs: { type: "button", "aria-label": c(commands, "Close", "Close item creator") },
          on: { click: () => leave("close") }, children: [icon("fa-xmark")] }, scope)
      ] }),
      body
    ]
  }, scope);

  // Step one: the four types, two per row.
  function showTypes() {
    stepScope?.dispose();
    stepScope = scope.child("item-create-types");
    fields = null;
    pristine = "";
    form.dataset.step = "type";
    delete form.dataset.itemType;
    title.textContent = c(commands, "ChooseType", "Create item");
    back.hidden = true;
    headerArt.hidden = false;
    const hints = HINTS(commands);
    const tiles = options.types.map((type) => node("div", { attrs: { role: "listitem" }, children: [node("button", {
      className: "ve-item-create-type", attrs: { type: "button" }, dataset: { itemType: type.value },
      on: { click: () => showForm(type) },
      children: [glyph(type.value, type.img), node("span", { className: "ve-item-create-type-copy", children: [
        node("strong", { text: type.label }), node("small", { text: hints[type.value] ?? "" })
      ] })]
    }, stepScope)] }));
    body.replaceChildren(node("div", { className: "ve-item-create-types", attrs: { role: "list" }, children: tiles }));
    queueMicrotask(() => { if (!stepScope.disposed) form.focus?.({ preventScroll: true }); });
  }

  // Step two: one type's form, then Create.
  function showForm(type) {
    stepScope?.dispose();
    stepScope = scope.child("item-create-form");
    form.dataset.step = "form";
    form.dataset.itemType = type.value;
    title.textContent = TITLES(commands)[type.value] ?? type.label;
    back.hidden = false;
    headerArt.hidden = true;
    fields = itemFields(type, emptyDraft(type.value, options), options, commands, stepScope);
    const submit = node("button", { className: "ve-currency-editor-submit ve-item-create-submit", attrs: { type: "submit" },
      children: [icon("fa-check"), node("span", { text: c(commands, "Create", "Create") })] });
    fields.submit = submit;
    body.replaceChildren(fields.element, node("div", { className: "ve-item-create-footer", children: [submit] }));
    pristine = JSON.stringify(fields.read());
    queueMicrotask(() => { if (!stepScope.disposed) fields?.focusName(); });
  }

  const dirty = () => Boolean(fields) && JSON.stringify(fields.read()) !== pristine;
  // Back, Escape, the X and a backdrop tap come here: typed values are only dropped after asking.
  function leave(reason) {
    if (state.pending) return;
    if (confirming) return dismissConfirm();
    const act = () => (fields && reason === "back" ? showTypes() : close());
    if (!dirty()) return act();
    askDiscard(act);
  }
  state.onDismiss = leave;

  function askDiscard(onDiscard) {
    const confirmScope = scope.child("item-create-discard");
    const headingId = `ve-dh-item-create-discard-${++sequence}`;
    const keep = node("button", { className: "ve-modal-button is-secondary", attrs: { type: "button" }, on: { click: () => dismissConfirm() },
      children: [node("span", { text: c(commands, "Discard.Keep", "Keep editing") })] }, confirmScope);
    const discard = node("button", { className: "ve-modal-button is-primary ve-item-create-discard-confirm", attrs: { type: "button" },
      on: { click: () => { dismissConfirm(); onDiscard(); } }, children: [icon("fa-trash-can"), node("span", { text: c(commands, "Discard.Confirm", "Discard") })] }, confirmScope);
    const panel = node("div", { className: "ve-item-create-confirm", attrs: { role: "alertdialog", "aria-modal": "true", "aria-labelledby": headingId }, children: [
      node("h3", { attrs: { id: headingId }, text: c(commands, "Discard.Title", "Discard this item?") }),
      node("p", { text: c(commands, "Discard.Body", "What you entered will be lost.") }),
      node("div", { className: "ve-modal-actions", children: [keep, discard] })
    ] });
    // Where focus goes back to on Keep editing; otherwise it falls to the page and the next key reaches Foundry.
    const returnTo = (form.ownerDocument ?? globalThis.document)?.activeElement;
    form.inert = true;
    form.classList.add("is-confirming");
    layer.append(panel);
    confirming = { scope: confirmScope };
    confirmScope.own(() => {
      panel.remove();
      form.inert = false;
      form.classList.remove("is-confirming");
      const target = returnTo && returnTo !== panel && form.contains?.(returnTo) ? returnTo : form;
      target.focus?.({ preventScroll: true });
    });
    queueMicrotask(() => keep.focus?.({ preventScroll: true }));
  }
  function dismissConfirm() {
    const current = confirming;
    confirming = null;
    current?.scope.dispose();
  }

  scope.listen(form, "submit", async (event) => {
    event.preventDefault();
    const current = fields;
    // Only the Create button creates; Return in a field moves on (the keydown handler below).
    if (state.pending || !current || (event.submitter && event.submitter !== current.submit)) return;
    const draft = current.read();
    const result = itemChangesFromDraft(draft, options);
    current.showErrors(result.ok ? {} : result.errors);
    if (!result.ok) return;
    state.pending = true;
    const controls = form.querySelectorAll("button, input, select, textarea");
    const setBusy = (busy) => {
      form.classList.toggle("is-pending", busy);
      if (busy) form.setAttribute("aria-busy", "true"); else form.removeAttribute("aria-busy");
      for (const control of controls) control.disabled = busy;
      current.submit.querySelector("span").textContent = busy ? c(commands, "Creating", "Creating…") : c(commands, "Create", "Create");
    };
    setBusy(true);
    try {
      const outcome = await commands.execute(ACTOR_COMMANDS.CREATE_ITEM, { actorSourceUuid: actor.sourceUuid, draft });
      state.pending = false;
      close();
      notifyCharacter(commands, actor.sourceUuid, c(commands, "Created", "{item} added to {actor}.", { item: outcome?.itemName || result.changes.name, actor: actor.name }), "info");
      if (outcome?.itemId) commands.daggerheartRevealItem?.(result.type, outcome.itemId);
    } catch (error) {
      if (scope.disposed) return;
      state.pending = false;
      setBusy(false);
      notifyCharacter(commands, actor.sourceUuid, characterErrorMessage(commands, error, c(commands, "Failed", "The item could not be created.")), "error");
    }
  });

  // Return in a one-line field goes to the next field, or closes the keyboard on the last; it never submits.
  scope.listen(form, "keydown", (event) => {
    if (event.key !== "Enter" || event.isComposing || !event.target?.matches?.("input")) return;
    event.preventDefault();
    const controls = [...form.querySelectorAll("input, select, textarea")].filter((control) => !control.disabled && !control.closest("[hidden]"));
    const next = controls[controls.indexOf(event.target) + 1];
    if (next) next.focus();
    else event.target.blur?.();
  });

  // iOS keeps fixed layers at the layout viewport's height under the keyboard: lift the sheet by what it covers.
  const view = (anchor?.ownerDocument ?? globalThis.document)?.defaultView;
  const viewport = view?.visualViewport;
  if (viewport) {
    const inset = () => layer.style.setProperty("--ve-keyboard-inset", `${Math.round(Math.max(0, view.innerHeight - (viewport.height + viewport.offsetTop)))}px`);
    scope.listen(viewport, "resize", inset, { passive: true });
    scope.listen(viewport, "scroll", inset, { passive: true });
    inset();
  }
  // Keep the focused field in view, after the keyboard's slide-in so the visual viewport has its final height.
  scope.listen(form, "focusin", (event) => {
    const target = event.target;
    if (!target?.matches?.("input, select, textarea")) return;
    const reveal = () => { if (!scope.disposed && target.isConnected) target.scrollIntoView?.({ block: "nearest" }); };
    if (typeof scope.timeout === "function") scope.timeout(reveal, 320);
    else setTimeout(reveal, 320);
  });

  showTypes();
  return form;
}

// The system's SVG art is drawn as a mask so it takes the theme accent; painted icons as images.
function glyph(type, img, className = "ve-item-create-glyph") {
  if (!img) return node("span", { className: `${className} is-icon`, children: [icon(FALLBACK_ICONS[type] ?? "fa-box")] });
  if (!/\.svg$/iu.test(img)) return node("img", { className: `${className} is-image`, attrs: { src: img, alt: "", loading: "lazy", decoding: "async" } });
  const art = node("span", { className, attrs: { "aria-hidden": "true" } });
  const url = `url("${String(img).replace(/["\\]/gu, "")}")`;
  art.style.setProperty("mask-image", url);
  art.style.setProperty("-webkit-mask-image", url);
  return art;
}

// The form's fields for one type. Returns read, showErrors and focusName, so submit stays in one place.
function itemFields(type, draft, options, commands, scope) {
  const controls = {};
  const errorSlots = {};
  const id = (name) => `ve-dh-item-create-${name}-${++sequence}`;
  const field = (name, label, control, { className = "", labelFor = null, hint = null } = {}) => {
    const error = node("small", { className: "ve-item-create-error", attrs: { id: id(`${name}-error`), "aria-live": "polite" } });
    errorSlots[name] = error;
    const target = labelFor ?? (control.matches?.("input, select, textarea") ? control : null);
    const labelId = id(`${name}-label`);
    for (const each of control.matches?.("input, select, textarea") ? [control] : control.querySelectorAll("input, select, textarea")) {
      each.setAttribute("aria-describedby", error.id);
    }
    if (!target) control.setAttribute("aria-labelledby", labelId);
    const labelNode = target
      ? node("label", { className: "ve-item-create-label", attrs: { id: labelId, for: target.id }, text: label })
      : node("span", { className: "ve-item-create-label", attrs: { id: labelId }, text: label });
    return node("div", { className: `ve-item-create-field${className ? ` ${className}` : ""}`, dataset: { field: name }, children: [labelNode, control, hint, error] });
  };
  // Text inputs with a numeric keyboard: no browser spinners.
  const number = (name, value, attrs = {}) => (controls[name] = node("input", { attrs: {
    id: id(name), name, type: "text", inputmode: "numeric", autocomplete: "off", enterkeyhint: "next", value: value === "" ? "" : String(value), ...attrs
  } }));
  const select = (name, list, value, blank = null) => {
    const element = controls[name] = node("select", { attrs: { id: id(name), name }, children: [
      blank === null ? null : node("option", { attrs: { value: "" }, text: blank }),
      ...list.map((entry) => node("option", { attrs: { value: entry.value, selected: String(entry.value) === String(value) }, text: entry.label }))
    ] });
    element.value = String(value ?? "");
    return element;
  };
  // A segmented choice (tier, slot, burden): buttons in one group, the pressed one is the value.
  const segments = (name, list, value) => {
    const group = controls[name] = node("span", { className: "ve-item-create-coins ve-dh-item-create-segments", attrs: { role: "group" }, dataset: { value: String(value) } });
    const buttons = list.map((entry) => node("button", {
      className: "ve-item-create-coin", attrs: { type: "button", "aria-pressed": String(String(entry.value) === String(value)) }, dataset: { value: String(entry.value) },
      on: { click: () => {
        group.dataset.value = String(entry.value);
        for (const button of buttons) button.setAttribute("aria-pressed", String(button.dataset.value === group.dataset.value));
        changed(name);
      } },
      text: entry.label
    }, scope));
    group.append(...buttons);
    return group;
  };
  const value = (name) => {
    const control = controls[name];
    if (!control) return undefined;
    if (control.dataset?.value !== undefined && control.tagName === "SPAN") return control.dataset.value;
    return String(control.value ?? "").trim();
  };

  const sections = [];
  // Picture and name side by side; the picture opens this type's presets.
  let img = draft.img;
  const pictures = iconChoices(type.value, options);
  const preview = node("span", { className: "ve-item-create-picture-preview" });
  const drawPicture = () => preview.replaceChildren(glyph(type.value, img, "ve-item-create-picture-art"));
  drawPicture();
  const grid = node("div", { className: "ve-item-create-pictures", attrs: { role: "group", "aria-label": c(commands, "Picture", "Picture"), hidden: true } });
  const pictureToggle = node("button", {
    className: "ve-item-create-picture", attrs: { type: "button", "aria-expanded": "false", "aria-label": c(commands, "PictureChange", "Change picture") },
    on: { click: () => togglePictures() },
    children: [preview, node("span", { className: "ve-item-create-picture-edit", children: [icon("fa-pen")] })]
  }, scope);
  const togglePictures = (open = grid.hidden) => {
    grid.hidden = !open;
    pictureToggle.setAttribute("aria-expanded", String(open));
  };
  grid.append(...pictures.map((path, index) => node("button", {
    className: "ve-item-create-picture-choice",
    attrs: { type: "button", "aria-pressed": String(path === img), "aria-label": index === 0 ? c(commands, "PictureDefault", "Default picture") : pictureName(path) },
    dataset: { img: path },
    on: { click: (event) => {
      img = event.currentTarget.dataset.img;
      for (const choice of grid.querySelectorAll("[data-img]")) choice.setAttribute("aria-pressed", String(choice.dataset.img === img));
      drawPicture();
      togglePictures(false);
      changed("img");
    } },
    children: [glyph(type.value, path, "ve-item-create-picture-art")]
  }, scope)));
  const name = controls.name = node("input", { attrs: { id: id("name"), name: "name", type: "text", required: true, maxlength: String(LIMITS.name),
    autocomplete: "off", autocapitalize: "words", spellcheck: "false", enterkeyhint: "next" } });
  errorSlots.img = node("small", { className: "ve-item-create-error", attrs: { "aria-live": "polite" } });
  sections.push(
    node("div", { className: "ve-item-create-identity", children: [
      pictures.length > 1 ? pictureToggle : node("span", { className: "ve-item-create-picture is-static", children: [preview] }),
      field("name", c(commands, "Name", "Name"), name)
    ] }),
    node("div", { className: "ve-item-create-field is-wide", dataset: { field: "img" }, children: [grid, errorSlots.img] })
  );

  const tiers = (options.tiers ?? [1, 2, 3, 4]).map((tier) => ({ value: tier, label: String(tier) }));
  const details = [];
  let previewLine = null;
  if (type.value === "weapon") {
    details.push(
      field("tier", c(commands, "Tier", "Tier"), segments("tier", tiers, draft.tier), { className: "is-wide" }),
      node("div", { className: "ve-item-create-row", children: [
        field("slot", c(commands, "Slot", "Slot"), segments("slot", [{ value: "primary", label: c(commands, "Primary", "Primary") }, { value: "secondary", label: c(commands, "Secondary", "Secondary") }], draft.slot)),
        field("burden", c(commands, "Burden", "Burden"), segments("burden", options.burdens ?? [], draft.burden))
      ] }),
      node("div", { className: "ve-item-create-row", children: [
        field("trait", c(commands, "Trait", "Trait"), select("trait", options.traits ?? [], draft.trait, c(commands, "ChooseTrait", "Choose a trait"))),
        field("range", c(commands, "Range", "Range"), select("range", options.ranges ?? [], draft.range))
      ] })
    );
    const die = select("damageDie", (options.dice ?? []).map((entry) => ({ value: entry, label: entry })), draft.damageDie);
    die.setAttribute("aria-label", c(commands, "DamageDie", "Damage die"));
    const bonus = number("damageBonus", draft.damageBonus, { "aria-label": c(commands, "DamageBonus", "Damage bonus") });
    const damageType = select("damageType", options.damageTypes ?? [], draft.damageType);
    damageType.setAttribute("aria-label", c(commands, "DamageType", "Damage type"));
    details.push(field("damageDie", c(commands, "Damage", "Damage"), node("span", { className: "ve-item-create-damage ve-dh-item-create-damage", children: [
      die, node("span", { className: "ve-dh-item-create-plus", attrs: { "aria-hidden": "true" }, text: "+" }), bonus, damageType
    ] }), { className: "is-wide", labelFor: die }));
    previewLine = node("p", { className: "ve-dh-item-create-preview", attrs: { "aria-live": "polite", "aria-label": c(commands, "Preview", "Preview") } });
    details.push(previewLine);
  }
  if (type.value === "armor") {
    details.push(
      field("tier", c(commands, "Tier", "Tier"), segments("tier", tiers, draft.tier), { className: "is-wide" }),
      field("armorScore", c(commands, "ArmorScore", "Armor score"), number("armorScore", draft.armorScore)),
      node("div", { className: "ve-item-create-row", children: [
        field("major", c(commands, "Major", "Major threshold"), number("major", draft.major)),
        field("severe", c(commands, "Severe", "Severe threshold"), number("severe", draft.severe))
      ] })
    );
  }
  if (type.value === "weapon" || type.value === "armor") {
    details.push(node("small", { className: "ve-item-create-hint", text: c(commands, "FeaturesHint", "Add features from the Foundry sheet.") }));
  }
  if (type.value === "consumable" || type.value === "loot") {
    const quantity = number("quantity", draft.quantity);
    const bump = (delta) => {
      quantity.value = String(Math.max(1, Math.min(LIMITS.quantity, Math.trunc(Number(quantity.value) || 1) + delta)));
      changed("quantity");
    };
    details.push(field("quantity", c(commands, "Quantity", "Quantity"), node("span", { className: "ve-item-create-stepper", children: [
      node("button", { attrs: { type: "button", "aria-label": c(commands, "Decrease", "One fewer") }, on: { click: () => bump(-1) }, children: [icon("fa-minus")] }, scope),
      quantity,
      node("button", { attrs: { type: "button", "aria-label": c(commands, "Increase", "One more") }, on: { click: () => bump(1) }, children: [icon("fa-plus")] }, scope)
    ] }), { labelFor: quantity }));
  }
  sections.push(node("fieldset", { className: "ve-item-create-details", children: [
    node("legend", { text: DETAILS(commands)[type.value] }), ...details
  ] }));

  const description = controls.description = node("textarea", { attrs: { id: id("description"), name: "description", rows: "3", maxlength: String(LIMITS.description),
    placeholder: c(commands, "DescriptionPlaceholder", "What it looks like, where it came from") } });
  sections.push(field("description", c(commands, "Description", "Description"), description, { className: "is-wide" }));

  const element = node("div", { className: "ve-item-create-fields", children: sections });
  const read = () => ({
    type: type.value, name: name.value ?? "", img, description: description.value ?? "",
    tier: value("tier") ?? draft.tier, slot: value("slot") ?? draft.slot, burden: value("burden") ?? draft.burden,
    trait: value("trait") ?? draft.trait, range: value("range") ?? draft.range,
    damageDie: value("damageDie") ?? draft.damageDie, damageBonus: value("damageBonus") ?? draft.damageBonus, damageType: value("damageType") ?? draft.damageType,
    armorScore: value("armorScore") ?? draft.armorScore, major: value("major") ?? draft.major, severe: value("severe") ?? draft.severe,
    quantity: value("quantity") ?? draft.quantity
  });
  const drawPreview = () => { if (previewLine) previewLine.textContent = weaponPreview(read(), options); };
  // An error goes as soon as the player edits its field; the weapon line follows every edit.
  function changed(fieldName) {
    const slot = errorSlots[errorTarget(fieldName)];
    if (slot) slot.textContent = "";
    controls[fieldName]?.removeAttribute?.("aria-invalid");
    drawPreview();
  }
  const onEdit = (event) => {
    const holder = event.target?.closest?.("[data-field]");
    if (holder) changed(holder.dataset.field);
    for (const [key, control] of Object.entries(controls)) if (control === event.target) changed(key);
  };
  scope.listen(element, "input", onEdit);
  scope.listen(element, "change", onEdit);
  drawPreview();

  // Fields the form shows inside another field's row report there; an error on the type lands on the name.
  function errorTarget(key) {
    if (errorSlots[key]) return key;
    return ["damageBonus", "damageType"].includes(key) ? "damageDie" : "name";
  }

  return {
    element,
    read,
    focusName: () => name.focus?.({ preventScroll: false }),
    showErrors(errors) {
      for (const slot of Object.values(errorSlots)) slot.textContent = "";
      for (const control of Object.values(controls)) control.removeAttribute?.("aria-invalid");
      let first = null;
      for (const [key, code] of Object.entries(errors)) {
        const target = errorTarget(key);
        const { key: messageKey, fallback } = itemCreateErrorMessage(key, code);
        if (!errorSlots[target].textContent) errorSlots[target].textContent = c(commands, messageKey.slice(KEY.length + 1), fallback);
        const control = controls[key] ?? controls[target];
        control?.setAttribute?.("aria-invalid", "true");
        first ??= control;
      }
      if (errors.img) togglePictures(true);
      first?.focus?.({ preventScroll: false });
    }
  };
}

// A readable name for a preset from its file name ("icons/weapons/bows/longbow-gold-pink.webp" is "longbow gold pink").
function pictureName(path) {
  return String(path).split("/").pop().replace(/\.[a-z0-9]+$/iu, "").replace(/[-_]+/gu, " ");
}
