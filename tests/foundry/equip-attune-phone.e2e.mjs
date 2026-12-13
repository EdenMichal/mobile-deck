// Phone-size UI test of the Inventory equip and attune toggles in test-5e-world (Mobile Deck (DEV) enabled there).
// dnd5e keeps attunement only on Magical items, so the attunable items carry the mgc property.
// Claude Test GM (desktop) builds "VE Equip Test Ayla", owned by and assigned to Claude Test Player, carrying:
//   Longsword (not equipped), Cloak of Protection and Amulet of Health (attuned), Ring of Protection and Wand of
//   Magic Missiles (need attunement, not attuned), and Rope (no shield, no sun).
// Claude Test Player on a phone (VE's UI), Inventory tab:
//   the strip reads "Attunement 2 / 3"; Rope has no toggles; tapping the Longsword's shield equips it and does not
//   expand the row, tapping again unequips it; the Ring's sun attunes it (3 / 3); the Wand's sun at the limit warns and
//   changes nothing; ending attunement to the Cloak frees a slot (2 / 3) and the Wand can then be attuned.
//   Over the limit: the GM drops the limit to 1, the strip turns red (the command-side refusal is covered by unit tests).
// Screenshots go to tests/foundry/screens/equip-*.png. Cleans up the actor and the player's assigned character.
// Run: PLAYWRIGHT=/path/to/playwright/index.mjs node tests/foundry/equip-attune-phone.e2e.mjs
import fs from "fs";
import { fileURLToPath } from "url";
import { ensureTestPlayer, TEST_PLAYER } from "./test-player.mjs";
import { joinTestWorld } from "./join.mjs";

const shotsDir = fileURLToPath(new URL("./screens/", import.meta.url));
fs.mkdirSync(shotsDir, { recursive: true });
for (const f of fs.readdirSync(shotsDir)) if (f.startsWith("equip-") && f.endsWith(".png")) fs.unlinkSync(`${shotsDir}${f}`);
const phone = {
  context: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1" },
  initScript: () => { try { localStorage.setItem("mobile-deck-dev.mode", JSON.stringify("phone")); localStorage.setItem("music-deck.deckLink", "false"); } catch {} }
};
const desktop = { context: { viewport: { width: 1280, height: 900 } },
  initScript: () => { try { localStorage.setItem("mobile-deck-dev.mode", JSON.stringify("desktop")); localStorage.setItem("music-deck.deckLink", "false"); } catch {} } };
const AYLA = "VE Equip Test Ayla";

const results = [];
const check = (label, ok, info) => { results.push(ok); console.log(ok ? "PASS" : "FAIL", label, ok ? "" : JSON.stringify(info ?? "").slice(0, 400)); };
let n = 0;
const shot = async (page, name) => { await page.waitForTimeout(400); await page.screenshot({ path: `${shotsDir}equip-${String(++n).padStart(2, "0")}-${name}.png` }); };
/** As party-inventory-phone.e2e.mjs: hide Foundry's notices, confirm VE's display-mode dialog, close other windows, tap "Not now". */
const settle = async page => {
  await page.addStyleTag({ content: "#notifications { display: none !important; }" });
  await page.waitForTimeout(2500);
  await page.evaluate(() => [...document.querySelectorAll(".ve-auto-mode-confirmation button")].find(b => /confirm/i.test(b.textContent))?.click());
  await page.evaluate(async () => {
    for (const app of [...(foundry.applications.instances?.values?.() ?? [])]) if (app.rendered && app.hasFrame) await app.close().catch(() => {});
  });
  const notNow = page.getByRole("button", { name: "Not now" });
  if (await notNow.count()) await notNow.first().click().catch(() => {});
};
const itemState = (page, name) => page.evaluate(({ AYLA, name }) => {
  const item = game.actors.getName(AYLA)?.items.getName(name);
  return item ? { equipped: item.system.equipped ?? null, attuned: item.system.attuned ?? null } : null;
}, { AYLA, name });
const waitFor = (page, fn, arg) => page.waitForFunction(fn, arg, { timeout: 15000 });

const gm = await joinTestWorld("Claude Test GM", desktop);
const playerId = await ensureTestPlayer(gm.page);
const before = await gm.page.evaluate(playerId => game.users.get(playerId).character?.id ?? null, playerId);

