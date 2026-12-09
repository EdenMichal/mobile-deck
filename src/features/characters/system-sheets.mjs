import { renderPf2eCharacters } from "./systems/pf2e/presenter.mjs";
import { renderCharacters as renderDnd5eCharacters } from "./systems/dnd5e/presenter.mjs";
import { renderDaggerheartCharacters } from "./systems/daggerheart/presenter.mjs";
import { DAGGERHEART_PROMPTS } from "./systems/daggerheart/prompts.mjs";
import { tableStrip as daggerheartTableStrip } from "./systems/daggerheart/table-strip.mjs";
import { promptDaggerheartQuickbar } from "./systems/daggerheart/quickbar-roll.mjs";
import { attachDamageFollowUp } from "./systems/daggerheart/damage-follow-up.mjs";

// D&D5e's secondary pages return to their parent tab.
const DND5E_BACK_TABS = Object.freeze({ party: "inventory", abilities: "overview", effects: "overview" });

/** The feature side of a game system, keyed by the world's system ID: the sheet
 * presenter and the tab Back returns to before leaving the character ("" for none).
 * Adding a system is one entry here and one in foundry/system-integration.mjs. */
export const CHARACTER_SHEETS = Object.freeze({
  dnd5e: Object.freeze({
    render: renderDnd5eCharacters,
    backTab: tab => DND5E_BACK_TABS[tab] ?? ""
  }),
  pf2e: Object.freeze({
    render: renderPf2eCharacters,
    // PF2e names its overview sub-tab Character and returns there from any other tab.
    backTab: () => "overview"
  }),
  daggerheart: Object.freeze({
    render: renderDaggerheartCharacters,
    // The party page returns to Inventory; every other tab to the Overview before Back leaves the character.
    backTab: tab => tab === "party" ? "inventory" : "overview",
    // Prompts the system raises from any tab (frame.showSystemPrompt), by request kind.
    prompts: DAGGERHEART_PROMPTS,
    // The Combat tab's read-only Fear and countdowns strip.
    tableStrip: daggerheartTableStrip,
    // A quickbar slot tapped on the Scene: the roll sheet over the map (the kernel's promptQuickbarShortcut).
    quickbarPrompt: promptDaggerheartQuickbar,
    // Roll damage and Apply damage under an action card on the Scene (the kernel's attachActionSessionFollowUp).
    actionSessionFollowUp: attachDamageFollowUp
  })
});

// The sheet entry for a system ID, or null when the system has none.
export function characterSheetFor(systemId) {
  return typeof systemId === "string" && Object.hasOwn(CHARACTER_SHEETS, systemId) ? CHARACTER_SHEETS[systemId] : null;
}
