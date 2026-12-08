// The party page of the Daggerheart sheet: who is in the party and how they are doing, the party's
// gold and stash, and what this character can send. It renders from record.daggerheart.party and
// sends TRANSFER_PARTY_ITEM and TRANSFER_PARTY_CURRENCY. Page key "party"; Back returns to Inventory.
// The open quantity or gold sheet lives in app state (state.partySheet), so a stash refresh keeps it.
import { icon, node } from "../../../../ui/dom.mjs";
import { localizedCount, localizedText } from "../../../../ui/localized-text.mjs";
import { ACTOR_COMMANDS } from "../../../../kernel/command-names.mjs";
import { partyMoveRoute } from "../../../../kernel/daggerheart-party-rules.mjs";
import { characterErrorMessage, notifyCharacter } from "../../notifications.mjs";
import { RESOURCE_KEYS, resourcePips, resourceText } from "./sheet-model.mjs";
import { emptyLine, number, shared } from "./controls.mjs";

const PARTY_KEY = "VEMOBILE.DAGGERHEART.Party";
const SHEET_KEY = "VEMOBILE.DAGGERHEART.Sheet";
const RESOURCE_ICONS = Object.freeze({ hitPoints: "fa-heart", stress: "fa-bolt", hope: "fa-sun", armor: "fa-shield-halved" });
const RESOURCE_FALLBACKS = Object.freeze({ hitPoints: "Hit Points", stress: "Stress", hope: "Hope", armor: "Armor" });
const DEATH_FALLBACKS = Object.freeze({ deathMove: "Death Move", unconscious: "Unconscious", dead: "Dead", defeated: "Defeated" });
// Above this many pips a member's tracker shows its numbers only.
const MAX_MEMBER_PIPS = 12;

// Foundry caches a module's style list when it first sees the module, so a running world can miss a
// newly added stylesheet (as the dnd5e party page does).
const STYLES = new URL("../../../../../assets/ve-party.css", import.meta.url).href;
function ensurePartyStyles(doc = globalThis.document) {
  if (!doc?.head || typeof doc.querySelectorAll !== "function") return;
  if ([...doc.querySelectorAll("link[rel=stylesheet]")].some((link) => link.href.split("?")[0].endsWith("/assets/ve-party.css"))) return;
  const link = doc.createElement("link");
  link.rel = "stylesheet";
  link.href = STYLES;
  doc.head.append(link);
}

/** A party string: `key` is relative to VEMOBILE.DAGGERHEART.Party. */
export function p(commands, key, fallback, data) {
  return localizedText(commands?.localize, `${PARTY_KEY}.${key}`, fallback, data);
}

const partyOf = (actor) => actor?.daggerheart?.party ?? null;

/** Where this character's moves go now: "gm", "local", "blocked" (a member with no GM online) or "none". */
export function partyRoute(party, gmOnline = party?.gmOnline) {
  return party?.status === "ready" ? partyMoveRoute({ canMove: party.canMove === true, partyOwner: party.partyOwner === true, gmOnline: Boolean(gmOnline) }) : "none";
}

/** The character's weapons, armor, consumables and loot as rows that can go to the party. */
export function sendableItems(actor, commands = null) {
  const daggerheart = actor?.daggerheart ?? {};
  const armorSummary = (armor) => p(commands, "ArmorSummary", "Score {score} · Thresholds {major} / {severe}",
    { score: armor.score, major: armor.baseThresholds?.major ?? 0, severe: armor.baseThresholds?.severe ?? 0 });
  return [
    ...(daggerheart.weapons ?? []).map((weapon) => ({ id: weapon.id, name: weapon.name, img: weapon.img, type: "weapon", quantity: 1, equipped: weapon.equipped === true,
      summary: [weapon.traitLabel, weapon.rangeLabel, weapon.damage].filter(Boolean).join(" · ") })),
    ...(daggerheart.armor ?? []).map((armor) => ({ id: armor.id, name: armor.name, img: armor.img, type: "armor", quantity: 1, equipped: armor.equipped === true, summary: armorSummary(armor) })),
    ...(daggerheart.inventory?.consumables ?? []).map((stack) => ({ id: stack.id, name: stack.name, img: stack.img, type: "consumable", quantity: stack.quantity, equipped: false, summary: "" })),
    ...(daggerheart.inventory?.loot ?? []).map((stack) => ({ id: stack.id, name: stack.name, img: stack.img, type: "loot", quantity: stack.quantity, equipped: false, summary: "" }))
  ];
}

