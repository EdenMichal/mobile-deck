// The GM's Fear and the countdowns, read-only: a strip at the top of the Combat tab and a small
// Fear chip in the character sheet's Resources heading. Both draw snapshot.table (see
// foundry/systems/daggerheart/table-state.mjs); nothing here writes.
import { icon, node } from "../../../../ui/dom.mjs";
import { number, shared } from "./controls.mjs";

const TABLE_KEY = "VEMOBILE.DAGGERHEART.Table";
// Above this many pips Fear shows its numbers only.
const MAX_FEAR_PIPS = 20;

const tableText = (commands, key, fallback, data) => shared(commands, `${TABLE_KEY}.${key}`, fallback, data);

function fearLabel(fear, commands) {
  return tableText(commands, "FearOf", "Fear: {value} of {max}", { value: number(commands, fear.value), max: number(commands, fear.max) });
}

function fearPips(fear) {
  if (!fear.max || fear.max > MAX_FEAR_PIPS) return null;
  return node("span", { className: "ve-dh-fear-pips", attrs: { "aria-hidden": "true" },
    children: Array.from({ length: fear.max }, (_, index) => node("i", { className: index < fear.value ? "is-on" : "" })) });
}

function countdownRow(countdown, commands) {
  const type = countdown.type === "encounter"
    ? tableText(commands, "EncounterCountdown", "Encounter")
    : tableText(commands, "NarrativeCountdown", "Narrative");
  const progress = tableText(commands, "CountdownProgress", "{current} / {start}", { current: number(commands, countdown.current), start: number(commands, countdown.start) });
  return node("li", { className: `ve-dh-countdown${countdown.current === 0 ? " is-done" : ""}`, dataset: { countdownId: countdown.id, countdownType: countdown.type }, children: [
    node("span", { className: "ve-dh-countdown-art", children: [countdown.img ? node("img", { attrs: { src: countdown.img, alt: "", loading: "lazy" } }) : icon("fa-hourglass-half")] }),
    node("span", { className: "ve-dh-countdown-copy", children: [
      node("strong", { text: countdown.name }),
      node("small", { children: [type, countdown.looping ? node("span", { className: "ve-dh-countdown-loop",
        attrs: { role: "img", title: tableText(commands, "Looping", "Loops"), "aria-label": tableText(commands, "Looping", "Loops") }, children: [icon("fa-repeat")] }) : null] })
    ] }),
    node("b", { className: "ve-dh-countdown-progress", text: progress })
  ] });
}

/** The Combat tab's strip: Fear with its pips, then one row per countdown. null when there is nothing to show. */
export function tableStrip(table, commands) {
  const fear = table?.fear ?? null;
  const countdowns = Array.isArray(table?.countdowns) ? table.countdowns : [];
  if (!fear && !countdowns.length) return null;
  return node("section", { className: "ve-dh-table-strip", attrs: { "aria-label": tableText(commands, "Title", "Fear and countdowns") }, children: [
    fear ? node("div", { className: "ve-dh-fear", attrs: { role: "img", "aria-label": fearLabel(fear, commands) }, children: [
      node("span", { className: "ve-dh-fear-head", attrs: { "aria-hidden": "true" }, children: [icon("fa-skull"), node("span", { text: tableText(commands, "Fear", "Fear") }),
        node("strong", { text: `${number(commands, fear.value)} / ${number(commands, fear.max)}` })] }),
      fearPips(fear)
    ] }) : null,
    countdowns.length ? node("div", { className: "ve-dh-countdowns", children: [
      node("h3", { text: tableText(commands, "Countdowns", "Countdowns") }),
      node("ul", { children: countdowns.map((countdown) => countdownRow(countdown, commands)) })
    ] }) : null
  ] });
}

/** The character sheet's read-only "Fear {value}" chip, or null when Fear is hidden or unknown. */
export function fearChip(table, commands) {
  const fear = table?.fear ?? null;
  if (!fear) return null;
  return node("span", { className: "ve-dh-fear-chip", attrs: { role: "img", "aria-label": fearLabel(fear, commands) }, children: [
    icon("fa-skull"),
    node("span", { attrs: { "aria-hidden": "true" }, text: tableText(commands, "Fear", "Fear") }),
    node("strong", { attrs: { "aria-hidden": "true" }, text: number(commands, fear.value) })
  ] });
}
