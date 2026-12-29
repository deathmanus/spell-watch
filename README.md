# Spell Watch 0.2.0

Spell Watch adds a compact status summary to D&D 5e chat cards. The GM can see who still needs to roll, which saves succeeded, and which effects are actually on each target. Players see their own assigned character and visible effects. Click **Spell Watch** on a card to open a native Foundry window listing loaded cards with pending saves, active effects or ongoing concentration. The count covers active target effects. Concentration appears separately. Use the count button to collapse the details. Press **Escape** in the window to close it. Bind **Toggle Spell Watch** in **Configure Controls** for keyboard access. The shortcut starts unbound. Double-click the window title to minimize or restore it.

**Roll from the original D&D 5e card.** Spell Watch only reads documents. Midi-QOL and DAE handle automatic effect application. You can also use Spell Watch with effects applied manually from the native card if they retain the source message.

## Install in Foundry

On the setup screen, open **Add-on Modules → Install Module**. Paste this link into **Manifest URL** and click **Install**.

```text
https://raw.githubusercontent.com/deathmanus/spell-watch/main/module.json
```

Enable **Spell Watch** under **Manage Modules** in your world. The reference setup uses Foundry 14.371 and D&D 5e 6.1.2 with Legacy Rules (2014). Additional modules are optional for the readout. See [automation settings](#configure-automation) for automatic application.

## At the table

1. Hover over an enemy and use **Target** (normally **T**). For several creatures, use [Select Targets](https://foundryvtt.com/article/tokens/) with Shift. Clicking to control a token alone does not target it.
2. Cast the spell. On its chat card choose **Targeted** and check the names. The whispered Midi reminder is plain text. Use **Save** or **Saving Throw** on the original card.
3. **Players** keep their own character checked. **GM** unchecks player characters and any targets that have already rolled, then rolls for the remaining NPCs. If no eligible target remains, stop. The system can fall back to a controlled token or an assigned character.
4. Check **Pending** and **Rolled** as the group responds. Once Midi resolves the saves, the GM can see **Success** or **Failure** and the total. Finish any damage step. **No linked effect** means Spell Watch cannot find an effect on that actor tied to this cast. A failed save alone does not prove the effect was applied.

**Resolve two saves for the same token and ability one at a time.** In tests, two waiting Midi workflows accepted the same roll even though it came from only one card. Spell Watch warns the GM about overlapping requests on displayed cards. Opening the window includes other loaded cards. The warning does not block rolls. Clicking again after the roll dialog closes can start another roll.

## Versions and installation

Keep **D&D 5e → Rules Version → Legacy Rules (2014)**. The system version below refers to software. Spell Watch leaves your rules unchanged. These are reference versions from public releases and isolated tests. Check your world’s versions before installing.

| Component | Reference version and compatibility |
|---|---|
| [Foundry VTT](https://foundryvtt.com/releases/14.371) | 14.371. The licensed core was not run. |
| [D&D 5e](https://github.com/foundryvtt/dnd5e/blob/release-6.1.2/system.json) | 6.1.2 requires Foundry 14.367 or later. Its manifest lists generation 14 as verified. |
| [Midi-QOL](https://foundryvtt.com/packages/midi-qol) | [14.7.5](https://github.com/tposney/midi-qol/blob/v14.7.5/module.json) supports Foundry 14.371–14.999 and dnd5e 6.1.0–6.1.999. Its manifest lists dnd5e 6.1.2 as verified. |
| [DAE](https://foundryvtt.com/packages/dae) | [14.6.14](https://github.com/tposney/dae/blob/v14.6.14/package/module.json). Midi 14.7.5 requires at least 14.6.11. |
| [libWrapper](https://foundryvtt.com/packages/lib-wrapper) and [socketlib](https://foundryvtt.com/packages/socketlib) | Both Midi and DAE require these libraries. Versions 1.13.5.1 and 1.1.4 respectively list Foundry 14 support. |

1. Check the Foundry build and the D&D 5e version under **Game Systems**. This combination excludes dnd5e 5.x and 6.0.x. Back up before migrating. Try the setup in a separate test world first.
2. For automation, use **Add-on Modules → Install Module** to install the compatible versions of Midi-QOL, DAE, libWrapper and socketlib. Enable them in **Manage Modules**. Use one automation path per effect.
3. For a manual installation, use the [installation ZIP](https://raw.githubusercontent.com/deathmanus/spell-watch/main/dist/v0.2.0/spell-watch-0.2.0.zip). Extract its contents into `Data/modules/spell-watch-cz/` under Foundry's user data directory, with `module.json` at the root of that folder. Restart Foundry and enable **Spell Watch**. The [checksums](https://github.com/deathmanus/spell-watch/blob/main/dist/v0.2.0/SHA256SUMS) apply to the standalone manifest and the installation ZIP.

The display language is English. Actor names and player content stay as entered. The original package ID `spell-watch-cz` preserves existing keybindings and world activation across upgrades. For future releases use the stable [Manifest URL](#install-in-foundry). The GitHub source archive includes tests and build tools, so use the smaller installation ZIP for Foundry.

## Configure automation

On **each client**, enable **Configure Settings → Midi-QOL → Enable roll automation support**. As GM, open **Workflow Settings → Workflow**.

| Setting | Value |
|---|---|
| Require targets to be selected | Always |
| Auto check Saves | Save - only GM sees anything |
| Prompt Players to Roll Saves | Chat Message |
| Prompt GM to Roll Saves (Linked) | Chat Message |
| Prompt GM to Roll Saves (Unlinked) | Chat Message |
| Timeout before rolling for players | 0 |
| Auto apply item effects | Apply effects do not show button |
| Apply Convenient Effects (if available) | Only activity effects |
| Save summary style | midi saves section |

- **Summaries.** On the Midi **GM** tab, set **Chat card summaries → Always**. With **Each user's choice**, each user enables **Summary Chat Cards** in D&D 5e.
- **Privacy.** Set **D&D 5e → Configure Visibility → Challenge Visibility → Hide all** to hide the DC in whispered requests. Midi's GM setting alone does not hide that DC. If your group wants public outcomes without NPC totals, choose **Save - All see result only** and adjust Challenge Visibility accordingly. Spell Watch shows Midi totals only to the GM.
- **Concentration.** Leave **Disable concentration tracking** off in D&D 5e. In Midi's **Concentration** tab, set **Force a concentration save when damage taken → Chat Message Only (dnd5e default behaviour)** and enable **Remove concentration on failed concentration save**. Keep a GM connected for dependent effect cleanup.
- **Ownership.** Assign each player their character and grant **Owner** only for actors they should control. NPCs handled by the GM should have no player owner. Midi can route requests to the GM when an owner is offline. A timeout of 0 disables automatic rolls after a delay.

The English labels come from Midi's [Workflow tab](https://github.com/tposney/midi-qol/blob/v14.7.5/templates/apps/ConfigPanel/workflow.hbs), [GM tab](https://github.com/tposney/midi-qol/blob/v14.7.5/templates/apps/ConfigPanel/gm.hbs), [Concentration tab](https://github.com/tposney/midi-qol/blob/v14.7.5/templates/apps/ConfigPanel/concentration.hbs) and [English strings](https://github.com/tposney/midi-qol/blob/v14.7.5/lang/en.json).

## Try Mist Echo

Create a custom spell named **Mist Echo** with a **Save** activity for three creatures. Set **Challenge Abilities → Wisdom**, **Difficulty Class → 14** and enable **Visible to All** for the save button. Attach an Active Effect named **Mist** to that activity. A reminder with no stat changes is sufficient. Disable transfer to the item holder and leave **Always Apply** off in the activity's effect profile. Turning it on affects successful saves too. Damage on a successful save is configured separately. Spell text alone cannot create an Active Effect.

Target Elin, Guard and Scout. With example rolls of **14, 9 and 17**, Elin and Scout succeed. Only Guard should receive Mist. Compare the chat line to Guard's effects on the actor sheet. If it is missing, check the activity profile, immunity, suppression and any unfinished damage step.

| Intended duration | Configuration |
|---|---|
| Until the end of the target's or caster's next turn | Under **Duration → Expiry Event → Specific**, choose **End of Target's Next Turn** or **End of Source's Next Turn**. Leave the numeric duration blank. |
| Until the end of this round | Set the effect to **0 rounds** and **Expiry Event → Round End**. The [DAE 14.6.14 wrapper](https://github.com/tposney/dae/blob/v14.6.14/src/module/patching.ts#L19-L44) can defer a duration of 1 round to the next round. Check your actual setup in a test world. |
| One minute | Give the activity a duration of 1 minute. Leave the effect's own duration and expiry event blank to inherit it. At six seconds per round this is ten rounds. |
| Concentration ends early | End concentration on the caster. With a GM online, the system removes dependent effects. |

Zero remaining time can still mean an effect is waiting for its expiry event. Outside combat, advance **world time**. Real time alone does not count down effects. A special next-turn expiry can trigger on the first world-time advance outside combat. See [Foundry durations](https://foundryvtt.com/article/active-effects/) and [D&D 5e expiry events](https://github.com/foundryvtt/dnd5e/wiki/Active-Effects#durations--expiry-events).

## Where Spell Watch fits

| Component | Responsibility in this setup |
|---|---|
| [D&D 5e 6.1.2](https://github.com/foundryvtt/dnd5e/blob/release-6.1.2/module/documents/activity/save.mjs#L107-L129) | The original save button and target list. Native effect application is a separate action on a normal Save activity. Foundry and the system handle concentration and expiry events. |
| [Midi-QOL 14.7.5](https://github.com/tposney/midi-qol/blob/v14.7.5/src/module/Workflow.ts#L3453-L3504) | Prompts owners and the GM, resolves saves and sends configured effects for the relevant targets to DAE. Keep one automation path. |
| [DAE 14.6.14](https://github.com/tposney/dae/blob/v14.6.14/Readme.md) | Applies configured effects and extends timing. Actor and item controls show individual effects. |
| [DFreds Effects Panel 6.2.6](https://www.dfreds-modules.com/free-modules/effects-panel/) | A useful selected-token view with remaining time. It does not collect pending saves across casts. |
| Spell Watch 0.2.0 | Groups pending saves, actual linked effects and remaining duration by cast across loaded chat. It does not change game state. |

[Ready Set Roll 3.5.0](https://github.com/MangoFVTT/fvtt-ready-set-roll-5e/blob/release-3.5.0/module.json) targets Foundry 13. Its [compatibility notes](https://github.com/MangoFVTT/fvtt-ready-set-roll-5e#compatibility) caution against combining roll automation with Midi. Neither Ready Set Roll nor DFreds is required. These comparisons draw on source code and documentation. See the test notes for the precise boundaries of the isolated checks.

## Limits

- Players see only their assigned, owned character in Spell Watch. Hidden tokens, concealed cards, blind messages and inaccessible content are excluded. D&D 5e and Midi control the original card. UI filters cannot guarantee transport privacy.
- Spell Watch requires an effect linked to the original message UUID. It cannot reconstruct deleted effects or infer a link from spell names. Linked tokens share the actor's effects. Deleted messages or missing tokens can leave an incomplete history.
- [DFreds Effects Panel](https://foundryvtt.com/packages/dfreds-effects-panel) covers the selected token. [Combat Spell Timer](https://foundryvtt.com/packages/combat-spell-timer) can also end concentration, so leave it out of this setup. [Times Up](https://foundryvtt.com/packages/times-up) has no generation 14 release.
- See [TESTING.md](TESTING.md) for the offline evidence and checks to run in a test world. [DESIGN.md](DESIGN.md) explains the rendering, privacy and source comparisons.
