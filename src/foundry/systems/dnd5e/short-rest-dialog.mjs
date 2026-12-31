// D&D5e's Short Rest dialog, with its Hit Dice menu working for multiclass characters.
//
// D&D5e 5.3.2 works out which die size still has dice left, but its template reads that from another
// field, so the menu always falls back to the first size. With that pool empty, every roll fails with
// "no available Hit Dice" and the rest looks stuck. It also dropped the player's choice after each roll.

/** The given Short Rest dialog class, opening on a die size that can be rolled and showing current Hit Points. */
export function withWorkingHitDice(Base) {
  return class ShortRestDialog extends Base {
    async _prepareContext(options) {
      const context = await super._prepareContext(options);
      if (context.hitDice && context.denomination) context.hitDice.denomination ??= context.denomination;
      return context;
    }

    // The sheet is covered while this dialog is open, so show what each roll healed here.
    async _onRender(context, options) {
      await super._onRender(context, options);
      // With the last die spent, dnd5e shows a note in place of the menu.
      const fields = this.element?.querySelector?.('select[name="denom"]')?.closest(".form-fields")
        ?? (context.hitDice && !context.hitDice.canRoll ? this.element?.querySelector?.(".note.warn") : null);
      const hp = this.actor?.system?.attributes?.hp;
      if (!fields || !Number.isFinite(hp?.value)) return;
      const line = fields.ownerDocument.createElement("p");
      line.className = "hint ve-short-rest-hp";
      line.textContent = `${globalThis.game.i18n.localize("DND5E.HitPoints")}: ${hp.value} / ${hp.effectiveMax ?? hp.max}`;
      fields.after(line);
    }
  };
}

/** Swap D&D5e's own dialog for the working one on every short rest, requested rests included. Returns the hook id. */
export function registerShortRestDialog({ hooks = globalThis.Hooks } = {}) {
  if (typeof hooks?.on !== "function") return null;
  let stock = null;
  let fixed = null;
  // Never return false here: D&D5e reads that as "cancel the rest".
  return hooks.on("dnd5e.preShortRest", (_actor, config) => {
    const native = globalThis.dnd5e?.applications?.actor?.ShortRestDialog;
    // Another module's dialog is left alone.
    if (!native || config?.dialogClass !== native) return;
    if (stock !== native) { stock = native; fixed = withWorkingHitDice(native); }
    config.dialogClass = fixed;
  });
}
