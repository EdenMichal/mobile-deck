// The Cards and Inventory tabs: the loadout and the vault, then weapons, armor, consumables,
// loot and gold. Every edit is one gateway command; the sheet redraws from the next snapshot.
import { icon, node } from "../../../../ui/dom.mjs";
import { ACTOR_COMMANDS } from "../../../../kernel/command-names.mjs";
import { confirmItemDelete } from "../dnd5e/item-delete.mjs";
import { MAX_QUANTITY, loadoutCountText, steppedQuantity } from "./sheet-model.mjs";
import {
  can, collectionSection, descriptionNode, emptyLine, factList, inlineActions, issueCommand, itemRow, number, openSheetButton,
  sectionHeading, shared, t, tagList, trackerNode
} from "./controls.mjs";
import { openGoldEditor, openRecallSheet } from "./editors.mjs";
import { actionButtons } from "./item-actions.mjs";
import { createItemButton } from "./item-create.mjs";
import { partyEntryRow, partyGate, sendToPartyButton } from "./party-panel.mjs";

// A control inside a row's summary must not also open or close the row.
function held(handler) {
  return (event) => { event.preventDefault(); event.stopPropagation(); return handler(event); };
}

function cardRow(card, actor, commands, scope) {
  const level = t(commands, "CardLevel", "Level {level}", { level: number(commands, card.level) });
  const recall = t(commands, "RecallCost", "Recall {count}", { count: number(commands, card.recallCost) });
  const movable = can(actor, "moveDomainCard");
  const move = !movable ? null : card.inVault
    ? node("button", { className: "is-primary ve-dh-card-move", attrs: { type: "button" }, dataset: { itemId: card.id, move: "loadout" },
      on: { click: () => openRecallSheet(card, actor, commands, scope) },
      children: [icon("fa-arrow-up"), node("span", { text: t(commands, "MoveToLoadout", "Move to loadout") })] }, scope)
    : node("button", { className: "ve-dh-card-move", attrs: { type: "button" }, dataset: { itemId: card.id, move: "vault" },
      on: { click: (event) => issueCommand({ button: event.currentTarget, actor, command: ACTOR_COMMANDS.MOVE_DAGGERHEART_DOMAIN_CARD,
        payload: { itemId: card.id, inVault: true }, commands, scope, failure: t(commands, "MoveFailed", "{name} could not be moved.", { name: card.name }) }) },
      children: [icon("fa-box-archive"), node("span", { text: t(commands, "MoveToVault", "Move to vault") })] }, scope);
  // A vault card is out of play: only a loadout card offers its actions.
  const actions = card.inVault ? [] : actionButtons({ itemId: card.id, name: card.name, actions: card.actions ?? [] }, actor, commands, scope);
  return itemRow({
    id: card.id, group: "card", img: card.img, name: card.name,
    subtitle: [card.domainLabel, level, card.typeLabel].filter(Boolean).join(" · "),
    trailing: node("span", { className: "ve-dh-card-readout", children: [
      trackerNode(card.resource, commands),
      node("span", { className: "ve-dh-recall-cost", attrs: { title: recall, "aria-label": recall }, children: [icon("fa-bolt"), node("b", { text: number(commands, card.recallCost) })] })
    ] }),
    body: [
      tagList([card.domainLabel, level, card.typeLabel, recall]),
      descriptionNode(card.description, commands),
      inlineActions([...actions, move, openSheetButton(card, actor, commands, scope)])
    ]
  });
}

export function cardsPanel(actor, commands, scope) {
  const domainCards = actor.daggerheart?.domainCards ?? {};
  const loadout = domainCards.loadout ?? [];
  const vault = domainCards.vault ?? [];
  const rows = (cards, empty) => cards.length ? cards.map((card) => cardRow(card, actor, commands, scope)) : [emptyLine(empty)];
  return node("div", { className: "ve-sheet-stack ve-dh-cards", children: [
    node("section", { className: "ve-sheet-card ve-sheet-collection ve-dh-card-collection", children: [
      sectionHeading(t(commands, "DomainCardsTitle", "Domain cards"), "fa-layer-group"),
      node("div", { className: "ve-sheet-collection-body", children: [
        collectionSection("cards-loadout", t(commands, "Loadout", "Loadout"), loadoutCountText(domainCards), rows(loadout, t(commands, "LoadoutEmpty", "No cards in the loadout."))),
        collectionSection("cards-vault", t(commands, "Vault", "Vault"), number(commands, vault.length), rows(vault, t(commands, "VaultEmpty", "The vault is empty.")))
      ] })
    ] })
  ] });
}

