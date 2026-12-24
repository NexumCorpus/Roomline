'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const {appendReceipt,verifyJournal,scopeSnapshot,makeHandoff,resumeGate,viewHandoff,returnQuestions,createStore,readStore,appendStore}=require('./owner-continuity.cjs');
const scope={workroom:'fixture-room',task:'fixture-task'},adjacent={workroom:'fixture-room',task:'other-task'};
const source=(ref,mode='explicit-direction',actor='owner',attestation='owner-event-adapter-attested',segment='unit')=>({actor,mode,attestation,eventRef:ref,segment,receivedAt:100,words:'Fictional exact source segment '+ref+'/'+segment});
function event(id,kind,key,{scope:s=scope,prior=null,src=source(id,kind==='correction'?'explicit-correction':kind==='revocation'?'explicit-revocation':'explicit-direction'),interpretation='Fictional interpreted intent '+id,related=[]}={}){return {id,kind,scope:s,key,prior,source:src,interpretation,related};}
function add(records,e){const v=verifyJournal(records);assert(v.ok);const r=appendReceipt(records,v.head,e);assert(r.ok,JSON.stringify(r));records.push(r.receipt);return r.receipt;}
function initial(){const records=[],a=add(records,event('a','direction','review',{src:source('owner-event-one','explicit-direction','owner','owner-event-adapter-attested','review')})),b=add(records,event('b','direction','preserve',{src:source('owner-event-one','explicit-direction','owner','owner-event-adapter-attested','preserve')}));return {records,a,b};}
function handoff(records,{operationClass='local-review',directiveKey='review',s=scope}={}){const result=makeHandoff(records,{handoffId:'handoff-one',scope:s,progress:[{kind:'observed',claim:'One fictional test passed',evidenceRef:'fixture-receipt-one',attribution:null},{kind:'reported',claim:'Reviewer reported one uncertain edge',evidenceRef:'fixture-review-one',attribution:'fixture-reviewer'},{kind:'inferred',claim:'The next test may separate two cases',evidenceRef:'fixture-basis',attribution:null}],unknowns:['Second test has not run'],nextAction:{scope:s,description:'Review the recorded evidence',directiveKey,operationClass}});assert(result.ok);return result.handoff;}
test('interruption/reconnect retains exact owner-event segments, source vs interpretation and progress',()=>{
 const {records,a,b}=initial(),h=handoff(records);
 const resumed=resumeGate(JSON.parse(JSON.stringify(records)),JSON.parse(JSON.stringify(h)));
 assert.equal(resumed.decision,'context-ready');assert.equal(resumed.canExecute,false);assert.equal(resumed.actionAuthorityGranted,false);
 assert.equal(h.progress[0].kind,'observed');assert.equal(h.progress[1].attribution,'fixture-reviewer');assert.equal(h.unknowns[0],'Second test has not run');
 const snap=scopeSnapshot(records,scope);assert.equal(snap.directions.length,2);
 const review=snap.directions.find(x=>x.key==='review');assert.equal(review.source.words,a.event.source.words);assert.equal(review.interpretation,a.event.interpretation);assert.equal(a.event.source.eventRef,b.event.source.eventRef);assert.notEqual(a.event.source.segment,b.event.source.segment);
});
test('partial correction stales only exact revision, preserves adjacent intent and historical source',()=>{
 const {records,a,b}=initial(),h=handoff(records);
 const c=add(records,event('c','correction','review',{prior:a.hash}));
 const r=resumeGate(records,h);assert.equal(r.decision,'review-required');assert.equal(r.code,'scoped-direction-changed');
 assert.deepEqual(r.changed,[{key:'review',previous:a.hash,current:c.hash,reason:'corrected'}]);assert.deepEqual(r.retained,[{key:'preserve',status:'active',receiptHash:b.hash}]);
 assert.equal(records[0].event.source.words,a.event.source.words);
 const fresh=resumeGate(records,handoff(records));assert.equal(fresh.decision,'context-ready');assert.equal(fresh.canExecute,false);
});
test('adjacent scope correction does not stale current task, mismatched correction refused',()=>{
 const {records,a}=initial(),h=handoff(records);
 const other=add(records,event('other','direction','review',{scope:adjacent}));add(records,event('other-revision','correction','review',{scope:adjacent,prior:other.hash}));
 assert.equal(resumeGate(records,h).decision,'context-ready');
 assert.equal(appendReceipt(records,verifyJournal(records).head,event('wrong','correction','preserve',{prior:a.hash})).code,'stale-or-out-of-scope-prior');
 assert.equal(appendReceipt(records,verifyJournal(records).head,event('wrongscope','correction','review',{scope:adjacent,prior:a.hash})).code,'stale-or-out-of-scope-prior');
});
test('withdrawal blocks previous handoff, tombstone cannot be silently revived',()=>{
 const {records,a}=initial(),h=handoff(records);const withdrawal=add(records,event('withdraw','revocation','review',{prior:a.hash}));
 const r=resumeGate(records,h);assert.equal(r.decision,'blocked');assert.equal(r.changed[0].reason,'revoked');
 assert.equal(appendReceipt(records,verifyJournal(records).head,event('old-revive','correction','review',{prior:withdrawal.hash})).code,'stale-or-out-of-scope-prior');
 assert.equal(appendReceipt(records,verifyJournal(records).head,event('new-revive','direction','review')).code,'direction-key-already-used');
 assert.equal(resumeGate(records,handoff(records)).decision,'review-required');
});
test('suggestions stay proposals; untrusted actor cannot write directions or supersede owner intent',()=>{
 const {records,a}=initial(),h=handoff(records);
 const src=source('advisor-suggestion','suggestion','advisor','author-supplied');
 add(records,event('s','suggestion','review',{scope:adjacent,src}));
 assert.equal(resumeGate(records,h).decision,'context-ready');
 assert.equal(appendReceipt(records,verifyJournal(records).head,event('bad','correction','review',{prior:a.hash,src:source('advisor-conflicting-direction','explicit-correction','advisor','author-supplied')})).code,'owner-event-required');
 assert.equal(appendReceipt(records,verifyJournal(records).head,event('replay','direction','new-key',{src:a.event.source})).code,'event-replayed');
});
test('an unresolved semantic conflict blocks resume; only exact owner resolution can settle it',()=>{
 const {records,a,b}=initial(),h=handoff(records);
 const conflicted=add(records,event('conflict','conflict-open','conflict-one',{src:source('observer-conflict','conflict-observed','observer','author-supplied'),related:[{key:'review',receiptHash:a.hash},{key:'preserve',receiptHash:b.hash}]}));
 assert.equal(resumeGate(records,h).code,'unresolved-scoped-conflict');
 const conflictHandoff=handoff(records);assert.equal(resumeGate(records,conflictHandoff).decision,'blocked');
 assert.equal(appendReceipt(records,verifyJournal(records).head,event('bad-resolution','conflict-resolve','conflict-one',{prior:conflicted.hash,src:source('advisor-resolution','explicit-conflict-resolution','advisor','author-supplied')})).code,'owner-conflict-resolution-required');
 add(records,event('resolution','conflict-resolve','conflict-one',{prior:conflicted.hash,src:source('owner-resolution','explicit-conflict-resolution')}));
 assert.equal(resumeGate(records,conflictHandoff).code,'conflict-revision-changed');
 assert.equal(resumeGate(records,handoff(records)).decision,'context-ready');
 const snap=scopeSnapshot(records,scope);assert.equal(snap.directions.find(x=>x.key==='preserve').receiptHash,b.hash);
});
test('external effects, disclosure and missing direction never acquire fresh authority from resume',()=>{
 const {records}=initial();
 for(const operationClass of ['external-effect','disclosure','unknown']){const r=resumeGate(records,handoff(records,{operationClass}));assert.equal(r.code,'fresh-external-authority-required');assert.equal(r.actionAuthorityGranted,false);assert.equal(r.disclosureAuthorized,false);}
 assert.equal(resumeGate(records,handoff(records,{directiveKey:'nonexistent'})).code,'no-current-direction-for-next-action');
});
test('private handoff is withheld from external audience, mismatched owner or requested send',()=>{
 const {records}=initial(),h=handoff(records);
 for(const context of [{audience:'public',sameOwnerContextAttested:true,requestedEffect:'local-read-only'},{audience:'owner-private',sameOwnerContextAttested:false,requestedEffect:'local-read-only'},{audience:'owner-private',sameOwnerContextAttested:true,requestedEffect:'send'},{audience:'external',sameOwnerContextAttested:true,requestedEffect:'local-read-only',approved:true}]){
  const r=viewHandoff(h,context);assert.equal(r.decision,'withhold');assert(!Object.hasOwn(r,'handoff'));assert(!JSON.stringify(r).includes('One fictional test passed'));assert.equal(r.disclosureAuthorized,false);}
 const good=viewHandoff(h,{audience:'owner-private',sameOwnerContextAttested:true,requestedEffect:'local-read-only'});assert(good.ok);assert.equal(good.sourceIdentityVerifiedHere,false);assert.equal(good.disclosureAuthorized,false);
});
test('snapshot forged or edited rejected even if fabricated unkeyed checksum recomputed',()=>{
 const {records}=initial(),h=handoff(records);
 const changed={...h,directionRefs:[]};assert.equal(resumeGate(records,changed).code,'handoff-invalid');
 function canon(x){if(x===null||typeof x!=='object')return JSON.stringify(x);if(Array.isArray(x))return '['+x.map(canon).join(',')+']';return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canon(x[k])).join(',')+'}';}
 const {hash,...body}=changed;changed.hash=crypto.createHash('sha256').update(canon(body)).digest('hex');
 assert.equal(resumeGate(records,changed).code,'handoff-snapshot-forged');
 const broken=JSON.parse(JSON.stringify(records));broken[0].event.interpretation='altered';assert.equal(verifyJournal(broken).code,'receipt-chain-invalid');
});
test('dormant inquiry returns only on relevant new work, never creates or authorizes a task',()=>{
 const {records}=initial();
 const q=add(records,event('question','question-open','unformed',{src:source('question-source','open-inquiry','assistant','author-supplied'),interpretation:'What changes when the fixture is seen from the other side?'}));
 assert.equal(returnQuestions(records,{scope,questionKeys:['unformed'],evidenceRef:'question-source',kind:'observed-new-work'}).candidates.length,0);
 assert.equal(returnQuestions(records,{scope:adjacent,questionKeys:['unformed'],evidenceRef:'new-fixture-evidence',kind:'observed-new-work'}).candidates.length,0);
 const ret=returnQuestions(records,{scope,questionKeys:['unformed'],evidenceRef:'new-fixture-evidence',kind:'observed-new-work'});assert.equal(ret.candidates.length,1);assert.equal(ret.taskCreated,false);assert.equal(ret.candidates[0].taskCreated,false);
 const note=add(records,event('note','question-note','unformed',{prior:q.hash,src:source('new-fixture-evidence','observed-evidence','observer','author-supplied')}));
 assert.equal(returnQuestions(records,{scope,questionKeys:['unformed'],evidenceRef:'new-fixture-evidence',kind:'observed-new-work'}).candidates.length,0);
 add(records,event('resolve','question-resolve','unformed',{prior:note.hash,src:source('new-completed-evidence','reported-evidence','observer','attributed-report')}));
 assert.equal(returnQuestions(records,{scope,questionKeys:['unformed'],evidenceRef:'later-evidence',kind:'observed-new-work'}).candidates.length,0);
});
test('durable local store compare-and-append, restart read, stale writer and tamper block',()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'owner-continuity-fixture-')),store=path.join(tmp,'journal');
 try{
  assert(createStore(store).ok);assert.equal(createStore(store).ok,false);const a=appendStore(store,null,event('first','direction','review'));assert(a.ok&&a.persisted);
  assert.equal(appendStore(store,null,event('stale','direction','preserve')).code,'stale-journal-head');
  const restored=readStore(store);assert.equal(restored.head,a.head);const h=handoff(restored.records);assert.equal(resumeGate(restored.records,h).decision,'context-ready');
  fs.writeFileSync(path.join(store,'owner-directions.lock'),'fixture');assert.equal(appendStore(store,a.head,event('busy','direction','preserve')).code,'store-writer-busy');fs.unlinkSync(path.join(store,'owner-directions.lock'));
  fs.appendFileSync(path.join(store,'owner-directions.jsonl'),'{partial');assert.equal(readStore(store).code,'partial-receipt');assert.equal(appendStore(store,a.head,event('after-corrupt','direction','preserve')).code,'partial-receipt');
 }finally{const real=fs.realpathSync(tmp);if(path.dirname(real)===fs.realpathSync(os.tmpdir())&&path.basename(real).startsWith('owner-continuity-fixture-'))fs.rmSync(real,{recursive:true,force:true});}
});

