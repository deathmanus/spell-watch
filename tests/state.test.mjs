import test from "node:test";
import assert from "node:assert/strict";
import {readdirSync} from "node:fs";
import manifest from "../module.json" with {type: "json"};
import "./i18n.mjs";
import {snapshot, markOverlaps} from "../state.mjs";

function setup() {
  const gm={isGM:true};
  const actor={uuid:"Actor.target",type:"character",effects:[],isOwner:true,testUserPermission:()=>true};
  const player={character:actor,id:"player"};
  const token={uuid:"Scene.demo.Token.target",actor,name:"Hal"};
  const msg={type:"usage",uuid:"ChatMessage.one",visible:true,isContentVisible:true,
    system:{activity:{type:"save"},targets:[{token:token.uuid,actor:actor.uuid}]},results:[],
    getAssociatedRolls(){return this.results;}};
  const fx={name:"Mist",active:true,duration:{expiry:"targetEnd",value:null},system:{origin:{message:msg.uuid}}};
  actor.effects.push(fx);
  return {actor,gm,player,token,msg,fx,view:(user=gm)=>snapshot(msg,user,uuid=>uuid===token.uuid?token:null)};
}

test("No profile guessed from the spell name, wrong card or disabled data",()=>{
  const {actor,fx,msg,view}=setup();
  actor.effects.push({...fx,system:{origin:{message:"ChatMessage.two"}},flags:{dae:{applicationData:{itemCardUuid:msg.uuid}}}});
  actor.effects.push({...fx,system:{},flags:{dae:{applicationData:{itemCardUuid:msg.uuid}}}});
  actor.effects.push({...fx,disabled:true},{...fx,isConcealed:true},{...fx,isSuppressed:true});
  assert.equal(view().active,2);
  assert.equal(view().rows[0].effects.length,4);
  assert.equal(view().rows[0].effects[0].note,"Until end of target’s next turn");
  msg.flags={"midi-qol":{undone:true}};
  assert.equal(view(),undefined);
});

test("Native public save, unrelated roll, duplicate, hidden result",()=>{
  const {msg,view,token,player}=setup();
  const roll={type:"save",author:player,getAssociatedToken:()=>token,visible:true,isContentVisible:true,rolls:[{isSuccess:true,total:19}]};
  msg.results=[{...roll,getAssociatedToken:()=>null},roll];
  assert.equal(view().rows[0].save.label,"Success");
  assert.equal(view(player).rows[0].save.label,"Rolled");
  msg.results.push(roll);
  assert(view().rows[0].save.repeat);
  roll.isContentVisible=false;
  assert.equal(view(player).pending,1);
});

test("Simultaneous saves are compared by token and ability without editing the messages",()=>{
  const {view,msg}=setup();
  const card=ability=>{
    msg.system.buttons=[{action:"rollSave",dataset:{ability}}];
    return view();
  };
  const a=card("wis"), b=card("con"), c=card("wis");
  const original=JSON.stringify(msg);
  markOverlaps([a,b,c]);
  assert(a.rows[0].overlap && c.rows[0].overlap && !b.rows[0].overlap);
  assert.equal(JSON.stringify(msg),original);
});

test("Zero rounds stays active until the expiry event",()=>{
  const {view,fx}=setup();
  fx.duration={remaining:0,value:0,units:"rounds",expiry:"roundEnd"};
  assert.equal(view().active,1);
  assert.equal(view().rows[0].effects[0].note,"Until end of round");
  fx.duration.expired=true;
  assert.equal(view().active,0);
  assert.equal(view().rows[0].effects[0].note,"Expired");
});

test("A player sees only their own assigned character, never a hidden token or a linked NPC",()=>{
  const {player,actor,token,view,msg}=setup();
  assert.equal(view(player).active,1);
  token.hidden=true;
  assert.equal(view(player),undefined);
  token.hidden=false;
  actor.type="npc";
  assert.equal(view(player),undefined);
  actor.type="character";
  msg.system.identified=false;
  assert.equal(view(player),undefined);
  msg.system.identified=true;
  player.character={uuid:"Actor.someoneelse"};
  assert.equal(view(player),undefined);
});

test("Spell Watch retains its installation ID and ships only the English dictionary",()=>{
  assert.equal(manifest.id,"spell-watch-cz");
  assert.equal(manifest.title,"Spell Watch");
  assert.deepEqual(manifest.languages,[{lang:"en",name:"English",path:"lang/en.json"}]);
  assert.deepEqual(readdirSync(new URL("../lang/",import.meta.url)).filter(file=>file.endsWith(".json")),["en.json"]);
  assert.equal(game.i18n.localize("SpellWatch.Title"),manifest.title);
});

test("World-time durations use prepared remaining time and ignore localized labels",()=>{
  const {fx,view}=setup();
  fx.duration={value:1,units:"minutes",remaining:1,secondsRemaining:60,
    get label(){throw new Error("Unexpected access to a localized Foundry duration label");}};
  const note=()=>view().rows[0].effects[0].note;
  assert.equal(note(),"1 min");
  fx.duration.remaining=0.75;
  fx.duration.secondsRemaining=45;
  assert.equal(note(),"45 s");
  delete fx.duration.remaining;
  assert.equal(note(),"45 s");
  delete fx.duration.secondsRemaining;
  assert.equal(note(),"Duration unavailable");
});

test("A minute effect shows precise seconds even when Foundry still reports one remaining minute",()=>{
  const {fx,view}=setup();
  fx.duration={value:1,units:"minutes",remaining:1,secondsRemaining:60};
  for (const [seconds, note] of [[60,"1 min"],[59,"59 s"],[30,"30 s"],[1,"1 s"]]) {
    fx.duration.secondsRemaining=seconds;
    const card=view();
    assert.equal(card.rows[0].effects[0].note,note);
    assert.equal(card.active,1);
  }
  fx.duration.remaining=0;
  fx.duration.secondsRemaining=0;
  assert.equal(view().active,1);
  assert.equal(view().rows[0].effects[0].note,"0 s");
  fx.duration.expired=true;
  assert.equal(view().active,0);
  assert.equal(view().rows[0].effects[0].note,"Expired");
});

test("Turns and rounds keep their own units, even when seconds are available",()=>{
  const {fx,view}=setup();
  for(const [units,remaining,expected] of [
    ["turns",1,"1 turn"],["turns",2,"2 turns"],
    ["rounds",1,"1 round"],["rounds",3,"3 rounds"]
  ]) {
    fx.duration={value:3,units,remaining,secondsRemaining:18,expiry:"turnStart"};
    assert.equal(view().rows[0].effects[0].note,expected+" · start of turn");
  }
});

test("Source names stay intact even when they look like translation keys",()=>{
  const {msg,token,fx,view}=setup();
  msg.system.item={name:"SpellWatch.Title"};
  token.name="SpellWatch.Success";
  fx.name="SpellWatch.Effect";
  const card=view();
  assert.equal(card.title,msg.system.item.name);
  assert.equal(card.rows[0].name,token.name);
  assert.equal(card.rows[0].effects[0].name,fx.name);
});

test("Private concentration data stays out of a player's readout",()=>{
  const {msg,actor,player,view}=setup();
  const focus={active:true,visible:false,duration:{value:1,units:"minutes",remaining:1}};
  msg.system.concentration="focus";
  msg.getAssociatedActor=()=>({...actor,effects:new Map([["focus",focus]])});
  assert.equal(view(player).concentration,undefined);
  focus.visible=true;
  focus.isConcealed=true;
  assert.equal(view(player).concentration,undefined);
  focus.isConcealed=false;
  assert.equal(view(player).concentration.note,"1 min");
});
