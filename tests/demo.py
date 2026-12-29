"""Build an offline walkthrough from the installed module and a synthetic host."""
import json
import os
from pathlib import Path
import sys

here = Path(__file__).resolve().parent
root = Path(os.environ.get("MODULE_DIR", here.parent))
manifest = json.loads((root/"module.json").read_text())
state = (root/"state.mjs").read_text().replace("export function ", "function ")
watch = (root/manifest["esmodules"][0]).read_text()
assert watch.startswith('import {t, relevant, snapshot, markOverlaps} from "./state.mjs";')
watch = watch.split("\n", 1)[1]
page = """<!doctype html>
<html lang="en" class="theme-light">
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
<title>Spell Watch · Offline preview</title>
<style>
{{host-style}}
main {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(285px, 332px);
  gap: clamp(24px, 6vw, 68px);
  align-items: start;
  width: min(884px, 92vw);
  margin: 9vh auto;
}
h1, h2 { font: 500 46px/1.08 Georgia, serif; margin: 8px 0 16px; }
h2 { font-size: 26px; margin: 6px 0; }
h3 { font-size: 17px; margin: 0; }
small { font-weight: 600; font-size: 12px; letter-spacing: .06em; text-transform: uppercase; color: var(--accent); }
#intro { min-width: 0; }
#intro p { margin: 8px 0 16px; }
#intro label { display: flex; align-items: center; gap: 6px; }
#intro .controls { display: flex; flex-wrap: wrap; gap: 10px; }
#intro .controls button { min-width: 6rem; }
#intro .note, #card > p { color: var(--muted); font-size: 13px; margin: 10px 0; }
#card > p { margin: 6px 0 12px; }
#status { margin-top: 22px; padding-top: 18px; border-top: 1px solid var(--line); }
#explanation { min-height: 4.35em; }
#advance { background: var(--accent); color: var(--paper); }
#advance:disabled { background: var(--control); color: var(--muted); }
#save { width: 100%; font-size: 14px; }
@media(min-width: 1080px) {
  body:has(.application:not(.minimized)) main {
    margin-inline-end: max(390px, calc(50vw - 240px));
    width: min(884px, calc(100vw - 414px));
    gap: 30px;
  }
  body:has(.application:not(.minimized)) .application { inset-block-start: 9vh; inset-inline-end: max(10px, calc(50vw - 620px)); }
}
@media(max-width: 700px) {
  main { grid-template-columns: minmax(0,1fr); margin: 20px auto; gap: 14px; }
  #card { width: min(100%, 350px); }
  #explanation { min-height: 0; }
  h1 { font-size: 36px; margin: 5px 0 12px; }
  #status { margin-top: 12px; padding-top: 10px; }
}
{{module-style}}
</style>
<main>
<section id="intro">
<small>Offline preview · D&amp;D 5e · 2014</small>
<h1>Spell Watch</h1>
<div class="controls">
<label>View <select id="viewer"><option value="gm">GM</option><option value="pc">Player · Elin</option></select></label>
<label>Theme <select id="theme"><option value="light">Light</option><option value="dark">Dark</option></select></label>
</div>
<div id="status" aria-live="polite" aria-atomic="true"><h3 id="phase"></h3><p id="explanation"></p></div>
<div class="controls"><button id="advance">Next step</button><button id="restart">Restart</button></div>
<p class="note">This demo runs the Spell Watch display in a simulated Foundry window. The chat card, rolls and time changes use sample data. Choose Spell Watch on the card to open the window.</p>
</section>
<section id="card">
<small>Chat · Spell</small><h2>Mist Echo</h2>
<p>Wisdom saving throw · Concentration</p>
<div class="message-content"><button id="save">Save</button></div>
</section>
</main>
<script>
window.dictionary = {{dictionary}};
{{fixture}}
</script>
<script type="module">
{{state}}
{{watch}}
const viewer = document.querySelector("#viewer");
const advance = document.querySelector("#advance");
const save = document.querySelector("#save");
const steps = [
  ["Waiting for saves", "Elin rolls first. Use Next step to simulate her save, or switch to Player and use Save on the chat card."],
  ["The GM rolls", "Elin has rolled. In Foundry, uncheck Elin and any resolved targets. Choose Save for the two remaining NPCs."],
  ["One effect applied", "Against DC 14, Elin and Scout succeeded. Guard rolled 9. Only Guard has Mist for two rounds."],
  ["One round left", "The combat tracker advanced. Guard still has Mist. The caster is concentrating."],
  ["Concentration ended", "The caster lost concentration early. Mist disappeared from Guard and the cast left the active list."]
];
const playerSteps = [
  ["Your save", "Choose Save on the card to submit Elin’s preset roll."],
  ["Roll sent", "Elin has rolled. The GM resolves the remaining saves."],
  ["Save resolved", "There is no linked effect on Elin. The GM can check all the outcomes."],
  ["One round later", "Elin still has no linked effect."],
  ["Encounter complete", "Switch to GM to compare the two views, or restart the example."]
];
let phase = 0;
const caster = {effects: new Map()};
m.getAssociatedActor = () => caster;
m.system.concentration = "focus";
function change() {
  const isGM = viewer.value === "gm";
  game.user = isGM ? gm : owner;
  const [title, description] = (isGM ? steps : playerSteps)[phase];
  document.querySelector("#phase").textContent = (phase + 1) + " / 5 · " + title;
  document.querySelector("#explanation").textContent = description;
  advance.disabled = phase === 4;
  save.disabled = phase !== (isGM ? 1 : 0);
  save.textContent = phase >= 2 ? "Saves resolved" : isGM ? "Save · NPCs" : phase ? "Save sent" : "Save · Elin";
  m.system.midi.progress = {savesResolved: phase >= 2};
  targets.forEach((token, i) => {
    const rec = {uuid: token.uuid, targets: true};
    records[token.uuid.split(".").at(-1)] = rec;
    if (phase >= 2) Object.assign(rec, {saved: i !== 1, failedSave: i === 1, saveTotal: [14, 9, 17][i]});
  });
  m.results = phase ? [{type: "save", visible: true, isContentVisible: true, author: owner,
    getAssociatedToken: () => hero, rolls: [{total: 14}]}] : [];
  const duration = {value: 2, units: "rounds", remaining: phase === 3 ? 1 : 2, expiry: "roundEnd"};
  if (phase !== 4) caster.effects.set("focus", fx("Focus", null, {duration}));
  else caster.effects.clear();
  if (phase === 2 || phase === 3) npc.actor.effects.set("fog", fx("Mist", m.uuid, {duration}));
  else npc.actor.effects.clear();
  fire("updateChatMessage", m);
  fire("updateUser");
}
fire("init");
change();
paint();
advance.onclick = save.onclick = () => { phase = Math.min(phase + 1, 4); change(); };
document.querySelector("#restart").onclick = () => { phase = 0; change(); };
viewer.onchange = change;
document.querySelector("#theme").onchange = event => document.documentElement.className = "theme-" + event.target.value;
</script></html>
"""
for key, source in {
    "host-style": (here/"fixture.css").read_text(),
    "module-style": (root/manifest["styles"][0]).read_text(),
    "dictionary": (root/manifest["languages"][0]["path"]).read_text(),
    "fixture": (here/"fixture.js").read_text(),
    "state": state,
    "watch": watch,
}.items():
    page = page.replace("{{"+key+"}}", source)
Path(sys.argv[1]).write_text(page, encoding="utf-8")