function equipToggle(item, actor, commands, scope) {
  const label = item.equipped ? t(commands, "Equipped", "Equipped") : t(commands, "Equip", "Equip");
  return node("button", {
    className: `ve-dh-equip${item.equipped ? " is-on" : ""}`,
    attrs: { type: "button", disabled: !can(actor, "equipItem"), "aria-pressed": String(Boolean(item.equipped)),
      "aria-label": item.equipped ? t(commands, "UnequipItem", "Unequip {name}", { name: item.name }) : t(commands, "EquipItem", "Equip {name}", { name: item.name }) },
    dataset: { itemId: item.id },
    // Equipping can unequip another item; the gateway decides and the next snapshot shows the result.
    on: { click: held((event) => issueCommand({ button: event.currentTarget, actor, command: ACTOR_COMMANDS.SET_ITEM_EQUIPPED,
      payload: { itemId: item.id, equipped: !item.equipped }, commands, scope,
      failure: shared(commands, "VEMOBILE.Character.Errors.UpdateFailed", "Could not update {label}.", { label: item.name }) })) },
    children: [icon(item.equipped ? "fa-circle-check" : "fa-circle"), node("span", { text: label })]
  }, scope);
}

function quantityStepper(stack, actor, commands, scope) {
  const editable = can(actor, "editQuantity");
  const step = (delta, iconName, label) => {
    const next = steppedQuantity(stack.quantity, delta);
    return node("button", {
      attrs: { type: "button", disabled: !editable || next === stack.quantity, "aria-label": label }, dataset: { itemId: stack.id, step: String(delta) },
      on: { click: held((event) => issueCommand({ button: event.currentTarget, actor, command: ACTOR_COMMANDS.SET_DAGGERHEART_ITEM_QUANTITY,
        payload: { itemId: stack.id, quantity: next, originalQuantity: stack.quantity }, commands, scope,
        failure: shared(commands, "VEMOBILE.Character.Errors.UpdateFailed", "Could not update {label}.", { label: stack.name }) })) },
      children: [icon(iconName)]
    }, scope);
  };
  return node("span", { className: "ve-dh-quantity", attrs: { role: "group", "aria-label": t(commands, "QuantityOf", "{name} quantity", { name: stack.name }) }, children: [
    step(-1, "fa-minus", t(commands, "QuantityLess", "One fewer {name}", { name: stack.name })),
    node("b", { text: number(commands, Math.min(MAX_QUANTITY, Math.max(0, Math.trunc(Number(stack.quantity) || 0)))) }),
    step(1, "fa-plus", t(commands, "QuantityMore", "One more {name}", { name: stack.name }))
  ] });
}

function deleteButton(item, quantity, actor, commands, scope) {
  if (!can(actor, "deleteItem")) return null;
  return node("button", {
    className: "ve-dh-delete", attrs: { type: "button", "aria-label": shared(commands, "VEMOBILE.ItemDelete.Title", "Delete {item}?", { item: item.name }) }, dataset: { itemId: item.id },
    on: { click: (event) => confirmItemDelete(event.currentTarget, actor, { id: item.id, name: item.name, contentsCount: 0, quantity }, commands, scope) },
    children: [icon("fa-trash-can"), node("span", { text: shared(commands, "VEMOBILE.ItemDelete.Menu", "Delete") })]
  }, scope);
}

// Open sheet, Send to party (when this character can move things) and Delete.
function itemActions(item, quantity, actor, commands, scope, gate = null, type = "") {
  const send = gate ? sendToPartyButton({ id: item.id, name: item.name, type, quantity, equipped: item.equipped === true }, actor, commands, scope, gate) : null;
  return inlineActions([openSheetButton(item, actor, commands, scope), send, deleteButton(item, quantity, actor, commands, scope)]);
}

function weaponRow(weapon, actor, commands, scope, gate = null) {
  const slot = weapon.secondary ? t(commands, "SecondaryWeapon", "Secondary") : t(commands, "PrimaryWeapon", "Primary");
  return itemRow({
    id: weapon.id, group: "weapon", img: weapon.img, name: weapon.name, className: weapon.equipped ? "is-equipped" : "",
    subtitle: [weapon.traitLabel, weapon.rangeLabel, weapon.damage].filter(Boolean).join(" · "),
    trailing: equipToggle(weapon, actor, commands, scope),
    body: [
      tagList([slot, weapon.burdenLabel, t(commands, "Tier", "Tier {tier}", { tier: number(commands, weapon.tier) })]),
      factList([
        [t(commands, "WeaponTrait", "Trait"), weapon.traitLabel],
        [t(commands, "WeaponRange", "Range"), weapon.rangeLabel],
        [t(commands, "WeaponDamage", "Damage"), weapon.damage]
      ]),
      itemActions(weapon, 1, actor, commands, scope, gate, "weapon")
    ]
  });
}

