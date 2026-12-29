"""Browser-button probe. No actual Foundry executable, services or game data."""
from pathlib import Path
from subprocess import run
from playwright.sync_api import sync_playwright
import os
base = Path(os.environ.get('REF_DIR', '../ref'))
dnd = base/'dnd5e-release-6.1.2/module'
midi = base/'midi-qol-14.7.5/src/module'
def segment(path,start,end):
    s=path.read_text()
    i=s.index(start)
    return s[i:s.index(end,i)+len(end)]
usage = dnd/'data/chat-message/usage-message-data.mjs'
handler=segment(midi/'activities/SaveActivity.ts','    static async #rollSave(','\n    }')
evals=segment(usage,'  get evaluatedTargets()','\n  }')
click=segment(usage,'  _onClickAction(','\n  }')
outer=segment(dnd/'documents/activity/mixin.mjs','    async onChatAction(','\n    }')
script = """
class Usage { %s
%s
}
class Activity {
%s
%s
metadata={usage:{actions:{rollSave:Activity.#rollSave}}};
#createActionActivity(){return this}
#consumeResource(){}
#refundResource(){}
#placeTemplate(){}
}
const Hooks={onError:(name,err)=>{throw err}};
const Workflow={findWorkflow:()=>undefined}, activityBonusRoll=()=>undefined;
const game={user:{isGM:false}}, configSettings={autoCheckSaves:'allNoRoll',playerRollSaves:'chat'};
const safeGetGameSetting=()=>'public', canvas={scene:{}}, speakerFor=({token})=>({token:token.id});
const foundry={canvas:{placeables:{Token:class{}}},utils:{setProperty:(obj,p,v)=>{
 const a=p.split('.'),key=a.pop();a.reduce((o,k)=>o[k]??={},obj)[key]=v;
}}};
window.calls=[];
class Actor{
 constructor(id){this.id=id}
 async rollSavingThrow(cfg,dialog,message){
   calls.push({speaker:message.data.speaker.token,ability:cfg.ability,origin:message.data.system.origin,mode:message.rollMode});
   if(!game.user.isGM) await new Promise(resolve=>window.releaseRoll=resolve);
 }
}
class TokenDocument {
 constructor(id){this.id=id;this.actor=new Actor(id);this.uuid='Scene.demo.Token.'+id}
 get isOwner(){return this.id==='hero'||game.user.isGM}
}
const targets=['hero','npcA','npcB'].map(id=>new TokenDocument(id));
const TargetsField={resolve:d=>({token:{document:targets.find(t=>t.uuid===d.token)}})};
const activity=new Activity();
const card={id:'cast1',uuid:'ChatMessage.cast1',getAssociatedActor:()=>null,getAssociatedActivity:()=>activity,_targetState:{mode:'targeted',checked:new Map()}};
card.system=Object.assign(new Usage(),{parent:card,targets:targets.map(t=>({token:t.uuid}))});
const btn=document.querySelector('button');
btn.addEventListener('click',event=>card.system._onClickAction(event,btn));
window.asGM=()=>{game.user.isGM=true;card._targetState.checked.set(targets[0].uuid,false)};
"""%(evals,click,outer,handler)
js=run(['node','-e',"process.stdout.write(require('node:module').stripTypeScriptTypes(require('fs').readFileSync(0,'utf-8')))"],input=script,capture_output=True,check=True,text=True).stdout
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=__import__('os').environ.get('CHROMIUM', '/usr/bin/chromium'),headless=True)
    page=browser.new_page()
    page.context.set_offline(True)
    errors=[]
    page.on('pageerror',lambda err:errors.append(str(err)))
    page.set_content('<button type="button" data-action="rollSave" data-dc="14" data-ability="wis"><span>Wisdom</span></button>')
    page.add_script_tag(content=js)
    assert not errors, errors
    button=page.get_by_role('button',name='Wisdom')
    button.dblclick(timeout=3000)
    assert not errors, errors
    assert button.is_disabled()
    assert page.evaluate('calls')==[dict(speaker='hero',ability='wis',origin='cast1',mode='public')], page.evaluate('calls')
    print('PASS Chromium double click -> 1 owner roll while dialog pending, button disabled')
    page.evaluate('releaseRoll()')
    assert not button.is_disabled()
    page.evaluate('asGM()')
    button.click()
    assert not errors, errors
    assert page.evaluate('calls.slice(1)')==[dict(speaker=id,ability='wis',origin='cast1',mode='gm') for id in ['npcA','npcB']]
    print('PASS after resolving, GM click -> both NPCs only when player token unchecked, private mode')
    browser.close()
