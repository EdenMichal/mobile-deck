/**
 * Player feedback (fork): make an inventory row's shield and sun badges real Equip and Attune toggles.
 *
 * Mobile Deck draws an item's equipped and attuned state as status images and offers Equip and
 * Attune only from the long-press menu, so tapping the badge did nothing. For items VE says the
 * user can change (item.canEquip, item.canAttune), each badge becomes a button that runs the same
 * SET_ITEM_EQUIPPED or SET_ITEM_ATTUNED command and checks as the menu. Same pattern as the spell
 * book's Prepare toggle (features/builder/sheet-prepare.mjs).
 *
 * Attune stops at the actor's attunement limit: the button warns instead of sending, and the
 * command refuses it too, in case another client attuned an item in between.
 */
import { node } from "../../../../ui/dom.mjs";
import { ACTOR_COMMANDS } from "../../../../kernel/command-names.mjs";
import { localizedText } from "../../../../ui/localized-text.mjs";
import { characterErrorMessage, notifyCharacter } from "../../notifications.mjs";
import { ensureBuilderStyles } from "../../../builder/builder-styles.mjs";

/**
 * @param {HTMLElement|null} cluster  The row's .ve-item-status-cluster (may be null).
 * @param {object} item               VE's item view record (canEquip, equipped, canAttune, attuned, id, name).
 * @param {object} commands           The sheet's command surface (execute, localize).
 * @param {object} scope              The row's render scope.
 * @param {string} actorSourceUuid    The actor source UUID the sheet's commands expect.
 * @param {{value:number,max:number}|null} attunement  The actor's attunement slots, when tracked.
 */
export function withItemStateToggles(cluster, item, commands, scope, actorSourceUuid, attunement = null) {
  if (!cluster || !item || item.type === "spell") return cluster;
  const t = (key, fallback, data) => localizedText(commands.localize, `VEMOBILE.Character.ItemToggles.${key}`, fallback, { name: item.name, ...data });
  if (item.canEquip) {
    const equipped = item.equipped === true;
    toggle(cluster.querySelector(".ve-item-status.is-equipped"), {
      label: equipped ? t("Unequip", "Unequip {name}") : t("Equip", "Equip {name}"),
      pressed: equipped,
      run: () => commands.execute(ACTOR_COMMANDS.SET_ITEM_EQUIPPED, { actorSourceUuid, itemId: item.id, equipped: !equipped }),
      failed: () => t("EquipFailed", "{name} couldn't be equipped or unequipped.")
    }, commands, scope, actorSourceUuid);
  }
  if (item.canAttune) {
    const attuned = item.attuned === true;
    const full = !attuned && Boolean(attunement && attunement.value >= attunement.max);
    toggle(cluster.querySelector(".ve-item-status.is-attunement"), {
      label: attuned ? t("EndAttunement", "End attunement to {name}") : t("Attune", "Attune to {name}"),
      pressed: attuned,
      blocked: full ? () => t("AttunementFull", "All {max} attunement slots are in use. End attunement to another item first.", { max: attunement.max }) : null,
      run: () => commands.execute(ACTOR_COMMANDS.SET_ITEM_ATTUNED, { actorSourceUuid, itemId: item.id, attuned: !attuned }),
      failed: () => t("AttuneFailed", "Attunement to {name} couldn't be changed.")
    }, commands, scope, actorSourceUuid);
  }
  return cluster;
}

// Replace one status badge with a button that keeps its icon, colour and size.
function toggle(badge, { label, pressed, blocked, run, failed }, commands, scope, actorSourceUuid) {
  if (!badge) return;
  ensureBuilderStyles();
  const button = node("button", {
    className: `${badge.className} ve-prepare-toggle ve-item-state-toggle`,
    attrs: { type: "button", "aria-pressed": String(pressed), "aria-label": label, title: label },
    on: {
      // Inside the row's <summary>: don't expand the row, just toggle the state.
      click: async event => {
        event.preventDefault();
        event.stopPropagation();
        if (button.disabled) return;
        const warning = blocked?.();
        if (warning) {
          notifyCharacter(commands, actorSourceUuid, warning, "warn");
          return;
        }
        button.disabled = true;
        try {
          await run();
          globalThis.navigator?.vibrate?.(5);
        } catch (error) {
          button.disabled = false;
          if (!scope.disposed) notifyCharacter(commands, actorSourceUuid, characterErrorMessage(commands, error, failed()), "warn");
        }
      },
      // Keep the row's long-press menu from starting on the badge.
      pointerdown: event => event.stopPropagation()
    }
  }, scope);
  button.append(...badge.childNodes);
  badge.replaceWith(button);
}
