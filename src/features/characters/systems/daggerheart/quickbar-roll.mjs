// A Daggerheart quickbar slot tapped on the Scene. A trait opens its roll sheet (advantage,
// experiences), as on the sheet; an action reads its facts fresh and opens the same roll sheet as
// the sheet's action button, or runs straight away when there is nothing to choose or pay. The
// sheet mounts over the Scene and belongs to the Scene screen, so it stays open while the HUD redraws.
import { shared, t } from "./controls.mjs";
import { NO_CHOICES, actionNeedsSheet, openActionSheet, runAction } from "./item-actions.mjs";
import { openTraitRoll } from "./overview-panel.mjs";

// The sheet the Scene shows now: opening another closes it.
const sceneLayers = new Set();

/**
 * The system sheet entry's `quickbarPrompt`, called by the kernel's promptQuickbarShortcut.
 * @param {object} context
 * @param {object} context.shortcut          The resolved slot (quickbar-gateway.mjs).
 * @param {string} context.actorSourceUuid
 * @param {object | null} context.record      The Actor's sheet record when it is the selected character.
 * @param {Element | null} context.host       Where to mount: the app root, over the Scene.
 * @param {object} context.scope              The Scene screen's scope; the sheet closes with it.
 * @param {(request: object) => object} context.readItemMenu   The item menu for this Actor.
 * @param {(message: string, type: string) => boolean} context.notify   A notice that shows on the Scene.
 * @param {object} context.commands           The kernel commands.
 * Rejects with the reason when the slot cannot run; the action bar shows it.
 */
export async function promptDaggerheartQuickbar({ shortcut, actorSourceUuid, record, host, scope, readItemMenu, notify, commands }) {
  const label = String(shortcut?.label ?? "");
  const gone = () => new Error(shared(commands, "VEMOBILE.Interface.ActionBar.IsNoLongerAvailable", "{labelShortcut} is no longer available", { labelShortcut: label }));
  // The roll sheet shows Hope and experiences from the sheet record, which the snapshot carries for the selected character only.
  if (!record?.daggerheart || record.sourceUuid !== actorSourceUuid) {
    throw new Error(t(commands, "Quickbar.SelectCharacter", "Choose this character on the Character tab to use its quickbar."));
  }
  const sceneCommands = Object.create(commands, {
    daggerheartLayerHost: { value: () => host },
    daggerheartLayers: { value: sceneLayers },
    readCharacterItemMenu: { value: readItemMenu },
    // The sheet's notice only shows on the Characters tab.
    notifyCharacterStatus: { value: ({ message, type }) => notify(message, type) }
  });
  const mark = (opened) => {
    // Map gestures skip Scene controls, and the layer takes the sheet's accent and type outside the sheet.
    opened?.layer?.setAttribute("data-ve-scene-control", "true");
    opened?.layer?.classList.add("ve-dh-scene-layer");
    return opened;
  };

  if (shortcut.kind === "skill") {
    mark(openTraitRoll({ key: shortcut.skill, label }, record, sceneCommands, scope));
    return;
  }

  const actionId = String(shortcut.activityId ?? "");
  const menu = sceneCommands.readCharacterItemMenu({ itemId: shortcut.itemId, actionId });
  const facts = menu?.action;
  // Out of play since the slot was drawn: a card moved to the vault, a weapon put away, or an action that needs the scene.
  if (!facts || facts.unavailable || menu.inVault === true || (menu.canEquip === true && menu.equipped !== true)) throw gone();
  const owner = { itemId: shortcut.itemId, name: String(menu.name ?? "") };
  const action = { id: facts.id || actionId, name: facts.name, type: facts.type };
  const base = { owner, action, facts, actor: record, commands: sceneCommands, scope, origin: "scene" };
  if (actionNeedsSheet(facts)) {
    mark(openActionSheet({ ...base, menu }));
    return;
  }
  await runAction({ ...base, choices: NO_CHOICES });
}
