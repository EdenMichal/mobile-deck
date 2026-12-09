// What the Daggerheart sheet shows in the wide tablet stats column and what stays in its tabs.
// The identity header moves into the column whole; these rules place the cards that follow it.
import { SHEET_LAYOUT_WIDE } from "../../sheet-layout.mjs";

// Cards below the identity header in the stats column, in order: the four resource trackers,
// then Evasion with Proficiency and the damage thresholds. The traits stay in the Overview tab,
// where all six fit on screen without scrolling the column.
export function daggerheartStatsRailSections(actor) {
  const daggerheart = actor?.daggerheart;
  if (!actor || actor.collective || !daggerheart) return [];
  const sections = [];
  if (daggerheart.resources) sections.push("resources");
  sections.push("defenses");
  return sections;
}

// Overview tab sections. The traits lead because they are what a player taps to roll.
// The party entry sits under the trackers. In wide mode the trackers and defenses are already
// in the stats column, so it follows the traits.
export function daggerheartOverviewSections(layout) {
  return layout === SHEET_LAYOUT_WIDE
    ? ["death", "traits", "party", "experiences", "conditions"]
    : ["death", "traits", "resources", "party", "defenses", "experiences", "conditions"];
}

// No tab is left empty by the column: the Overview keeps traits, experiences and conditions.
export function daggerheartRailPages() {
  return {};
}

// Tabs the wide layout hides because the stats column holds all of their content: none.
export function daggerheartRailTabs() {
  return [];
}