/** Move buttons that follow the GM's presence: disabled, with a notice, while a member has no GM to write
 * for them. The record says who was online when it was built; the session status keeps it current. */
export function partyGate(actor, commands, scope) {
  const party = partyOf(actor);
  if (partyRoute(party) === "none") return null;
  const buttons = new Set();
  const text = p(commands, "NeedsGm", "Moving things needs a GM online.");
  const notice = node("p", { className: "ve-party-notice ve-dh-party-needs-gm", attrs: { role: "status" }, children: [icon("fa-user-shield"), node("span", { text })] });
  let gmOnline = party.gmOnline === true;
  const apply = () => {
    const blocked = partyRoute(party, gmOnline) === "blocked";
    notice.hidden = !blocked;
    for (const button of buttons) {
      if (button.classList.contains("is-pending")) continue;
      button.disabled = blocked;
      if (blocked) button.setAttribute("title", text); else button.removeAttribute("title");
    }
  };
  return {
    notice,
    add(button) { buttons.add(button); apply(); return button; },
    start() {
      apply();
      commands.watchSessionStatus?.(scope, (status) => {
        const next = (status?.users ?? []).some((user) => user?.isGM === true);
        if (next === gmOnline) return;
        gmOnline = next;
        apply();
      });
    }
  };
}

/** The entry row into the party page: "Party" on the Overview, "Party stash" on the Inventory tab. */
export function partyEntryRow(actor, commands, scope, place = "inventory") {
  const party = partyOf(actor);
  if (!party) return null;
  ensurePartyStyles();
  const locale = commands.locale ?? "en";
  const overview = place === "overview";
  const detail = party.status !== "ready"
    ? (party.reason === "noParty" ? p(commands, "Entry.NoParty", "No party yet") : p(commands, "Entry.NotMember", "Not in a party yet"))
    : [party.name, overview
      ? localizedCount(commands.localize, `${PARTY_KEY}.Entry.Members`, { one: "{count} member", other: "{count} members" }, party.members.length, locale)
      : localizedCount(commands.localize, `${PARTY_KEY}.Entry.Items`, { one: "{count} item", other: "{count} items" }, party.items.length, locale)].join(" · ");
  return node("button", {
    className: "ve-party-entry ve-dh-party-entry",
    attrs: { type: "button", "data-party-entry": place },
    on: { click: () => commands.selectCharacterTab("party") },
    children: [
      node("span", { className: "ve-party-entry-icon", children: [icon(overview ? "fa-people-group" : "fa-sack")] }),
      node("span", { className: "ve-party-entry-copy", children: [
        node("strong", { text: overview ? p(commands, "Title", "Party") : p(commands, "StashTitle", "Party stash") }),
        node("small", { text: detail })
      ] }),
      icon("fa-chevron-right")
    ]
  }, scope);
}

/** The Overview's party card: the entry row on its own card. A world with no party at all leaves it
 * out; the Inventory tab's row still says so. */
export function partyEntryCard(actor, commands, scope) {
  const party = partyOf(actor);
  if (party?.status !== "ready" && party?.reason === "noParty") return null;
  const entry = partyEntryRow(actor, commands, scope, "overview");
  return entry ? node("section", { className: "ve-sheet-card ve-party-card ve-dh-party-entry-card", children: [entry] }) : null;
}

/** The full party page. */
export function partyPanel(actor, commands, scope) {
  ensurePartyStyles();
  const back = node("button", { className: "ve-sheet-back", attrs: { type: "button" },
    on: { click: () => commands.selectCharacterTab("inventory") },
    children: [icon("fa-chevron-left"), node("span", { text: shared(commands, "VEMOBILE.Character.Tabs.Inventory", "Inventory") })] }, scope);
  const party = partyOf(actor);
  if (party?.status !== "ready") {
    const noParty = party?.reason === "noParty";
    return node("div", { className: "ve-sheet-stack ve-party ve-dh-party", children: [back, node("section", {
      className: "ve-sheet-card ve-party-card", attrs: { "data-party-state": party?.reason || "noParty" }, children: [
        heading(p(commands, "Title", "Party"), "fa-people-group"),
        node("div", { className: "ve-party-empty", children: [
          icon(noParty ? "fa-people-group" : "fa-user-plus"),
          node("strong", { text: noParty ? p(commands, "NoPartyTitle", "No party yet") : p(commands, "NotMemberTitle", "Not in a party") }),
          node("p", { text: noParty
            ? p(commands, "NoParty", "There is no party yet. Your GM can create one in the Actors tab.")
            : p(commands, "NotMember", "{name} is not in a party yet. Your GM can add them from the party sheet.", { name: actor.name }) })
        ] })
      ] })] });
  }
  const gate = partyGate(actor, commands, scope);
  const page = node("div", { className: "ve-sheet-stack ve-party ve-dh-party", children: [
    back,
    membersCard(actor, party, commands, scope, gate),
    goldCard(party, commands, scope, gate),
    stashCard(actor, party, commands, scope, gate),
    gate ? sendCard(actor, party, commands, scope, gate) : null
  ] });
  gate?.start();
  return page;
}

