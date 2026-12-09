// The Scene action bar's prompt branch: a slot whose descriptor has `prompt` goes to the system's
// quickbar prompt; every other slot runs its command directly, as before. Also the kernel helper
// that hands the slot to the system. Run: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { all, createScope, fire } from "./fixtures/fake-dom.mjs";

const { renderActionBar } = await import("../src/features/scene/action-bar.mjs");
const { createQuickbarPrompt } = await import("../src/kernel/quickbar-prompt.mjs");
const { ACTOR_COMMANDS } = await import("../src/kernel/command-names.mjs");

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Render the character quickbar for one Actor with these slots. */
function actionBar(slots, commands = {}, owner = {}) {
  const scope = createScope();
  const calls = [];
  const supplied = {
    localize: (_key, fallback) => fallback,
    readActionBarPreferences: () => ({}),
    setActionBarPage() {},
    setQuickbarCollapsed() {},
    openActionSession() {},
    execute: async (name, payload) => { calls.push({ name, payload }); return {}; },
    ...commands
  };
  const wrapper = renderActionBar({ actor: { sourceUuid: "Actor.hero", quickbar: slots }, source: "character", commands: supplied, scope, ...owner });
  const tap = async (index) => {
    const slot = all(wrapper, ".ve-quickbar-slot").find((element) => element.dataset.veQuickbarSlot === String(index));
    await fire(wrapper.querySelector(".ve-quickbar"), "click", { target: slot, detail: 0 });
    await settle();
  };
  return { wrapper, calls, scope, tap, status: () => wrapper.querySelector(".ve-quickbar-status") };
}

const DND_ITEM = Object.freeze({ kind: "item", itemId: "sword", activityId: "atk", label: "Sword", available: true,
  command: ACTOR_COMMANDS.USE_ITEM, payload: Object.freeze({ itemId: "sword", activityId: "atk" }) });
const DH_TRAIT = Object.freeze({ kind: "skill", skill: "agility", label: "Agility", available: true, prompt: "daggerheart-roll",
  command: ACTOR_COMMANDS.ROLL_ABILITY, payload: Object.freeze({ ability: "agility" }) });

test("a slot with a prompt goes to the system's quickbar prompt and does not run its command", async () => {
  const prompts = [];
  const view = actionBar([DH_TRAIT], { promptQuickbarShortcut: async (request) => { prompts.push(request); } });
  await view.tap(0);
  assert.equal(view.calls.length, 0);
  assert.equal(prompts.length, 1);
  assert.equal(prompts[0].shortcut, DH_TRAIT);
  assert.equal(prompts[0].actorSourceUuid, "Actor.hero");
  assert.equal(prompts[0].scope, view.scope);
  assert.ok("host" in prompts[0]);
});

test("a prompt slot opens in the Scene's longer-lived overlay owner when the Scene passes one", async () => {
  // The bar is redrawn with every Scene or combat change; the roll sheet must not close with it.
  const prompts = [];
  const promptScope = createScope();
  const promptHost = { id: "app-root" };
  const view = actionBar([DH_TRAIT], { promptQuickbarShortcut: async (request) => { prompts.push(request); } }, { promptScope, promptHost });
  await view.tap(0);
  assert.equal(prompts[0].scope, promptScope);
  assert.equal(prompts[0].host, promptHost);
});

test("the Scene hands the action bar its screen scope and the app root for prompts", () => {
  const frame = fs.readFileSync(new URL("../src/ui/app-frame.mjs", import.meta.url), "utf8");
  assert.match(frame, /scope: sceneContentOwner\.current,[\s\S]{0,200}overlayScope: screenScope,\s*overlayHost: root,/u);
  assert.match(frame, /scope: splitSceneContentOwner\.current,[\s\S]{0,200}overlayScope: splitSceneScope,\s*overlayHost: root,/u);
  const scene = fs.readFileSync(new URL("../src/features/scene/presenter.mjs", import.meta.url), "utf8");
  assert.match(scene, /promptScope: overlayScope \?\? scope,\s*promptHost: overlayHost,/u);
});

test("a slot without a prompt runs its command directly, as before", async () => {
  const prompts = [];
  const view = actionBar([DND_ITEM, { kind: "skill", skill: "ath", label: "Athletics", available: true }], { promptQuickbarShortcut: async (request) => { prompts.push(request); } });
  await view.tap(0);
  await view.tap(1);
  assert.equal(prompts.length, 0);
  assert.deepEqual(view.calls, [
    { name: ACTOR_COMMANDS.USE_ITEM, payload: { itemId: "sword", activityId: "atk", actorSourceUuid: "Actor.hero" } },
    { name: ACTOR_COMMANDS.ROLL_SKILL, payload: { skill: "ath", actorSourceUuid: "Actor.hero" } }
  ]);
});

test("a slot with a prompt runs directly when no prompt command is offered", async () => {
  const view = actionBar([DH_TRAIT]);
  await view.tap(0);
  assert.deepEqual(view.calls, [{ name: ACTOR_COMMANDS.ROLL_ABILITY, payload: { ability: "agility", actorSourceUuid: "Actor.hero" } }]);
});

