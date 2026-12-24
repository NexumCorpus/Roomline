'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {initializePolicy,signEvent,replayPolicy,appendEvent,standingStatus,planTransition}=require('./roaming_policy.cjs');
const F=x=>String(x).repeat(18),H=x=>x.repeat(64);
function fixture(){
 const [guild,owner,agent,app,panelChannel,panelMessage,privateRoom,sharedRoom,guest]=Array.from({length:9},(_,i)=>F(i+1));
 const outsider='10'.repeat(9);
 const roles=['owner-controller','interaction-adapter','transport-adapter'],keyPairs=new Map(roles.map(role=>[role,crypto.generateKeyPairSync('ed25519')]));
 const config={schema:'roomline.roaming-policy.v1',guild,owner,agent,agentBinding:H('a'),app,noticeVersion:'notice-version-one',noticeDigest:H('b'),panel:{channel:panelChannel,message:panelMessage},rooms:[{room:privateRoom,audience:'private-owner'},{room:sharedRoom,audience:'shared'}],keys:roles.map(role=>({role,keyId:'key-'+role,publicKey:keyPairs.get(role).publicKey.export({type:'spki',format:'pem'}).toString()}))};
 const roleOf={'standing-grant':'interaction-adapter','standing-revoke':'interaction-adapter','owner-room-disable':'owner-controller','owner-room-enable':'owner-controller','session-bound':'owner-controller','session-close':'transport-adapter','room-snapshot':'transport-adapter'};
 let stamp=10000000,n=0,head=initializePolicy(config);const genesis=head,events=[];
 const ref=()=>'fixture-event-'+String(++n).padStart(6,'0');
 const sign=(kind,data,role=roleOf[kind],base={})=>{const p={eventId:ref(),issuedAt:stamp,guild,...(kind==='room-snapshot'?{}:{seq:head.seq+1,previousDigest:head.digest}),...data,...base};return signEvent(kind,p,'key-'+role,keyPairs.get(role).privateKey);};
 const addEnv=e=>{const result=appendEvent(config,events,head,e,stamp);if(result.ok){events.push(result.event);head=result.checkpoint;stamp+=10;}return result;};
 const add=(kind,p,opts={})=>addEnv(sign(kind,p,opts.role,opts.base));
 const must=(kind,p,opts={})=>{const r=add(kind,p,opts);assert(r.ok,JSON.stringify(r));return r;};
 const grant=(account,{source='reaction',choice='join',rooms=[privateRoom,sharedRoom],expiresAt=null,...patch}={})=>({account,accountIsBot:false,agent,agentBinding:config.agentBinding,source,interactionRef:'interaction-'+ref(),choice,reaction:source==='reaction'?choice+'-consent':null,rooms,noticeVersion:config.noticeVersion,noticeDigest:config.noticeDigest,panel:config.panel,informed:true,expiresAt,...patch});
 const revoke=(account,source='explicit-withdraw')=>({account,accountIsBot:false,agent,agentBinding:config.agentBinding,source,interactionRef:'withdrawal-'+ref(),panel:source==='reaction-remove'?config.panel:null,reaction:source==='reaction-remove'?'join-consent':null});
 const controlled=room=>({owner,agent,agentBinding:config.agentBinding,room});
 const bound=(name,room,{sourceEpoch=null,participants=[owner],mode='duplex',contextClass=room===privateRoom?'private-owner-only':'public-approved',...patch}={})=>({owner,agent,agentBinding:config.agentBinding,room,sessionId:'session-'+name,epoch:'epoch-'+name,callBinding:'call-'+name,routeFingerprint:H(name==='source'?'c':'d'),mode,contextClass,participants,expiresAt:stamp+115000,sourceEpoch,...patch});
 const close=s=>({agent,agentBinding:config.agentBinding,room:s.room,sessionId:s.sessionId,epoch:s.epoch,callBinding:s.callBinding,routeFingerprint:s.routeFingerprint,flushed:true,stopReason:'room-transition'});
 const snap=(s,{phase='prepared',speaker=owner,...patch}={})=>{const closed=phase==='closed';return {agent,agentBinding:config.agentBinding,room:s.room,sessionId:s.sessionId,epoch:s.epoch,callBinding:s.callBinding,routeFingerprint:s.routeFingerprint,mode:s.mode,phase,nativeCallReady:!closed,routeVerified:!closed,ownerPresent:!closed,participants:closed?[]:s.participants,activeSpeaker:closed?null:speaker,speakerVerified:!closed&&speaker!==null,overlap:false,uncertain:false,transportStopped:true,queuesFlushed:true,privateReplyRouteVerified:s.mode==='owner-silent',egressEnabled:false,...patch};};
 const standing=(account,room)=>standingStatus(config,events,head,account,room,stamp);
 const prepare=({mode='duplex',guestChoice='listen',guestGrant=true}={})=>{
  must('standing-grant',grant(owner));if(guestGrant)must('standing-grant',grant(guest,{source:'explicit',choice:guestChoice,rooms:[sharedRoom]}));
  const source=bound('source',privateRoom);must('session-bound',source);must('session-close',close(source));
  const target=bound('target',sharedRoom,{sourceEpoch:source.epoch,participants:[owner,guest],mode,contextClass:mode==='owner-silent'?'private-owner-only':'public-approved'});must('session-bound',target);return {source,target};
 };
 const plan=(source,target,patchS={},patchT={},opts={})=>planTransition(config,events,head,sign('room-snapshot',snap(source,{phase:'closed',...patchS}),opts.sourceRole,opts.sourceBase),sign('room-snapshot',snap(target,patchT),opts.targetRole,opts.targetBase),stamp);
 return {config,events,genesis,head:()=>head,now:()=>stamp,advance:n=>stamp+=n,sign,addEnv,add,must,grant,revoke,controlled,bound,close,snap,standing,prepare,plan,owner,guest,outsider,privateRoom,sharedRoom};
}
test('standing reaction and explicit choice authorize only disclosed media directions; no session or click per valid scope',()=>{
 const f=fixture();assert.equal(f.standing(f.owner,f.privateRoom).standingValid,false);
 f.must('standing-grant',f.grant(f.owner));f.must('standing-grant',f.grant(f.guest,{source:'explicit',choice:'listen',rooms:[f.sharedRoom]}));
 const a=f.standing(f.owner,f.sharedRoom);assert.deepEqual(a.directions,['hear-dot','send-mic']);assert(a.noPerCallHumanReclickRequired&&a.requiresCurrentSessionPermit&&!a.canExecute);
 const g=f.standing(f.guest,f.sharedRoom);assert.deepEqual(g.directions,['hear-dot']);assert.equal(f.standing(f.guest,f.privateRoom).reason,'room-not-disclosed');
});
test('wrong notice, panel, disclosure, bot and role refuse',()=>{
 const f=fixture();for(const p of [{noticeDigest:H('f')},{panel:{...f.config.panel,message:f.privateRoom}},{informed:false},{accountIsBot:true},{reaction:null},{rooms:[f.privateRoom,f.privateRoom]}])assert(!f.add('standing-grant',f.grant(f.owner,p)).ok);
 assert(!f.add('standing-grant',f.grant(f.owner),{role:'owner-controller'}).ok);const bad=f.sign('standing-grant',f.grant(f.owner));bad.payload.choice='listen';assert(!f.addEnv(bad).ok);
});
test('either withdrawal source revokes effective grant across both; no union',()=>{
 const f=fixture();f.must('standing-grant',f.grant(f.owner));f.must('standing-grant',f.grant(f.owner,{source:'explicit',choice:'listen'}));assert.deepEqual(f.standing(f.owner,f.privateRoom).directions,['hear-dot']);
 f.must('standing-revoke',f.revoke(f.owner,'reaction-remove'));assert.equal(f.standing(f.owner,f.privateRoom).reason,'participant-withdrawn');
 f.must('standing-grant',f.grant(f.owner));f.must('standing-revoke',f.revoke(f.owner));assert.equal(f.standing(f.owner,f.sharedRoom).participantReason,'participant-withdrawn');assert(!f.addEnv(f.events[0]).ok);
});
test('independent owner and participant withdrawals cannot be overridden by other authority',()=>{
 const f=fixture();f.must('standing-grant',f.grant(f.owner));f.must('standing-revoke',f.revoke(f.owner));f.must('owner-room-disable',f.controlled(f.sharedRoom));f.must('owner-room-enable',f.controlled(f.sharedRoom));assert.equal(f.standing(f.owner,f.sharedRoom).participantReason,'participant-withdrawn');
 f.must('owner-room-disable',f.controlled(f.sharedRoom));f.must('standing-grant',f.grant(f.owner));const g=f.standing(f.owner,f.sharedRoom);assert.equal(g.participantReason,'valid-standing-grant');assert.equal(g.ownerReason,'owner-room-disabled');assert.deepEqual(g.directions,[]);
});
test('external checkpoint detects tamper, truncation, policy change and replay across restart',()=>{
 const f=fixture();f.must('standing-grant',f.grant(f.owner));const first=f.head();f.must('standing-revoke',f.revoke(f.owner));
 assert(replayPolicy(f.config,JSON.parse(JSON.stringify(f.events)),first,f.now()).ok);assert.equal(standingStatus(f.config,JSON.parse(JSON.stringify(f.events)),f.head(),f.owner,f.privateRoom,f.now()).reason,'participant-withdrawn');
 assert(!replayPolicy(f.config,f.events.slice(0,1),f.head(),f.now()).ok);assert(!replayPolicy({...f.config,noticeDigest:H('c')},f.events,f.head(),f.now()).ok);
 const mutated=JSON.parse(JSON.stringify(f.events));mutated[0].payload.choice='listen';assert(!replayPolicy(f.config,mutated,f.head(),f.now()).ok);assert(!replayPolicy(f.config,f.events,null,f.now()).ok);
});
test('unchanged standing grants carry after signed close and fresh machine session, no extra click',()=>{
 const f=fixture(),{source,target}=f.prepare();const out=f.plan(source,target);assert(out.ok,JSON.stringify(out));assert.equal(out.status,'eligible_metadata_plan_only');assert.equal(out.standingConsentReClickRequired,false);assert.equal(out.potentialMicCount,1);
 for(const k of ['canExecute','autoTransmit','autoJoin','autoDeliver','mediaAuthorityGranted','contextCarry','privateContentIncluded','liveIdentityVerified'])assert.equal(out[k],false);
 assert(!JSON.stringify(out).includes(f.owner)&&!JSON.stringify(out).includes(f.guest));
});
test('source must close/flush; target cannot reuse retired epoch',()=>{
 const f=fixture();f.must('standing-grant',f.grant(f.owner));const source=f.bound('source',f.privateRoom);f.must('session-bound',source);const target=f.bound('target',f.sharedRoom,{sourceEpoch:source.epoch});
 assert(!f.add('session-bound',target).ok);assert(!f.add('session-close',{...f.close(source),flushed:false}).ok);f.must('session-close',f.close(source));assert(!f.add('session-bound',{...target,epoch:source.epoch}).ok);f.must('session-bound',target);assert(!f.plan(source,target,{queuesFlushed:false}).ok);
});
test('public transition needs fresh call binding and approved public context',()=>{
 const f=fixture();f.must('standing-grant',f.grant(f.owner));const source=f.bound('source',f.privateRoom);f.must('session-bound',source);f.must('session-close',f.close(source));
 assert(!f.add('session-bound',f.bound('target',f.sharedRoom,{sourceEpoch:source.epoch,contextClass:'private-owner-only'})).ok);
 assert(!f.add('session-bound',f.bound('target',f.sharedRoom,{sourceEpoch:source.epoch,callBinding:source.callBinding})).ok);
});
test('unknown participant, listener-only speaker, overlap, route mismatch and stale snapshots fail closed',()=>{
 const f=fixture(),{source,target}=f.prepare();
 for(const patch of [{participants:[f.owner,f.guest,f.outsider]},{speaker:f.guest},{speakerVerified:false},{overlap:true},{uncertain:true},{routeFingerprint:H('f')},{nativeCallReady:false},{routeVerified:false},{egressEnabled:true}])assert(!f.plan(source,target,{},patch).ok,JSON.stringify(patch));
 assert(!f.plan(source,target,{}, {},{targetBase:{issuedAt:f.now()-3501}}).ok);assert(!f.plan(source,target,{}, {},{targetRole:'owner-controller'}).ok);
 const idle=f.plan(source,target,{},{speaker:null});assert(idle.ok);assert.equal(idle.activeSpeakerStatus,'unassigned-no-input');
});
test('target roster cannot receive or send media from membership alone',()=>{
 const f=fixture();f.must('standing-grant',f.grant(f.owner));const source=f.bound('source',f.privateRoom);f.must('session-bound',source);f.must('session-close',f.close(source));
 assert.equal(f.add('session-bound',f.bound('target',f.sharedRoom,{sourceEpoch:source.epoch,participants:[f.owner,f.guest]})).code,'participant-listener-consent-required');
});
test('participant revoke/narrow and owner disable permanently retire bound permit',()=>{
 for(const mutate of [f=>{f.must('standing-revoke',f.revoke(f.guest,'reaction-remove'));f.must('standing-grant',f.grant(f.guest,{source:'explicit',choice:'listen'}));},f=>{f.must('owner-room-disable',f.controlled(f.sharedRoom));f.must('owner-room-enable',f.controlled(f.sharedRoom));},f=>f.must('standing-grant',f.grant(f.guest,{source:'explicit',choice:'join'}))]){
  const f=fixture(),{source,target}=f.prepare();mutate(f);assert(!f.plan(source,target).ok);
 }
});
test('owner-silent target sends no guest source or room output even when guests present',()=>{
 const f=fixture(),{source,target}=f.prepare({mode:'owner-silent',guestGrant:false});const p=f.plan(source,target);assert(p.ok&&p.potentialMicCount===1&&!p.autoTransmit);assert(!f.plan(source,target,{},{speaker:f.guest}).ok);assert(!f.plan(source,target,{},{privateReplyRouteVerified:false}).ok);
});
test('standing expiry and machine permit expiry independently stop transition',()=>{
 const f=fixture(),{source,target}=f.prepare();f.advance(115001);assert(!f.plan(source,target).ok);
 const g=fixture();g.must('standing-grant',g.grant(g.owner,{expiresAt:g.now()+100}));g.advance(101);assert.equal(g.standing(g.owner,g.privateRoom).reason,'standing-expired');assert(!g.add('session-bound',g.bound('source',g.privateRoom)).ok);
});
test('new same-room session uses unchanged standing grant but fresh epoch/permit',()=>{
 const f=fixture();f.must('standing-grant',f.grant(f.owner));const source=f.bound('source',f.privateRoom);f.must('session-bound',source);f.must('session-close',f.close(source));const next=f.bound('target',f.privateRoom,{sourceEpoch:source.epoch});f.must('session-bound',next);assert.equal(f.events.filter(e=>e.kind==='standing-grant').length,1);assert(!f.plan(source,next).ok);
});
test('grant freshness, replayed source interaction and private/duplicate key material refused',()=>{
 const f=fixture();const g=f.grant(f.owner);f.must('standing-grant',g);assert(!f.add('standing-grant',{...g,source:'explicit',reaction:null}).ok);
 assert(!f.add('standing-revoke',f.revoke(f.owner),{base:{issuedAt:f.now()-30001}}).ok);
 assert.throws(()=>initializePolicy({...f.config,keys:f.config.keys.map((k,i)=>i===0?{...k,publicKey:'-----BEGIN PRIVATE KEY-----'}:k)}));
 const dup=f.config.keys.map((k,i)=>i===1?{...k,publicKey:f.config.keys[0].publicKey}:k);assert.throws(()=>initializePolicy({...f.config,keys:dup}));
});

test('private-owner room never admits a second human even with standing consent',()=>{
 const f=fixture();f.must('standing-grant',f.grant(f.owner));f.must('standing-grant',f.grant(f.guest,{source:'explicit'}));
 for(const mode of ['duplex','owner-silent'])assert.equal(f.add('session-bound',f.bound('source',f.privateRoom,{participants:[f.owner,f.guest],mode})).code,'private-owner-exact-roster-required');
});