function membersCard(actor, party, commands, scope, gate) {
  const notice = gate ? gate.notice : node("p", { className: "ve-party-notice ve-dh-party-read-only", children: [icon("fa-eye"), node("span", {
    text: p(commands, "ReadOnly", "You can see the stash. Ask your GM to add {name} to {party} to move things.", { name: actor.name, party: party.name }) })] });
  const members = party.members.map((member) => memberCard(member, actor, commands, scope));
  return node("section", { className: "ve-sheet-card ve-party-card ve-dh-party-members", attrs: { "data-party-members": "true" }, children: [
    heading(party.name, "fa-people-group"),
    notice,
    members.length
      ? node("div", { className: "ve-dh-party-member-list", attrs: { role: "list", "aria-label": p(commands, "Members", "Members") }, children: members })
      : emptyLine(p(commands, "NoMembers", "Nobody is in {party} yet.", { party: party.name }))
  ] });
}

function memberCard(member, actor, commands, scope) {
  const sheet = (key, fallback, data) => shared(commands, `${SHEET_KEY}.${key}`, fallback, data);
  const facts = [
    member.level ? p(commands, "Level", "Level {level}", { level: number(commands, member.level) }) : "",
    member.subtitle
  ].filter(Boolean).join(" · ");
  const switchButton = member.selectable && !member.current ? node("button", {
    className: "ve-dh-party-switch", attrs: { type: "button", "aria-label": p(commands, "SwitchTo", "Open {name}", { name: member.name }) },
    dataset: { memberUuid: member.sourceUuid },
    on: { click: () => {
      try { commands.openReferencedActor({ originSourceUuid: actor.sourceUuid, targetSourceUuid: member.sourceUuid }); }
      catch (error) {
        if (!scope.disposed) notifyCharacter(commands, actor.sourceUuid, characterErrorMessage(commands, error, p(commands, "SwitchFailed", "{name} could not be opened.", { name: member.name }), { readOnly: true }), "error");
      }
    } },
    children: [icon("fa-right-left"), node("span", { text: p(commands, "Switch", "Switch") })]
  }, scope) : null;
  const state = member.state ? node("span", { className: "ve-dh-party-state", dataset: { deathState: member.state }, children: [
    icon("fa-skull"), node("span", { text: sheet(`Death.${member.state}`, DEATH_FALLBACKS[member.state] ?? member.state) })
  ] }) : null;
  const trackers = member.resources ? RESOURCE_KEYS.filter((key) => member.resources[key]).map((key) => memberTracker(key, member.resources[key], commands)) : [];
  const defenses = [
    member.evasion === null || member.evasion === undefined ? "" : p(commands, "Evasion", "Evasion {value}", { value: number(commands, member.evasion) }),
    member.thresholds ? p(commands, "Thresholds", "Thresholds {major} / {severe}", { major: number(commands, member.thresholds.major), severe: number(commands, member.thresholds.severe) }) : ""
  ].filter(Boolean);
  return node("article", {
    className: `ve-dh-party-member${member.current ? " is-current" : ""}`,
    attrs: { role: "listitem" }, dataset: { memberUuid: member.sourceUuid, memberType: member.type },
    children: [
      node("header", { children: [
        node("span", { className: "ve-sheet-item-art", children: [member.img ? node("img", { attrs: { src: member.img, alt: "", loading: "lazy" } }) : icon("fa-user")] }),
        node("span", { className: "ve-dh-party-member-copy", children: [
          node("strong", { children: [node("span", { text: member.name }), member.yours ? node("b", { className: "ve-dh-party-you", text: p(commands, "You", "You") }) : null] }),
          facts ? node("small", { text: facts }) : null
        ] }),
        switchButton
      ] }),
      state,
      trackers.length ? node("div", { className: "ve-dh-party-trackers", children: trackers }) : null,
      defenses.length ? node("p", { className: "ve-dh-party-defenses", text: defenses.join(" · ") }) : null,
      member.conditions?.length ? node("div", { className: "ve-trait-pills ve-dh-party-conditions", children: member.conditions.map((condition) => node("span", { text: condition })) }) : null
    ]
  });
}

