import { resolveActorSource, validSourceUuid } from "../../character-source.mjs";
import { CommandError, canOwn, assertSession } from "../../command-support.mjs";
import { localizeFoundry } from "../../localization.mjs";
import { BIOGRAPHY_SECTIONS, biographyEditorData } from "./character-edits.mjs";

/** Daggerheart biography: the three header fields as plain text, background and connections enriched. */
export function createDaggerheartBiographyGateway({ getGame = () => globalThis.game, getConnectionGeneration = () => 0,
  getEditor = () => globalThis.CONFIG?.ux?.TextEditor } = {}) {
  const unavailable = () => { throw new CommandError("CAPABILITY_UNAVAILABLE", localizeFoundry("VEMOBILE.DAGGERHEART.NativeEditorRequired", "Use the native Daggerheart sheet for this operation.")); };
  return Object.freeze({
    // Read the selected character's biography into a plain presentation record.
    async read({ actorSourceUuid }, expected = {}) {
      const game = getGame();
      assertSession(game, expected, getConnectionGeneration);
      const source = validSourceUuid(actorSourceUuid);
      const actor = resolveActorSource(source, { game });
      const readable = () => actor && actor.type === "character" && resolveActorSource(source, { game }) === actor && actor.testUserPermission?.(game.user, "OBSERVER");
      if (!readable()) unavailable();
      const owner = canOwn(actor, game.user);
      const content = biographyContent(actor);
      const signature = JSON.stringify(content);
      const editor = getEditor();
      if (typeof editor?.enrichHTML !== "function") unavailable();
      const options = { secrets: owner, relativeTo: actor, rollData: actor.getRollData?.() ?? {} };
      const sections = await Promise.all(content.map(async section => ({
        id: section.id,
        ...(owner ? { editorFields: section.fields } : {}),
        // An owner sees an empty section too, so there is somewhere to start writing.
        fields: await Promise.all(section.fields.filter(field => owner || field.value.trim()).map(async field => field.kind === "rich"
          ? { key: field.key, html: String(await editor.enrichHTML(field.value, options)) }
          : { key: field.key, text: field.value }))
      })));
      const html = sections.flatMap(section => section.fields.map(field => field.html ?? "")).filter(Boolean).join("\n");
      assertSession(getGame(), expected, getConnectionGeneration);
      if (getGame() !== game || !readable()) unavailable();
      if (canOwn(actor, game.user) !== owner || JSON.stringify(biographyContent(actor)) !== signature) {
        throw new CommandError("STALE_VALUE", localizeFoundry("VEMOBILE.Character.BiographyGateway.TheBiographyChangedWhileItWasLoading", "The biography changed while it was loading."));
      }
      return Object.freeze({ actorSourceUuid: source, html, sections, owner, editable: owner, inlineRollsInteractive: false });
    },
    // Inline rolls in biography text are not wired to the duality roll yet.
    roll: unavailable
  });
}

function biographyContent(actor) {
  return BIOGRAPHY_SECTIONS.map(id => ({ id, fields: biographyEditorData(actor, id) ?? [] }));
}
