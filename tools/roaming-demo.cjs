'use strict';
// Fictional receipt chain, current role-separated adapter snapshots, no Discord/audio.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {initializePolicy,appendEvent,signEvent,standingStatus,planTransition}=require('../roaming/roaming_policy.cjs');
const {queryRoaming}=require('./roaming-read.cjs');
const write=(path,value)=>fs.writeFileSync(path,JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600});
function createRoamingFixture(base){
 assert(path.isAbsolute(base));fs.mkdirSync(base);for(const name of ['bundle','trust','bridge-fixture'])fs.mkdirSync(path.join(base,name));
 const [guild,owner,agent,app,panelChannel,panelMessage,privateRoom,sharedRoom,guest]=Array.from({length:9},(_,i)=>String(i+1).repeat(18));
 const roles=['owner-controller','interaction-adapter','transport-adapter'],keys=new Map(roles.map(role=>[role,crypto.generateKeyPairSync('ed25519')]));
 const config={schema:'roomline.roaming-policy.v1',guild,owner,agent,agentBinding:'a'.repeat(64),app,noticeVersion:'fixture-notice-version',noticeDigest:'b'.repeat(64),panel:{channel:panelChannel,message:panelMessage},rooms:[{room:privateRoom,audience:'private-owner'},{room:sharedRoom,audience:'shared'}],keys:roles.map(role=>({role,keyId:'key-'+role,publicKey:keys.get(role).publicKey.export({type:'spki',format:'pem'}).toString()}))};
 const roleOf={'standing-grant':'interaction-adapter','standing-revoke':'interaction-adapter','session-bound':'owner-controller','session-close':'transport-adapter','room-snapshot':'transport-adapter'};
 const now=Date.now()-100;let n=0,head=initializePolicy(config);const events=[];
 function envelope(kind,data,stamp=now){const role=roleOf[kind],p={eventId:'fixture-event-'+String(++n).padStart(5,'0'),issuedAt:stamp,guild,...(kind==='room-snapshot'?{}:{seq:head.seq+1,previousDigest:head.digest}),...data};return signEvent(kind,p,'key-'+role,keys.get(role).privateKey);}
 function append(kind,data){const e=envelope(kind,data),x=appendEvent(config,events,head,e,now);assert(x.ok,JSON.stringify(x));events.push(x.event);head=x.checkpoint;}
 const binding={agent,agentBinding:config.agentBinding};
 const grant=(account,source,choice,rooms)=>({account,accountIsBot:false,...binding,source,interactionRef:'fixture-consent-'+String(++n).padStart(5,'0'),choice,reaction:source==='reaction'?choice+'-consent':null,rooms,noticeVersion:config.noticeVersion,noticeDigest:config.noticeDigest,panel:config.panel,informed:true,expiresAt:null});
 append('standing-grant',grant(owner,'reaction','join',[privateRoom,sharedRoom]));
 append('standing-grant',grant(guest,'explicit','listen',[sharedRoom]));
 const source={owner,...binding,room:privateRoom,sessionId:'fixture-source-session',epoch:'fixture-source-epoch',callBinding:'fixture-source-call',routeFingerprint:'c'.repeat(64),mode:'duplex',contextClass:'private-owner-only',participants:[owner],expiresAt:now+115000,sourceEpoch:null};
 append('session-bound',source);append('session-close',{...binding,room:source.room,sessionId:source.sessionId,epoch:source.epoch,callBinding:source.callBinding,routeFingerprint:source.routeFingerprint,flushed:true,stopReason:'room-transition'});
 const target={owner,...binding,room:sharedRoom,sessionId:'fixture-target-session',epoch:'fixture-target-epoch',callBinding:'fixture-target-call',routeFingerprint:'d'.repeat(64),mode:'duplex',contextClass:'public-approved',participants:[owner,guest],expiresAt:now+115000,sourceEpoch:source.epoch};
 append('session-bound',target);
 function snapshot(s,closed){return envelope('room-snapshot',{...binding,room:s.room,sessionId:s.sessionId,epoch:s.epoch,callBinding:s.callBinding,routeFingerprint:s.routeFingerprint,mode:s.mode,phase:closed?'closed':'prepared',nativeCallReady:!closed,routeVerified:!closed,ownerPresent:!closed,participants:closed?[]:s.participants,activeSpeaker:closed?null:owner,speakerVerified:!closed,overlap:false,uncertain:false,transportStopped:true,queuesFlushed:true,privateReplyRouteVerified:false,egressEnabled:false});}
 const sourceSnapshot=snapshot(source,true),targetSnapshot=snapshot(target,false);
 const checkpoint=head;
 write(path.join(base,'trust','roaming-policy.json'),config);write(path.join(base,'trust','roaming-checkpoint.json'),checkpoint);
 write(path.join(base,'bundle','roaming-bundle.json'),{events,sourceSnapshot,targetSnapshot});
 const before=queryRoaming(path.join(base,'bundle'),path.join(base,'trust'));
 const a=standingStatus(config,events,head,owner,sharedRoom,now),b=standingStatus(config,events,head,guest,sharedRoom,now);
 // A genuine new reaction-remove event withdraws the explicit source grant too.
 const withdrawal=envelope('standing-revoke',{account:guest,accountIsBot:false,...binding,source:'reaction-remove',interactionRef:'fixture-withdrawal',panel:config.panel,reaction:'listen-consent'},now+1);
 const changed=appendEvent(config,events,head,withdrawal,now+1);assert(changed.ok);
 const revokedLog=[...events,changed.event];
 const after=planTransition(config,revokedLog,changed.checkpoint,sourceSnapshot,targetSnapshot,now+1);
 const withdrawn=standingStatus(config,revokedLog,changed.checkpoint,guest,sharedRoom,now+1);
 const old=planTransition(config,events,changed.checkpoint,sourceSnapshot,targetSnapshot,now+1);
 const stale=planTransition(config,events,head,sourceSnapshot,targetSnapshot,now+3501);
 const checks=[
 ['standing reaction grants named exact disclosed owner direction',a.standingValid&&a.directions.includes('send-mic')],
 ['explicit guest listen-only; no mic from membership',b.standingValid&&!b.directions.includes('send-mic')],
 ['separate source close and target owner-bound session required',before.ok&&before.sourceStopAttested&&before.targetSessionPermitAttested],
 ['private to shared uses new bound call and carries no context',before.sourceAudience==='private-owner'&&before.targetAudience==='shared'&&!before.contextCarry],
 ['same valid standing grant requires no new human re-click',before.standingConsentReClickRequired===false],
 ['exact attested owner speaker only, no automatic transmission',before.potentialMicCount===1&&before.activeSpeakerStatus==='adapter-attested-exact-consented-source'&&!before.autoTransmit],
 ['reaction removal revokes explicit-source standing consent',withdrawn.participantReason==='participant-withdrawn'&&!after.ok],
 ['old journal cannot roll back externally retained revocation',!old.ok],
 ['stale signed snapshots fail closed',!stale.ok],
 ['all outputs metadata only; no room join or action authority',[before,after,old,stale].every(x=>!x.canExecute&&!x.autoJoin&&!x.mediaAuthorityGranted&&!x.liveIdentityVerified)]
 ].map(([name,pass])=>({name,pass:!!pass}));
 return {ok:checks.every(x=>x.pass),command:'roaming-demo',fixtureOnly:true,total:checks.length,checks,before,afterWithdrawal:after,claimCeiling:'Fictional signed adapter attestations; no actual human or native identity, authorization, route, audio, room join or transition execution.'};
}
function runDemo(){
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'roomline-roaming-demo-'));try{return createRoamingFixture(path.join(tmp,'fixture'));}catch{return {ok:false,command:'roaming-demo',fixtureOnly:true,status:'fixture-failed'};}finally{const real=fs.realpathSync(tmp);if(path.dirname(real)===fs.realpathSync(os.tmpdir())&&path.basename(real).startsWith('roomline-roaming-demo-'))fs.rmSync(real,{recursive:true,force:true});}
}
function main(args){try{const out=args.length===0?runDemo():args.length===2&&args[0]==='--fixture-dir'&&path.isAbsolute(args[1])&&!fs.existsSync(args[1])?createRoamingFixture(args[1]):null;if(!out)return 2;process.stdout.write(JSON.stringify(out)+'\n');return out.ok?0:1;}catch{process.stdout.write(JSON.stringify({ok:false,status:'fixture-failed',fixtureOnly:true})+'\n');return 1;}}
module.exports={runDemo,createRoamingFixture};
if(require.main===module)process.exitCode=main(process.argv.slice(2));
