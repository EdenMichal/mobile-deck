// The Overview tab and the cards it shares with the wide tablet stats column: resource trackers,
// Evasion with Proficiency and the damage thresholds, traits, experiences, conditions and the death banner.
import { icon, node } from "../../../../ui/dom.mjs";
import { ACTOR_COMMANDS } from "../../../../kernel/command-names.mjs";
import { SHEET_LAYOUT_STANDARD } from "../../sheet-layout.mjs";
import { daggerheartOverviewSections, daggerheartStatsRailSections } from "./sheet-sections.mjs";
import { RESOURCE_KEYS, pipTapValue, plainTextBlocks, resourcePips, resourceText, signed, thresholdBand, thresholdBandText } from "./sheet-model.mjs";
import { can, current, emptyLine, issueCommand, number, shared, sheetCard, t } from "./controls.mjs";
import { fearChip } from "./table-strip.mjs";
import { openRollSheet } from "./roll-sheet.mjs";
import { traitShortcut } from "./shortcut-hold.mjs";
import { deathMoveButton } from "./death-move.mjs";
import { restButtons } from "./rest-sheet.mjs";
import { partyEntryCard } from "./party-panel.mjs";

const RESOURCE_ICONS = Object.freeze({ hitPoints: "fa-heart", stress: "fa-bolt", hope: "fa-sun", armor: "fa-shield-halved" });
const RESOURCE_FALLBACKS = Object.freeze({ hitPoints: "Hit Points", stress: "Stress", hope: "Hope", armor: "Armor" });
const DEATH_FALLBACKS = Object.freeze({ deathMove: "Death Move", unconscious: "Unconscious", dead: "Dead", defeated: "Defeated" });

/** Armor marks have their own capability; the other three share one. */
export function canEditResource(actor, key) {
  return can(actor, key === "armor" ? "editArmorMarks" : "editResources");
}

/** One tracker: its label, "value/max" and a pip per point. Tapping pip n asks for n; tapping the
 * last pip that is on asks for one less. The gateway checks the value the tap started from. */
export function resourceTracker(key, resource, actor, commands, scope) {
  const label = resource?.label || t(commands, `Resources.${key}`, RESOURCE_FALLBACKS[key]);
  const { mode, value, max, pips } = resourcePips(resource);
  // Each scar crosses out a Hope slot: say how many, next to Hope.
  const scars = key === "hope" ? Math.max(0, Math.trunc(Number(actor.daggerheart?.scars) || 0)) : 0;
  const heading = node("header", { children: [icon(RESOURCE_ICONS[key]), node("strong", { text: label }),
    scars ? node("small", { className: "ve-dh-scars", dataset: { scars: String(scars) }, text: t(commands, "DeathMove.Scars", "Scars {count}", { count: number(commands, scars) }) }) : null,
    node("span", { className: "ve-dh-resource-value", text: resourceText(resource) })].filter(Boolean) });
  // Armor Score comes from the equipped armor: with none worn there is nothing to mark.
  if (key === "armor" && !resource?.itemId) {
    return node("section", { className: "ve-dh-resource is-empty", dataset: { resource: key, mode }, children: [
      node("header", { children: [icon(RESOURCE_ICONS[key]), node("strong", { text: label })] }),
      node("p", { className: "ve-dh-muted", text: t(commands, "NoArmor", "No armor equipped") })
    ] });
  }
  const editable = canEditResource(actor, key);
  const summary = mode === "marks"
    ? t(commands, "MarkedOf", "{label}: {value} of {max} marked", { label, value, max })
    : t(commands, "AvailableOf", "{label}: {value} of {max}", { label, value, max });
  return node("section", { className: "ve-dh-resource", dataset: { resource: key, mode }, children: [
    heading,
    node("div", { className: "ve-dh-pips", attrs: { role: "group", "aria-label": summary }, children: pips.map((pip) => node("button", {
      className: `ve-dh-pip${pip.on ? " is-on" : ""}`,
      attrs: { type: "button", disabled: !editable, "aria-pressed": String(pip.on), "aria-label": `${label} ${number(commands, pip.n)}` },
      dataset: { pip: String(pip.n) },
      on: { click: (event) => issueCommand({
        button: event.currentTarget, actor, command: ACTOR_COMMANDS.SET_DAGGERHEART_RESOURCE,
        payload: { resource: key, value: pipTapValue(resource, pip.n), originalValue: value }, commands, scope,
        failure: shared(commands, "VEMOBILE.Character.Errors.UpdateFailed", "Could not update {label}.", { label })
      }) },
      children: [node("i", { attrs: { "aria-hidden": "true" } })]
    }, scope)) })
  ] });
}