const setup = await gm.page.evaluate(async ({ playerId, AYLA }) => {
  for (const a of game.actors.filter(x => x.name === AYLA)) await a.delete();
  const owned = { default: 0, [playerId]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER };
  const ayla = await Actor.implementation.create({ name: AYLA, type: "character", ownership: owned });
  const trinket = (name, attuned, attunement = "required") => ({ name, type: "equipment", system: { quantity: 1, equipped: true, attunement, attuned, properties: ["mgc"], type: { value: "trinket" } } });
  await ayla.createEmbeddedDocuments("Item", [
    { name: "Longsword", type: "weapon", system: { quantity: 1, equipped: false } },
    trinket("Cloak of Protection", true),
    trinket("Amulet of Health", true),
    trinket("Ring of Protection", false),
    { name: "Wand of Magic Missiles", type: "equipment", system: { quantity: 1, equipped: false, attunement: "required", attuned: false, properties: ["mgc"], type: { value: "trinket" } } },
    { name: "Rope", type: "loot", system: { quantity: 1 } }
  ]);
  await game.users.get(playerId).update({ character: ayla.id });
  return { id: ayla.id, attunement: { ...ayla.system.attributes.attunement } };
}, { playerId, AYLA });
check("setup: Ayla with 2 of 3 attunement slots used", setup.id && setup.attunement.value === 2 && setup.attunement.max === 3, setup);

const pl = await joinTestWorld(TEST_PLAYER, phone);
await settle(pl.page);
await settle(gm.page);
const page = pl.page;
const row = name => page.locator(".ve-sheet-item-row", { hasText: name }).first();
const openSections = () => page.evaluate(() => document.querySelectorAll("details.ve-sheet-collection-section").forEach(s => { s.open = true; }));
const meterText = async () => (await page.locator(".ve-attunement-meter strong").innerText()).trim();
// The warning is a Foundry toast; settle() hides the toast area, so record what reaches ui.notifications.
const spyWarnings = () => page.evaluate(() => {
  globalThis.__veWarnings = [];
  const warn = ui.notifications.warn.bind(ui.notifications);
  ui.notifications.warn = (message, options) => { globalThis.__veWarnings.push(String(message)); return warn(message, options); };
});
const warnings = () => page.evaluate(() => globalThis.__veWarnings ?? []);

