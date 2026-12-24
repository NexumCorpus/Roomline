'use strict';
// Offline scope and bounded timing metadata contract. No audio, Discord, Dot
// API, storage, capture, output filtering or native voice identity inference.
const MODES=new Set(['private-owner','private-consented-group','public-exact-roster']);
const validId=x=>typeof x==='string'&&/^\d{17,20}$/.test(x);
const same=(a,b)=>Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&new Set(a).size===a.length&&b.every(x=>a.includes(x));
const KNOWN=new Set(['current-shared-utterance','safe-public','private-owner-current-request','private-history','private-file','unknown']);
class AudienceSession {
  constructor({owner,bot,clock=()=>performance.now(),maxAgeMs=120000}){
    if(!validId(owner)||!validId(bot)||owner===bot||!Number.isFinite(maxAgeMs)||maxAgeMs<=0||maxAgeMs>120000)throw Error('invalid configuration');
    Object.assign(this,{owner,bot,clock,maxAgeMs,epoch:0,current:null,lastCallTag:null,lastStop:null,seenCallTags:new Set()});
  }
  ownerControl(x){return x?.controller===this.owner&&x?.source==='owner-local-control';}
  // Every stop clears authority; caller must actually stop/flush playback
  // before presenting fresh-call and prior-flush attestations.
  stop(reason='stop'){
    const old=this.current;if(old)this.lastCallTag=old.callTag;
    this.current=null;this.lastStop=reason;this.epoch++;
    return {epoch:this.epoch,flushRequired:!!old};
  }
  arm(x){
    if(!this.ownerControl(x))return false;
    // Never silently switch an active native call's audience.
    if(this.current){this.stop('attempted active switch');return false;}
    if(!MODES.has(x.mode)||!validId(x.guild)||!validId(x.room)||typeof x.callTag!=='string'||x.callTag.length<16||this.seenCallTags.has(x.callTag)||this.seenCallTags.size>=64||x.freshCallConfirmed!==true||x.priorTransportFlushed!==true||x.audiencePreambleConfirmed!==true||x.routesVerified!==true||!Array.isArray(x.participants)||!x.participants.includes(this.owner)||x.participants.includes(this.bot)||x.participants.some(y=>!validId(y))||new Set(x.participants).size!==x.participants.length||!same(x.participants,x.explicitOptIns)||!same(x.roster,[...x.participants,this.bot])||!Number.isFinite(x.expiresAt)||x.expiresAt<=this.clock()||x.expiresAt>this.clock()+this.maxAgeMs)return false;
    const shared=x.mode!=='private-owner';
    if(shared!== (x.participants.length>1))return false;
    if(x.mode==='private-owner'&&x.privateRoomVerified!==true)return false;
    if(x.mode==='private-consented-group'&&(x.privateRoomVerified!==true||x.ownerShareConfirmed!==true))return false;
    if(x.mode==='public-exact-roster'&&(x.publicRoomConfirmed!==true||x.publicJoinRiskAcknowledged!==true||x.ownerShareConfirmed!==true))return false;
    this.epoch++;
    this.seenCallTags.add(x.callTag);this.current={mode:x.mode,guild:x.guild,room:x.room,participants:[...x.participants],roster:[...x.roster],callTag:x.callTag,expiresAt:x.expiresAt,epoch:this.epoch,shared};
    return true;
  }
  live(epoch=this.epoch){
    if(!this.current)return false;
    if(this.clock()>=this.current.expiresAt){this.stop('expired');return false;}
    return this.current.epoch===epoch;
  }
  rosterChanged({epoch,guild,room,roster,transportReady,nativeCallReady}){
    if(!this.live(epoch))return false;
    const c=this.current;
    if(c.guild!==guild||c.room!==room||!same(c.roster,roster)||transportReady!==true||nativeCallReady!==true){this.stop('audience changed');return false;}
    return true;
  }
  withdraw({epoch,account}){
    if(this.live(epoch)&&this.current.participants.includes(account)){this.stop('consent withdrawn');return true;}
    return false;
  }
  // Authority for *one response* only. This is a scope check, not permission
  // to fetch private files, disclose secrets, or act on another person's behalf.
  response({epoch,callTag,room,roster,sources,requestedBy,privateAccessAuthorized=false}={}){
    const deny=reason=>({allow:false,reason,action:'do not retrieve or speak private material; if needed route to verified private owner conversation'});
    if(!this.live(epoch))return deny('unknown/stale audience');
    const c=this.current;
    if(callTag!==c.callTag||room!==c.room||!same(roster,c.roster))return deny('destination mismatch');
    if(!Array.isArray(sources)||!sources.length||sources.some(k=>!KNOWN.has(k)||k==='unknown'))return deny('source scope unknown');
    if(requestedBy!==undefined&&!c.participants.includes(requestedBy))return deny('request source not in audience');
    if(c.shared){
      // No inherited private context splicing in either private group or public.
      if(sources.some(k=>!['current-shared-utterance','safe-public'].includes(k)))return deny('private material excluded from shared call');
      return {allow:true,scope:'shared current dialogue/public-safe only',note:'account speaker identity may still be unresolved; do not attribute by timestamp or voice guess'};
    }
    if(sources.some(k=>['private-history','private-file','private-owner-current-request'].includes(k))&&(requestedBy!==this.owner||privateAccessAuthorized!==true))return deny('private task permissions unresolved');
    return {allow:true,scope:'verified private owner audience; normal task permissions still apply'};
  }
  handoff({epoch,callTag,room,rootAddressed,speakerMatch}={}){
    if(!rootAddressed||!this.live(epoch)||callTag!==this.current.callTag||room!==this.current.room)return {scope:'unresolved',allowPrivate:false};
    // speakerMatch can only report a calibrated transport account, not a
    // claim that the native model identified the human.
    const c=this.current;let accountRole='unassigned';
    if(speakerMatch?.status==='matched-transport-account'&&speakerMatch.audienceEpoch===epoch&&speakerMatch.callTag===callTag&&c.participants.includes(speakerMatch.sourceAccountId))accountRole=speakerMatch.sourceAccountId===this.owner?'owner':'guest';
    return {scope:c.shared?'shared-current-only':'private-owner',allowPrivate:false,privateAudienceEligible:!c.shared,transportRole:accountRole,epoch:c.epoch,room:c.room};
  }
  snapshot(){
    if(!this.live())return {active:false,epoch:this.epoch,scope:'unresolved'};
    const c=this.current;return {active:true,epoch:c.epoch,mode:c.mode,callTag:c.callTag,room:c.room,roster:[...c.roster],expiresAt:c.expiresAt,scope:c.shared?'shared-current-only':'private-owner'};
  }
}
// Fixed histogram; no individual frame receipts, content or raw audio.
// Compute transport queue wait only: source receipt -> accepted delivery,
// not native perception, model response, or heard round-trip latency.
class DelaySummary {
  constructor(){this.limits=[5,10,20,40,80,120,160,250];this.bins=Array(9).fill(0);this.count=0;this.max=0;this.invalid=0;}
  record(receivedAt,deliveryAt){
    if(!Number.isFinite(receivedAt)||!Number.isFinite(deliveryAt)||deliveryAt<receivedAt){this.invalid++;return false;}
    const delta=deliveryAt-receivedAt,i=this.limits.findIndex(x=>delta<=x);this.bins[i<0?this.bins.length-1:i]++;this.count++;this.max=Math.max(this.max,delta);return true;
  }
  quantileUpper(q){
    if(!this.count)return null;
    const target=Math.ceil(this.count*q);let cumulative=0;
    for(let i=0;i<this.bins.length;i++){cumulative+=this.bins[i];if(cumulative>=target)return i===this.bins.length-1?this.max:this.limits[i];}
    return null;
  }
  snapshot(){return {scope:'local receipt-to-delivery queue wait only',count:this.count,invalid:this.invalid,p50UpperMs:this.quantileUpper(.5),p95UpperMs:this.quantileUpper(.95),maxMs:this.max};}
  clear(){this.bins.fill(0);this.count=this.max=this.invalid=0;}
}
module.exports={AudienceSession,DelaySummary};