export function resourcesCard(actor, commands, scope) {
  const resources = actor.daggerheart?.resources ?? {};
  return sheetCard(t(commands, "ResourcesTitle", "Resources"), "fa-heart-pulse",
    [node("div", { className: "ve-dh-resources", children: RESOURCE_KEYS.filter((key) => resources[key]).map((key) => resourceTracker(key, resources[key], actor, commands, scope)) }),
      restButtons(actor, commands, scope)].filter(Boolean),
    { className: "ve-dh-resources-card", action: fearChip(commands.daggerheartTable, commands) });
}

function statTile(label, value, key) {
  return node("div", { className: "ve-dh-stat", dataset: { stat: key }, children: [node("small", { text: label }), node("strong", { text: value })] });
}

export function defensesCard(actor, commands) {
  const daggerheart = actor.daggerheart ?? {};
  const names = { minor: t(commands, "Thresholds.Minor", "Minor"), major: t(commands, "Thresholds.Major", "Major"), severe: t(commands, "Thresholds.Severe", "Severe") };
  const band = thresholdBand(daggerheart.damageThresholds).map((part) => part.kind === "threshold"
    ? node("b", { className: "ve-dh-threshold", dataset: { threshold: part.key }, text: part.value })
    : node("span", { className: `ve-dh-band is-${part.key}`, children: [
      node("strong", { text: names[part.key] }),
      node("small", { text: t(commands, "Thresholds.Marks", "{count} HP", { count: part.marks }) })
    ] }));
  return sheetCard(t(commands, "DefensesTitle", "Defenses"), "fa-shield", [
    node("div", { className: "ve-dh-stats", children: [
      statTile(t(commands, "Evasion", "Evasion"), number(commands, daggerheart.evasion), "evasion"),
      statTile(t(commands, "Proficiency", "Proficiency"), number(commands, daggerheart.proficiency), "proficiency")
    ] }),
    node("div", { className: "ve-dh-thresholds", attrs: { role: "img",
      "aria-label": `${t(commands, "Thresholds.Title", "Damage thresholds")}: ${thresholdBandText(daggerheart.damageThresholds, names)}` }, children: band })
  ], { className: "ve-dh-defenses-card" });
}

/** The roll sheet for one trait (`{ key, label }`): advantage, experiences and the reaction switch, then the
 * result overlay. The quickbar opens it over the Scene too. Returns the mounted layer, or null. */
export function openTraitRoll(trait, actor, commands, scope) {
  return openRollSheet({
    title: trait.label, mode: "roll", duality: true, reaction: true,
    submit: async ({ advantage, experiences, reaction }) => {
      const output = await commands.execute(ACTOR_COMMANDS.ROLL_ABILITY, { actorSourceUuid: actor.sourceUuid, ability: trait.key, advantage, experiences, reaction });
      if (output?.rollResult && current(commands, actor, scope)) commands.showRollResult?.({ label: trait.label, ...output.rollResult });
    }
  }, actor, commands, scope);
}

