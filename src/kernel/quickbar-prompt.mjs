import { localizedText } from "../ui/localized-text.mjs";

/**
 * The kernel's `promptQuickbarShortcut`: a quickbar slot whose descriptor says `prompt` (Daggerheart's
 * roll sheet) goes to its system's handler instead of running its command. Only such slots reach
 * here; dnd5e and pf2e descriptors have no `prompt` and the action bar runs them as before.
 *
 * The handler gets the slot, the Actor's source and, when it is the selected Actor, its full record;
 * the host and scope to mount over (the Scene); an item menu read for that Actor; a notice that works
 * on the Scene; and the kernel commands. It runs the slot itself, through `commands.execute`.
 * @returns {(request: { shortcut: object, actorSourceUuid: string, host?: Element, scope: object }, expected: object) => unknown}
 */
export function createQuickbarPrompt({ readState, resolveHandler, readItemMenu, notify, getCommands, localize }) {
  return (request, expected) => {
    const state = readState();
    const handler = resolveHandler(state?.snapshot?.world?.systemId);
    if (typeof handler !== "function") {
      throw new Error(localizedText(localize, "VEMOBILE.Interface.QuickbarGateway.ThatActionTypeIsUnavailable", "That action type is unavailable."));
    }
    // The same Actor rule as `execute`: the Scene's quickbar Actor, or the selected one.
    const sourceUuid = String(request?.actorSourceUuid ?? "");
    const visible = state.route === "characters" ? state.selectedActorSourceUuid
      : state.route === "scene" ? state.snapshot?.scene?.quickbarActorSourceUuid || state.selectedActorSourceUuid : "";
    if (!sourceUuid || sourceUuid !== visible) {
      throw new Error(localizedText(localize, "VEMOBILE.Interface.AppKernel.TheSelectedActorSourceChangedBeforeThisActionCould", "The selected Actor source changed before this action could run."));
    }
    const selected = state.snapshot?.selectedActor ?? null;
    return handler(Object.freeze({
      shortcut: request.shortcut,
      actorSourceUuid: sourceUuid,
      record: selected?.sourceUuid === sourceUuid ? selected : null,
      host: request.host ?? null,
      scope: request.scope,
      readItemMenu: (menu) => readItemMenu({ ...menu, actorSourceUuid: sourceUuid }, expected),
      notify: (message, type = "info") => notify(message, type),
      commands: getCommands()
    }));
  };
}
