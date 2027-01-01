# Spell Watch 0.2.0 verification

All fixtures use synthetic actors, tokens, messages and effects. The integration probes load selected methods from public source releases at runtime. The distribution excludes third-party source trees, Foundry libraries and compendia. Playing requires no developer tools.

## What the tests cover

| Check | Evidence and scope |
|---|---|
| Module entry point | `watch.py` loads JavaScript and CSS through the manifest in offline Chromium. Synthetic hooks cover `dnd5e.renderChatMessage`, repeated rendering, delayed chat attachment, document updates, world time, combat and permission changes. The compact card and window use a simulated Foundry environment, including the ApplicationV2 interface. Checks cover opening by keyboard, double-clicks, closing with Escape, redraws, stable hook counts and focus return. |
| Window restoration | After a chat update while minimized, `watch.py` compares frame and list dimensions before and after restoring from the chat button, title or shortcut. It also tests a double-click during a delayed restore and a 428 × 396 resized window. The 200 × 52 collapsed frame is a fixture input. [ApplicationV2.maximize()](https://foundryvtt.com/api/v14/classes/foundry.applications.api.ApplicationV2.html#maximize) owns the actual restore. |
| Offline demo | `demo.py` builds a standalone Mist Echo example. `demo_test.py` exercises the generated page in a browser. In light and dark fixtures at 320 and 1180 CSS pixels, the card and window passed role changes, countdown, keyboard scrolling, focus return and wrapping of unbroken names. No horizontal overflow was detected. The lowest sampled text contrast was 13.03 to 1 in light and 9.89 to 1 in dark. These figures describe only the fixture palettes. Roles, rolls and time advances are simulated. |
| D&D 5e 6.1.2 | Six lifecycle tests exercise duration, source and target turn boundaries, another actor's turn, native card application and two targets. Ending concentration removed the dependent effects while leaving an unrelated effect intact. Without an active GM, deletion of the source with dependents was blocked. |
| Chat and targets | The real D&D 5e and Midi click handlers ran on a simplified button in offline Chromium. Double-clicking while the dialog was pending dispatched one roll. With the player unchecked, the GM rolled for both NPCs only. For an enemy activity allowing one or two targets, Midi rejected zero and three. |
| Midi-QOL 14.7.5 | Against Wisdom DC 14, totals of 14, 9 and 17 produced one call to the DAE substitute for the NPC that rolled 9. The test checks the token, source card and concentration UUIDs. Other cases cover individual successes and failures, multiple failures, no target, no effect profile, Always Apply, disabled automation, transfer, whispers and GM-only outcomes. |
| Concurrent saves | A single waiting workflow ignored a duplicate answer. Two workflows waiting on the same token and ability accepted the same result. Calling the inner handler twice directly can dispatch two rolls. Spell Watch warns about overlap and never rolls. |
| DAE 14.6.14 | A separate probe runs methods from `doActivityEffects` through `applyActiveEffects` with simulated GM routing and in-memory writes. It checks local and remote ownership paths, message origin, concentration dependencies, inherited rounds and minutes, and explicit expiry events or zero duration overriding inheritance. |
| Readout model | State tests check English registration, duration units, effect origin, ownership, hidden and duplicate rolls, overlapping requests by ability, and zero duration while waiting for round end. |

**Unverified in Foundry.** These tests do not run the licensed core, its database, connected clients or a campaign world. They check the duration values passed to core and the display before and after simulated expiry. They cannot verify core's round-end scheduling, elapsed-time calculations, the actual ApplicationV2 window manager, network privacy or server permissions. Themes, localization, chained activities and other module versions can affect behavior.

## Window restore evidence

Run `python3 -B tests/watch.py` from the project root with Playwright and Chromium. Each `RESTORE` line reports the frame width and height followed by the list width and height in CSS pixels. The fixture hides the list and collapses the frame to 200 × 52. It updates the chat message before restoring the window.

| Restore path | Original frame | Restored frame | Restored list |
|---|---|---|---|
| Chat button, title double-click or rapid chat double-click | 360 × 340 | 360 × 340 | 339 × 284 |
| Shortcut after a resize | 428 × 396 | 428 × 396 | 407 × 340 |
| Chat button with a deliberately stuck frame | 360 × 340 | 200 × 52 | 179 × 4 |

The [earlier Chrome run](https://github.com/deathmanus/spell-watch/actions/runs/53157516316) used Chrome 158.0.8127.88, Playwright 1.57.0 and the same three test files. A local in-memory Node 24 DOM and box model ran the restore block from `watch.py` against the module and fixture. It matched all four paths, rejected the [negative control](https://github.com/deathmanus/spell-watch/actions/runs/53157108046) and passed again after removal of the fault. The local model does not render CSS in a browser.

To reproduce the negative control, use a disposable copy of `tests/fixture.js`. In `maximize()`, directly after `this.content.hidden = false;`, insert `Object.assign(this.element.style, {width: "200px", height: "52px"});`. Run the same test with that fixture. Expect an assertion failure on `chat` when the restored frame differs from the original. Discard the edit and rerun the test.

**Scope.** The reported crop was not reproduced in the licensed Foundry core. These checks used a simulated ApplicationV2 host. They do not establish the cause of the original report.

## Additional checks for distribution

- `dae-round.mjs` loads the [DAE 14.6.14 expiry wrapper](https://github.com/tposney/dae/blob/v14.6.14/src/module/patching.ts#L19-L44). In a simulated combat starting in round one with six seconds per round and no extra clock advance, the wrapper passed zero rounds through to a stubbed core at the current Round End. It deferred one round until the following Round End. The [DAE guide](https://github.com/tposney/dae/blob/v14.6.14/Readme.md#effect-expiry) describes an earlier end for a duration of one round. The actual core scheduler still needs a live test.
- `release_test.py` uses local responses for both GitHub layouts, checks stable and version-specific paths, byte equality and archive structure, and rejects mismatched responses and invalid owner paths. These tests make no network requests. [PUBLISH.md](PUBLISH.md) explains the separate anonymous download check.

## Reproduce from source

Extract the complete source archive or use a project checkout. The installation ZIP contains only runtime files and guides.

Use Node 24, Python 3.12, Playwright for Python and Chromium. The probes execute third-party code, so use trusted copies of these tags. Set `REF_DIR` to the absolute parent directory of the three source trees.

- [dnd5e-release-6.1.2](https://github.com/foundryvtt/dnd5e/tree/release-6.1.2) with `system.json` and `module/`
- [midi-qol-14.7.5](https://github.com/tposney/midi-qol/tree/v14.7.5) with `src/`
- [dae-14.6.14](https://github.com/tposney/dae/tree/v14.6.14) with `package/` and `src/`

From the project root, export `REF_DIR` and `CHROMIUM` (the browser executable path), then run

```sh
DND5E_DIR="$REF_DIR/dnd5e-release-6.1.2" node --test tests/*.test.mjs
node tests/midi.mjs
node tests/dae.mjs
node tests/dae-round.mjs
python3 -B tests/release_test.py
python3 tests/card.py
python3 tests/watch.py
python3 tests/demo.py ../Spell-Watch-demo.html
python3 tests/demo_test.py ../Spell-Watch-demo.html
```

The state tests and `watch.py` work without the three reference trees. To check the extracted installation ZIP, point `MODULE_DIR` at the folder containing its manifest before running `watch.py`. The install package contains the manifest, JavaScript, English dictionary, CSS and documentation. The ZIP excludes test fixtures and reference code.

## Native saves without Midi-QOL

Checked [main at 60f9d7c](https://github.com/deathmanus/spell-watch/commit/60f9d7c14bcbfd95313c83a6a135510b40b12ea0) against the release tags below. Both systems require Foundry 14.367 or later and verify generation 14. [Spell Watch](module.json) specifies Foundry 14.371–14.999 and D&D 5e 6.1.2–6.1.999. Midi-QOL is optional (`recommends`).

| D&D 5e on Foundry 14.371 | Spell Watch manifest | [Midi-QOL 14.7.5](https://github.com/tposney/midi-qol/blob/v14.7.5/module.json) | Isolated native checks |
|---|---|---|---|
| [6.0.6](https://github.com/foundryvtt/dnd5e/blob/87e94dbd9f930135e0694cd7e7d49f210603cd2c/system.json) | Below minimum | Below its 6.1.0 minimum | Passed, comparison only |
| [6.1.2](https://github.com/foundryvtt/dnd5e/blob/75750bf1b8bd79f8448af40495c8bb5c99f49551/system.json) | Within range | Within range | Passed |

Both tags keep the same `rollSave` data, target UUIDs, `getAssociatedRolls("save")`, speaker lookup and `system.origin.message`. The adapter ran the tagged click and registry methods with synthetic documents and one token per actor. Against DC 14 the player rolled 14. The GM unchecked that character and rolled 9 and 17 for linked and unlinked NPCs. The GM saw success, failure and success. The player saw only their own roll status.

Without Midi-QOL or DAE, a failed save created no effect. A manually applied effect appeared on the chosen NPC. Six lifecycle checks passed per tag with simulated core services and the version guard matched to each tag in memory. The licensed core, speaker selection and world migration were not tested. Keep the manifest minimum.

The published 0.2.0 package still shows `1 min` at 59, 30 and 1 seconds when `remaining` stays at 1. [PR #1](https://github.com/deathmanus/spell-watch/pull/1) fixes this on main.

## Check in a separate test world

1. Keep **Rules Version → Legacy Rules (2014)**. Sign in as GM and player in separate sessions. Use [Mist Echo](README.md#try-mist-echo) with no targets, one player, then a mix of player, linked NPC and unlinked NPC. Check **Targeted**, uncheck the player before the GM roll and compare the results with each actor sheet.
2. Use an unprivileged third player to check hidden DCs, private results and concealed cards. Compare the native card, compact status and Spell Watch window. Check the optional shortcut after binding it. Verify focus after closing, title-bar minimize and restore, resizing, and contrast in the actual light and dark themes.
3. Test next-turn expiry, zero rounds with **Round End**, and one minute outside combat by advancing world time. End concentration early, reload chat and compare the display to the actor sheets. Disable Spell Watch and confirm the original save button and Midi automation still work.