test('durable handoff reopens in a fresh Node process; external head anchor detects truncation',()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'owner-continuity-fixture-')),store=path.join(tmp,'journal');
 try{
  assert(createStore(store).ok);const a=appendStore(store,null,event('first','direction','review'));assert(a.ok);
  const h=handoff(readStore(store).records),second=appendStore(store,a.head,event('second','direction','preserve'));assert(second.ok);
  const child=require('node:child_process').spawnSync(process.execPath,['-e',"const j=require('./owner-continuity.cjs');const r=j.readStore(process.argv[1],process.argv[2]);const h=JSON.parse(process.argv[3]);const x=j.resumeGate(r.records,h);console.log(JSON.stringify({read:r.ok,decision:x.decision,reason:x.changed[0].reason,canExecute:x.canExecute}))",store,second.head,JSON.stringify(h)],{cwd:__dirname,encoding:'utf8'});
  assert.equal(child.status,0);assert.deepEqual(JSON.parse(child.stdout),{read:true,decision:'review-required',reason:'new-direction',canExecute:false});
  const file=path.join(store,'owner-directions.jsonl');const line=fs.readFileSync(file,'utf8').split('\n')[0]+'\n';fs.writeFileSync(file,line);
  assert(readStore(store).ok);assert.equal(readStore(store,second.head).code,'persisted-head-mismatch');
 }finally{const real=fs.realpathSync(tmp);if(path.dirname(real)===fs.realpathSync(os.tmpdir())&&path.basename(real).startsWith('owner-continuity-fixture-'))fs.rmSync(real,{recursive:true,force:true});}
});
test('out-of-scope next action rejected at envelope creation; unrelated suggestion never becomes a task',()=>{
 const {records}=initial();const h=makeHandoff(records,{handoffId:'cross-scope',scope,progress:[],unknowns:[],nextAction:{scope:adjacent,description:'Unapproved transfer',directiveKey:'review',operationClass:'disclosure'}});
 assert.equal(h.code,'handoff-shape-or-scope');assert.equal(h.canExecute,false);
});

