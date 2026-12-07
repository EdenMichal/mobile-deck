// The Actions and Features tabs. Actions lists the equipped weapons as cards and every action
// in play; Features lists the five feature groups with their descriptions and trackers.
import { icon, node } from "../../../../ui/dom.mjs";
import { actionGroups, featureGroups } from "./sheet-model.mjs";
import {
  actionButtons, can, collectionSection, descriptionNode, emptyLine, factList, inlineActions, itemRow, openSheetButton,
  sectionHeading, sheetCard, t, tagList, trackerNode, useUnavailableNote
} from "./controls.mjs";

const GROUP_LABELS = Object.freeze({
  armor: ["ActionGroups.armor", "Armor"],
  cards: ["ActionGroups.cards", "Domain cards"],
  features: ["ActionGroups.features", "Features"],
  consumables: ["ActionGroups.consumables", "Consumables"]
});
const DAMAGE_TYPES = Object.freeze({ physical: "Physical", magical: "Magical" });
const FEATURE_FORMS = Object.freeze({ passive: "Passive", action: "Action", reaction: "Reaction" });

function damageTypeLabel(type, commands) {
  return Object.hasOwn(DAMAGE_TYPES, type) ? t(commands, `DamageTypes.${type}`, DAMAGE_TYPES[type]) : type;
}

/** One equipped weapon: name, slot, attack trait, range, damage with its types, burden, and its actions. */
function weaponCard(weapon, actor, commands, scope) {
  const slot = weapon.secondary ? t(commands, "SecondaryWeapon", "Secondary") : t(commands, "PrimaryWeapon", "Primary");
  const types = (weapon.damageTypes ?? []).map((type) => damageTypeLabel(type, commands));
  const owner = { itemId: weapon.id, name: weapon.name, actions: weapon.actions ?? [] };
  return node("article", { className: "ve-dh-weapon", dataset: { itemId: weapon.id }, children: [
    node("header", { children: [
      node("span", { className: "ve-sheet-item-art", children: [weapon.img ? node("img", { attrs: { src: weapon.img, alt: "", loading: "lazy" } }) : icon("fa-circle")] }),
      node("span", { className: "ve-sheet-item-copy", children: [node("strong", { text: weapon.name }), node("small", { text: slot })] })
    ] }),
    factList([
      [t(commands, "WeaponTrait", "Trait"), weapon.traitLabel],
      [t(commands, "WeaponRange", "Range"), weapon.rangeLabel],
      [t(commands, "WeaponDamage", "Damage"), [weapon.damage, types.join(", ")].filter(Boolean).join(" · ")],
      [t(commands, "WeaponBurden", "Burden"), weapon.burdenLabel]
    ]),
    owner.actions.length ? node("div", { className: "ve-dh-action-buttons", children: actionButtons(owner, actor, commands, scope) }) : null
  ] });
}

function actionItem(owner, actor, commands, scope) {
  return node("div", { className: "ve-dh-action-item", dataset: { itemId: owner.itemId }, children: [
    node("span", { className: "ve-sheet-item-art", children: [owner.img ? node("img", { attrs: { src: owner.img, alt: "", loading: "lazy" } }) : icon("fa-circle")] }),
    node("div", { children: [
      node("strong", { text: owner.name }),
      node("div", { className: "ve-dh-action-buttons", children: actionButtons(owner, actor, commands, scope) })
    ] })
  ] });
}

export function actionsPanel(actor, commands, scope) {
  const daggerheart = actor.daggerheart ?? {};
  const weapons = (daggerheart.weapons ?? []).filter((weapon) => weapon.equipped);
  const groups = actionGroups(daggerheart).filter((group) => group.key !== "weapons");
  return node("div", { className: "ve-sheet-stack ve-dh-actions", children: [
    useUnavailableNote(actor, commands),
    sheetCard(t(commands, "WeaponsTitle", "Weapons"), "fa-hand-fist", [weapons.length
      ? node("div", { className: "ve-dh-weapons", children: weapons.map((weapon) => weaponCard(weapon, actor, commands, scope)) })
      : emptyLine(t(commands, "NoWeaponEquipped", "No weapon equipped."))], { className: "ve-dh-weapons-card" }),
    node("section", { className: "ve-sheet-card ve-sheet-collection ve-dh-action-card", children: [
      sectionHeading(t(commands, "ActionsTitle", "Actions"), "fa-bolt"),
      groups.length
        ? node("div", { className: "ve-sheet-collection-body", children: groups.map((group) => collectionSection(`actions-${group.key}`,
          t(commands, ...GROUP_LABELS[group.key]), group.items.length, group.items.map((owner) => actionItem(owner, actor, commands, scope)))) })
        : emptyLine(t(commands, "NoActions", "No other actions."))
    ] })
  ] });
}

function featureRow(feature, actor, commands, scope) {
  const form = Object.hasOwn(FEATURE_FORMS, feature.form) ? t(commands, `Forms.${feature.form}`, FEATURE_FORMS[feature.form]) : feature.form ?? "";
  const multiclass = feature.multiclass ? t(commands, "Multiclass", "Multiclass") : "";
  const owner = { itemId: feature.id, name: feature.name, actions: feature.actions ?? [] };
  // Actions are used from the Actions tab; they also appear here once the gateway offers them.
  const usable = owner.actions.length && can(actor, "useItem", feature.id);
  return itemRow({
    id: feature.id, group: "feature", img: feature.img, name: feature.name, subtitle: [form, multiclass].filter(Boolean).join(" · "),
    trailing: trackerNode(feature.resource, commands),
    body: [
      tagList([form, multiclass]),
      descriptionNode(feature.description, commands),
      inlineActions([...(usable ? actionButtons(owner, actor, commands, scope) : []), openSheetButton(feature, actor, commands, scope)])
    ]
  });
}

export function featuresPanel(actor, commands, scope) {
  const groups = featureGroups(actor.daggerheart);
  return node("div", { className: "ve-sheet-stack ve-dh-features", children: [
    node("section", { className: "ve-sheet-card ve-sheet-collection ve-dh-feature-card", children: [
      sectionHeading(t(commands, "FeaturesTitle", "Features"), "fa-star"),
      groups.length
        ? node("div", { className: "ve-sheet-collection-body", children: groups.map((group) => collectionSection(`features-${group.origin}`,
          [group.label, group.sourceName].filter(Boolean).join(" · "), group.items.length, group.items.map((feature) => featureRow(feature, actor, commands, scope)))) })
        : emptyLine(t(commands, "NoFeatures", "No features yet."))
    ] })
  ] });
}