// One read-only tracker: its icon and label, a small pip row and "value/max".
function memberTracker(key, resource, commands) {
  const label = shared(commands, `${SHEET_KEY}.Resources.${key}`, RESOURCE_FALLBACKS[key]);
  const reversed = key !== "hope";
  const { value, max, pips } = resourcePips({ ...resource, reversed });
  const summary = reversed
    ? shared(commands, `${SHEET_KEY}.MarkedOf`, "{label}: {value} of {max} marked", { label, value, max })
    : shared(commands, `${SHEET_KEY}.AvailableOf`, "{label}: {value} of {max}", { label, value, max });
  return node("div", { className: "ve-dh-party-tracker", attrs: { role: "img", "aria-label": summary }, dataset: { resource: key }, children: [
    icon(RESOURCE_ICONS[key]),
    max > 0 && max <= MAX_MEMBER_PIPS ? node("span", { className: "ve-dh-party-pips", attrs: { "aria-hidden": "true" }, children: pips.map((pip) => node("i", { className: pip.on ? "is-on" : "" })) }) : null,
    node("b", { text: resourceText({ value, max }) })
  ] });
}

function goldCard(party, commands, scope, gate) {
  const denominations = party.gold?.denominations ?? [];
  if (!denominations.length) return null;
  const title = party.gold.title || p(commands, "Gold", "Gold");
  const button = (direction, iconName, label) => gate.add(node("button", { attrs: { type: "button", "data-party-gold": direction },
    on: { click: () => commands.openPartySheet({ kind: "coins", direction }) }, children: [icon(iconName), node("span", { text: label })] }, scope));
  return node("section", { className: "ve-sheet-card ve-party-card ve-dh-party-gold", attrs: { "data-party-gold-card": "true" }, children: [
    heading(title, "fa-coins"),
    node("div", { className: "ve-currency-strip ve-dh-gold ve-party-coins", attrs: { "aria-label": p(commands, "PartyGold", "{title} in {party}", { title, party: party.name }) },
      dataset: { count: String(denominations.length) }, children: denominations.map((coin) => node("span", { dataset: { coin: coin.key }, attrs: { title: `${coin.label} ${coin.value}` },
        children: [node("small", { text: coin.label }), node("strong", { text: number(commands, coin.value) })] })) }),
    gate ? node("div", { className: "ve-party-coin-actions", children: [
      button("deposit", "fa-coins", p(commands, "Deposit", "Deposit")),
      button("withdraw", "fa-hand-holding-dollar", p(commands, "Withdraw", "Withdraw"))
    ] }) : null
  ] });
}

function stashCard(actor, party, commands, scope, gate) {
  const rows = party.items.map((item) => itemRow(item, {
    meta: [item.typeLabel, item.summary].filter(Boolean).join(" · "),
    action: gate ? gate.add(moveButton(item, "take", p(commands, "Take", "Take"), p(commands, "TakeItem", "Take {item}", { item: item.name }), actor, commands, scope)) : null
  }));
  return node("section", { className: "ve-sheet-card ve-party-card ve-dh-party-stash", attrs: { "data-party-stash": "true" }, children: [
    heading(p(commands, "StashTitle", "Party stash"), "fa-sack"),
    node("div", { className: "ve-party-list", attrs: { role: "list", "aria-label": p(commands, "StashItems", "Items in {party}", { party: party.name }) },
      children: rows.length ? rows : [emptyLine(p(commands, "EmptyStash", "Nothing in the stash yet."))] })
  ] });
}

