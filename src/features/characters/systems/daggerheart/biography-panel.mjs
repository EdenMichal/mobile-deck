// The Biography tab. Pronouns, age and faith come with the record and show at once; the
// biography service then supplies the three sections (characteristics, background, connections)
// with enriched text and, for an owner, the stored values to edit.
import { icon, node } from "../../../../ui/dom.mjs";
import { sanitizeHtml } from "../../../journals/page-writer.mjs";
import { characterErrorMessage, notifyCharacter } from "../../notifications.mjs";
import { plainTextBlocks } from "./sheet-model.mjs";
import { can, emptyLine, sectionHeading, shared, t } from "./controls.mjs";
import { openBiographyEditor } from "./editors.mjs";

const SECTIONS = Object.freeze({
  characteristics: ["Biography.characteristics", "Characteristics", "fa-id-card"],
  background: ["Biography.background", "Background", "fa-scroll"],
  connections: ["Biography.connections", "Connections", "fa-people-arrows"]
});
const FIELDS = Object.freeze({ pronouns: ["Biography.pronouns", "Pronouns"], age: ["Biography.age", "Age"], faith: ["Biography.faith", "Faith"] });

function fieldLabels(commands) {
  return Object.fromEntries(Object.entries(FIELDS).map(([key, [labelKey, fallback]]) => [key, t(commands, labelKey, fallback)]));
}

// Enriched HTML from the biography service is cleaned through an inert document before it is shown.
// Without a parser to clean it (never the case in a browser) it is shown as plain text instead.
function richContent(html, scope) {
  const content = node("div", { className: "ve-dh-biography-prose" });
  if (typeof globalThis.DOMParser === "function") {
    content.innerHTML = sanitizeHtml(html);
    // Links and inline rolls in biography text are not wired up here.
    scope.listen(content, "click", (event) => { if (event.target?.closest?.("a")) event.preventDefault(); });
  } else {
    for (const block of plainTextBlocks(html)) content.append(node("p", { text: block }));
  }
  return content;
}

function factRows(fields, labels) {
  return node("dl", { className: "ve-dh-biography-facts", children: fields.flatMap((field) => [
    node("dt", { text: labels[field.key] ?? field.key }),
    node("dd", { dataset: { biographyField: field.key }, text: String(field.text ?? "").trim() || "—" })
  ]) });
}

function sectionCard(sectionId, label, body, action = null) {
  return node("section", { className: "ve-sheet-card ve-dh-biography-section", dataset: { section: sectionId }, children: [
    sectionHeading(label, SECTIONS[sectionId][2], action), ...body
  ] });
}

/** Pronouns, age and faith from the record, read-only. Shown until the service answers, and when it cannot. */
function recordCharacteristics(actor, commands) {
  const biography = actor.daggerheart?.biography ?? {};
  const labels = fieldLabels(commands);
  return sectionCard("characteristics", t(commands, ...SECTIONS.characteristics.slice(0, 2)),
    [factRows(Object.keys(FIELDS).map((key) => ({ key, text: biography[key] })), labels)]);
}

function serviceSection(section, result, actor, commands, scope) {
  if (!Object.hasOwn(SECTIONS, section.id)) return null;
  const label = t(commands, ...SECTIONS[section.id].slice(0, 2));
  const labels = fieldLabels(commands);
  const fields = section.fields ?? [];
  const plain = fields.filter((field) => typeof field.html !== "string");
  const rich = fields.filter((field) => typeof field.html === "string");
  const body = [
    plain.length ? factRows(plain, labels) : null,
    ...rich.map((field) => field.html.trim() ? richContent(field.html, scope) : emptyLine(t(commands, "BiographyBlank", "Nothing written yet."))),
    fields.length ? null : emptyLine(t(commands, "BiographyBlank", "Nothing written yet."))
  ].filter(Boolean);
  const editable = result.editable && Array.isArray(section.editorFields) && can(actor, "editBiography");
  const edit = editable ? node("button", {
    className: "ve-biography-edit", attrs: { type: "button", "aria-label": shared(commands, "VEMOBILE.Character.Presenter.Edit", "Edit {label}", { label }) },
    dataset: { section: section.id },
    on: { click: () => openBiographyEditor(actor, section, label, labels, commands, scope) },
    children: [icon("fa-pen-to-square")]
  }, scope) : null;
  return sectionCard(section.id, label, body, edit);
}

export function biographyPanel(actor, commands, scope) {
  const panel = node("div", { className: "ve-sheet-stack ve-dh-biography", dataset: { actorSourceUuid: actor.sourceUuid ?? "" }, children: [recordCharacteristics(actor, commands)] });
  if (typeof commands.readCharacterBiography !== "function") return panel;
  panel.classList.add("is-loading");
  panel.setAttribute("aria-busy", "true");
  const settle = () => { panel.classList.remove("is-loading"); panel.removeAttribute("aria-busy"); };
  void Promise.resolve().then(() => commands.readCharacterBiography(actor.sourceUuid)).then((result) => {
    if (scope.disposed || result?.actorSourceUuid !== actor.sourceUuid) return;
    settle();
    const cards = (Array.isArray(result.sections) ? result.sections : []).map((section) => serviceSection(section, result, actor, commands, scope)).filter(Boolean);
    if (cards.length) panel.replaceChildren(...cards);
  }).catch((error) => {
    if (scope.disposed) return;
    settle();
    const message = characterErrorMessage(commands, error, t(commands, "BiographyUnavailable", "The rest of the biography is unavailable."), { readOnly: true });
    panel.append(emptyLine(message));
    notifyCharacter(commands, actor.sourceUuid, message, "error");
  });
  return panel;
}
