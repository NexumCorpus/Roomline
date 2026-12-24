'use strict';
// The default CLI performs a disposable fictional workroom across two distinct
// writer processes. No audio, Discord, model, real IDs, or private chat.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),cp=require('node:child_process'),assert=require('node:assert/strict');
const {WorkroomLedger,initializeWorkroom,verifyWorkroom,signEvent,signRead}=require('../workroom/workroom_ledger.cjs');
const {queryWorkroom}=require('./workroom-read.cjs');
const DAY=86400000;
const WORK='fixture-shared-project';
const PRIVATE='fixture-owner-only-marker';
const OWNER='fixture-owner',A='fixture-agent-alpha',B='fixture-agent-beta';
const bytes=Buffer.from('Roomline fictional shared project: independent source evidence.\n','utf8');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const eventRef=result=>({seq:result.seq,digest:result.digest});
function jsonWrite(file,value){fs.writeFileSync(file,JSON.stringify(value,null,2)+'\n',{encoding:'utf8',mode:0o600});}
function appendWith(ledger,config,actor,privateKey,now,kind,data,scope='public',eventId='event-'+crypto.randomBytes(12).toString('hex')){
 const point=ledger.inspect().checkpoint;const a=config.actors.find(x=>x.actorId===actor);
 return ledger.append(signEvent({eventId,workroomId:config.workroomId,actorId:actor,issuedAt:now,expiresAt:now+20000,expectedSeq:point.seq+1,expectedPrev:point.digest,scope,kind,data},a.keyId,privateKey));
}
function deny(fn){try{fn();return false;}catch{return true;}}
function phase(base,phaseName,secret){
 const journal=path.join(base,'journal'),trust=path.join(base,'trust'),artifact=path.join(base,'artifact','fixture-artifact.txt');
 const config=JSON.parse(fs.readFileSync(path.join(trust,'policy.json'),'utf8')),expectedCheckpoint=JSON.parse(fs.readFileSync(path.join(trust,'checkpoint.json'),'utf8'));
 const actor=phaseName==='offer'?A:B;
 assert(secret&&typeof secret.privateKey==='string'&&Number.isSafeInteger(secret.now));
 const now=secret.now,privateKey=crypto.createPrivateKey(secret.privateKey);
 const publicPem=crypto.createPublicKey(privateKey).export({type:'spki',format:'pem'}).toString();
 assert.equal(config.actors.find(a=>a.actorId===actor).publicKey,publicPem);
 const ledger=new WorkroomLedger(journal,config,{clock:()=>now,expectedCheckpoint});
 assert.equal(ledger.inspect().status,'verified');
 if(phaseName==='offer'){
  fs.writeFileSync(artifact,bytes,{flag:'wx',mode:0o600});
  const proposal=appendWith(ledger,config,actor,privateKey,now,'proposal',{workId:WORK,objectiveCode:'build',evidenceRefs:[]});
  const art=appendWith(ledger,config,actor,privateKey,now,'artifact_ref',{workId:WORK,artifactDigest:hash(fs.readFileSync(artifact)),artifactKind:'document',evidenceStatus:'observed'});
  const partial=appendWith(ledger,config,actor,privateKey,now,'result',{workId:WORK,proposalRef:eventRef(proposal),outcomeCode:'partial',evidenceRefs:[eventRef(art)]});
  const ownerDenied=deny(()=>appendWith(ledger,config,actor,privateKey,now,'decision',{workId:WORK,resultRef:eventRef(partial),decisionCode:'accept',evidenceRefs:[]}));
  const offer=appendWith(ledger,config,actor,privateKey,now,'handoff',{workId:WORK,targetActor:B,taskRef:eventRef(partial),artifactRef:eventRef(art),purposeCode:'continue'});
  const selfAcceptDenied=deny(()=>appendWith(ledger,config,actor,privateKey,now,'handoff_accept',{workId:WORK,handoffRef:eventRef(offer),acceptanceCode:'accept'}));
  return {phase:phaseName,checkpoint:offer.checkpoint,proposal:eventRef(proposal),artifact:eventRef(art),partial:eventRef(partial),offer:eventRef(offer),artifactDigest:hash(bytes),ownerDenied,selfAcceptDenied};
 }
 assert.equal(phaseName,'accept');const old=secret.refs;
 const reopened=ledger.inspect();assert.equal(reopened.checkpoint.digest,expectedCheckpoint.digest);
 const actualDigest=hash(fs.readFileSync(artifact));const artifactMatch=actualDigest===old.artifactDigest;
 const accepted=appendWith(ledger,config,actor,privateKey,now,'handoff_accept',{workId:WORK,handoffRef:old.offer,acceptanceCode:'accept'});
 const duplicateAcceptDenied=deny(()=>appendWith(ledger,config,actor,privateKey,now,'handoff_accept',{workId:WORK,handoffRef:old.offer,acceptanceCode:'accept'}));
 const complete=appendWith(ledger,config,actor,privateKey,now,'result',{workId:WORK,proposalRef:old.proposal,outcomeCode:artifactMatch?'completed':'blocked',evidenceRefs:[old.artifact]});
 const replacement=appendWith(ledger,config,actor,privateKey,now,'supersession',{workId:WORK,targetRef:old.partial,replacementRef:eventRef(complete),reasonCode:'new-evidence',evidenceRefs:[old.artifact]});
 const ownerDenied=deny(()=>appendWith(ledger,config,actor,privateKey,now,'decision',{workId:WORK,resultRef:eventRef(complete),decisionCode:'accept',evidenceRefs:[]}));
 const actorKey=config.actors.find(a=>a.actorId===actor).keyId;
 const privateReadDenied=deny(()=>ledger.readView(signRead({requestId:'fixture-read-private',workroomId:config.workroomId,actorId:actor,scope:'private-owner',issuedAt:now,expiresAt:now+20000},actorKey,privateKey)));
 return {phase:phaseName,checkpoint:replacement.checkpoint,accepted:eventRef(accepted),complete:eventRef(complete),replacement:eventRef(replacement),artifactMatch,duplicateAcceptDenied,ownerDenied,privateReadDenied};
}
function invoke(base,phaseName,data){
 const p=cp.spawnSync(process.execPath,[__filename,'--internal-phase',phaseName,base],{input:JSON.stringify(data),encoding:'utf8',timeout:30000,maxBuffer:65536,windowsHide:true,shell:false});
 if(p.status!==0||p.stderr)throw Error('Fixture writer process refused');
 const value=JSON.parse(p.stdout);assert.equal(value.phase,phaseName);
 return value;
}
function createDemoFixture(base){
 assert(path.isAbsolute(base));fs.mkdirSync(base);for(const name of ['trust','artifact','bridge-fixture'])fs.mkdirSync(path.join(base,name));
 const journal=path.join(base,'journal'),trust=path.join(base,'trust');
 const owner=crypto.generateKeyPairSync('ed25519'),agentA=crypto.generateKeyPairSync('ed25519'),agentB=crypto.generateKeyPairSync('ed25519');
 const descriptor=(actor,role,pair,kinds,scopes)=>({actorId:actor,keyId:'key-'+actor,role,publicKey:pair.publicKey.export({type:'spki',format:'pem'}).toString(),writeKinds:kinds,writeScopes:scopes,readScopes:scopes});
 const sharedKinds=['proposal','artifact_ref','result','handoff','handoff_accept','correction','supersession'];
 const config={workroomId:'fixture-workroom-01',ownerActor:OWNER,actors:[descriptor(OWNER,'owner',owner,[...sharedKinds,'decision','revoke_actor','narrow_actor'],['public','private-owner']),descriptor(A,'dot',agentA,sharedKinds,['public']),descriptor(B,'reviewer',agentB,sharedKinds,['public'])]};
 const t1=Date.now()-7*DAY,t2=t1+6*DAY;
 let checkpoint=initializeWorkroom(journal,config);
 // The synthetic private record checks projection exclusion. No private workroom
 // content is read from any actual user or assistant.
 const ownerLedger=new WorkroomLedger(journal,config,{clock:()=>t1,expectedCheckpoint:checkpoint});
 const privateMarker=appendWith(ownerLedger,config,OWNER,owner.privateKey,t1,'proposal',{workId:PRIVATE,objectiveCode:'review',evidenceRefs:[]},'private-owner');
 checkpoint=privateMarker.checkpoint;jsonWrite(path.join(trust,'policy.json'),config);jsonWrite(path.join(trust,'checkpoint.json'),checkpoint);
 const first=invoke(base,'offer',{now:t1+1000,privateKey:agentA.privateKey.export({type:'pkcs8',format:'pem'}).toString()});
 // Independent parent verification of the signed extension against the previously
 // retained pin, then retain the verified head outside the journal.
 let verified=verifyWorkroom(journal,config,{expectedCheckpoint:checkpoint,now:t1+1000});
 assert.equal(verified.status,'verified');assert.equal(verified.checkpoint.digest,first.checkpoint.digest);
 checkpoint=verified.checkpoint;jsonWrite(path.join(trust,'checkpoint.json'),checkpoint);
 // First writer has exited. A distinct process/key independently reopens six
 // fictional days later; the old event freshness window has long expired.
 const second=invoke(base,'accept',{now:t2,privateKey:agentB.privateKey.export({type:'pkcs8',format:'pem'}).toString(),refs:first});
 verified=verifyWorkroom(journal,config,{expectedCheckpoint:checkpoint,now:t2});
 assert.equal(verified.status,'verified');assert.equal(verified.checkpoint.digest,second.checkpoint.digest);
 checkpoint=verified.checkpoint;jsonWrite(path.join(trust,'checkpoint.json'),checkpoint);
 const summary=queryWorkroom(journal,trust,'summary'),decisions=queryWorkroom(journal,trust,'decisions'),artifacts=queryWorkroom(journal,trust,'artifacts'),handoffs=queryWorkroom(journal,trust,'handoffs');
 const proposal=queryWorkroom(journal,trust,'provenance',first.proposal.digest),accept=queryWorkroom(journal,trust,'provenance',second.accepted.digest),replacement=queryWorkroom(journal,trust,'provenance',second.replacement.digest),privateLookup=queryWorkroom(journal,trust,'provenance',privateMarker.digest);
 const checks=[
  ['first writer only has its fixture actor key; owner decision denied',first.ownerDenied],
  ['offer cannot be accepted by the sending actor',first.selfAcceptDenied],
  ['second writer reopened independent actor six fixture days later',second.phase==='accept'&&t2-t1===6*DAY&&summary.ok],
  ['shared fixture artifact bytes independently hashed by recipient',second.artifactMatch],
  ['second actor accepts exact handoff once',accept.ok&&handoffs.ok&&handoffs.records.some(r=>r.recordDigest===second.accepted.digest)],
  ['second acceptance of same handoff denied',second.duplicateAcceptDenied],
  ['recipient role does not inherit owner decision authority',second.ownerDenied],
  ['recipient cannot read private-owner record',second.privateReadDenied],
  ['public projection excludes owner-private marker and digest',!privateLookup.ok&&!JSON.stringify({summary,decisions,artifacts,handoffs}).includes(PRIVATE)&&!JSON.stringify({summary,decisions,artifacts,handoffs}).includes(privateMarker.digest)],
  ['proposal and recipient acceptance have distinct public signing fingerprints',proposal.ok&&accept.ok&&proposal.record.actorRef!==accept.record.actorRef],
  ['replacement result keeps original proposal and remains unresolved without owner verdict',decisions.ok&&decisions.records.some(r=>r.resultDigest===second.complete.digest&&r.state==='awaiting_owner_decision'&&r.unresolved)],
  ['supersession provenance links old and replacement result digests',replacement.ok&&replacement.record.data.targetRef.digest===first.partial.digest&&replacement.record.data.replacementRef.digest===second.complete.digest],
  ['artifact record remains declared metadata despite independent fixture byte check',artifacts.ok&&artifacts.records.some(r=>r.artifactDigest===first.artifactDigest&&r.artifactBytesVerified===false)],
  ['automatic delivery, native identity and artifact truth are never inferred',summary.autoDeliver===false&&summary.liveIdentityVerified===false&&summary.assertionsAreVerifiedTruth===false]
 ].map(([name,pass])=>({name,pass:!!pass}));
 return {ok:checks.every(c=>c.pass),command:'workroom-demo',fixtureOnly:true,processesReopened:2,fictionalDaysBetween:6,checks,total:checks.length,artifactDigest:first.artifactDigest,publicProjection:{summary,decisions,artifacts,handoffs,provenance:[proposal.record,accept.record,replacement.record]},claimCeiling:'Two local fictional signed actor processes, verified chain and separately retained trusted checkpoint; no actual native call, platform identity, authority transfer, private content or external delivery.'};
}
function runDemo(){
 const parent=fs.mkdtempSync(path.join(os.tmpdir(),'roomline-workroom-demo-'));
 try{return createDemoFixture(path.join(parent,'fixture'));}
 catch{return {ok:false,command:'workroom-demo',fixtureOnly:true,status:'fixture_failed',claimCeiling:'No live actions; inspect only the offline fixture tests.'};}
 finally{fs.rmSync(parent,{recursive:true,force:true});}
}
function readStdinBounded(){
 const chunks=[];let n=0;for(;;){const b=Buffer.alloc(4096),count=fs.readSync(0,b,0,b.length,null);if(!count)break;n+=count;if(n>65536)throw Error('input bound');chunks.push(b.subarray(0,count));}
 return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
function main(args){
 try{
  if(args.length===3&&args[0]==='--internal-phase'&&['offer','accept'].includes(args[1])){
   const value=phase(args[2],args[1],readStdinBounded());process.stdout.write(JSON.stringify(value)+'\n');return 0;
  }
  let out;
  if(args.length===0)out=runDemo();
  else if(args.length===2&&args[0]==='--fixture-dir'&&path.isAbsolute(args[1])&&!fs.existsSync(args[1]))out=createDemoFixture(args[1]);
  else return 2;
  process.stdout.write(JSON.stringify(out)+'\n');return out.ok?0:1;
 }catch{process.stdout.write(JSON.stringify({ok:false,status:'fixture_failed',fixtureOnly:true})+'\n');return 1;}
}
module.exports={createDemoFixture,runDemo};
if(require.main===module)process.exitCode=main(process.argv.slice(2));