function sendCard(actor, party, commands, scope, gate) {
  const mine = sendableItems(actor, commands);
  const rows = mine.map((item) => itemRow(item, {
    meta: [item.summary, item.equipped ? p(commands, "EquippedTag", "Equipped") : ""].filter(Boolean).join(" · "),
    action: gate.add(moveButton(item, "send", p(commands, "Send", "Send"), p(commands, "SendItem", "Send {item} to the party", { item: item.name }), actor, commands, scope))
  }));
  return node("section", { className: "ve-sheet-card ve-party-card", attrs: { "data-party-mine": "true" }, children: [
    node("details", { className: "ve-sheet-collection-section ve-party-mine", attrs: { open: !party.items.length }, dataset: { dhDisclosure: "party:send" }, children: [
      node("summary", { children: [icon("fa-chevron-right"), node("span", { text: p(commands, "SendFrom", "Send from {name}", { name: actor.name }) }), node("b", { text: number(commands, mine.length) })] }),
      node("div", { className: "ve-party-list", attrs: { role: "list" }, children: rows.length ? rows
        : [emptyLine(p(commands, "EmptyMine", "{name} is not carrying anything that can go in the party.", { name: actor.name }))] })
    ] })
  ] });
}

/** "Send to party" for one row of the Inventory tab, or null when this character cannot move things. */
export function sendToPartyButton(item, actor, commands, scope, gate) {
  if (!gate) return null;
  return gate.add(node("button", {
    className: "ve-dh-send-party", attrs: { type: "button", "aria-label": p(commands, "SendItem", "Send {item} to the party", { item: item.name }) },
    dataset: { itemId: item.id, partyMove: "send" },
    on: { click: (event) => startItemTransfer(event.currentTarget, actor, item, "send", commands) },
    children: [icon("fa-people-group"), node("span", { text: p(commands, "SendToParty", "Send to party") })]
  }, scope));
}

function moveButton(item, direction, label, name, actor, commands, scope) {
  return node("button", { className: "ve-party-move", attrs: { type: "button", "aria-label": name }, dataset: { itemId: item.id, partyMove: direction },
    on: { click: (event) => startItemTransfer(event.currentTarget, actor, item, direction, commands) }, children: [node("span", { text: label })] }, scope);
}

// A single item moves at once. A stack, or an equipped item (the sheet says sending unequips it), opens the sheet.
function startItemTransfer(button, actor, item, direction, commands) {
  const quantity = Math.max(0, Math.trunc(Number(item.quantity) || 0));
  if (quantity > 1 || (direction === "send" && item.equipped)) return commands.openPartySheet({ kind: "item", direction, itemId: item.id });
  return runItemTransfer(button, actor, item, direction, Math.max(1, quantity), commands);
}

// Errors are always reported: the move refreshes the sheet and may dispose this pane before it answers.
async function runItemTransfer(button, actor, item, direction, quantity, commands) {
  if (button?.disabled) return false;
  setBusy(button, true);
  try {
    await commands.execute(ACTOR_COMMANDS.TRANSFER_PARTY_ITEM, { actorSourceUuid: actor.sourceUuid, partySourceUuid: partyOf(actor).sourceUuid, direction, itemId: item.id, quantity });
    globalThis.navigator?.vibrate?.(5);
    return true;
  } catch (error) {
    notifyCharacter(commands, actor.sourceUuid, characterErrorMessage(commands, error, failureText(commands, direction, item.name)), "error");
    return false;
  } finally {
    if (button?.isConnected) setBusy(button, false);
  }
}

const failureText = (commands, direction, name) => direction === "take"
  ? p(commands, "Errors.TakeFailed", "{item} could not be taken.", { item: name })
  : p(commands, "Errors.SendFailed", "{item} could not be sent.", { item: name });

// The open sheet's draft (typed values, a pending submit) outlives pane renders, so a refresh caused by
// someone else's move neither closes the sheet nor loses what was typed.
let draft = null;
const draftKey = (actor, sheet) => [actor.sourceUuid, sheet.kind, sheet.direction, sheet.itemId ?? ""].join("|");
function draftFor(actor, sheet, initial) {
  const key = draftKey(actor, sheet);
  if (draft?.key !== key) draft = { key, values: initial(), pending: false, view: null };
  return draft;
}
function clearDraft(key) { if (draft?.key === key) draft = null; }
// Close the sheet only if it is still this one: the player may have opened another while a move ran.
function closeOwnSheet(key, commands) {
  if (draft && draft.key !== key) return;
  draft = null;
  commands.closePartySheet?.();
}