function armorRow(armor, actor, commands, scope, gate = null) {
  const thresholds = `${number(commands, armor.baseThresholds?.major)} / ${number(commands, armor.baseThresholds?.severe)}`;
  return itemRow({
    id: armor.id, group: "armor", img: armor.img, name: armor.name, className: armor.equipped ? "is-equipped" : "",
    subtitle: t(commands, "ArmorSummary", "Score {score} · Thresholds {thresholds}", { score: number(commands, armor.score), thresholds }),
    trailing: equipToggle(armor, actor, commands, scope),
    body: [
      tagList([t(commands, "Tier", "Tier {tier}", { tier: number(commands, armor.tier) })]),
      factList([
        [t(commands, "ArmorScore", "Armor Score"), number(commands, armor.score)],
        [t(commands, "ArmorMarks", "Marked slots"), `${number(commands, armor.marks)} / ${number(commands, armor.score)}`],
        [t(commands, "BaseThresholds", "Base thresholds"), thresholds]
      ]),
      itemActions(armor, 1, actor, commands, scope, gate, "armor")
    ]
  });
}

function stackRow(stack, group, actor, commands, scope, gate = null) {
  return itemRow({
    id: stack.id, group, img: stack.img, name: stack.name,
    trailing: quantityStepper(stack, actor, commands, scope),
    body: [descriptionNode(stack.description, commands), itemActions(stack, stack.quantity, actor, commands, scope, gate, group)]
  });
}

/** The gold denominations the world enabled, with one Edit control for all of them. */
export function goldStrip(actor, commands, scope) {
  const gold = actor.daggerheart?.gold;
  const denominations = gold?.denominations ?? [];
  if (!denominations.length) return null;
  const title = gold.title || t(commands, "Gold", "Gold");
  const edit = can(actor, "currency") ? node("button", {
    className: "ve-currency-edit", attrs: { type: "button", "aria-label": t(commands, "EditGold", "Edit {title}", { title }) },
    on: { click: () => openGoldEditor(actor, commands, scope) },
    children: [icon("fa-pen"), node("span", { text: shared(commands, "VEMOBILE.Character.Presenter.Edit2", "Edit") })]
  }, scope) : null;
  return node("div", { className: "ve-currency-strip ve-dh-gold", attrs: { "aria-label": title }, dataset: { count: String(denominations.length) }, children: [
    ...denominations.map((coin) => node("span", { dataset: { coin: coin.key }, attrs: { title: `${coin.label} ${coin.value}` },
      children: [node("small", { text: coin.label }), node("strong", { text: number(commands, coin.value) })] })),
    edit
  ] });
}

export function inventoryPanel(actor, commands, scope) {
  const daggerheart = actor.daggerheart ?? {};
  // Send to party on each row, while this character can move things; disabled while that needs a GM who is not online.
  const gate = partyGate(actor, commands, scope);
  const groups = [
    ["weapons", t(commands, "WeaponsTitle", "Weapons"), (daggerheart.weapons ?? []).map((weapon) => weaponRow(weapon, actor, commands, scope, gate))],
    ["armor", t(commands, "ArmorTitle", "Armor"), (daggerheart.armor ?? []).map((armor) => armorRow(armor, actor, commands, scope, gate))],
    ["consumables", t(commands, "ConsumablesTitle", "Consumables"), (daggerheart.inventory?.consumables ?? []).map((stack) => stackRow(stack, "consumable", actor, commands, scope, gate))],
    ["loot", t(commands, "LootTitle", "Loot"), (daggerheart.inventory?.loot ?? []).map((stack) => stackRow(stack, "loot", actor, commands, scope, gate))]
  ].filter(([, , rows]) => rows.length);
  gate?.start();
  return node("div", { className: "ve-sheet-stack ve-dh-inventory", children: [
    node("section", { className: "ve-sheet-card ve-sheet-collection ve-dh-inventory-card", children: [
      sectionHeading(shared(commands, "VEMOBILE.Character.Tabs.Inventory", "Inventory"), "fa-box-open", createItemButton(actor, commands, scope)),
      partyEntryRow(actor, commands, scope, "inventory"),
      gate?.notice ?? null,
      goldStrip(actor, commands, scope),
      groups.length
        ? node("div", { className: "ve-sheet-collection-body", children: groups.map(([key, label, rows]) => collectionSection(`inventory-${key}`, label, number(commands, rows.length), rows)) })
        : emptyLine(t(commands, "InventoryEmpty", "Nothing carried yet."))
    ] })
  ] });
}
