'use strict';
// Synthetic owner-direction checkpoint. No conversation import, native memory, or effects.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),cp=require('node:child_process'),assert=require('node:assert/strict');
const c=require('../owner-continuity/owner-continuity.cjs');
const {queryOwnerContinuity}=require('./owner-continuity-read.cjs');
const scope={workroom:'fictional-workroom',task:'fictional-task'},other={workroom:'fictional-workroom',task:'unrelated-task'};
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const encode=x=>Buffer.from(JSON.stringify(x,null,2)+'\n','utf8');
function spec(id,kind,key,{s=scope,prior=null,segment='unit',eventRef=id,actor='owner',attestation='owner-event-adapter-attested',mode=kind==='correction'?'explicit-correction':'explicit-direction'}={}){
 return {id,kind,scope:s,key,prior,source:{actor,mode,attestation,eventRef,segment,receivedAt:100,words:'Fictional owner segment '+key+' / '+id},interpretation:'Fictional interpretation '+key+' / '+id,related:[]};
}
function freshHandoff(records){
 const r=c.makeHandoff(records,{handoffId:'fictional-task-checkpoint',scope,progress:[{kind:'observed',claim:'Fictional artifact check passed',evidenceRef:'fixture-check',attribution:null},{kind:'reported',claim:'Fictional reviewer reported a gap',evidenceRef:'fixture-review',attribution:'fixture-reviewer'},{kind:'inferred',claim:'A later check may resolve it',evidenceRef:'fixture-inference',attribution:null}],unknowns:['Fictional second check remains open'],nextAction:{scope,description:'Review fictional evidence',directiveKey:'review',operationClass:'local-review'}});
 assert(r.ok);return r.handoff;
}
function actualChild(store,trust,op){
 const p=cp.spawnSync(process.execPath,[path.join(__dirname,'owner-continuity-read.cjs'),'--store-dir',store,'--trust-dir',trust,op],{encoding:'utf8',timeout:12000,maxBuffer:65536,windowsHide:true,shell:false});
 if(p.stderr||![0,1].includes(p.status))throw Error('read-only child refused');
 const value=JSON.parse(p.stdout);assert.equal(value.ok,p.status===0);return value;
}
function createContinuityFixture(base){
 assert(path.isAbsolute(base));fs.mkdirSync(base);const store=path.join(base,'owner-journal'),trust=path.join(base,'owner-trust'),bridge=path.join(base,'bridge-fixture');
 fs.mkdirSync(trust);fs.mkdirSync(bridge);assert(c.createStore(store).ok);
 let head=null;
 const add=event=>{const r=c.appendStore(store,head,event);assert(r.ok,JSON.stringify(r));head=r.head;return r;};
 const review=add(spec('first','direction','review',{eventRef:'fictional-owner-event',segment:'review'}));
 const preserve=add(spec('second','direction','preserve',{eventRef:'fictional-owner-event',segment:'preserve'}));
 const initial=c.readStore(store,head);assert(initial.ok);const old=freshHandoff(initial.records),handoffBytes=encode(old);
 fs.writeFileSync(path.join(trust,'handoff.json'),handoffBytes,{flag:'wx',mode:0o600});
 const anchor=()=>fs.writeFileSync(path.join(trust,'owner-checkpoint.json'),encode({schema:'roomline.owner-checkpoint.v1',scope,expectedHead:head,handoffSha256:sha(handoffBytes)}),{mode:0o600});
 anchor();
 const start=actualChild(store,trust,'resume-status');
 assert(start.ok);
 // Another task changes; explicit new host head retained, current scope unchanged.
 const adjacent=add(spec('adjacent','direction','review',{s:other}));
 add(spec('adjacent-revised','correction','review',{s:other,prior:adjacent.head}));anchor();
 const unaffected=actualChild(store,trust,'resume-status');
 // Partial correction to one of two distinct directives. Keep the old handoff.
 const correction=add(spec('partial-correction','correction','review',{prior:review.head}));
 const stale=actualChild(store,trust,'resume-status'); // anchor not advanced yet
 anchor();const resumed=actualChild(store,trust,'resume-status');
 const snapshot=actualChild(store,trust,'scope-status');
 const journalAfter=c.readStore(store,head);assert(journalAfter.ok);
 const local=c.scopeSnapshot(journalAfter.records,scope);
 const localResume=c.resumeGate(journalAfter.records,old);
 const refused=c.appendStore(store,head,spec('untrusted-advisor','correction','review',{prior:correction.head,actor:'advisor',attestation:'author-supplied'}));
 const original=c.verifyJournal(journalAfter.records);
 const fresh=c.resumeGate(journalAfter.records,freshHandoff(journalAfter.records));
 const checks=[
  ['fresh child reopens exact anchored context without authority',start.result?.decision==='context-ready'&&start.canExecute===false],
  ['correction in adjacent task does not stale current task',unaffected.ok&&unaffected.result.decision==='context-ready'],
  ['stale independently retained head refuses resume',!stale.ok&&stale.code==='host-head-anchor-mismatch'],
  ['latest explicitly retained head shows review required',resumed.ok&&resumed.result.decision==='review-required'&&resumed.result.code==='scoped-direction-changed'],
  ['one changed key and one retained key, not global rewrite',resumed.result.changedCount===1&&resumed.result.retainedCount===1&&localResume.changed[0].key==='review'&&localResume.retained[0].key==='preserve'],
  ['unaffected directive still refers to original receipt',local.ok&&local.directions.find(x=>x.key==='preserve').receiptHash===preserve.head],
  ['original source segment distinct from interpreted intent',original.ok&&journalAfter.records[0].event.source.words!==journalAfter.records[0].event.interpretation&&journalAfter.records[0].event.source.segment==='review'],
  ['advisor correction cannot acquire owner-event authority',!refused.ok&&refused.code==='owner-event-required'],
  ['re-read current scope counts two active directions',snapshot.ok&&snapshot.result.activeDirections===2],
  ['explicit reconstructed handoff is context-ready only',fresh.decision==='context-ready'&&fresh.canExecute===false],
  ['metadata queries return no private words or progress',![start,unaffected,resumed,snapshot].some(x=>JSON.stringify(x).includes('Fictional owner segment')||JSON.stringify(x).includes('Fictional artifact check'))],
  ['no action, disclosure, native memory or identity claimed',[start,unaffected,resumed,snapshot].every(x=>!x.actionAuthorityGranted&&!x.disclosureAuthorized&&!x.nativeMemoryAccessed&&!x.sourceIdentityVerifiedHere)]
 ].map(([name,pass])=>({name,pass:!!pass}));
 return {ok:checks.every(x=>x.pass),command:'continuity-demo',fixtureOnly:true,checks,total:checks.length,scopeStatus:snapshot,resumeBefore:start,resumeAfterCorrection:resumed,claimCeiling:'Synthetic scoped owner-event assertions and local unkeyed hash-chain/anchor; no actual owner identity, native memory, independently verified progress or action authority.'};
}
function runDemo(){
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'roomline-continuity-demo-'));
 try{return createContinuityFixture(path.join(tmp,'fixture'));}
 catch{return {ok:false,command:'continuity-demo',fixtureOnly:true,status:'fixture-failed'};}
 finally{const real=fs.realpathSync(tmp);if(path.dirname(real)===fs.realpathSync(os.tmpdir())&&path.basename(real).startsWith('roomline-continuity-demo-'))fs.rmSync(real,{recursive:true,force:true});}
}
function main(args){
 try{
  const out=args.length===0?runDemo():args.length===2&&args[0]==='--fixture-dir'&&path.isAbsolute(args[1])&&!fs.existsSync(args[1])?createContinuityFixture(args[1]):null;
  if(!out)return 2;process.stdout.write(JSON.stringify(out)+'\n');return out.ok?0:1;
 }catch{process.stdout.write(JSON.stringify({ok:false,status:'fixture-failed',fixtureOnly:true})+'\n');return 1;}
}
module.exports={createContinuityFixture,runDemo};
if(require.main===module)process.exitCode=main(process.argv.slice(2));
