'use strict';
// Generic offline standing-consent + transition policy. Configured signatures
// attest external adapter claims; they do not authenticate a native call/person.
const crypto=require('node:crypto'),{canonical}=require('../collaboration/roomline_collaboration.cjs');
const SCHEMA='roomline.roaming-policy.v1',ENC='roomline.roaming-event.v1',DOMAIN='roomline-roaming-v1';
const ROLES={'standing-grant':'interaction-adapter','standing-revoke':'interaction-adapter','owner-room-disable':'owner-controller','owner-room-enable':'owner-controller','session-bound':'owner-controller','session-close':'transport-adapter','room-snapshot':'transport-adapter'};
const MAX=512,EVENT_AGE=30000,SNAPSHOT_AGE=3500,SESSION_MAX=115000;
const id=x=>typeof x==='string'&&/^\d{17,20}$/.test(x);
const token=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{8,128}$/.test(x);
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const time=x=>Number.isSafeInteger(x)&&x>0;
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const same=(a,b)=>Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&new Set(a).size===a.length&&new Set(b).size===b.length&&a.every(x=>b.includes(x));
const clone=o=>JSON.parse(JSON.stringify(o));
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const hash=o=>sha(canonical(o));
const one=(x,a)=>a.includes(x);
const choiceDirections=choice=>choice==='join'?['hear-dot','send-mic']:choice==='listen'?['hear-dot']:null;
class PolicyError extends Error{constructor(code){super(code);this.code=code;}}
const need=(x,code)=>{if(!x)throw new PolicyError(code);};
const denial=code=>({ok:false,code,canExecute:false,autoTransmit:false,autoJoin:false,autoDeliver:false,contextCarry:false,privateContentIncluded:false,mediaAuthorityGranted:false,liveIdentityVerified:false});
function normalize(config){
 need(exact(config,['schema','guild','owner','agent','agentBinding','app','noticeVersion','noticeDigest','panel','rooms','keys'])&&config.schema===SCHEMA&&[config.guild,config.owner,config.agent,config.app].every(id)&&new Set([config.guild,config.owner,config.agent]).size===3&&![config.guild,config.owner].includes(config.app)&&hex(config.agentBinding)&&token(config.noticeVersion)&&hex(config.noticeDigest)&&exact(config.panel,['channel','message'])&&[config.panel.channel,config.panel.message].every(id)&&config.panel.channel!==config.panel.message&&![config.guild,config.owner,config.agent,config.app].includes(config.panel.channel)&&![config.guild,config.owner,config.agent,config.app].includes(config.panel.message),'invalid-policy');
 need(Array.isArray(config.rooms)&&config.rooms.length>=2&&config.rooms.length<=16&&config.rooms.every(r=>exact(r,['room','audience'])&&id(r.room)&&one(r.audience,['private-owner','shared']))&&new Set(config.rooms.map(r=>r.room)).size===config.rooms.length,'invalid-rooms');
 need(config.rooms.every(r=>![config.guild,config.owner,config.agent,config.app,config.panel.channel,config.panel.message].includes(r.room)),'cross-role-room');
 need(Array.isArray(config.keys)&&config.keys.length===3,'invalid-keys');
 const keys=new Map(),fingerprints=new Set();
 const keyConfig=config.keys.map(k=>{
  need(exact(k,['keyId','role','publicKey'])&&token(k.keyId)&&Object.values(ROLES).includes(k.role)&&typeof k.publicKey==='string'&&k.publicKey.startsWith('-----BEGIN PUBLIC KEY-----')&&!k.publicKey.includes('PRIVATE KEY')&&!keys.has(k.keyId),'invalid-key');
  const pub=crypto.createPublicKey(k.publicKey);need(pub.asymmetricKeyType==='ed25519','invalid-key-type');const pem=pub.export({type:'spki',format:'pem'}).toString(),fingerprint=sha(pem);need(!fingerprints.has(fingerprint),'duplicate-key-material');fingerprints.add(fingerprint);keys.set(k.keyId,{role:k.role,publicKey:pub});
  return {keyId:k.keyId,role:k.role,publicKey:pem};
 }).sort((a,b)=>a.keyId.localeCompare(b.keyId));
 need(new Set(keyConfig.map(k=>k.role)).size===3,'attester-role-separation');
 const normalized={...clone(config),rooms:[...config.rooms].sort((a,b)=>a.room.localeCompare(b.room)),keys:keyConfig};
 return {config:normalized,keys,rooms:new Map(normalized.rooms.map(r=>[r.room,r])),policyDigest:hash(normalized)};
}
function genesis(policy){return {policyDigest:policy.policyDigest,seq:0,digest:hash({domain:'roomline-roaming-genesis-v1',policyDigest:policy.policyDigest})};}
function initializePolicy(config){return genesis(normalize(config));}
function bytes(kind,keyId,payload){need(Object.hasOwn(ROLES,kind)&&token(keyId),'invalid-event');const b=Buffer.from(canonical({domain:DOMAIN,kind,keyId,payload}),'utf8');need(b.length<=16384,'oversize-event');return b;}
function signEvent(kind,payload,keyId,privateKey){return {schema:ENC,kind,keyId,payload:clone(payload),signature:crypto.sign(null,bytes(kind,keyId,payload),privateKey).toString('base64url')};}
function verify(policy,env,now,age=null){
 need(exact(env,['schema','kind','keyId','payload','signature'])&&env.schema===ENC&&Object.hasOwn(ROLES,env.kind)&&token(env.keyId)&&typeof env.signature==='string'&&/^[-_A-Za-z0-9]{86}$/.test(env.signature),'invalid-envelope');
 const key=policy.keys.get(env.keyId),p=env.payload;
 need(key&&key.role===ROLES[env.kind]&&p&&token(p.eventId)&&time(p.issuedAt)&&p.issuedAt<=now&&(age===null||now-p.issuedAt<=age)&&p.guild===policy.config.guild,'wrong-attester-or-stale');
 need(crypto.verify(null,bytes(env.kind,env.keyId,p),key.publicKey,Buffer.from(env.signature,'base64url')),'invalid-signature');
 return p;
}
function activeStanding(state,account,room,now){
 const g=state.grants.get(account);
 if(!g)return {valid:false,reason:'no-explicit-standing-grant',directions:[]};
 if(g.revoked)return {valid:false,reason:'participant-withdrawn',directions:[]};
 if(g.expiresAt!==null&&now>=g.expiresAt)return {valid:false,reason:'standing-expired',directions:[]};
 if(!g.rooms.includes(room))return {valid:false,reason:'room-not-disclosed',directions:[]};
 return {valid:true,reason:'valid-standing-grant',directions:choiceDirections(g.choice),source:g.source};
}
function invalidateForAccount(state,account){for(const s of state.sessions.values())if(!s.closed&&s.participants.includes(account))s.revoked=true;}
function apply(policy,state,env,now,newEvent=false){
 need(env.kind!=='room-snapshot','snapshot-not-journal-event');const p=verify(policy,env,now,newEvent?EVENT_AGE:null),kind=env.kind,c=policy.config;
 const common=['eventId','issuedAt','guild','seq','previousDigest'];
 need(Number.isSafeInteger(p.seq)&&p.seq===state.checkpoint.seq+1&&p.previousDigest===state.checkpoint.digest&&p.issuedAt>=state.lastAt&&!state.events.has(p.eventId),'chain-or-event-replay');
 const matchAgent=()=>p.agent===c.agent&&p.agentBinding===c.agentBinding;
 const validAccount=a=>id(a)&&![c.guild,c.app,c.agent,c.panel.channel,c.panel.message,...policy.rooms.keys()].includes(a);
 if(kind==='standing-grant'){
  need(exact(p,[...common,'account','accountIsBot','agent','agentBinding','source','interactionRef','choice','reaction','rooms','noticeVersion','noticeDigest','panel','informed','expiresAt'])&&validAccount(p.account)&&p.accountIsBot===false&&matchAgent()&&one(p.source,['reaction','explicit'])&&token(p.interactionRef)&&!state.interactions.has(p.interactionRef)&&choiceDirections(p.choice)!==null&&p.reaction===(p.source==='reaction'?p.choice+'-consent':null)&&Array.isArray(p.rooms)&&p.rooms.length>0&&p.rooms.length<=policy.rooms.size&&new Set(p.rooms).size===p.rooms.length&&p.rooms.every(r=>policy.rooms.has(r))&&p.noticeVersion===c.noticeVersion&&p.noticeDigest===c.noticeDigest&&exact(p.panel,['channel','message'])&&p.panel.channel===c.panel.channel&&p.panel.message===c.panel.message&&p.informed===true&&(p.expiresAt===null||time(p.expiresAt)&&p.expiresAt>p.issuedAt),'invalid-standing-grant');
  if(state.grants.has(p.account))invalidateForAccount(state,p.account);
  state.interactions.add(p.interactionRef);state.grants.set(p.account,{...clone(p),revoked:false});
 }else if(kind==='standing-revoke'){
  // Either source withdraws the cross-source grant. A fresh explicit opt-in may
  // follow, but an old event or reaction-presence snapshot never revives it.
  need(exact(p,[...common,'account','accountIsBot','agent','agentBinding','source','interactionRef','panel','reaction'])&&validAccount(p.account)&&p.accountIsBot===false&&matchAgent()&&one(p.source,['reaction-remove','explicit-withdraw'])&&token(p.interactionRef)&&!state.interactions.has(p.interactionRef)&&(p.source==='reaction-remove'?exact(p.panel,['channel','message'])&&p.panel.channel===c.panel.channel&&p.panel.message===c.panel.message&&one(p.reaction,['join-consent','listen-consent']):p.panel===null&&p.reaction===null),'invalid-standing-revoke');
  state.interactions.add(p.interactionRef);state.grants.set(p.account,{revoked:true,source:p.source});invalidateForAccount(state,p.account);
 }else if(kind==='owner-room-disable'||kind==='owner-room-enable'){
  need(exact(p,[...common,'owner','agent','agentBinding','room'])&&p.owner===c.owner&&matchAgent()&&policy.rooms.has(p.room),'invalid-owner-room-control');
  const enabled=kind==='owner-room-enable';state.enabled.set(p.room,enabled);
  if(!enabled)for(const s of state.sessions.values())if(!s.closed&&s.room===p.room)s.revoked=true;
 }else if(kind==='session-bound'){
  need(exact(p,[...common,'owner','agent','agentBinding','room','sessionId','epoch','callBinding','routeFingerprint','mode','contextClass','participants','expiresAt','sourceEpoch'])&&p.owner===c.owner&&matchAgent()&&policy.rooms.has(p.room)&&state.enabled.get(p.room)===true&&[p.sessionId,p.epoch,p.callBinding].every(token)&&hex(p.routeFingerprint)&&one(p.mode,['duplex','owner-silent'])&&one(p.contextClass,['private-owner-only','public-approved'])&&Array.isArray(p.participants)&&p.participants.length>0&&p.participants.length<=16&&p.participants.every(validAccount)&&new Set(p.participants).size===p.participants.length&&p.participants.includes(c.owner)&&time(p.expiresAt)&&p.expiresAt>p.issuedAt&&p.expiresAt-p.issuedAt<=SESSION_MAX&&!state.sessions.has(p.epoch)&&!state.sessionIds.has(p.sessionId),'invalid-session-binding');
  if(policy.rooms.get(p.room).audience==='private-owner')need(same(p.participants,[c.owner]),'private-owner-exact-roster-required');
  const last=state.lastEpoch===null?null:state.sessions.get(state.lastEpoch);
  need(last===null?p.sourceEpoch===null:last.closed===true&&p.sourceEpoch===last.epoch,'old-session-not-closed-or-wrong-source');
  if(policy.rooms.get(p.room).audience==='shared'&&p.mode==='duplex')need(p.contextClass==='public-approved','private-context-cannot-enter-shared-room');
  if(last&&policy.rooms.get(last.room).audience==='private-owner'&&policy.rooms.get(p.room).audience==='shared')need(p.callBinding!==last.callBinding,'fresh-call-required-across-audience');
  if(p.mode==='duplex'){
   for(const a of p.participants)need(activeStanding(state,a,p.room,p.issuedAt).directions.includes('hear-dot'),'participant-listener-consent-required');
  }else need(activeStanding(state,c.owner,p.room,p.issuedAt).directions.includes('send-mic'),'owner-mic-consent-required');
  state.sessions.set(p.epoch,{...clone(p),closed:false,revoked:false});state.sessionIds.add(p.sessionId);state.lastEpoch=p.epoch;
 }else if(kind==='session-close'){
  need(exact(p,[...common,'agent','agentBinding','room','sessionId','epoch','callBinding','routeFingerprint','flushed','stopReason'])&&matchAgent()&&p.flushed===true&&one(p.stopReason,['room-transition','revoked','expiry','manual-stop','route-change','disconnect']),'invalid-session-close');
  const s=state.sessions.get(p.epoch);need(s&&!s.closed&&s.room===p.room&&s.sessionId===p.sessionId&&s.callBinding===p.callBinding&&s.routeFingerprint===p.routeFingerprint,'session-close-binding-mismatch');
  s.closed=true;s.closeIssuedAt=p.issuedAt;s.closeDigest=hash(env);
 }else throw new PolicyError('unknown-event');
 state.events.add(p.eventId);state.lastAt=p.issuedAt;state.checkpoint={policyDigest:policy.policyDigest,seq:p.seq,digest:hash(env)};
}
function internal(config,events,expectedCheckpoint,now){
 const policy=normalize(config);need(time(now)&&Array.isArray(events)&&events.length<=MAX,'journal-bound');
 const first=genesis(policy);need(exact(expectedCheckpoint,['policyDigest','seq','digest'])&&expectedCheckpoint.policyDigest===first.policyDigest&&Number.isSafeInteger(expectedCheckpoint.seq)&&expectedCheckpoint.seq>=0&&expectedCheckpoint.seq<=events.length&&hex(expectedCheckpoint.digest),'checkpoint-required-or-mismatch');
 const state={checkpoint:first,events:new Set(),interactions:new Set(),grants:new Map(),enabled:new Map([...policy.rooms.keys()].map(r=>[r,true])),sessions:new Map(),sessionIds:new Set(),lastEpoch:null,lastAt:0};
 if(expectedCheckpoint.seq===0)need(expectedCheckpoint.digest===first.digest,'checkpoint-mismatch');
 for(const e of events){apply(policy,state,e,now);if(state.checkpoint.seq===expectedCheckpoint.seq)need(state.checkpoint.digest===expectedCheckpoint.digest,'checkpoint-mismatch');}
 return {policy,state};
}
function replayPolicy(config,events,expectedCheckpoint,now){
 try{const {state}=internal(config,events,expectedCheckpoint,now);return {ok:true,checkpoint:clone(state.checkpoint),eventCount:state.events.size,standingCount:[...state.grants.values()].filter(g=>!g.revoked&&(g.expiresAt===null||now<g.expiresAt)).length,closedEpochCount:[...state.sessions.values()].filter(s=>s.closed).length,claimCeiling:'Signed adapter attestations and supplied external checkpoint only; no live identity, consent truth or media authority.'};}
 catch(e){return denial(e instanceof PolicyError?e.code:'verification-failed');}
}
function appendEvent(config,events,expectedCheckpoint,envelope,now){
 try{const {policy,state}=internal(config,events,expectedCheckpoint,now);need(events.length<MAX,'journal-capacity');apply(policy,state,envelope,now,true);return {ok:true,checkpoint:clone(state.checkpoint),event:clone(envelope),canExecute:false,autoJoin:false,autoTransmit:false};}
 catch(e){return denial(e instanceof PolicyError?e.code:'verification-failed');}
}
function standingStatus(config,events,expectedCheckpoint,account,room,now){
 try{const {policy,state}=internal(config,events,expectedCheckpoint,now);need(id(account)&&policy.rooms.has(room),'invalid-standing-query');const g=activeStanding(state,account,room,now),enabled=state.enabled.get(room)===true;
  return {ok:true,standingValid:g.valid,ownerRoomEnabled:enabled,reason:enabled?g.reason:'owner-room-disabled',participantReason:g.reason,ownerReason:enabled?'owner-room-enabled':'owner-room-disabled',directions:g.valid&&enabled?[...g.directions]:[],source:g.source||null,noPerCallHumanReclickRequired:g.valid&&enabled,requiresCurrentSessionPermit:true,canExecute:false,autoTransmit:false,autoJoin:false,mediaAuthorityGranted:false};
 }catch(e){return denial(e instanceof PolicyError?e.code:'verification-failed');}
}
function snapshot(policy,env,now){
 need(env?.kind==='room-snapshot','snapshot-required');const p=verify(policy,env,now,SNAPSHOT_AGE),c=policy.config;
 need(exact(p,['eventId','issuedAt','guild','agent','agentBinding','room','sessionId','epoch','callBinding','routeFingerprint','mode','phase','nativeCallReady','routeVerified','ownerPresent','participants','activeSpeaker','speakerVerified','overlap','uncertain','transportStopped','queuesFlushed','privateReplyRouteVerified','egressEnabled'])&&p.agent===c.agent&&p.agentBinding===c.agentBinding&&policy.rooms.has(p.room)&&[p.sessionId,p.epoch,p.callBinding].every(token)&&hex(p.routeFingerprint)&&one(p.mode,['duplex','owner-silent'])&&one(p.phase,['closed','prepared'])&&['nativeCallReady','routeVerified','ownerPresent','speakerVerified','overlap','uncertain','transportStopped','queuesFlushed','privateReplyRouteVerified','egressEnabled'].every(k=>typeof p[k]==='boolean')&&Array.isArray(p.participants)&&p.participants.length<=16&&new Set(p.participants).size===p.participants.length&&p.participants.every(id)&&(p.activeSpeaker===null||p.participants.includes(p.activeSpeaker)),'snapshot-shape');
 return p;
}
function bound(s,p){return s&&['room','sessionId','epoch','callBinding','routeFingerprint','mode'].every(k=>s[k]===p[k]);}
function planTransition(config,events,expectedCheckpoint,sourceEnvelope,targetEnvelope,now){
 try{
  const {policy,state}=internal(config,events,expectedCheckpoint,now),c=policy.config,from=snapshot(policy,sourceEnvelope,now),to=snapshot(policy,targetEnvelope,now);
  need(from.eventId!==to.eventId&&from.room!==to.room&&from.epoch!==to.epoch,'transition-identity-conflict');
  const source=state.sessions.get(from.epoch),target=state.sessions.get(to.epoch);
  need(bound(source,from)&&source.closed&&from.phase==='closed'&&from.issuedAt>=source.closeIssuedAt&&from.transportStopped&&from.queuesFlushed&&!from.egressEnabled&&from.activeSpeaker===null&&!from.speakerVerified&&!from.overlap&&!from.uncertain,'source-not-verified-stopped-and-flushed');
  need(bound(target,to)&&state.lastEpoch===target.epoch&&!target.closed&&!target.revoked&&target.sourceEpoch===source.epoch&&now<target.expiresAt&&to.issuedAt>=target.issuedAt&&to.phase==='prepared'&&to.nativeCallReady&&to.routeVerified&&to.ownerPresent&&to.transportStopped&&to.queuesFlushed&&!to.egressEnabled&&same(to.participants,target.participants)&&to.participants.includes(c.owner)&&state.enabled.get(to.room)===true,'target-session-or-machine-state-not-current');
  const fromAudience=policy.rooms.get(from.room).audience,toAudience=policy.rooms.get(to.room).audience;
  if(fromAudience==='private-owner'&&toAudience==='shared')need(target.callBinding!==source.callBinding&&(target.mode!=='duplex'||target.contextClass==='public-approved'),'private-context-cannot-roam');
  const eligible=[];
  if(target.mode==='duplex'){
   for(const a of to.participants){const g=activeStanding(state,a,to.room,now);need(g.valid&&g.directions.includes('hear-dot'),'target-listener-consent-not-current');if(g.directions.includes('send-mic'))eligible.push(a);}
  }else{need(to.privateReplyRouteVerified&&activeStanding(state,c.owner,to.room,now).directions.includes('send-mic'),'private-reply-or-owner-consent-not-current');eligible.push(c.owner);}
  need(!to.overlap&&!to.uncertain,'speaker-overlap-or-uncertain');
  if(to.activeSpeaker!==null)need(to.speakerVerified&&eligible.includes(to.activeSpeaker),'exact-speaker-or-mic-scope-not-current');
  else need(!to.speakerVerified,'speaker-binding-invalid');
  return {ok:true,status:'eligible_metadata_plan_only',sourceAudience:fromAudience,targetAudience:toAudience,mode:target.mode,participantCount:to.participants.length,potentialMicCount:eligible.length,activeSpeakerStatus:to.activeSpeaker===null?'unassigned-no-input':'adapter-attested-exact-consented-source',standingConsentReClickRequired:false,sourceStopAttested:true,targetSessionPermitAttested:true,contextCarry:false,privateContentIncluded:false,requiresFreshTransportAdmission:true,requiredSteps:['confirm-external-source-stop-and-flush','verify-current-owner-session-and-dedicated-route','recheck-exact-participants-consent-and-source','perform-separate-authorized-transport-admission','stop-on-revocation-or-state-change'],canExecute:false,autoTransmit:false,autoJoin:false,autoDeliver:false,mediaAuthorityGranted:false,liveIdentityVerified:false,claimCeiling:'Metadata-only transition plan from signed adapter attestations and independently retained journal prefix. No actual device, native call, participant identity, consent truth or live transport is verified. Never opens, transmits or moves a call.'};
 }catch(e){return denial(e instanceof PolicyError?e.code:'verification-failed');}
}
module.exports={initializePolicy,signEvent,replayPolicy,appendEvent,standingStatus,planTransition};
