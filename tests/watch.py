"""Offline browser test of the distribution entry point, with synthetic Foundry documents."""
from pathlib import Path
import json
import os
from playwright.sync_api import sync_playwright

root = Path(os.environ.get("MODULE_DIR", Path(__file__).resolve().parents[1]))
manifest = json.loads((root / "module.json").read_text())
assert manifest["id"] == "spell-watch-cz"
base = "https://fixture.invalid/"
resources = {"module.json", "state.mjs", *manifest["styles"], *manifest["esmodules"]}
here = Path(__file__).resolve().parent
locale = manifest["languages"]
assert len(locale) == 1 and locale[0]["lang"] == "en"
dictionary = json.loads((root / locale[0]["path"]).read_text())
html = """<!doctype html><html lang="en"><meta charset="utf-8"><style>
main{width:294px;margin:24px}
h2{font-size:19px;margin:6px 0}
</style><main id="card"><h2>Mist Echo</h2><div class="message-content">
<button id="native">Wisdom save</button></div></main></html>"""
fixture = (here/"fixture.js").read_text() + """
window.nativeCalls=0;
document.getElementById('native').onclick=()=>nativeCalls++;
void 0;
"""
with sync_playwright() as pw:
    chrome=pw.chromium.launch(executable_path=os.environ.get("CHROMIUM","/usr/bin/chromium"),headless=True)
    page=chrome.new_page(viewport={"width":1050,"height":700},device_scale_factor=1)
    errors=[]
    page.on("pageerror",lambda e: errors.append(str(e)))
    def resource(route):
        url=route.request.url
        if url == base:
            route.fulfill(content_type="text/html",body=html)
        elif url.startswith(base) and url[len(base):] in resources:
            name=url[len(base):]
            route.fulfill(content_type="text/css" if name.endswith(".css") else "text/javascript",body=(root/name).read_bytes())
        else:
            errors.append("Unexpected request "+url)
            route.abort()
    page.route("**/*",resource)
    page.context.set_offline(True)
    def load_fixture():
        page.add_style_tag(content=(here/"fixture.css").read_text())
        page.evaluate("d => {window.dictionary=d;}", dictionary)
        page.evaluate(fixture)
        for css in manifest["styles"]:
            page.add_style_tag(url=base+css)
        for js in manifest["esmodules"]:
            page.evaluate("path=>import(path)",base+js)
    page.goto(base)
    load_fixture()
    def step(code):
        page.evaluate("()=>{"+code+"}")
        page.evaluate("()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))")
        assert not errors, errors
    assert page.evaluate('nativeCalls') == 0, 'Initial fixture invoked native control'
    def text():
        return page.locator("main .spell-watch-cz").inner_text()
    step("fire('init');paint();paint();window.detached=document.querySelector('main');detached.remove()")
    step("document.body.append(detached);fire('ready')")
    assert page.locator("main .spell-watch-cz").count()==1
    assert "3 pending" in text() and "Failure" not in text() and "Uncheck player" in text(),text()
    toggle=page.locator(".sw-toggle")
    opener=page.get_by_role("button",name="Spell Watch",exact=True)
    window=page.locator(".spell-watch-window")
    toggle.press("Space")
    assert toggle.get_attribute("aria-expanded")=="false" and not page.locator(".sw-rows").is_visible()
    step("paint()")
    assert toggle.get_attribute("aria-expanded")=="false"
    toggle.press("Enter")
    assert toggle.get_attribute("aria-expanded")=="true"
    assert page.evaluate("game.i18n.localize(binding.name)")=="Toggle Spell Watch"
    count=page.evaluate("hookCount()")
    opener.press("Enter")
    assert page.locator(".sw-list:focus").count()==1
    assert page.evaluate("lastApp.options.window.minimizable && lastApp.options.window.resizable")
    page.evaluate("lastApp.render()")
    assert page.locator(".sw-list:focus").count()==1
    page.keyboard.press("Escape")
    assert not window.count() and opener.evaluate("btn=>btn===document.activeElement")
    step("fire('updateActor')")
    assert not window.count()

    # A chat redraw replaces the opener while the overview still has keyboard focus.
    for role in ("gm", "owner"):
        step(f"game.user={role};fire('updateUser')")
        for redraw in ("paint()", """const old = document.querySelector('.message-content');
                const next = document.createElement('div');next.className='message-content';
                next.append(document.getElementById('native'));old.replaceWith(next);paint()"""):
            opener.press("Enter")
            assert page.locator(".sw-list:focus").count()==1
            step(redraw)
            assert page.locator(".sw-list:focus").count()==1
            page.keyboard.press("Escape")
            assert not window.count() and opener.evaluate("btn=>btn===document.activeElement"), role

        for trigger in (toggle, opener, page.locator("#native")):
            trigger.evaluate("btn=>btn.focus()")
            step("binding.onDown()")
            assert page.locator(".sw-list:focus").count()==1
            step("paint()")
            page.keyboard.press("Escape")
            assert not window.count() and trigger.evaluate("btn=>btn===document.activeElement"), role

        # A shortcut can close the overview after the user has moved back to chat.
        native = page.locator("#native")
        for redraw in ("", "paint()"):
            opener.press("Enter")
            step(redraw)
            native.evaluate("btn=>btn.focus()")
            step("binding.onDown()")
            assert not window.count() and native.evaluate("btn=>btn===document.activeElement"), role

        # A second view of this same message existed before the original card disappeared.
        step("""window.focusOriginal=document.getElementById('card');
            window.focusCopy=document.createElement('article');
            focusCopy.innerHTML='<div class="message-content"></div>';
            document.body.append(focusCopy);fire('dnd5e.renderChatMessage',m,focusCopy)""")
        page.locator('main .sw-controls [aria-haspopup="dialog"]').press("Enter")
        assert page.locator(".sw-list:focus").count()==1
        step("focusOriginal.remove()")
        page.keyboard.press("Escape")
        assert not window.count() and not opener.evaluate("btn=>btn===document.activeElement"), role
        step("focusCopy.remove();document.body.append(focusOriginal)")

    # A different document with a reused ID must never receive focus.
    step("""game.user=gm;window.originCard=cast('focus');
        fire('dnd5e.renderChatMessage',originCard,document.getElementById('card'))""")
    opener.press("Enter")
    step("""fire('deleteChatMessage',game.messages.contents.pop());
        fire('dnd5e.renderChatMessage',cast(originCard.id),document.getElementById('card'))""")
    page.keyboard.press("Escape")
    assert not window.count() and not opener.evaluate("btn=>btn===document.activeElement")
    step("fire('deleteChatMessage',game.messages.contents.pop());paint()")
    assert page.evaluate("nativeCalls") == 0

    def dimensions():
        step("")  # Let layout and the scheduled list refresh finish.
        return window.evaluate("""el => {
            const list = el.querySelector(".sw-list");
            return [el.offsetWidth, el.offsetHeight, list.clientWidth, list.clientHeight];
        }""")

    opener.dblclick()
    title = window.locator(".window-header span")
    for route in ("chat", "title", "rapid", "shortcut"):
        if route == "shortcut":
            # A user-resized frame must not snap back to the module defaults.
            window.evaluate("el => {el.style.width='428px'; el.style.height='396px'}")
        before = dimensions()
        assert before[:2] == ([428, 396] if route == "shortcut" else [360, 340]), before
        assert before[2] > 0 and before[3] > 0
        if route == "chat":
            page.get_by_role("button",name="Minimize").click()
        else:
            title.dblclick()
        collapsed = dimensions()
        assert page.locator(".sw-list").is_hidden(), (route, collapsed)
        assert collapsed[:2] == [200, 52], (route, collapsed)
        step(f"m.system.item.name='Mist Echo ({route})';fire('updateChatMessage',m)")
        if route == "title":
            title.dblclick()
        elif route == "rapid":
            # Trigger both clicks before the asynchronous host restore completes.
            step("""window.restoreQueue=[];
                const maximize=lastApp.maximize.bind(lastApp);
                lastApp.maximize=async () => {
                    await new Promise(resume => restoreQueue.push(resume));
                    return maximize();
                }""")
            opener.dblclick()
            print("RESTORE pending calls", page.evaluate("restoreQueue.length"))
            step("delete lastApp.maximize; restoreQueue.forEach(resume => resume()); delete window.restoreQueue")
        elif route == "shortcut":
            step("binding.onDown()")
        else:
            opener.click()
        restored = dimensions()
        print("RESTORE", route, before, "->", collapsed, "->", restored)
        assert restored == before, (route, before, restored)
        assert f"Mist Echo ({route})" in window.inner_text()
        if route != "title":
            assert page.locator(".sw-list:focus").count()==1
    step("m.system.item.name='Mist Echo';fire('updateChatMessage',m)")
    step("window.oldRow=document.querySelector('.sw-list .sw-row');fire('updateWorldTime');fire('updateActor')")
    assert page.evaluate("oldRow.isConnected")
    assert page.locator(".spell-watch-window").count()==1
    step("window.second=cast('cast2');fire('createChatMessage',second)")
    assert "Overlapping saves" in text()
    step("game.messages.contents.pop();fire('deleteChatMessage',second)")
    assert "Overlapping saves" not in text()
    # A usage card can be rejected after rendering but before insertion into chat.
    step("""window.rejected=cast('rejected');rejected.system.item.name='Rejected cast';
    window.pendingCard=document.createElement('article');
    pendingCard.innerHTML='<div class="message-content">Native card</div>';
    fire('createChatMessage',rejected);fire('dnd5e.renderChatMessage',rejected,pendingCard)""")
    assert page.evaluate("!pendingCard.isConnected && !!pendingCard.querySelector('.spell-watch-cz')")
    assert "Rejected cast" in window.inner_text()
    step("game.messages.contents.pop();fire('deleteChatMessage',rejected)")
    assert "Rejected cast" not in window.inner_text()
    step("document.body.append(pendingCard);fire('updateWorldTime')")
    assert "Rejected cast" not in window.inner_text() and "Mist Echo" in window.inner_text()
    assert page.evaluate("!pendingCard.querySelector('.spell-watch-cz')")
    assert page.evaluate("pendingCard.querySelector('.message-content').innerText")=="Native card"
    assert "Overlapping saves" not in text()
    step("pendingCard.remove()")
    # D&D can finish rendering a deleted message. A new document can reuse its ID.
    step("""window.late=cast('late');fire('createChatMessage',late);
    game.messages.contents.pop();fire('deleteChatMessage',late)""")
    step("""fire('dnd5e.renderChatMessage',late,pendingCard);
    document.body.append(pendingCard);fire('updateWorldTime')""")
    assert page.evaluate("!pendingCard.querySelector('.spell-watch-cz')")
    assert page.locator('.sw-list .sw-entry').count()==1 and "Overlapping saves" not in text()
    step("""window.recast=cast(late.id);fire('createChatMessage',recast);
    fire('dnd5e.renderChatMessage',recast,pendingCard);
    fire('dnd5e.renderChatMessage',recast,pendingCard);
    window.keptSummary=pendingCard.querySelector('.spell-watch-cz');
    fire('dnd5e.renderChatMessage',late,pendingCard);fire('updateWorldTime')""")
    assert page.evaluate("!!keptSummary && keptSummary.isConnected")
    assert page.evaluate("pendingCard.querySelectorAll('.spell-watch-cz').length") == 1
    assert page.locator('.sw-list .sw-entry').count()==2 and "Overlapping saves" in text()
    step("game.messages.contents.pop();fire('deleteChatMessage',recast);pendingCard.remove()")
    assert "Overlapping saves" not in text()
    step("""m.results.push({type:'save',author:owner,isContentVisible:true,visible:true,
    getAssociatedToken:()=>hero,rolls:[{total:14}]});fire('createChatMessage',m.results[0])""")
    assert "2 pending" in text() and "Rolled" in text()
    step("""Object.assign(records.hero,{saved:true,failedSave:false,saveTotal:14});
    Object.assign(records.npc,{saveTotal:9});
    Object.assign(records.friend,{saved:true,failedSave:false,saveTotal:17});
    m.system.midi.progress={savesResolved:true,effectsApplied:true};fire('updateChatMessage',m)""")
    assert "0 active" in text() and "Failure · 9" in text() and "Success · 14" in text()
    step("""npc.actor.effects.set('one',fx('Mist',m.uuid));
    npc.actor.effects.set('other',fx('Other cast','ChatMessage.cast2'));
    m.system.concentration='focus';hero.actor.effects.set('focus',fx('Focus',null));
    fire('createActiveEffect');fire('updateChatMessage',m)""")
    assert "1 active" in text() and "2 rounds" in text() and "Other" not in text()
    assert "Concentration" in text() and "end of round" in text()
    assert "Mist" in page.locator(".spell-watch-window").inner_text()
    if os.environ.get('PREVIEW'):
        page.screenshot(path=os.environ['PREVIEW'])
    step("Object.assign(npc.actor.effects.get('one').duration,{remaining:0,label:'0 rounds'});fire('updateCombat')")
    assert "1 active" in text() and "Until end of round" in text()
    step("npc.actor.effects.get('one').duration.expired=true;fire('combatRound')")
    assert "0 active" in text() and "Expired" in text()
    step("""npc.actor.effects.delete('one');hero.actor.effects.delete('focus');
    fire('deleteActiveEffect');fire('dnd5e.endConcentration')""")
    assert "Concentration · Ended" in text() and "Mist" not in text()
    assert "No pending saves" in page.locator(".spell-watch-window").inner_text()
    step("""m.system.concentration=null;hero.actor.effects.set('owner',fx('Fog cloak',m.uuid,
       {duration:{value:1,remaining:1,secondsRemaining:30,units:'minutes'}}));
    hero.actor.effects.set('hidden',fx('GM only',m.uuid,{isConcealed:true}));
    game.user=owner;fire('updateUser')""")
    scope=page.locator("body").inner_text()
    assert "Elin" in scope and "Fog cloak" in scope and "30 s" in scope
    for secret in ['Scout','Guard','GM only','Failure','Success','14','17','· 9','3 pending']:
        assert secret not in scope,scope
    for remaining in [10, 1]:
        step(f"hero.actor.effects.get('owner').duration.secondsRemaining={remaining};fire('updateWorldTime')")
        assert f"{remaining} s" in text() and "30 s" not in text()
        assert page.locator(".sw-list .sw-effect").inner_text() == f"Fog cloak · {remaining} s"
    step("Object.assign(hero.actor.effects.get('owner').duration,{remaining:0,secondsRemaining:0,expired:true});fire('updateWorldTime')")
    assert "Expired" in text() and "0 active" in text()
    assert "Fog cloak" not in window.inner_text()
    step("Object.assign(hero.actor.effects.get('owner').duration,{remaining:1,secondsRemaining:30,expired:false});"
         "hero.actor.effects.get('owner').isSuppressed=true;fire('updateActor')")
    assert "Suppressed" in text() and "0 active" in text()
    step("hero.actor.effects.get('owner').name='<b>Text</b>';fire('updateActiveEffect')")
    assert "<b>Text</b>" in text()
    step("hero.actor.isOwner=false;fire('updateActor')")
    assert not text() and "Elin" not in page.locator(".spell-watch-window").inner_text()
    step("hero.actor.isOwner=true;m.blind=true;fire('updateChatMessage',m)")
    assert not text()
    step("m.blind=false;m.isContentVisible=false;fire('updateChatMessage',m)")
    assert not text()
    step("m.isContentVisible=true;m.system.concealed=true;fire('updateChatMessage',m)")
    assert not text()
    step("m.system.concealed=false;game.user=gm;m.system.targets=[];m.system.midi.records={};paint()")
    assert "No targets recorded" in text()
    step("m.system.targets=[{token:npc.uuid,actor:'Actor.different'}];fire('updateToken')")
    assert "Target missing" in text() and "Guard" not in text()
    step("binding.onDown()")
    assert not page.locator('.spell-watch-window').count()
    for i in range(3):
        step("binding.onDown()")
        assert window.count()==1
        page.get_by_role("button",name="Close").click()
        assert not window.count() and page.evaluate("!lastApp.list && !lastApp.trigger")
    assert page.evaluate("hookCount()")==count
    assert page.evaluate('nativeCalls')==0
    page.locator('#native').click()
    assert page.evaluate('nativeCalls')==1
    step("game.messages.contents=[];fire('deleteChatMessage',m)")
    assert page.locator('main .spell-watch-cz').count()==0

    # Same spell, two overlapping native target lists. Deliver both saves before a refresh.
    step("""window.early = cast('early'); window.later = cast('later');
        delete early.system.midi; delete later.system.midi;
        early.system.targets.pop(); later.system.targets.shift();
        fire('dnd5e.renderChatMessage', early, document.getElementById('card'))""")
    opener.click()
    page.get_by_role("button",name="Minimize").click()
    step("""const fail = (card, token, name) => {
            const result = {id:'save-' + card.id, type:'save', author:gm, visible:true, isContentVisible:true,
                getAssociatedToken:()=>token, rolls:[{isFailure:true, total:9}]};
            card.results.push(result);
            fire('createChatMessage', result);
            const effect = fx(name, card.uuid);
            token.actor.effects.set(card.id, effect);
            fire('createActiveEffect', effect);
        };
        fail(later, ally, 'Cobalt');
        fail(early, npc, 'Amber')""")
    opener.click()

    def native_rows():
        # Identify each cast by its targets, even if the chat card remounts.
        return window.evaluate("""el => Array.from(el.querySelectorAll('.sw-entry'), entry =>
            Object.fromEntries(Array.from(entry.querySelectorAll('.sw-row'), row =>
                [row.querySelector('.sw-name').innerText, row.innerText])))""")

    rows = native_rows()
    assert len(rows) == 2
    first = next(r for r in rows if "Elin" in r)
    second = next(r for r in rows if "Scout" in r)
    assert set(first) == {"Elin","Guard"} and set(second) == {"Guard","Scout"}
    assert "Failure" in first["Guard"] and "Amber" in first["Guard"] and "Pending" in first["Elin"]
    assert "Failure" in second["Scout"] and "Cobalt" in second["Scout"] and "Pending" in second["Guard"]
    assert "Amber" not in second["Guard"] and "Cobalt" not in text()

    step("""const effect = npc.actor.effects.get(early.id);
        effect.duration.expired = true; fire('updateActiveEffect', effect)""")
    assert "0 active" in text() and "Expired" in text()
    step("""fire('createChatMessage', early.results[0]);
        fire('dnd5e.renderChatMessage', early, document.getElementById('card'))""")
    page.evaluate("lastApp.render().then(() => true)")
    rows = native_rows()
    assert len(rows) == 2 and second in rows
    assert "Expired" in next(r for r in rows if "Elin" in r)["Guard"]
    assert "0 active" in text() and "Multiple rolls" not in text()
    assert page.evaluate("early.results.length === 1 && later.results.length === 1")

    # A distinct late roll can change the roll label, never recreate a deleted effect.
    step("""const effect = npc.actor.effects.get(early.id);
        npc.actor.effects.delete(early.id); fire('deleteActiveEffect', effect)""")
    step("""const repeat = {...early.results[0], id:'repeat'};
        early.results.push(repeat); fire('createChatMessage', repeat)""")
    rows = native_rows()
    assert len(rows) == 2 and second in rows
    assert "Multiple rolls" in next(r for r in rows if "Elin" in r)["Guard"]
    assert "Amber" not in window.inner_text() and "0 active" in text()
    assert page.evaluate("nativeCalls === 1 && !npc.actor.effects.has(early.id)")
    print('PASS native save isolation, window restore, expiry and late duplicate')

    # The player's first render after reload already has the resolved save and expired effect.
    page.reload()
    load_fixture()
    step("""game.user=owner; delete m.system.midi;
        m.results.push({type:'save',author:owner,visible:true,isContentVisible:true,
            getAssociatedToken:()=>hero,rolls:[{total:9,isFailure:true}]});
        hero.actor.effects.set('spent',fx('Spent',m.uuid,{active:false,
            duration:{value:1,units:'minutes',remaining:0,secondsRemaining:0,expired:true}}));
        fire('init'); paint(); fire('ready')""")
    assert "Spent · Expired" in text() and "0 active" in text(), text()
    opener.press("Enter")
    assert "No pending saves" in window.inner_text() and not window.locator(".sw-entry").count()

    # Only deleteCombat announces the new prepared time. Rounds also expose seconds.
    def check_durations(ward):
        for view in (page.locator("main .spell-watch-cz"), window.locator(".sw-list")):
            rows = view.evaluate("el => Array.from(el.querySelectorAll('.sw-effect'), row => row.innerText)")
            assert sorted(" ".join(row.split()) for row in rows) == [
                "Pulse · 2 rounds · end of round", "Spent · Expired", "Ward · " + ward], rows
            assert "2 active" in view.inner_text(), view.inner_text()

    step("""game.combat={started:true,round:4,turn:1}; hero.actor.inCombat=true;
        hero.actor.effects.set('ward',fx('Ward',m.uuid,{duration:{value:1,units:'minutes',
            remaining:1,secondsRemaining:42,expiry:'turnStart',expired:false}}));
        hero.actor.effects.set('pulse',fx('Pulse',m.uuid,{duration:{value:3,units:'rounds',
            remaining:2,secondsRemaining:12,expiry:'roundEnd',expired:false}}));
        fire('createActiveEffect',hero.actor.effects.get('ward'))""")
    check_durations("42 s · start of turn")
    step("""const combat=game.combat; game.combat=null; hero.actor.inCombat=false;
        hero.actor.effects.get('ward').duration.secondsRemaining=37; fire('deleteCombat',combat)""")
    check_durations("37 s · start of turn")
    step("""Object.assign(hero.actor.effects.get('ward').duration,{remaining:0,secondsRemaining:0});
        fire('updateWorldTime')""")
    check_durations("Until start of turn")
    assert page.evaluate("nativeCalls === 0 && hero.actor.effects.get('ward').duration.expired === false")
    print('PASS restored expiry, mixed durations on combat exit and pending turn boundary')

    print('PASS manifest, hooks, UI, concurrent casts, permissions, time, expiry, concentration, privacy, keyboard, focus, window lifecycle and native control')
    chrome.close()
