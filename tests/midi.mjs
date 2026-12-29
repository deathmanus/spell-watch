/** Run: node tests/midi.mjs, neighboring ../ref/ contains public source trees.
 * Synthetic inputs only. No Foundry runtime, DAE storage, server, socket, or compendia.
 * Executes unedited method bodies at the pinned versions. Stubbed APIs below.
 */
import vm from 'node:vm';
import {join} from 'node:path';
import {stripTypeScriptTypes} from 'node:module';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const source=p=>readFileSync(join(process.env.REF_DIR ?? '../ref', p),'utf8');
const read=p=>source('midi-qol-14.7.5/src/module/'+p+'.ts');
const wf=read('Workflow');
function segment(s,start,end){
  const i=s.indexOf(start); assert(i>=0,start);
  const j=s.indexOf(end,i+start.length); assert(j>i,end);
  return s.slice(i,j+end.length);
}
const fn=(file,n)=>segment(read(file),'export function '+n+'(','\n}').replace(/^export /,'');
const method=n=>segment(wf,'\n  '+n+'(','\n  }\n');
const funcs=[
 ...['dnd5eRollType','rollAnswersRequest','isDnd5eRollMessage','playerFor','playerForActor','requestPCSave'].map(n=>fn('utils',n)),
 fn('GMAction','preferredActiveGM'),fn('settings','shouldDisplaySaveDC'),
 ...['saveDisplayMode','challengeVisible','challengeVisibleToPlayers','canSeeSaveResult','canSeePlayerOutcome','saveDetail'].map(n=>fn('lib/saveVisibility',n))
];
const methods=['async WorkflowState_ApplyDynamicEffects','effectTargetsSelected','async effectsMatchTargets','async effectsSelectTargets','async effectsMayApply','async effectsResolve','effectsApplicationData','async applyTargetEffects','async applySelfEffects','async applyCESelfEffect','async processTargetSaveResult','updateSaveFailSets','protected determineTargetRollSettings','createPlayerChatSaveRequest','queueTargetSaveRollRequest','processSaveRoll'].map(method);
const rollButton=segment(read('activities/SaveActivity'),'    static async #rollSave(','\n    }');
const targetGetter=segment(source('dnd5e-release-6.1.2/module/data/chat-message/usage-message-data.mjs'),'  get evaluatedTargets()','\n  }');
const src=[
 read('lib/tokenDocumentSet').replace(/^import .*$/gm,'').replace(/^export /gm,''),
 ...funcs, 'class Workflow {', ...methods, '}',
 'class Button {',rollButton, 'static get handler(){return this.#rollSave;} }',
 'class Usage {',targetGetter,'}',
 'Number.isNumeric = n => Number.isFinite(n);',
 '({Workflow,Button,Usage,TokenDocumentSet,canSeePlayerOutcome,canSeeSaveResult,saveDetail})'
].join('\n');
class Actor {
  constructor(id,owner){this.id=this.name=id;this.uuid='Actor.'+id;this.hasPlayerOwner=!!owner;this.ownership={default:0,...(owner?{[owner.id]:3}:{})};}
  testUserPermission(user){return user.isGM||this.ownership[user.id]===3}
  async rollSavingThrow(cfg,dialog,message){
    rolls.push({actor:this.id,ability:cfg.ability,dc:cfg.target,mode:message.rollMode,speaker:message.data.speaker,origin:message.data.system.origin,uuid:message.data.flags['midi-qol'].targetUuid});
  }
}
class TokenDocument {
  constructor(id,owner,isLinked){this.actor=new Actor(id,owner);this.uuid='Scene.demo.Token.'+id;this.id=id;this.isLinked=isLinked;}
  get isOwner(){return this.actor.testUserPermission(game.user)}
}
class D20Roll {constructor(total){this.total=total;this.options={target:14}}}
const GM={id:'gm',active:true,isGM:true}, player={id:'player',active:true,isGM:false};
const users=Object.assign([GM,player],{players:[player],activeGM:GM}),game={users,user:player};
const hero=new TokenDocument('hero',player,true), npc=new TokenDocument('npc',null,false), linked=new TokenDocument('linked',null,true);
player.character=hero.actor;
const tokens=[hero,npc,linked];
const configSettings={autoItemEffects:'applyNoButton',autoCEEffects:'none',autoCheckSaves:'allNoRoll',playerRollSaves:'chat',rollNPCLinkedSaves:'none',rollNPCSaves:'none',playerSaveTimeout:0};
let visibility='none';
const rolls=[],calls=[],whispers=[];
const ctx=vm.createContext({
 Actor,TokenDocument,game,configSettings,clearTimeout,debugEnabled:0,
 foundry:{canvas:{placeables:{Token:class{}}},utils:{
  getProperty:(o,path)=>path.split('.').reduce((a,k)=>a?.[k],o),
  setProperty:(o,path,v)=>{const a=path.split('.'),key=a.pop();a.reduce((obj,k)=>obj[k]??={},o)[key]=v;}
 }},
 canvas:{scene:{id:'demo'},tokens:{controlled:[]}},
 TargetsField:{resolve:desc=>({token:{document:tokens.find(t=>t.uuid===desc.token)}})},
 CONST:{DOCUMENT_OWNERSHIP_LEVELS:{OWNER:3,INHERIT:-1}},CONFIG:{Dice:{BasicRoll:D20Roll}},MODULE_ID:'midi-qol',
 GameSystemConfig:{abilities:{wis:{label:'Wisdom'}}},i18n:x=>x,
 safeGetGameSetting:(id,key)=>id==='dnd5e'?visibility:'public',
 ChatMessage:{create:async d=>{whispers.push(d);return d;}},
 DAE:{doActivityEffects:async(a,enabled,targets,uuids,data)=>calls.push({token:targets[0].uuid,uuids:[...uuids],card:data.itemCardUuid,conc:data.concentrationUuid})},
 installedModules:new Map([['dae',true]]),getTokenDocument:t=>t, getOrCreateTokenForActor:()=>null,
 speakerFor:({token})=>({token:token?.id}),activityBonusRoll:()=>null,
 checkRule:()=>false,TOTAL_COVER:999,expireMyEffects(){},getCEEffectByName:()=>null,isActivityType:()=>false,
});
const api=vm.runInContext(stripTypeScriptTypes(src),ctx,{timeout:2500});
const {Workflow,Button,Usage,TokenDocumentSet:SetT}=api;
Workflow.findWorkflow=()=>undefined;
const profile=(onSave=false,transfer=false)=>({onSave,getEffect:async()=>({uuid:'Item.spell.ActiveEffect.dusk',transfer})});
function cast(targets,profiles=[profile()],card='cast1'){
 const item={name:'Dusk'},activity={target:{affects:{type:'creature'}},item,save:{dc:{value:14}},effects:profiles};
 return Object.assign(new Workflow(),{item,activity,targets:new SetT(targets),hitTargets:new SetT(targets),hitTargetsEC:new SetT(),
  saves:new SetT(),failedSaves:new SetT(targets),templateUuids:[],workflowOptions:{noProvokeReaction:true},
  itemCardUuid:'ChatMessage.'+card,actor:{uuid:'Actor.caster',effects:new Map([['c',{uuid:'Actor.caster.ActiveEffect.c'}]])},concentrationId:'c',
  saveRequests:{},saveRequestKinds:{},saveTimeouts:{},getFriendlyTargetRoll:()=>undefined,
  updateAdvantageTrackingFromRoll(){},determineCriticalOrFumble:()=>({isFumble:false,isCritical:false}),checkSculptOrCarefulSpells:()=>false,
  checkSuperSaver:()=>false,checkSemiSuperSaver:()=>false,applyConcentrationSaveBonus:()=>undefined,
  buildSaveDisplayEntry(){},expireTargetEffects(){},applyActivityStatuses(){},createStandardSaveRoll:()=>Promise.resolve('automatic')
 });
}
const outcome=(w,t,n)=>w.processTargetSaveResult(t,[new D20Roll(n)],{rollType:'save',rollAbility:'wis',rollDC:14,D20Roll});
const request=(w,t)=>w.queueTargetSaveRollRequest({target:t,saveDetails:{rollDC:14},rollInfo:{type:'save',abilities:['wis'],skills:[],tools:[]},displayOptions:{},playerInfo:w.determineTargetRollSettings(t,'save',false),moduleFlags:{},moduleRequests:{}});
const message=(target,n,ability='wis',origin='cast1')=>({type:'save',speaker:{token:target.id},system:{ability,origin},rolls:[new D20Roll(n)]});
const system=Object.assign(new Usage(),{parent:{_targetState:{mode:'targeted',checked:new Map()}},targets:tokens.map(t=>({token:t.uuid}))});
const click=()=>Button.handler.call(w.activity,{type:'click'},{dataset:{ability:'wis',dc:'14'}},{id:'cast1',uuid:w.itemCardUuid,system});
const w=cast(tokens);
const qs=tokens.map(t=>request(w,t));
await Promise.all(qs.map(q=>q.requestCard));
assert.deepEqual(whispers.map(d=>d.whisper[0]),['player','gm','gm']);
assert(whispers.every(d=>!d.content.includes('DC')&&!d.content.includes('<button')));
console.log('PASS whispered reminder to owner / GM unlinked / GM linked; no DC with none; reminder has no button');
await click();
assert.deepEqual(rolls.map(x=>x.actor),['hero']);
assert.equal(rolls[0].origin,'cast1');assert.equal(rolls[0].uuid,hero.uuid);
game.user=GM;
system.parent._targetState.checked.set(hero.uuid,false);
await click();
assert.deepEqual(rolls.map(x=>[x.actor,x.ability,x.mode]),[['hero','wis','public'],['npc','wis','gm'],['linked','wis','gm']]);
console.log('PASS original SaveActivity.#rollSave + dnd5e evaluatedTargets routes owner, GM with PC unchecked, origin and UUID');
game.user=player;
w.processSaveRoll(message(hero,12,'str'));assert(w.saveRequests[hero.id]);
w.processSaveRoll(message(npc,9));w.processSaveRoll(message(npc,19));
w.processSaveRoll(message(hero,14));w.processSaveRoll(message(linked,17));
const results=await Promise.all(qs.map(q=>q.promise));
assert.deepEqual(results.map(r=>r.total),[14,9,17]);
await Promise.all(tokens.map((t,i)=>outcome(w,t,results[i].total)));
await w.WorkflowState_ApplyDynamicEffects();
assert.deepEqual(calls,[{token:npc.uuid,uuids:['Item.spell.ActiveEffect.dusk'],card:'ChatMessage.cast1',conc:'Actor.caster.ActiveEffect.c'}]);
console.log('PASS mismatched ability ignored, duplicate ignored by resolver; DC14 on 14/9/17 -> one DAE invocation, correct card and concentration',calls[0]);
for(const [label,lists,profiles,mode,expected] of [
 ['no target',[],[profile()],'applyNoButton',[]],
 ['success only',[14],[profile()],'applyNoButton',[]],
 ['failure only',[13],[profile()],'applyNoButton',['hero']],
 ['mixed',[12,14,9],[profile()],'applyNoButton',['hero','linked']],
 ['onSave means both',[13,14],[profile(true)],'applyNoButton',['hero','npc']],
 ['transfer ignored',[8],[profile(false,true)],'applyNoButton',[]],
 ['no profile',[7],[],'applyNoButton',[]],
 ['disabled',[4],[profile()],'off',[]]
]){
 calls.length=0;configSettings.autoItemEffects=mode;
 const x=cast(tokens.slice(0,lists.length),profiles);
 await Promise.all(lists.map((n,i)=>outcome(x,tokens[i],n)));
 await x.WorkflowState_ApplyDynamicEffects();
 assert.deepEqual(calls.map(c=>c.token.split('.').at(-1)),expected);
 console.log('PASS',label,expected);
}
for (const mode of ['whisper','gmOnly']){
 configSettings.autoCheckSaves=mode;
 assert(!api.canSeePlayerOutcome(npc.actor,hero.actor,player));assert(!api.canSeeSaveResult(hero.actor,false,player));assert(api.canSeeSaveResult(hero.actor,false,GM));
}
console.log('PASS Midi visibility functions GM-only/whisper hide outcome from players');
configSettings.autoCheckSaves='allNoRoll';visibility='player';
const one=cast([hero]),two=cast([hero],undefined,'cast2');
const q1=request(one,hero),q2=request(two,hero);
assert((await q1.requestCard).content.includes('DC 14'));
console.log('LIMIT challengeVisibility=player includes DC in reminder; use none to hide it');
const response=message(hero,10);
one.processSaveRoll(response);two.processSaveRoll(response);
assert(!one.saveRequests.hero && !two.saveRequests.hero);
assert.equal(await q1.promise,await q2.promise);
console.log('LIMIT same token/ability concurrently awaited by two workflows: one event matches both, despite differing origins');
system.parent._targetState.checked.clear();
rolls.length=0;
await Promise.all([click(),click()]);
assert.equal(rolls.length,2);
console.log('LIMIT raw handler invoked twice dispatches two rolls; outer UI guards not exercised');

// Exercise Midi's pre-use target guard with real branch conditions and no target auto-placement.
const guard=segment(read('activities/MidiActivityMixin'),'        let isEmanationTargeting = activityHasAutoPlaceTemplate(this)','        let tokenToUse:');
const guards=guard.slice(0,guard.lastIndexOf('let tokenToUse:'));
const validate=vm.runInContext(stripTypeScriptTypes(
  '(function(workflow) { const options={checkTargets:true};\n'+guards+'\n return true; })'
),Object.assign(ctx,{
 activityHasAutoPlaceTemplate:()=>false,activityHasEmanationNoTemplate:()=>false,
 activityHasAreaTarget:()=>false,isInCombat:()=>false,getSpeaker:()=>({}),
 activityHasScaledTargetCount:()=>false,i18nFormat:x=>x,ui:{notifications:{warn(){}}},
 removeWorkflow:()=>false
}));
configSettings.requiresTargets='always';
const activity={target:{affects:{type:'enemy',count:'2'}},hasSave:true};
for (const count of [0,1,2,3]) assert.equal(validate.call(activity,{targets:{count}}),count===1||count===2);
console.log('PASS Always + enemy max 2: 0/3 rejected, 1/2 accepted');
