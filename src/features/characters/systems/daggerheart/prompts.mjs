// Daggerheart's prompts, raised by the system's user queries over whatever tab is open and drawn by
// the frame's system prompt host. Each renderer gets { request, commands, scope, resolve, layer }
// and returns the sheet element; `resolve(answer)` closes it.
import { renderArmorPrompt } from "./damage-prompt.mjs";
import { renderReactionPrompt } from "./reaction-prompt.mjs";
import { renderRestPrompt } from "./rest-sheet.mjs";

export const DAGGERHEART_PROMPTS = Object.freeze({
  "daggerheart-armor": renderArmorPrompt,
  "daggerheart-reaction": renderReactionPrompt,
  "daggerheart-rest": renderRestPrompt
});