/** The open party sheet (how many to move, or how much gold), or null. Called on every render. */
export function partySheetModal(actor, sheet, commands, scope) {
  if (!sheet) { draft = null; return null; }
  if (partyRoute(partyOf(actor)) === "none") { queueMicrotask(() => commands.closePartySheet?.()); return null; }
  ensurePartyStyles();
  return sheet.kind === "coins" ? goldSheet(actor, sheet, commands, scope) : quantitySheet(actor, sheet, commands, scope);
}

// How many of a stack to move. The maximum follows the live stack; a vanished item closes the sheet.
function quantitySheet(actor, sheet, commands, scope) {
  const party = partyOf(actor);
  const take = sheet.direction === "take";
  const item = (take ? party.items : sendableItems(actor, commands)).find((entry) => entry.id === sheet.itemId);
  const max = Math.max(0, Math.trunc(Number(item?.quantity) || 0));
  if (!item || max < 1) {
    const key = draftKey(actor, sheet);
    queueMicrotask(() => {
      if (draft?.pending && draft.key === key) return; // our own move emptied it; the submit closes the sheet
      clearDraft(key);
      commands.closePartySheet?.();
      notifyCharacter(commands, actor.sourceUuid, p(commands, "Errors.Gone", "That item is no longer in {source}. Someone may have just moved it.", { source: take ? party.name : actor.name }), "warn");
    });
    return null;
  }
  const state = draftFor(actor, sheet, () => ({ count: 1 }));
  state.values.count = Math.min(max, Math.max(1, state.values.count));
  const input = node("input", { attrs: { type: "number", inputmode: "numeric", min: "1", max: String(max), step: "1", value: String(state.values.count),
    "aria-label": p(commands, "Quantity", "How many"), disabled: max === 1 } });
  const submitLabel = node("span");
  const submit = node("button", { className: "ve-currency-editor-submit", attrs: { type: "submit" }, children: [icon(take ? "fa-hand-holding" : "fa-people-group"), submitLabel] });
  const sync = (next) => {
    state.values.count = Math.min(max, Math.max(1, Math.trunc(Number(next) || 0)));
    input.value = String(state.values.count);
    submitLabel.textContent = take ? p(commands, "TakeCount", "Take {count}", { count: state.values.count }) : p(commands, "SendCount", "Send {count}", { count: state.values.count });
  };
  sync(state.values.count);
  scope.listen(input, "change", () => sync(input.value));
  scope.listen(input, "input", () => { const value = Math.trunc(Number(input.value)); if (value >= 1) state.values.count = Math.min(max, value); });
  const preset = (label, onClick) => node("button", { attrs: { type: "button" }, on: { click: onClick }, children: [node("span", { text: label })] }, scope);
  return sheetLayer(actor, sheet, commands, scope, state, {
    kicker: take ? p(commands, "TakeFrom", "Take from {party}", { party: party.name }) : p(commands, "SendTo", "Send to {party}", { party: party.name }),
    title: item.name,
    iconName: take ? "fa-hand-holding" : "fa-people-group",
    label: take ? p(commands, "TakeItem", "Take {item}", { item: item.name }) : p(commands, "SendItem", "Send {item} to the party", { item: item.name }),
    body: [
      max > 1 ? node("p", { className: "ve-party-sheet-hint", text: p(commands, "Available", "{count} in this stack", { count: max }) }) : null,
      !take && item.equipped ? node("p", { className: "ve-party-sheet-hint ve-dh-party-unequips", dataset: { partyUnequips: "true" }, text: p(commands, "Unequips", "Sending unequips it.") }) : null,
      max > 1 ? node("div", { className: "ve-party-stepper", children: [
        node("button", { attrs: { type: "button", "aria-label": p(commands, "Fewer", "Fewer") }, on: { click: () => sync(state.values.count - 1) }, children: [icon("fa-minus")] }, scope),
        input,
        node("button", { attrs: { type: "button", "aria-label": p(commands, "More", "More") }, on: { click: () => sync(state.values.count + 1) }, children: [icon("fa-plus")] }, scope)
      ] }) : null,
      max > 1 ? node("div", { className: "ve-party-presets", children: [
        preset(p(commands, "One", "1"), () => sync(1)),
        max > 2 ? preset(p(commands, "Half", "Half"), () => sync(Math.floor(max / 2))) : null,
        preset(p(commands, "All", "All {count}", { count: max }), () => sync(max))
      ] }) : null
    ],
    submit,
    run: () => commands.execute(ACTOR_COMMANDS.TRANSFER_PARTY_ITEM, {
      actorSourceUuid: actor.sourceUuid, partySourceUuid: party.sourceUuid, direction: sheet.direction, itemId: item.id, quantity: state.values.count
    }),
    failure: failureText(commands, sheet.direction, item.name)
  });
}

