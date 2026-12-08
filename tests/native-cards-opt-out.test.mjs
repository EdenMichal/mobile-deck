// A system that hosts its own rendered chat cards opts out of the dnd5e card styling with a
// neutral class, so the opt-out is not spelled as one system's name. Run: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createPf2eActionSessionGateway } from "../src/foundry/systems/pf2e/action-session-gateway.mjs";

const read = (path) => fs.readFileSync(new URL(path, import.meta.url), "utf8");
const count = (text, needle) => text.split(needle).length - 1;

test("the PF2e card host carries the neutral opt-out next to its own classes", async () => {
  const classes = [];
  const host = { classList: { add: (...names) => classes.push(...names) }, replaceChildren() {} };
  const scope = { disposed: false, own() {}, hook() {} };
  const game = { world: { id: "world1" }, user: { id: "user1" }, messages: [], actors: { get: () => null } };
  await createPf2eActionSessionGateway({ getGame: () => game }).mount(host, { actorId: "hero", messageIds: [] }, scope);
  assert.deepEqual(classes, ["chat-popout", "themed", "pf2e", "ve-native-cards"]);
});

test("the dnd5e card rules exclude native cards by the neutral class", () => {
  const css = read("../assets/ve-mobile.css");
  assert.equal(count(css, ".ve-action-session-messages:not(.pf2e)"), 0);
  assert.equal(count(css, ".ve-action-session-messages:not(.ve-native-cards)"), 24);
});

test("the PF2e stylesheet still finds its cards by the pf2e class", () => {
  assert.ok(count(read("../assets/pf2e.css"), ".ve-action-session-messages.pf2e") >= 2);
});
