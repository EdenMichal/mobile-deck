# <img src="assets/icon.svg" alt="Mobile Deck icon" height="40"> Mobile Deck

[![Latest release](https://img.shields.io/github/v/release/EdenMichal/mobile-deck?label=Release)](https://github.com/EdenMichal/mobile-deck/releases/latest)
![Foundry VTT 13 and 14](https://img.shields.io/badge/Foundry_VTT-13_%26_14-orange)
![D&D5e](https://img.shields.io/badge/System-D%26D5e-red)
![Pathfinder Second Edition](https://img.shields.io/badge/System-PF2e-5c6840)
![Daggerheart beta](https://img.shields.io/badge/System-Daggerheart_beta-7b3fa0)
![Phone and Tablet](https://img.shields.io/badge/Phone_%26_Tablet-supported-blue)
[![MIT License](https://img.shields.io/badge/License-MIT-green)](LICENSE)

**Play your Foundry game from a phone or tablet.**

Mobile Deck gives **D&D5e**, **Pathfinder Second Edition** and **Daggerheart** (beta) a phone and tablet interface. Open your usual Foundry world in a browser and sign in. You can roll, cast spells, manage gear, read journals, follow chat and move tokens. Rolls and actions still go through your game system.

Mobile Deck is a fork of [VE Mobile](https://github.com/Silvestrae/ve-mobile) by Silvestrae. The phone and tablet interface is Silvestrae's work. This fork adds:

- **Character Builder (D&D5e).** Level up, create a new character, change earlier choices and choose spells on your phone, with the GM's choice of compendiums, books and house rules. A GM can approve players' level-ups, changes and new characters.
- **Actions tab (D&D5e).** A character's attacks, spells and features sorted by Action, Bonus Action and Reaction, like D&D Beyond, plus the basic actions everyone has. In combat, a turn tracker marks what you've spent this turn.
- **Player items.** Create and delete items from the Inventory tab, or add ready-made ones from the compendiums (D&D5e).
- **Party inventory.** Send, take, deposit and withdraw items and coins through a D&D5e Group actor, with every move run on the GM's client.
- **My Journals.** Players keep private notes per character: folders, journals, text and picture pages, written on the phone. Only the player and the GM can open them in Foundry.

To install, paste this manifest URL into Foundry's **Add-on Modules > Install Module** ([details below](#install-and-start-playing)):

```text
https://github.com/EdenMichal/mobile-deck/releases/latest/download/module.json
```

Mobile Deck is a separate module with its own ID, `mobile-deck`. It doesn't read VE Mobile's settings, so set it up fresh, and don't run both in the same world.

## Contents

- [Compatibility](#compatibility)
- [Devices and support](#devices-and-support)
- [Install and start playing](#install-and-start-playing)
- [Install as an app (PWA)](#install-as-an-app-pwa)
- [Phone and tablet layouts](#phone-and-tablet-layouts)
- [Dungeons & Dragons Fifth Edition](#dungeons--dragons-fifth-edition)
- [Pathfinder Second Edition](#pathfinder-second-edition)
- [Daggerheart](#daggerheart)
- [Controls and shortcuts](#controls-and-shortcuts)
- [Scene and token movement](#scene-and-token-movement)
- [Chat, journals, and combat](#chat-journals-and-combat)
- [Appearance and performance](#appearance-and-performance)
- [Localisation](#localisation)
- [Troubleshooting](#troubleshooting)
- [Feedback and support](#feedback-and-support)
- [More modules](#more-modules)
- [License and credits](#license-and-credits)

## Compatibility

| Game system | Minimum requirements |
| --- | --- |
| **D&D5e** | Foundry 13 and D&D5e 5.3.2 |
| **PF2e** | Foundry 14 and PF2e 8.6.1 |
| **Daggerheart** (beta) | Foundry 14 and Daggerheart (Foundryborne) 2.2.1 |

**PF2e and Daggerheart need Foundry v14 or later.** Mobile Deck doesn't support other game systems yet.

## Devices and support

Performance depends on your device, browser, world and modules.

iPhone and iPad support is best effort. Foundry lists Safari as unsupported, and switching browsers on iOS may still use WebKit. If the map is unstable, try a lighter graphics profile or play with the canvas disabled. [Foundry's browser requirements](https://foundryvtt.com/article/requirements/)

## Install and start playing

1. In Foundry Setup, open **Add-on Modules > Install Module**. Paste this into **Manifest URL** and select **Install**.

   ```text
   https://github.com/EdenMichal/mobile-deck/releases/latest/download/module.json
   ```

2. Enable **Mobile Deck** in **Manage Modules** and fully reload Foundry.
3. Open the world on your phone or tablet. Use **Auto-detect** or pick **Phone** or **Tablet** in **Mobile Mode**.

Foundry's **Check for Updates** finds new versions through the same URL.

## Install as an app (PWA)

On Android Chrome or Edge, sign into your world over HTTPS and open **Settings > Device & Power > Install app**. Keep the world name or enter your own. If the button is missing, look in the browser menu for **Install app** or **Add to Home screen**.

On iPhone or iPad, use **Share > Add to Home Screen** in Safari. Your Foundry server still needs to be reachable when you play.

## Phone and tablet layouts

| Layout | How it works |
| --- | --- |
| **Phone** | One pane at a time, with navigation along the bottom. |
| **Tablet Split** | The live map beside your sheet, chat or journal. |
| **Tablet Side by Side** | Your sheet beside chat, journals or combat. |
| **Tablet Full** | One wide pane with navigation along the side. In landscape, the sheet keeps your portrait, hit points, abilities and skills in a column on the left. |

In landscape, **Split Screen** and **Side by Side** turn their layouts on and off. With both off, you get Tablet Full.

## Dungeons & Dragons Fifth Edition

- **Characters and NPCs** have their own sheets with stats, inventory, spells and actions. Tap a row for details and use the action buttons to roll or cast.
- **Groups** show members, shared supplies and travel details. Open a member's sheet and return to the group when you're done.
- **Vehicles** show movement, stations, components and cargo. Use the available system actions from the sheet.

- **Character Builder** opens from the Level up button in the character header, or from **New character** in the actor chooser. **Change choices** on the Level Up screen redoes earlier picks, ability scores, species, background or classes. GMs choose the allowed compendiums, books and house rules in the module settings.
- **Actions** lists what the character can do on a turn, grouped by Action, Bonus Action, Reaction and Other, with to-hit or save DC and damage on each row. Tap a row's icon to use it. **Basic actions** covers Dash, Dodge, Help and the rest, with Sprint from the chase rules. In a started combat, tokens at the top show whether this turn's Action, Bonus Action and Reaction are spent. Using an item marks them, and tapping a token toggles it.
- **Inventory** has a **+** to create an item or add one from the compendiums the GM allows, and **Delete** in each item's menu. **Send to Party** and the Party page move items and coins through the world's D&D5e Group actor.

Use **Native configuration & edit** when you need the standard Foundry sheet.

## Pathfinder Second Edition

**PF2e is a community test integration for existing player characters on Foundry v14+.** If a roll, resource cost or condition looks wrong, say what you expected on the standard PF2e sheet. [Report a PF2e issue](https://github.com/EdenMichal/mobile-deck/issues).

### What you can do

- Roll checks, saves and attacks, including multiple attack penalties. Manage conditions, persistent damage, shields and supported class resources.
- Manage prepared spells and cast from your sheet, including supported rituals, scrolls and wands.
- Use the Crafting tab for formulas, crafting checks and supported alchemy. The Pathfinder Society tab covers character details, factions, reputation and boons.

The actor chooser lists player characters. Mobile Deck doesn't cover PF2e character creation, advancement, Society reporting, or full staff preparation and charges yet. Some specialist class features and third-party mechanics may not work.

## Daggerheart

**Daggerheart is in beta, for existing player characters on the Foundryborne system and Foundry v14+.** It covers the character sheet, rolling and taking part in a fight the GM runs from the desktop. If a roll or a cost looks wrong, say what you expected on the standard Daggerheart sheet. [Report a Daggerheart issue](https://github.com/EdenMichal/mobile-deck/issues).

### What you can do

- Tap a trait on the Overview tab to roll it. Choose advantage or disadvantage, add experiences for a Hope each, or make it a reaction roll. The result shows the Hope and Fear dice and says whether you rolled with Hope, with Fear or a Critical.
- Tap the pips to mark Hit Points, Stress and armor slots, and to gain or spend Hope.
- Attack with a weapon or use an action from a domain card, feature or item. Mobile Deck asks who you're aiming at and lists the combat, the scene's tokens and your party, so it works with the map off. The system's roll card opens with a **Roll damage** button.
- Move domain cards between your loadout and vault. Recalling a card asks for its Stress cost, and the loadout stops at its limit.
- Equip weapons and armor, change quantities, edit gold and delete items. Edit the Biography tab's text.
- Ask for the spotlight on the Combat tab. You see your place in the queue and when the GM gives it to you. A GM on a phone can give or clear the spotlight.
- When the GM applies damage to you, your phone asks whether to mark armor slots or spend Stress, and says what you'll mark. If you don't answer within 27 seconds it takes the damage as it stands, so the GM isn't left waiting.
- Answer a reaction roll the GM asks for, with experiences and advantage.
- See Fear and the countdowns on the Combat tab. If your world hides Fear from players, it stays hidden.
- Take a short or long rest. Pick your moves, what they do and who they're for, then see what the rest cleared. When the GM starts a party rest, the same sheet opens on your phone.
- Make a death move when your last Hit Point is marked: Avoid Death, Risk It All or Blaze of Glory. Scars lower your Hope, and the journey ends when the last Hope slot is crossed out, as the rulebook says.
- Turn Vulnerable, Hidden and Restrained on and off. Vulnerable from full Stress is marked as such.
- Create a weapon, armor, a consumable or loot from the + in the Inventory heading. The GMs get a whisper about it.
- With the map on, hold a trait or an action to add it to the Character Quickbar. Tapping it on the Scene opens the same roll sheet as the sheet does.
- Open your party from Inventory. See how every member is doing, take items and gold from the party stash, and send your own. A GM needs to be online to move things, unless you own the party.

Damage follows your world's rules for who applies it. By default that's the GM, and the card says so. Healing you aim at someone else is left for the GM too.

### Not in the beta yet

Character creation and levelling up still need the standard sheet. Weapon and armor features still need the standard item sheet. Beastform and companions aren't covered, and the Foundry Hotbar has no Daggerheart item macros. Fear and countdowns are read-only, so the GM changes them from the desktop.

## Controls and shortcuts

Tap the character header chevron to switch actors. Tap rows to read details, or use the roll and cast buttons to act. Hold supported items or skills for shortcuts. The **Character Quickbar** follows the selected actor, and the **Foundry Hotbar** uses your macros.

For holds, placement and other shortcuts, open **Settings > Support > Controls & Gestures**.

## Scene and token movement

Drag to pan and pinch to zoom. Tap an owned token to select it, double-tap a visible token to target it, or hold an owned token for its controls. GMs can double-tap the **Scene** tab to pause or unpause.

Choose **Joystick** or **D-pad** in **Settings > Scene & Controls > Movement control**. Drag the joystick from its centre, or tap the D-pad to move one step at a time. The D-pad has six directions on hex grids and eight on square or gridless scenes. Foundry still handles walls, ownership and movement rules.

Turn on **Return to Scene after actions** if you want supported actions to bring you back to the map in Phone or Tablet Full.

## Chat, journals, and combat

- **Chat** keeps your system's roll cards and messages, with an unread badge that clears when you reach the newest message.
- **Journals** show folders and pages. Swipe left or right to turn pages. Past the last page, a swipe moves on to the next journal in the same folder. Pinch to change text size, or open an image to zoom in.
- **My Journals** (players) sit above the Library, one row per character. Tap **New** for a folder or journal, **Add page** for a text or picture page, and **⋯** on any row to rename, move, reorder or delete it. Pages save as you type. New folders, journals and pictures need a GM online; writing doesn't. Privacy works as it does for any Foundry journal. Other players can't open these notes in Foundry or Mobile Deck. Foundry still sends every journal to every connected browser, though, so someone using the browser's developer tools could read them.
- **Combat** shows the turn order and the controls your role allows. The optional carousel keeps the order and **End Turn** on the map.

## Appearance and performance

Choose light, dark or system appearance and adjust class colours in **Settings > Appearance**.

Go to **Settings > Appearance > Character header artwork** to pick **Procedural SVG** for a scene based on the actor's class and name, **Custom** for your own image, or **Off**. Off is the default and shows the class colours only. You can set a custom image for one actor or use the same image across all actors on your account.

For demanding maps, try a lighter graphics profile in **Performance & Memory**. GMs can use the **Mobile Asset Optimizer** to make smaller copies of scene images. **Disable game canvas** keeps sheets, chat and journals available. Map actions and some automation still need the canvas.

## Localisation

Mobile Deck ships with **US English, Australian English and Russian**. Thanks to [Mokudgo](https://github.com/Mokudgo) for translating and testing Russian for VE Mobile. The Character Builder is English only for now. Mobile Deck uses English where it doesn't have a translation.

## Troubleshooting

| Problem | What to try |
| --- | --- |
| An update is missing | Fully reload Foundry and check the installed version. |
| An actor or action is missing | Check ownership, the selected actor or token, and system support. |
| A session looks stale | Try reconnect or resync, then **Reload Foundry**. |
| The map is slow or crashes | Try a lighter graphics profile or disable the game canvas. |
| A native screen needs more space | Switch to **Desktop** in **Mobile Mode**. |

## Feedback and support

If something breaks, describe what you did, what you expected and what happened. Include your device, browser, Foundry, system and Mobile Deck versions, plus any relevant modules. [Report a bug or suggest a feature](https://github.com/EdenMichal/mobile-deck/issues).

Please report Mobile Deck problems here rather than to VE Mobile.

## More modules

- **[Encounter Deck](https://github.com/EdenMichal/encounter-deck).** Encounter prep by campaign for D&D 5e. Fights run as real Foundry combat with the monster tokens kept off the map, and a carousel shows the whole table whose turn it is.
- **[Music Deck](https://github.com/EdenMichal/music-deck).** Two music decks with a crossfader, ambient sound scenes, SFX pads and combat music, played from a redesigned Playlists tab or an Elgato Stream Deck+.

## License and credits

Mobile Deck's code is under the [MIT Licence](LICENSE). It is based on [VE Mobile](https://github.com/Silvestrae/ve-mobile), © 2026 Silvestrae, also under the MIT Licence. If you enjoy the interface, you can [support Silvestrae on Ko-fi](https://ko-fi.com/silvestrae).

The bundled Work Sans font (`assets/fonts`) is © 2019 The Work Sans Project Authors, under the [SIL Open Font License 1.1](https://openfontlicense.org).

I use AI tools to help with code, documentation and testing. [Foundry VTT AI Content Policy](https://foundryvtt.com/article/ai-policy/)

Mobile Deck is independent of Foundry Gaming LLC, Wizards of the Coast and Paizo.