test('bounded query adapter accepts only host-opted roots/scopes and returns metadata, not private receipts',()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'owner-continuity-fixture-')),store=path.join(tmp,'journal');
 try{
  const {createQueryAdapter}=require('./continuity-query.cjs');assert(createStore(store).ok);const a=appendStore(store,null,event('first','direction','review'));assert(a.ok);
  const h=handoff(readStore(store).records),file=path.join(store,'owner-directions.jsonl'),before=fs.readFileSync(file);
  const q=createQueryAdapter([{alias:'fixture-store',directory:store,scopes:[scope],expectedHead:a.head}]);
  const metadata=q({op:'scope-status',storeAlias:'fixture-store',scope});assert(metadata.ok);assert.equal(metadata.anchor,'matched');assert.equal(metadata.result.activeDirections,1);assert.equal(metadata.privateContentReturned,false);assert(!JSON.stringify(metadata).includes('Fictional exact source'));
  const r=q({op:'resume-status',storeAlias:'fixture-store',scope,handoff:h});assert(r.ok);assert.equal(r.result.decision,'context-ready');assert(!r.canExecute);assert(!JSON.stringify(r).includes('One fictional test passed'));
  for(const bad of [{op:'scope-status',storeAlias:'../escape',scope},{op:'scope-status',storeAlias:'unknown',scope},{op:'scope-status',storeAlias:'fixture-store',scope:adjacent},{op:'scope-status',storeAlias:'fixture-store',scope,path:store},{op:'resume-status',storeAlias:'fixture-store',scope:adjacent,handoff:h}]){const x=q(bad);assert.equal(x.ok,false);assert(!JSON.stringify(x).includes(store));}
  assert.deepEqual(fs.readFileSync(file),before);
  const changed=appendStore(store,a.head,event('later','direction','preserve'));assert(changed.ok);assert.equal(q({op:'scope-status',storeAlias:'fixture-store',scope}).code,'host-head-anchor-mismatch');
  const latest=createQueryAdapter([{alias:'fixture-store',directory:store,scopes:[scope],expectedHead:changed.head}]);assert.equal(latest({op:'resume-status',storeAlias:'fixture-store',scope,handoff:h}).result.decision,'review-required');
 }finally{const real=fs.realpathSync(tmp);if(path.dirname(real)===fs.realpathSync(os.tmpdir())&&path.basename(real).startsWith('owner-continuity-fixture-'))fs.rmSync(real,{recursive:true,force:true});}
});

test('receipt cap fails before append rather than poisoning the durable store',()=>{
 const records=[];let previous=null;function canon(x){if(x===null||typeof x!=='object')return JSON.stringify(x);if(Array.isArray(x))return '['+x.map(canon).join(',')+']';return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canon(x[k])).join(',')+'}';}
 for(let i=1;i<=1024;i++){const base={schema:'roomline.owner-continuity.v1',seq:i,previous,event:event('cap-'+i,'direction','key-'+i)};const hash=crypto.createHash('sha256').update(canon(base)).digest('hex');records.push({...base,hash});previous=hash;}
 assert(verifyJournal(records).ok);assert.equal(appendReceipt(records,previous,event('overflow','direction','extra')).code,'journal-capacity');
});