/** The six traits. A trait this user may roll is a button that opens its roll sheet; the others are shown disabled. */
export function traitsCard(actor, commands, scope) {
  const buttons = (actor.daggerheart?.traits ?? []).map((trait) => {
    const enabled = can(actor, "rollTrait", trait.key);
    const marked = trait.tierMarked ? t(commands, "TraitMarked", "raised this tier") : "";
    return node("button", {
      className: `ve-dh-trait${trait.tierMarked ? " is-marked" : ""}`,
      attrs: { type: "button", disabled: !enabled, title: trait.label,
        "aria-label": [enabled ? t(commands, "RollTrait", "Roll {trait} {modifier}", { trait: trait.label, modifier: signed(trait.value) }) : `${trait.label} ${signed(trait.value)}`, marked].filter(Boolean).join(", ") },
      dataset: { trait: trait.key, ...(enabled ? { dhShortcut: traitShortcut(trait) } : {}) },
      on: { click: (event) => { if (!event.currentTarget.disabled) openTraitRoll(trait, actor, commands, scope); } },
      children: [
        node("small", { text: trait.label }),
        node("strong", { text: signed(trait.value) }),
        trait.tierMarked ? node("i", { className: "ve-dh-trait-mark", attrs: { "aria-hidden": "true" } }) : null
      ]
    }, scope);
  });
  return sheetCard(t(commands, "TraitsTitle", "Traits"), "fa-dice-d12", [node("div", { className: "ve-dh-traits", children: buttons })], { className: "ve-dh-traits-card" });
}

function experiencesCard(actor, commands) {
  const experiences = actor.daggerheart?.experiences ?? [];
  if (!experiences.length) return null;
  return sheetCard(t(commands, "ExperiencesTitle", "Experiences"), "fa-book-open", [node("ul", { className: "ve-dh-experiences", children: experiences.map((experience) => {
    const note = plainTextBlocks(experience.description).join(" ");
    return node("li", { dataset: { experienceId: experience.id }, children: [
      node("span", { children: [node("strong", { text: experience.name }), note ? node("small", { text: note }) : null] }),
      node("b", { text: signed(experience.value) })
    ] });
  }) })], { className: "ve-dh-experiences-card" });
}

// Why a condition chip cannot be turned off, or that it is a leftover the player may clear.
function conditionNote(choice, commands) {
  if (choice.locked) return choice.lock === "stress" ? t(commands, "Conditions.FromStress", "From max Stress")
    : choice.lockedBy ? t(commands, "Conditions.LockedBy", "From {source}", { source: choice.lockedBy }) : t(commands, "Conditions.SetElsewhere", "Set elsewhere");
  return choice.leftover ? t(commands, "Conditions.Leftover", "Left over, tap to clear") : "";
}

/** Vulnerable, Hidden and Restrained as toggle chips, each with its description a tap away. A chip
 * something else keeps on is drawn on and disabled, with the reason. */
function conditionChips(actor, commands, scope) {
  const choices = actor.daggerheart?.conditionChoices ?? [];
  if (!choices.length) return [];
  const allowed = can(actor, "toggleCondition");
  const about = node("p", { className: "ve-dh-condition-about", attrs: { hidden: true, "aria-live": "polite" } });
  const chips = choices.map((choice) => {
    const note = conditionNote(choice, commands);
    const toggle = node("button", {
      className: `ve-dh-condition-chip${choice.active ? " is-active" : ""}${choice.locked ? " is-locked" : ""}${choice.leftover ? " is-leftover" : ""}`,
      attrs: { type: "button", disabled: !allowed || choice.locked, "aria-pressed": String(choice.active),
        "aria-label": choice.locked ? t(commands, "Conditions.Locked", "{condition}, locked: {reason}", { condition: choice.label, reason: note }) : note ? `${choice.label}, ${note}` : choice.label },
      dataset: { condition: choice.id },
      on: { click: (event) => issueCommand({
        button: event.currentTarget, actor, command: ACTOR_COMMANDS.SET_DAGGERHEART_CONDITION,
        payload: { condition: choice.id, active: !choice.active }, commands, scope,
        failure: t(commands, "Conditions.Failed", "Could not change {condition}.", { condition: choice.label })
      }) },
      children: [
        choice.img ? node("img", { attrs: { src: choice.img, alt: "", loading: "lazy" } }) : icon(choice.active ? "fa-circle-check" : "fa-circle"),
        node("span", { text: choice.label }),
        note ? node("small", { text: note }) : null
      ]
    }, scope);
    const info = choice.description ? node("button", {
      className: "ve-dh-condition-info", attrs: { type: "button", "aria-label": t(commands, "Conditions.About", "About {condition}", { condition: choice.label }) },
      dataset: { condition: choice.id },
      on: { click: () => {
        const showing = !about.hidden && about.dataset.condition === choice.id;
        about.hidden = showing;
        about.dataset.condition = showing ? "" : choice.id;
        about.textContent = showing ? "" : choice.description;
      } },
      children: [icon("fa-circle-info")]
    }, scope) : null;
    return node("div", { className: "ve-dh-condition", dataset: { condition: choice.id }, children: [toggle, info] });
  });
  return [node("div", { className: "ve-dh-condition-chips", attrs: { role: "group", "aria-label": t(commands, "ConditionsTitle", "Conditions") }, children: chips }), about];
}