test("a refused prompt shows its reason in the bar's status line", async () => {
  const view = actionBar([DH_TRAIT], { promptQuickbarShortcut: async () => { throw new Error("Agility is no longer available"); } });
  await view.tap(0);
  assert.equal(view.status().textContent, "Agility is no longer available");
  assert.equal(view.status().classList.contains("is-error"), true);
});

test("an unavailable slot with a prompt is refused before the prompt", async () => {
  const prompts = [];
  const view = actionBar([{ ...DH_TRAIT, available: false }], { promptQuickbarShortcut: async (request) => { prompts.push(request); } });
  await view.tap(0);
  assert.equal(prompts.length, 0);
  assert.equal(view.status().textContent, "Agility is no longer available");
});

/** The kernel side: the state it reads and what it hands the system's handler. */
function kernelPrompt(state, { handler = null } = {}) {
  const received = [];
  const reads = [];
  const notices = [];
  const commands = { marker: true };
  const prompt = createQuickbarPrompt({
    readState: () => state,
    resolveHandler: (systemId) => systemId === "daggerheart" ? handler ?? ((context) => { received.push(context); return "opened"; }) : null,
    readItemMenu: (request, expected) => { reads.push([request, expected]); return { action: {} }; },
    notify: (message, type) => { notices.push([message, type]); return true; },
    getCommands: () => commands,
    localize: (_key, fallback) => fallback
  });
  return { prompt, received, reads, notices, commands };
}

const sceneState = (change = {}) => ({
  route: "scene", selectedActorSourceUuid: "Actor.hero",
  snapshot: { world: { systemId: "daggerheart" }, selectedActor: { sourceUuid: "Actor.hero", daggerheart: { experiences: [] } },
    scene: { quickbarActorSourceUuid: "Actor.hero" } },
  ...change
});

test("the kernel hands a prompt slot to the system with the Actor's record and a scoped item read", async () => {
  const { prompt, received, reads, notices, commands } = kernelPrompt(sceneState());
  const scope = createScope();
  const host = { id: "surface" };
  assert.equal(await prompt({ shortcut: DH_TRAIT, actorSourceUuid: "Actor.hero", host, scope }, { worldId: "w" }), "opened");
  const [context] = received;
  assert.equal(context.shortcut, DH_TRAIT);
  assert.equal(context.actorSourceUuid, "Actor.hero");
  assert.equal(context.record.sourceUuid, "Actor.hero");
  assert.equal(context.host, host);
  assert.equal(context.scope, scope);
  assert.equal(context.commands, commands);
  context.readItemMenu({ itemId: "bow", actionId: "atk", actorSourceUuid: "Actor.other" });
  assert.deepEqual(reads, [[{ itemId: "bow", actionId: "atk", actorSourceUuid: "Actor.hero" }, { worldId: "w" }]]);
  context.notify("Failed", "error");
  assert.deepEqual(notices, [["Failed", "error"]]);
});

test("the kernel passes no record when the slot's Actor is not the selected one", async () => {
  const { prompt, received } = kernelPrompt(sceneState({ snapshot: { world: { systemId: "daggerheart" }, selectedActor: { sourceUuid: "Actor.other" }, scene: { quickbarActorSourceUuid: "Actor.hero" } } }));
  await prompt({ shortcut: DH_TRAIT, actorSourceUuid: "Actor.hero", scope: createScope() }, {});
  assert.equal(received[0].record, null);
});

test("the kernel refuses a slot for an Actor the Scene no longer shows, or a system with no prompt", async () => {
  const stale = kernelPrompt(sceneState({ snapshot: { world: { systemId: "daggerheart" }, scene: { quickbarActorSourceUuid: "Actor.other" } }, selectedActorSourceUuid: "Actor.other" }));
  assert.throws(() => stale.prompt({ shortcut: DH_TRAIT, actorSourceUuid: "Actor.hero", scope: createScope() }, {}), /changed before this action could run/u);
  assert.equal(stale.received.length, 0);
  const other = kernelPrompt(sceneState({ snapshot: { world: { systemId: "dnd5e" }, scene: { quickbarActorSourceUuid: "Actor.hero" } } }));
  assert.throws(() => other.prompt({ shortcut: DH_TRAIT, actorSourceUuid: "Actor.hero", scope: createScope() }, {}), /unavailable/u);
});

test("the kernel offers promptQuickbarShortcut behind the character action bar guard", () => {
  const kernel = fs.readFileSync(new URL("../src/kernel/app-kernel.mjs", import.meta.url), "utf8");
  assert.match(kernel, /promptQuickbarShortcut: \(request\) => guardActionBar\("character", \(expected\) => quickbarPrompt\(request, expected\)\)/u);
  assert.match(kernel, /resolveHandler: \(systemId\) => characterSheetFor\(systemId\)\?\.quickbarPrompt/u);
});