// Deposit or withdraw gold, one row per enabled denomination; maxima follow the live balances.
function goldSheet(actor, sheet, commands, scope) {
  const party = partyOf(actor);
  const deposit = sheet.direction === "deposit";
  const coins = party.gold?.denominations ?? [];
  const source = deposit ? actor.daggerheart?.gold?.denominations ?? [] : coins;
  const available = Object.fromEntries(source.map((coin) => [coin.key, Math.max(0, Math.trunc(Number(coin.value) || 0))]));
  const title = party.gold?.title || p(commands, "Gold", "Gold");
  const state = draftFor(actor, sheet, () => Object.fromEntries(coins.map((coin) => [coin.key, 0])));
  const rows = coins.map((coin) => {
    const max = available[coin.key] ?? 0;
    state.values[coin.key] = Math.min(max, Math.max(0, state.values[coin.key] ?? 0));
    const input = node("input", { attrs: { type: "number", inputmode: "numeric", min: "0", max: String(max), step: "1", value: String(state.values[coin.key]), disabled: max === 0,
      "aria-label": p(commands, "AmountOf", "{label} to move", { label: coin.label }) }, dataset: { coin: coin.key } });
    const set = (next) => { state.values[coin.key] = Math.min(max, Math.max(0, Math.trunc(Number(next) || 0))); input.value = String(state.values[coin.key]); };
    scope.listen(input, "change", () => set(input.value));
    scope.listen(input, "input", () => { const value = Math.trunc(Number(input.value)); if (value >= 0) state.values[coin.key] = Math.min(max, value); });
    return node("div", { className: "ve-currency-editor-row ve-party-coin-row", dataset: { coin: coin.key }, children: [
      // The label doubles as the "all of it" control: one 44px target instead of a small chip.
      node("button", { className: "ve-party-coin-max", attrs: { type: "button", disabled: max === 0, "aria-label": p(commands, "AllOf", "All {label}", { label: coin.label }) },
        on: { click: () => set(max) }, children: [
          node("span", { children: [coin.icon ? node("i", { className: coin.icon, attrs: { "aria-hidden": "true" } }) : icon("fa-coins"), node("strong", { text: coin.label })] }),
          node("small", { text: p(commands, "All", "All {count}", { count: max }) })
        ] }, scope),
      node("button", { attrs: { type: "button", disabled: max === 0, "aria-label": p(commands, "FewerOf", "Fewer {label}", { label: coin.label }) }, on: { click: () => set(state.values[coin.key] - 1) }, children: [icon("fa-minus")] }, scope),
      input,
      node("button", { attrs: { type: "button", disabled: max === 0, "aria-label": p(commands, "MoreOf", "More {label}", { label: coin.label }) }, on: { click: () => set(state.values[coin.key] + 1) }, children: [icon("fa-plus")] }, scope)
    ] });
  });
  const sheetTitle = deposit ? p(commands, "DepositTitle", "Deposit {title}", { title }) : p(commands, "WithdrawTitle", "Withdraw {title}", { title });
  const submit = node("button", { className: "ve-currency-editor-submit", attrs: { type: "submit" }, children: [icon("fa-check"),
    node("span", { text: deposit ? p(commands, "Deposit", "Deposit") : p(commands, "Withdraw", "Withdraw") })] });
  return sheetLayer(actor, sheet, commands, scope, state, {
    kicker: deposit ? p(commands, "SendTo", "Send to {party}", { party: party.name }) : p(commands, "TakeFrom", "Take from {party}", { party: party.name }),
    title: sheetTitle, iconName: "fa-coins", label: sheetTitle,
    body: [node("div", { className: "ve-currency-editor-rows", children: rows })],
    submit,
    validate: () => {
      if (coins.some((coin) => state.values[coin.key] > 0)) return true;
      notifyCharacter(commands, actor.sourceUuid, p(commands, "Errors.NoAmount", "Enter how much gold to move."), "warn");
      return false;
    },
    run: () => commands.execute(ACTOR_COMMANDS.TRANSFER_PARTY_CURRENCY, { actorSourceUuid: actor.sourceUuid, partySourceUuid: party.sourceUuid, direction: sheet.direction,
      amounts: Object.fromEntries(coins.filter((coin) => state.values[coin.key] > 0).map((coin) => [coin.key, state.values[coin.key]])) }),
    failure: p(commands, "Errors.GoldFailed", "The gold could not be moved.")
  });
}