function conditionsCard(actor, commands, scope) {
  const choiceIds = new Set((actor.daggerheart?.conditionChoices ?? []).map((choice) => choice.id));
  // Every other status (the defeated states, prone and the rest) is shown, not set.
  const others = (actor.daggerheart?.conditions ?? []).filter((condition) => !choiceIds.has(condition.id));
  const chips = conditionChips(actor, commands, scope);
  if (!chips.length && !others.length) return null;
  return sheetCard(t(commands, "ConditionsTitle", "Conditions"), "fa-triangle-exclamation", [
    ...chips,
    others.length ? node("div", { className: "ve-trait-pills ve-dh-conditions", children: others.map((condition) => node("span", { dataset: { condition: condition.id }, text: condition.label })) }) : null
  ], { className: "ve-dh-conditions-card" });
}

/** A banner for the defeated state the Actor carries. Nothing while the character is up. */
export function deathBanner(actor, commands, scope = null) {
  const death = actor.daggerheart?.death;
  if (!death?.state) return null;
  const fallback = Object.hasOwn(DEATH_FALLBACKS, death.state) ? DEATH_FALLBACKS[death.state] : death.state;
  const label = actor.daggerheart.conditions?.find((condition) => condition.id === death.state)?.label || t(commands, `Death.${death.state}`, fallback);
  return node("div", { className: "ve-dh-death-banner", attrs: { role: "status" }, dataset: { deathState: death.state }, children: [
    icon("fa-skull"),
    node("span", { children: [
      node("strong", { text: label }),
      death.allHitPointsMarked ? node("small", { text: t(commands, "AllHitPointsMarked", "All Hit Points are marked.") }) : null
    ] }),
    scope ? deathMoveButton(actor, commands, scope) : null
  ].filter(Boolean) });
}

const SECTION_CARDS = Object.freeze({
  death: (actor, commands, scope) => deathBanner(actor, commands, scope),
  resources: (actor, commands, scope) => actor.daggerheart?.resources ? resourcesCard(actor, commands, scope) : null,
  party: (actor, commands, scope) => partyEntryCard(actor, commands, scope),
  defenses: (actor, commands) => defensesCard(actor, commands),
  traits: (actor, commands, scope) => actor.daggerheart?.traits?.length ? traitsCard(actor, commands, scope) : null,
  experiences: (actor, commands) => experiencesCard(actor, commands),
  conditions: (actor, commands, scope) => conditionsCard(actor, commands, scope)
});

export function overviewPanel(actor, commands, scope, layout = SHEET_LAYOUT_STANDARD) {
  const cards = daggerheartOverviewSections(layout).map((section) => SECTION_CARDS[section](actor, commands, scope)).filter(Boolean);
  return node("div", { className: "ve-sheet-stack ve-dh-overview", children: cards.length ? cards
    : [emptyLine(t(commands, "OverviewEmpty", "No experiences or conditions to show."))] });
}

/** The cards below the identity header in the wide tablet stats column. */
export function statsRailCards(actor, commands, scope) {
  return daggerheartStatsRailSections(actor).map((section) => SECTION_CARDS[section](actor, commands, scope)).filter(Boolean);
}
