"""Exercise the standalone preview, including the real Spell Watch renderer."""
from pathlib import Path
import os
import sys
from playwright.sync_api import sync_playwright

page_url = Path(sys.argv[1]).resolve().as_uri()
preview = os.environ.get("SNAPSHOTS")
# Check each painted text node against the nearest opaque fixture background.
layout = """() => {
  const failures = [];
  function luminance(rgb) {
    const [r,g,b] = rgb.match(/[0-9.]+/g).slice(0,3).map(n => n/255)
      .map(n => n <= 0.04045 ? n/12.92 : ((n+0.055)/1.055) ** 2.4);
    return 0.2126*r + 0.7152*g + 0.0722*b;
  }
  const elements = document.querySelectorAll("html,main,#card,.sw-surface,.sw-surface *,.application,.window-content");
  let min = 99;
  for (const el of elements) {
    if (!el.getClientRects().length || !el.clientWidth) continue;
    if (el.scrollWidth > el.clientWidth + 1) failures.push([el.className || el.tagName, el.scrollWidth, el.clientWidth]);
    if (!el.closest(".sw-surface")) continue;
    if (![...el.childNodes].some(n=>n.nodeType === Node.TEXT_NODE && n.textContent.trim())) continue;
    const front = luminance(getComputedStyle(el).color);
    let parent = el;
    while (getComputedStyle(parent).backgroundColor === "rgba(0, 0, 0, 0)") parent = parent.parentElement;
    const back = luminance(getComputedStyle(parent).backgroundColor);
    min = Math.min(min, (Math.max(front, back)+0.05)/(Math.min(front, back)+0.05));
  }
  return {failures, min};
}"""
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM","/usr/bin/chromium"),headless=True)
    for width in (1180,320):
        for theme in ("light","dark"):
            page = browser.new_page(viewport={"width":width,"height":780},offline=True)
            errors = []
            page.on("pageerror", lambda err: errors.append(str(err)))
            page.on("request",lambda req: errors.append(req.url) if req.url != page_url else None)
            page.set_default_timeout(3000)
            page.goto(page_url)
            page.select_option("#theme",theme)
            assert page.locator("html").get_attribute("lang")=="en"
            assert page.locator("html").get_attribute("class")=="theme-"+theme
            def wait():
                page.evaluate("()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))")
                assert not errors, errors
            ratios = []
            def check():
                wait()
                observed = page.evaluate(layout)
                assert not observed["failures"], (width,theme,observed)
                assert 4.5 <= observed["min"] < 99, observed
                ratios.append(observed["min"])
                assert "SpellWatch." not in page.locator("body").inner_text()
            def card():
                return page.locator(".spell-watch-cz").inner_text()
            check()
            assert "3 pending" in card() and "Pending · PC" in card()
            page.select_option("#viewer","pc")
            check()
            assert "Your save" in card()
            page.locator("#save").press("Enter")
            check()
            assert "Rolled" in card()
            page.select_option("#viewer","gm")
            check()
            assert "2 pending" in card()
            page.click("#save")
            check()
            assert all(label in card() for label in ("1 active","Failure · 9","Success · 14","Success · 17","2 rounds"))
            assert page.locator(".sw-row:has(.sw-effect)").count()==1
            assert "Guard" in page.locator(".sw-row:has(.sw-effect)").inner_text()
            assert "Mist" in page.locator(".sw-effect").inner_text()
            if preview:
                page.screenshot(path=str(Path(preview)/f"card-{theme}-{width}.png"), full_page=True)
            opener = page.get_by_role("button",name="Spell Watch",exact=True)
            opener.press("Enter")
            check()
            assert page.locator(".sw-list:focus").count()==1
            assert "Mist Echo" in page.locator(".sw-list").inner_text()
            assert page.locator(".sw-list").evaluate("el=>el.scrollHeight<=el.clientHeight+1")
            if preview:
                page.screenshot(path=str(Path(preview)/f"panel-{theme}-{width}.png"),full_page=True)
            page.select_option("#viewer","pc")
            check()
            scope = page.locator("body").inner_text().replace("2014","")
            assert "Elin" in scope and "Rolled" in scope
            assert not any(x in scope for x in ("Guard","Scout","Success","Failure","14","17","· 9","DC","2 rounds")),scope
            page.select_option("#viewer","gm")
            check()
            page.evaluate("()=>{npc.name='X'.repeat(130);npc.actor.effects.get('fog').name='Y'.repeat(145);m.system.item.name='Z'.repeat(120);fire('updateToken')}")
            check()
            assert page.locator(".sw-list").evaluate("el=>el.scrollHeight>el.clientHeight")
            page.locator(".sw-list").press("End")
            assert page.locator(".sw-list").evaluate("""el=>new Promise(resolve=>{
                let frames=0;
                function check() {
                    if (el.scrollTop>0 || ++frames>=90) resolve(el.scrollTop>0);
                    else requestAnimationFrame(check);
                }
                check();
            })""")
            page.locator(".sw-list").press("Escape")
            assert not page.locator(".sw-list").count()
            assert opener.evaluate("el=>el===document.activeElement")
            page.evaluate("()=>{npc.name='Guard';m.system.item.name='Mist Echo'}")
            page.click("#advance")
            check()
            assert "1 round" in card() and "2 rounds" not in card()
            page.click("#advance")
            check()
            assert "Concentration · Ended" in card() and "0 active" in card()
            assert not page.locator(".sw-effect").count()
            opener.click()
            check()
            assert "No pending saves" in page.locator(".sw-list").inner_text()
            page.get_by_role("button",name="Close",exact=True).click()
            page.click("#restart")
            check()
            assert "3 pending" in card()
            print(f"PASS demo {width}px {theme}, roles, phases, long text, focus, no horizontal overflow, minimum contrast {min(ratios):.2f} to 1")
            page.close()
    browser.close()