// The bottom sheet in the currency editor's look. A submit survives re-renders: the draft remembers it
// is pending and whichever render is live shows that.
function sheetLayer(actor, sheet, commands, scope, state, { kicker, title, iconName, label, body, submit, run, failure, validate = () => true }) {
  const key = state.key;
  const close = () => { if (state.pending) return; clearDraft(key); commands.closePartySheet?.(); };
  const form = node("form", {
    className: "ve-currency-editor ve-party-sheet ve-dh-party-sheet",
    attrs: { role: "dialog", "aria-modal": "true", "aria-label": label, tabindex: "-1" },
    on: { submit: async (event) => {
      event.preventDefault();
      if (state.pending) return;
      for (const input of form.querySelectorAll("input:not(:disabled)")) input.dispatchEvent?.(new Event("change"));
      if (!validate()) return;
      state.pending = true;
      state.view?.setPending(true);
      try {
        await run();
        globalThis.navigator?.vibrate?.(5);
        state.pending = false;
        closeOwnSheet(key, commands);
      } catch (error) {
        state.pending = false;
        state.view?.setPending(false);
        notifyCharacter(commands, actor.sourceUuid, characterErrorMessage(commands, error, failure), "error");
      }
    } },
    children: [
      node("header", { children: [
        node("span", { className: "ve-hp-editor-heading-icon", children: [icon(iconName)] }),
        node("div", { children: [node("small", { text: kicker }), node("h2", { text: title })] }),
        node("button", { className: "ve-hp-editor-close", attrs: { type: "button", "aria-label": p(commands, "Close", "Close") }, on: { click: close }, children: [icon("fa-xmark")] }, scope)
      ] }),
      ...body,
      submit
    ]
  }, scope);
  const lockedOff = new Set([...form.querySelectorAll("button:disabled, input:disabled")].filter((control) => control.disabled));
  const view = { setPending(pending) {
    form.toggleAttribute("aria-busy", pending);
    for (const control of form.querySelectorAll("button, input")) control.disabled = pending || lockedOff.has(control);
  } };
  state.view = view;
  scope.own(() => { if (state.view === view) state.view = null; });
  view.setPending(state.pending);
  const layer = node("div", { className: "ve-currency-editor-layer ve-party-sheet-layer", attrs: { "data-party-sheet": sheet.kind }, children: [form] });
  scope.listen(layer, "pointerdown", (event) => { if (event.target === layer) close(); });
  scope.listen(form, "keydown", (event) => { if (event.key === "Escape") { event.preventDefault(); close(); } });
  // Focus the sheet, not its number field: focusing an input inside a tap would raise the phone keyboard.
  queueMicrotask(() => { if (!scope.disposed && !form.contains(globalThis.document?.activeElement)) form.focus?.({ preventScroll: true }); });
  return layer;
}

// One stash or inventory row: art, name and quantity, a short line, and the move button.
function itemRow(item, { meta, action }) {
  const quantity = Math.max(0, Math.trunc(Number(item.quantity) || 0));
  return node("div", { className: "ve-party-row", attrs: { role: "listitem" }, dataset: { itemId: item.id, depth: "0" }, children: [
    node("span", { className: "ve-sheet-item-art", children: item.img ? [node("img", { attrs: { src: item.img, alt: "" } })] : [icon("fa-box")] }),
    node("span", { className: "ve-party-row-copy", children: [
      node("strong", { children: [node("span", { text: item.name }), quantity > 1 ? node("b", { text: `×${quantity}` }) : null] }),
      meta ? node("small", { text: meta }) : null
    ] }),
    action
  ] });
}

function heading(title, iconName) {
  return node("header", { className: "ve-sheet-card-heading", children: [icon(iconName), node("h3", { text: title })] });
}

function setBusy(button, busy) {
  if (!button) return;
  button.disabled = busy;
  button.classList.toggle("is-pending", busy);
  if (busy) button.setAttribute("aria-busy", "true");
  else button.removeAttribute("aria-busy");
}
