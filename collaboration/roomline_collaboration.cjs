'use strict';
/* Roomline collaboration policy. Pure, offline, portable Node 18+.
 * Signatures authenticate a configured adapter's attestation ONLY. Trusted runtime
 * still must verify Discord interactions/native routing; this does not do that IO.
 */
const crypto=require('node:crypto');
const id=x=>typeof x==='string'&&/^\d{17,22}$/.test(x), token=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{8,128}$/.test(x), hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x), time=x=>Number.isSafeInteger(x)&&x>0, bool=x=>typeof x==='boolean';
const DAY30=30*86400000, HARD_MAX=900000, STATE_AGE=3500, EVENT_AGE=30000, FRAME_AGE=220, MAX_EVENTS=100000;
const ROLES={directory:'owner-controller',notice:'owner-controller',routing:'owner-controller','revoke-routing':'owner-controller',consent:'interaction-adapter',withdraw:'interaction-adapter',invitation:'interaction-adapter',state:'transport-adapter',floor:'transport-adapter','handoff-grant':'owner-controller'};
const same=(a,b)=>Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&new Set(a).size===a.length&&new Set(b).size===b.length&&a.every(x=>b.includes(x));
const exact=(o,keys)=>!!o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const freeze=o=>{if(o&&typeof o==='object'&&!Object.isFrozen(o)){Object.values(o).forEach(freeze);Object.freeze(o);}return o;};
const clone=o=>JSON.parse(JSON.stringify(o));
function canonical(o,depth=0){
 if(depth>12)throw Error('depth');
 if(o===null||typeof o==='boolean'||typeof o==='string')return JSON.stringify(o);
 if(typeof o==='number'&&Number.isFinite(o)&&Number.isSafeInteger(o))return JSON.stringify(o);
 if(Array.isArray(o)){if(o.length>128)throw Error('array bound');return '['+o.map(x=>canonical(x,depth+1)).join(',')+']';}
 if(o&&typeof o==='object'&&(Object.getPrototypeOf(o)===Object.prototype||Object.getPrototypeOf(o)===null)){const keys=Object.keys(o).sort();if(keys.length>64||keys.some(k=>['__proto__','prototype','constructor'].includes(k)))throw Error('key bound');return '{'+keys.map(k=>JSON.stringify(k)+':'+canonical(o[k],depth+1)).join(',')+'}';}
 throw Error('noncanonical value');
}
function signedBytes(kind,keyId,payload){const data=Buffer.from(canonical({domain:'roomline-collaboration-v1',kind,keyId,payload}),'utf8');if(data.length>16384)throw Error('event bound');return data;}
function signEnvelope(kind,keyId,payload,privateKey){if(!ROLES[kind]||!token(keyId))throw Error('invalid envelope');return {schema:1,kind,keyId,payload:clone(payload),signature:crypto.sign(null,signedBytes(kind,keyId,payload),privateKey).toString('base64url')};}
function verifyEnvelope(envelope,keys,kind,now,maxAge=EVENT_AGE){
 try{if(!exact(envelope,['schema','kind','keyId','payload','signature'])||envelope.schema!==1||envelope.kind!==kind||!token(envelope.keyId)||!time(now)||typeof envelope.signature!=='string'||!/^[-_A-Za-z0-9]{86}$/.test(envelope.signature))return null;
 const key=keys.get(envelope.keyId),p=envelope.payload;
 if(!key||key.role!==ROLES[kind]||!p||!token(p.eventId)||!time(p.issuedAt)||p.issuedAt>now||now-p.issuedAt>maxAge)return null;
 if(!crypto.verify(null,signedBytes(kind,envelope.keyId,p),key.publicKey,Buffer.from(envelope.signature,'base64url')))return null;return clone(p);
 }catch{return null;}
}
function entriesOK(xs){return Array.isArray(xs)&&xs.length>0&&xs.length<=32&&new Set(xs.map(x=>x?.dotId)).size===xs.length&&xs.every(x=>exact(x,['dotId','alias','identityBinding'])&&id(x.dotId)&&typeof x.alias==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,47}$/.test(x.alias)&&hash(x.identityBinding));}
function roomsOK(xs){return Array.isArray(xs)&&xs.length>0&&xs.length<=16&&new Set(xs.map(x=>x?.room)).size===xs.length&&xs.every(x=>exact(x,['room','audience','controlChannel','panelMessage'])&&id(x.room)&&id(x.controlChannel)&&id(x.panelMessage)&&['shared','private-owner'].includes(x.audience));}
function minimalAdvice(disposition,target,act,reason){return {disposition,audience:target,speechAct:act,reason,autoTransmit:false,requiresFreshAuthorization:true};}
class RoomlinePolicy{
 constructor({guild,owner,dotsRole,app,noticeVersion,noticeDigest,directoryVersion,dots,rooms,keys}){
  if(![guild,owner,dotsRole,app].every(id)||!token(noticeVersion)||!hash(noticeDigest)||!Number.isSafeInteger(directoryVersion)||directoryVersion<1||!entriesOK(dots)||!roomsOK(rooms)||!Array.isArray(keys)||!keys.length||keys.length>16)throw Error('invalid policy');
  this.guild=guild;this.owner=owner;this.dotsRole=dotsRole;this.app=app;this.noticeVersion=noticeVersion;this.noticeDigest=noticeDigest;this.directoryVersion=directoryVersion;this.dots=freeze(clone(dots));this.rooms=freeze(clone(rooms));this.keys=new Map();
  for(const k of keys){if(!k||!token(k.keyId)||!Object.values(ROLES).includes(k.role)||this.keys.has(k.keyId))throw Error('invalid attester');const publicKey=crypto.createPublicKey(k.publicKey);if(publicKey.asymmetricKeyType!=='ed25519')throw Error('Ed25519 required');this.keys.set(k.keyId,{role:k.role,publicKey});}
  this.grants=new Map();this.routes=new Map();this.seen=new Set();this.audit=[];this.revision=0;this.sessions=new WeakMap();this.usedSessions=new Set();this.activeRooms=new Map();this.activeDots=new Map();
 }
 entry(dot){return this.dots.find(d=>d.dotId===dot);}
 room(room){return this.rooms.find(r=>r.room===room);}
 key(account,room){return `${account}:${room}`;}
 routeKey(dot,room){return `${dot}:${room}`;}
 check(envelope,kind,now,age){const x=verifyEnvelope(envelope,this.keys,kind,now,age);return x&&x.guild===this.guild?x:null;}
 consume(p){if(this.seen.size>=MAX_EVENTS||this.seen.has(p.eventId))return false;this.seen.add(p.eventId);return true;}
 log(kind,p,extra={}){this.audit.push(freeze({kind,eventId:p.eventId,issuedAt:p.issuedAt,revision:++this.revision,...extra}));return this.revision;}
 invitation(envelope,now){const p=this.check(envelope,'invitation',now);if(!p||!exact(p,['eventId','issuedAt','guild','account','bot','roles','identityBinding'])||!id(p.account)||p.bot!==true||!Array.isArray(p.roles)||!p.roles.includes(this.dotsRole)||!hash(p.identityBinding))return {invited:false,presenceOnly:true,audioAuthorized:false,privateContextAuthorized:false};const d=this.entry(p.account);return {invited:true,knownDirectoryIdentity:!!d&&d.identityBinding===p.identityBinding,presenceOnly:true,audioAuthorized:false,privateContextAuthorized:false,claimCeiling:'signed member adapter attestation, not native Dot identity or audio consent'};}
 apply(envelope,now){const kind=envelope?.kind;if(!['directory','notice','routing','revoke-routing','consent','withdraw'].includes(kind))return null;const p=this.check(envelope,kind,now);if(!p)return null;
  if(kind==='directory'){
   if(!exact(p,['eventId','issuedAt','guild','owner','version','dots'])||p.owner!==this.owner||!Number.isSafeInteger(p.version)||p.version<=this.directoryVersion||!entriesOK(p.dots)||!this.consume(p))return null;
   this.directoryVersion=p.version;this.dots=freeze(clone(p.dots));this.log(kind,p,{directoryVersion:p.version,selectedDotIds:p.dots.map(d=>d.dotId)});return {status:'directory_updated',version:p.version};
  }
  if(kind==='notice'){
   if(!exact(p,['eventId','issuedAt','guild','owner','noticeVersion','noticeDigest'])||p.owner!==this.owner||!token(p.noticeVersion)||p.noticeVersion===this.noticeVersion||!hash(p.noticeDigest)||!this.consume(p))return null;
   this.noticeVersion=p.noticeVersion;this.noticeDigest=p.noticeDigest;this.log(kind,p,{noticeVersion:p.noticeVersion,noticeDigest:p.noticeDigest});return {status:'notice_updated'};
  }
  if(kind==='routing'||kind==='revoke-routing'){
   if(!id(p.dot)||!this.entry(p.dot)||!this.room(p.room)||p.owner!==this.owner)return null;
   const key=this.routeKey(p.dot,p.room);
   if(kind==='revoke-routing'){
    if(!exact(p,['eventId','issuedAt','guild','owner','dot','room'])||!this.consume(p))return null;this.routes.set(key,freeze({revoked:true,revision:this.log(kind,p,{dot:p.dot,room:p.room})}));return {status:'revoked'};
   }
   if(!exact(p,['eventId','issuedAt','guild','owner','dot','room','identityBinding','noticeVersion','noticeDigest','mode','contextScope','expiresAt'])||p.identityBinding!==this.entry(p.dot).identityBinding||p.noticeVersion!==this.noticeVersion||p.noticeDigest!==this.noticeDigest||!['duplex','owner-silent'].includes(p.mode)||!['public-facing-call','explicit-owner-bounded-conversation','private-owner-only'].includes(p.contextScope)||!time(p.expiresAt)||p.expiresAt<=now||p.expiresAt-p.issuedAt>DAY30||!this.consume(p))return null;
   const room=this.room(p.room);if(p.mode==='duplex'&&room.audience==='shared'&&p.contextScope==='private-owner-only')return null;const revision=this.log(kind,p,{dot:p.dot,room:p.room,expiresAt:p.expiresAt,mode:p.mode,contextScope:p.contextScope});const rec=freeze({...p,revoked:false,revision});this.routes.set(key,rec);return {status:'routing_recorded',revision};
  }
  const room=this.room(p.room);if(!room||!id(p.account)||p.accountIsBot!==false||p.app!==this.app||p.controlChannel!==room.controlChannel||p.panelMessage!==room.panelMessage)return null;
  const key=this.key(p.account,p.room);
  if(kind==='withdraw'){
   // Withdrawal must remain possible after a policy/directory change; no current notice requirement.
   if(!exact(p,['eventId','issuedAt','guild','app','room','controlChannel','panelMessage','account','accountIsBot'])||!this.consume(p))return null;const revision=this.log(kind,p,{account:p.account,room:p.room});this.grants.set(key,freeze({revoked:true,revision}));return {status:'withdrawn',revision};
  }
  if(!exact(p,['eventId','issuedAt','guild','app','room','controlChannel','panelMessage','account','accountIsBot','noticeVersion','noticeDigest','directoryVersion','listedDots','selectedDots','choice','expiresAt'])||p.noticeVersion!==this.noticeVersion||p.noticeDigest!==this.noticeDigest||p.directoryVersion!==this.directoryVersion||!['join','listen'].includes(p.choice)||!same(p.listedDots,this.dots.map(d=>d.dotId))||!Array.isArray(p.selectedDots)||!p.selectedDots.length||new Set(p.selectedDots).size!==p.selectedDots.length||!p.selectedDots.every(d=>this.entry(d))||!time(p.expiresAt)||p.expiresAt<=now||p.expiresAt-p.issuedAt>DAY30||!this.consume(p))return null;
  const selected=p.selectedDots.map(dotId=>({dotId,identityBinding:this.entry(dotId).identityBinding}));const scopes=p.choice==='join'?['hear-dot','send-mic']:['hear-dot'];const revision=this.log(kind,p,{account:p.account,room:p.room,selected,scopes,acceptedAt:p.issuedAt,expiresAt:p.expiresAt,noticeVersion:p.noticeVersion});const rec=freeze({account:p.account,room:p.room,selected,scopes,acceptedAt:p.issuedAt,expiresAt:p.expiresAt,noticeVersion:p.noticeVersion,noticeDigest:p.noticeDigest,revision,revoked:false});this.grants.set(key,rec);return {status:'consent_recorded',revision};
 }
 grant(account,room,dot,scope,now){const g=this.grants.get(this.key(account,room)),d=this.entry(dot);return g&&d&&!g.revoked&&g.noticeVersion===this.noticeVersion&&g.noticeDigest===this.noticeDigest&&g.acceptedAt<=now&&g.expiresAt>now&&g.scopes.includes(scope)&&g.selected.some(x=>x.dotId===dot&&x.identityBinding===d.identityBinding)?g:null;}
 route(dot,room,now){const r=this.routes.get(this.routeKey(dot,room));return r&&!r.revoked&&r.issuedAt<=now&&r.expiresAt>now&&r.noticeVersion===this.noticeVersion&&r.noticeDigest===this.noticeDigest&&r.identityBinding===this.entry(dot)?.identityBinding?r:null;}
 state(envelope,req,now){const s=this.check(envelope,'state',now,STATE_AGE);const room=this.room(req.room);if(!s||!room||!exact(s,['eventId','issuedAt','guild','room','sessionId','epoch','activeDot','identityBinding','callBinding','routeFingerprint','sequence','roster','nativeCallActive','routeExclusive','transportAdmitted','ownerRoutingCurrent','contextBoundaryCurrent','perSpeakerStreamsVerified','ownerStreamIsolated','stopRequested','activeSpeaker','speakerVerified','overlap','uncertain'])||s.room!==req.room||s.sessionId!==req.sessionId||s.epoch!==req.epoch||s.activeDot!==req.dot||s.identityBinding!==this.entry(req.dot)?.identityBinding||s.callBinding!==req.callBinding||s.routeFingerprint!==req.routeFingerprint||!Number.isSafeInteger(s.sequence)||s.sequence<0||s.nativeCallActive!==true||s.routeExclusive!==true||s.transportAdmitted!==true||s.ownerRoutingCurrent!==true||s.contextBoundaryCurrent!==true||s.perSpeakerStreamsVerified!==true||!bool(s.ownerStreamIsolated)||(req.mode==='owner-silent'&&s.ownerStreamIsolated!==true)||s.stopRequested!==false||!bool(s.speakerVerified)||!bool(s.overlap)||!bool(s.uncertain)||!Array.isArray(s.roster)||s.roster.length<2||s.roster.length>16)return null;
  const ids=s.roster.map(x=>x?.account);if(!ids.every(id)||new Set(ids).size!==ids.length||!ids.includes(this.owner)||!ids.includes(req.dot))return null;
  if(!s.roster.every(x=>exact(x,['account','kind','muted','deaf','roleObserved'])&&['human','dot'].includes(x.kind)&&bool(x.muted)&&bool(x.deaf)&&bool(x.roleObserved)))return null;
  const own=s.roster.find(x=>x.account===this.owner),active=s.roster.find(x=>x.account===req.dot);if(own.kind!=='human'||active.kind!=='dot'||!active.roleObserved||active.deaf||((req.mode==='duplex')===active.muted))return null;
  for(const d of s.roster.filter(x=>x.kind==='dot'&&x.account!==req.dot)){if(!this.entry(d.account)||!d.roleObserved||!d.muted||!d.deaf)return null;}
  if(s.activeSpeaker!==null&&(!id(s.activeSpeaker)||!s.roster.some(x=>x.account===s.activeSpeaker&&x.kind==='human')))return null;
  return s;
 }
 issueSession(req,stateEnvelope,now){
  if(!exact(req,['room','dot','sessionId','epoch','callBinding','routeFingerprint','mode','durationMs'])||!this.room(req.room)||!this.entry(req.dot)||![req.sessionId,req.epoch,req.callBinding].every(token)||!hash(req.routeFingerprint)||!['duplex','owner-silent'].includes(req.mode)||!Number.isSafeInteger(req.durationMs)||req.durationMs<1000||req.durationMs>HARD_MAX)return null;
  const sessionKey=`${req.room}:${req.dot}:${req.sessionId}:${req.epoch}`;if(this.usedSessions.has(sessionKey)||this.usedSessions.size>=MAX_EVENTS)return null;
  for(const active of [this.activeRooms.get(req.room),this.activeDots.get(req.dot)]){if(active&&now>=active.hardUntil)this.revokeSession(active);else if(active)return null;}
  const r=this.route(req.dot,req.room,now),s=this.state(stateEnvelope,req,now);if(!r||!s||r.mode!==req.mode)return null;
  const humans=s.roster.filter(x=>x.kind==='human').map(x=>x.account),refs=[],allowedMic=[];let hardUntil=Math.min(now+req.durationMs,r.expiresAt);
  if(req.mode==='duplex'){
    for(const account of humans){const g=this.grant(account,req.room,req.dot,'hear-dot',now);if(!g)return null;refs.push([account,g.revision]);hardUntil=Math.min(hardUntil,g.expiresAt);if(this.grant(account,req.room,req.dot,'send-mic',now))allowedMic.push(account);}
  }else{
    const g=this.grant(this.owner,req.room,req.dot,'send-mic',now);if(!g)return null;refs.push([this.owner,g.revision]);allowedMic.push(this.owner);hardUntil=Math.min(hardUntil,g.expiresAt);
  }
  if(hardUntil<=now)return null;
  const permit=freeze({request:clone(req),roster:s.roster.map(x=>({account:x.account,kind:x.kind})),refs,allowedMic,routeRevision:r.revision,contextScope:r.contextScope,issuedAt:now,hardUntil});this.sessions.set(permit,{dead:false,stateSequence:s.sequence,stateEvent:s.eventId,stateDigest:canonical(s),lastFrames:new Map()});this.usedSessions.add(sessionKey);this.activeRooms.set(req.room,permit);this.activeDots.set(req.dot,permit);return permit;
 }
 revokeSession(permit){const m=this.sessions.get(permit);if(!m||m.dead)return false;m.dead=true;m.lastFrames.clear();const req=permit.request;if(this.activeRooms.get(req.room)===permit)this.activeRooms.delete(req.room);if(this.activeDots.get(req.dot)===permit)this.activeDots.delete(req.dot);return true;}
 current(permit,stateEnvelope,now){const m=this.sessions.get(permit);if(!m||m.dead)return null;const req=permit.request,s=this.state(stateEnvelope,req,now),r=this.route(req.dot,req.room,now);
  if(!time(now)||now<permit.issuedAt||now>=permit.hardUntil||!s||s.sequence<m.stateSequence||(s.sequence===m.stateSequence&&(s.eventId!==m.stateEvent||canonical(s)!==m.stateDigest))||!r||r.revision!==permit.routeRevision||!same(s.roster.map(x=>`${x.account}:${x.kind}`),permit.roster.map(x=>`${x.account}:${x.kind}`))||!permit.refs.every(([account,revision])=>this.grant(account,req.room,req.dot,req.mode==='duplex'?'hear-dot':'send-mic',now)?.revision===revision)){this.revokeSession(permit);return null;}
  m.stateSequence=s.sequence;m.stateEvent=s.eventId;m.stateDigest=canonical(s);return s;
 }
 permitsFrame(permit,frame,stateEnvelope,now){const s=this.current(permit,stateEnvelope,now);if(!s||!exact(frame,['sessionId','epoch','room','dot','callBinding','routeFingerprint','direction','source','sequence','capturedAt']))return false;
  const req=permit.request;if(frame.sessionId!==req.sessionId||frame.epoch!==req.epoch||frame.room!==req.room||frame.dot!==req.dot||frame.callBinding!==req.callBinding||frame.routeFingerprint!==req.routeFingerprint||!Number.isSafeInteger(frame.sequence)||frame.sequence<0||!time(frame.capturedAt)||frame.capturedAt>now||now-frame.capturedAt>FRAME_AGE)return false;
  if(frame.direction==='discord-to-dot'){if(!permit.allowedMic.includes(frame.source)||s.activeSpeaker!==frame.source||!s.speakerVerified||s.overlap||s.uncertain)return false;}
  else if(frame.direction==='dot-to-discord'){if(req.mode!=='duplex'||frame.source!=='native-dot-selected-output')return false;}
  else return false;
  const m=this.sessions.get(permit),key=`${frame.direction}:${frame.source}`,last=m.lastFrames.get(key);if(last!==undefined&&frame.sequence<=last)return false;m.lastFrames.set(key,frame.sequence);return true;
 }
 floorAdvice(permit,stateEnvelope,floorEnvelope,proposal,now){const s=this.current(permit,stateEnvelope,now);if(!s)return minimalAdvice('silent','none','hold','session not current');const f=this.check(floorEnvelope,'floor',now,1500),req=permit.request;
  if(!f||!exact(f,['eventId','issuedAt','guild','room','sessionId','epoch','speaker','target','relation','transportConfirmed','speakerVerified','floorState','recipientAnswerObserved'])||f.room!==req.room||f.sessionId!==req.sessionId||f.epoch!==req.epoch||!id(f.speaker)||!s.roster.some(x=>x.account===f.speaker)||!['direct','other-directed','open','mention-topic','unknown'].includes(f.relation)||!bool(f.transportConfirmed)||f.speakerVerified!==true||!['open','other-active','other-pending','overlap','uncertain'].includes(f.floorState)||!bool(f.recipientAnswerObserved)||!exact(proposal,['act','fit','contentClass'])||!['answer','contribution','reaction','clarify','none'].includes(proposal.act)||!['strong','light','none','uncertain'].includes(proposal.fit)||!['public-approved','private-only','unknown'].includes(proposal.contentClass))return minimalAdvice('silent','none','hold','invalid floor/proposal');
  if(f.floorState==='overlap'||f.floorState==='uncertain'||s.overlap||s.uncertain||proposal.act==='none'||proposal.fit==='none')return minimalAdvice('silent','none','hold','overlap/uncertainty or no useful contribution');
  const direct=f.relation==='direct'&&f.target===req.dot&&f.transportConfirmed===true;
  if(this.room(req.room).audience==='shared'&&proposal.contentClass!=='public-approved')return minimalAdvice(direct&&f.speaker===this.owner?'consider':'silent',direct&&f.speaker===this.owner?'private-owner':'none','hold','private/unknown material never room output');
  if(req.mode!=='duplex')return minimalAdvice(direct&&f.speaker===this.owner?'consider':'silent',direct&&f.speaker===this.owner?'private-owner':'none','hold','silent-owner mode: no room speech');
  if(f.floorState!=='open')return minimalAdvice('silent','none','hold','another floor is active');
  if(direct)return minimalAdvice(proposal.fit==='uncertain'||proposal.act==='clarify'?'ask':'consider','room',proposal.act,'verified addressed turn');
  if(f.relation==='other-directed'||(f.relation==='direct'&&f.target!==req.dot))return f.recipientAnswerObserved&&f.transportConfirmed&&['contribution','reaction'].includes(proposal.act)?minimalAdvice('consider','room',proposal.act,'independent contribution after recipient'):minimalAdvice('silent','none','hold','not addressee');
  if(f.relation==='mention-topic'||f.relation==='unknown')return proposal.act==='clarify'&&proposal.fit==='strong'?minimalAdvice('ask','room','clarify','recipient uncertain'):minimalAdvice('silent','none','hold','not a direct invitation');
  return f.relation==='open'&&['contribution','reaction'].includes(proposal.act)&&proposal.fit==='strong'?minimalAdvice('consider','room',proposal.act,'open-floor independent contribution'):minimalAdvice('silent','none','hold','no clear opening');
 }
 handoff(ownerGrantEnvelope,request,now){const g=this.check(ownerGrantEnvelope,'handoff-grant',now),purposes=['review','clarification','task-status','coordination'];
  if(!g||!exact(g,['eventId','issuedAt','guild','owner','originDot','targetDot','originIdentityBinding','targetIdentityBinding','artifactDigest','purpose','contextClass','allowPrivateMetadata','expiresAt'])||g.owner!==this.owner||g.originIdentityBinding!==this.entry(g.originDot)?.identityBinding||g.targetIdentityBinding!==this.entry(g.targetDot)?.identityBinding||g.originDot===g.targetDot||!hash(g.artifactDigest)||!purposes.includes(g.purpose)||!['public-approved','private-origin'].includes(g.contextClass)||!bool(g.allowPrivateMetadata)||g.contextClass==='private-origin'&&!g.allowPrivateMetadata||!time(g.expiresAt)||g.expiresAt<=now||g.expiresAt-g.issuedAt>300000)return null;
  if(!exact(request,['originDot','targetDot','artifactDigest','purpose','status','evidenceStatus'])||request.originDot!==g.originDot||request.targetDot!==g.targetDot||request.artifactDigest!==g.artifactDigest||request.purpose!==g.purpose||!['ready','blocked','needs-review','complete'].includes(request.status)||!['observed','reported','unknown'].includes(request.evidenceStatus)||!this.consume(g))return null;
  this.log('handoff-grant',g,{originDot:g.originDot,targetDot:g.targetDot,purpose:g.purpose,artifactDigest:g.artifactDigest,expiresAt:g.expiresAt});
  return freeze({schema:'roomline-handoff-metadata/1',originDot:g.originDot,targetDot:g.targetDot,artifactDigest:g.artifactDigest,purpose:g.purpose,status:request.status,evidenceStatus:request.evidenceStatus,expiresAt:g.expiresAt,contextIncluded:false,metadataOnly:true,autoDeliver:false,requiresFreshRecipientAuthorization:true,claimCeiling:'owner-authorized metadata envelope only; no private content, file path or automatic delivery'});
 }
 auditSnapshot(){return freeze(clone(this.audit));}
}
module.exports={RoomlinePolicy,signEnvelope,verifyEnvelope,canonical};
