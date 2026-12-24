'use strict';
// Generic data-plane authority gate. All account/route/consent facts must be
// verified by the host integration. This module neither joins calls nor opens
// devices. It cannot itself verify consent from a boolean or read speech.
const MODES=new Set(['private-owner-duplex','private-group-duplex','public-group-duplex','private-owner-silent','public-owner-silent']);
const id=x=>typeof x==='string'&&/^\d{17,20}$/.test(x);
const ids=xs=>Array.isArray(xs)&&xs.every(id)&&new Set(xs).size===xs.length;
const same=(a,b)=>ids(a)&&ids(b)&&a.length===b.length&&b.every(x=>a.includes(x));
const routeLabel=x=>typeof x==='string'&&x.trim()===x&&x.length>0&&!/default|global|desktop|system[- ]?mix|loopback/i.test(x);
function routesValid(x,silent){
  if(!x||x.operatorVerified!==true)return false;
  const keys=silent?['nativeInput','transportOutput']:['nativeInput','transportOutput','nativeOutput','transportInput'];
  return Object.keys(x).length===keys.length+1&&keys.every(k=>routeLabel(x[k]))&&new Set(keys.map(k=>x[k])).size===keys.length;
}
class LinkGate {
  constructor({owner,bot,maxArmMs=120000,clock=()=>performance.now()}){
    if(!id(owner)||!id(bot)||owner===bot||!Number.isFinite(maxArmMs)||maxArmMs<=0||maxArmMs>120000)throw Error('invalid configuration');
    Object.assign(this,{owner,bot,maxArmMs,clock,epoch:0,current:null});
  }
  authority(x){return x?.controller===this.owner&&x?.source==='owner-local-control';}
  stop(){this.current=null;this.epoch++;}
  arm(x){
    if(!this.authority(x))return false;
    if(this.current){this.stop();return false;}
    if(!MODES.has(x.mode)||!id(x.guild)||!id(x.room)||!ids(x.humans)||!x.humans.includes(this.owner)||x.humans.includes(this.bot)||!same(x.roster,[...x.humans,this.bot])||x.nativeCallReady!==true||x.transportReady!==true||!Number.isFinite(x.expiresAt)||x.expiresAt<=this.clock()||x.expiresAt>this.clock()+this.maxArmMs)return false;
    const silent=x.mode.endsWith('-silent'),pub=x.mode.startsWith('public-'),group=x.mode.includes('-group-');
    if(!routesValid(x.routes,silent)||x.botSelfMuted!==silent||x.botSelfDeafened!==false)return false;
    if(pub?x.publicRoomVerified!==true:x.privateRoomVerified!==true)return false;
    if(!silent&&group!==(x.humans.length>1))return false;
    if(x.mode==='private-owner-silent'&&x.humans.length!==1)return false;
    if(silent){
      if(x.privateReplyRouteVerified!==true||!same(x.microphoneOptIns,[this.owner])||!same(x.listenerOptIns,[]))return false;
    }else{
      if(!same(x.microphoneOptIns,x.humans)||!same(x.listenerOptIns,x.humans))return false;
      if(group&&x.ownerShareConfirmed!==true)return false;
      if(pub&&x.publicJoinRiskAcknowledged!==true)return false;
    }
    const a={mode:x.mode,guild:x.guild,room:x.room,roster:[...x.roster],inputs:new Set(x.microphoneOptIns),silent,pub,expiresAt:x.expiresAt,routes:Object.freeze({...x.routes}),epoch:++this.epoch};this.current=a;return true;
  }
  live(epoch=this.epoch){
    if(!this.current)return false;if(this.clock()>=this.current.expiresAt){this.stop();return false;}return this.current.epoch===epoch;
  }
  update(x){
    if(!this.live(x.epoch))return false;const a=this.current;
    if(x.guild!==a.guild||x.room!==a.room||!same(x.roster,a.roster)||x.transportReady!==true||x.nativeCallReady!==true||x.routesVerified!==true||x.botSelfMuted!==a.silent||x.botSelfDeafened!==false||(a.pub?x.publicRoomVerified!==true:x.privateRoomVerified!==true)){this.stop();return false;}return true;
  }
  withdraw({epoch,account}){
    if(this.live(epoch)&&this.current.roster.includes(account)&&account!==this.bot){this.stop();return true;}return false;
  }
  subscriptions(epoch=this.epoch){return this.live(epoch)?[...this.current.inputs]:[];}
  envelope(direction,source,endpoint){return {direction,source,endpoint,epoch:this.epoch};}
  permit(f){
    if(!f||!this.live(f.epoch))return false;const a=this.current;
    if(f.direction==='discord-to-native')return a.inputs.has(f.source)&&f.endpoint===a.routes.transportOutput;
    if(f.direction==='native-to-discord')return !a.silent&&f.source==='native-selected-output'&&f.endpoint===a.routes.transportInput;
    return false;
  }
  summary(){if(!this.live())return {active:false,epoch:this.epoch};const a=this.current;return {active:true,mode:a.mode,epoch:a.epoch,participants:a.roster.length-1,microphoneSubscriptions:a.inputs.size,outboundAllowed:!a.silent,expiresAt:a.expiresAt};}
}
module.exports={LinkGate,routesValid};