try {
  await page.locator('[data-character-tab="inventory"]').click({ timeout: 30000 });
  await page.locator(".ve-attunement-meter").waitFor({ timeout: 15000 });
  await openSections();
  check("Inventory: strip reads Attunement 2 / 3", await meterText() === "2 / 3", await meterText());
  check("Inventory: 2 of 3 pips filled", (await page.locator(".ve-attunement-pip.is-used").count()) === 2 && (await page.locator(".ve-attunement-pip").count()) === 3);
  await shot(page, "inventory");

  check("Rope: no equip or attune toggles", (await row("Rope").locator(".ve-item-state-toggle").count()) === 0);
  const shield = () => row("Longsword").locator(".ve-item-state-toggle.is-equipped");
  check("Longsword: shield is a button, not pressed", (await shield().getAttribute("aria-pressed")) === "false" && /Equip Longsword/.test(await shield().getAttribute("aria-label")));

  // ---- Equip and unequip
  await shield().tap();
  await waitFor(page, ({ AYLA }) => game.actors.getName(AYLA).items.getName("Longsword").system.equipped === true, { AYLA });
  await page.waitForTimeout(500);
  await openSections();
  check("Tap shield: Longsword equipped", (await itemState(page, "Longsword")).equipped === true);
  check("Tap shield: row did not expand", !(await row("Longsword").evaluate(el => Boolean(el.closest("details:not(.ve-sheet-collection-section)")?.open))));
  check("Tap shield: button now reads Unequip and is pressed", (await shield().getAttribute("aria-pressed")) === "true" && /Unequip/.test(await shield().getAttribute("aria-label")));
  await shot(page, "equipped");
  await shield().tap();
  await waitFor(page, ({ AYLA }) => game.actors.getName(AYLA).items.getName("Longsword").system.equipped === false, { AYLA });
  check("Tap shield again: Longsword unequipped", (await itemState(page, "Longsword")).equipped === false);

  // ---- Attune up to the limit
  await page.waitForTimeout(500);
  await openSections();
  await row("Ring of Protection").locator(".ve-item-state-toggle.is-attunement").tap();
  await waitFor(page, ({ AYLA }) => game.actors.getName(AYLA).items.getName("Ring of Protection").system.attuned === true, { AYLA });
  await page.waitForTimeout(500);
  await openSections();
  check("Tap sun: Ring attuned, strip reads 3 / 3", (await itemState(page, "Ring of Protection")).attuned === true && await meterText() === "3 / 3", await meterText());
  await shot(page, "full");

  // ---- At the limit: warns and changes nothing
  await spyWarnings();
  await row("Wand of Magic Missiles").locator(".ve-item-state-toggle.is-attunement").tap();
  await page.waitForTimeout(1500);
  check("At the limit: Wand stays unattuned", (await itemState(page, "Wand of Magic Missiles")).attuned === false);
  check("At the limit: warning names the 3 slots", (await warnings()).some(m => /All 3 attunement slots are in use/.test(m)), await warnings());
  await shot(page, "limit-warning");

  // ---- End attunement frees a slot
  await row("Cloak of Protection").locator(".ve-item-state-toggle.is-attunement").tap();
  await waitFor(page, ({ AYLA }) => game.actors.getName(AYLA).items.getName("Cloak of Protection").system.attuned === false, { AYLA });
  await page.waitForTimeout(500);
  await openSections();
  check("End attunement to the Cloak: strip reads 2 / 3", await meterText() === "2 / 3", await meterText());
  await row("Wand of Magic Missiles").locator(".ve-item-state-toggle.is-attunement").tap();
  await waitFor(page, ({ AYLA }) => game.actors.getName(AYLA).items.getName("Wand of Magic Missiles").system.attuned === true, { AYLA });
  check("Then the Wand attunes: 3 / 3", (await itemState(page, "Wand of Magic Missiles")).attuned === true);

  // ---- The GM sees the same state on the actor
  const gmView = await gm.page.evaluate(AYLA => {
    const a = game.actors.getName(AYLA);
    return { value: a.system.attributes.attunement.value, attuned: a.items.filter(i => i.system.attuned).map(i => i.name).sort() };
  }, AYLA);
  check("GM client: 3 attuned (Amulet, Ring, Wand)", gmView.value === 3 && gmView.attuned.join() === "Amulet of Health,Ring of Protection,Wand of Magic Missiles", gmView);

  // ---- Over the limit: the GM lowers it to 1
  await gm.page.evaluate(AYLA => game.actors.getName(AYLA).update({ "system.attributes.attunement.max": 1 }), AYLA);
  await page.waitForFunction(() => document.querySelector(".ve-attunement-meter")?.classList.contains("is-over"), null, { timeout: 15000 });
  // Over the limit uses the theme's warning colour (--ve-red-bright: red by default, gold in some themes), as the spell counter does.
  const over = await page.locator(".ve-attunement-meter strong").evaluate(el => {
    const resolve = value => { const probe = document.createElement("span"); probe.style.color = value; el.parentElement.append(probe); const c = getComputedStyle(probe).color; probe.remove(); return c; };
    return { color: getComputedStyle(el).color, expected: resolve("var(--ve-red-bright, var(--ve-red))"), text: resolve("var(--ve-text)") };
  });
  check("Limit lowered to 1: strip reads 3 / 1 in the theme's warning colour", await meterText() === "3 / 1" && over.color === over.expected && over.color !== over.text, over);
  await shot(page, "over-limit");
  await gm.page.evaluate(AYLA => game.actors.getName(AYLA).update({ "system.attributes.attunement.max": 3 }), AYLA);
} catch (error) {
  check("no unexpected error", false, error.message);
  await shot(page, "error").catch(() => {});
} finally {
  await gm.page.evaluate(async ({ playerId, AYLA, before }) => {
    await game.users.get(playerId).update({ character: before });
    for (const a of game.actors.filter(x => x.name === AYLA)) await a.delete();
  }, { playerId, AYLA, before }).catch(e => console.log("cleanup failed:", e.message));
  await pl.browser.close();
  await gm.browser.close();
}

const passed = results.filter(Boolean).length;
console.log(`\n${passed}/${results.length} passed`);
process.exit(passed === results.length ? 0 : 1);
