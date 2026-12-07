// What the Daggerheart sheet shows in the wide tablet stats column and what stays in its tabs.
// The identity header moves into the column whole; these rules place the cards that follow it.
import { SHEET_LAYOUT_WIDE } from "../../sheet-layout.mjs";

// Cards below the identity header in the stats column, in order: the four resource trackers,
// Evasion with Proficiency and the damage thresholds, then the six traits.
export function daggerheartStatsRailSections(actor) {
  const daggerheart = actor?.daggerheart;
  if (!actor || actor.collective || !daggerheart) return [];
  const sections = [];
  if (daggerheart.resources) sections.push("resources");
  sections.push("defenses");
  if (daggerheart.traits?.length) sections.push("traits");
  return sections;
}

// Overview tab sections. In wide mode the trackers, defenses and traits are already in the stats column.
export function daggerheartOverviewSections(layout) {
  return layout === SHEET_LAYOUT_WIDE
    ? ["death", "experiences", "conditions"]
    : ["death", "resources", "defenses", "traits", "experiences", "conditions"];
}

// No tab is left empty by the column: the Overview keeps experiences and conditions.
export function daggerheartRailPages() {
  return {};
}

// Tabs the wide layout hides because the stats column holds all of their content: none.
export function daggerheartRailTabs() {
  return [];
}
