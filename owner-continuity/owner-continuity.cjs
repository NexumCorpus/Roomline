'use strict';
// Owner-direction continuity over supplied, attributed events. Never authorizes actions,
// verifies identities, injects native memory, contacts external services, or transmits data.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const SCHEMA='roomline.owner-continuity.v1',HANDOFF='roomline.task-handoff.v1';
const id=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,95}$/.test(x);
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const text=(x,max=2048)=>typeof x==='string'&&x.trim().length>0&&x.length<=max&&!/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(x);
const exact=(x,keys)=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const scopeOK=s=>exact(s,['workroom','task'])&&id(s.workroom)&&id(s.task);
const sameScope=(a,b)=>scopeOK(a)&&scopeOK(b)&&a.workroom===b.workroom&&a.task===b.task;
const keyOf=(s,k)=>JSON.stringify([s.workroom,s.task,k]);
function canonical(x){if(x===null||typeof x!=='object'){if(typeof x==='number'&&!Number.isFinite(x))throw Error('nonfinite');return JSON.stringify(x);}if(Array.isArray(x))return '['+x.map(canonical).join(',')+']';return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}';}
const hash=x=>crypto.createHash('sha256').update(canonical(x)).digest('hex');
const clone=x=>JSON.parse(JSON.stringify(x));
const fail=code=>({ok:false,code,canExecute:false,actionAuthorityGranted:false,disclosureAuthorized:false});
const roles=new Set(['owner','assistant','advisor','observer']);
const kinds=new Set(['direction','correction','revocation','suggestion','question-open','question-note','question-resolve','conflict-open','conflict-resolve']);
const directionKinds=new Set(['direction','correction','revocation']);
const questionKinds=new Set(['question-open','question-note','question-resolve']);
const modes=new Set(['explicit-direction','explicit-correction','explicit-revocation','suggestion','observed-evidence','reported-evidence','open-inquiry','conflict-observed','explicit-conflict-resolution']);
const attestations=new Set(['owner-event-adapter-attested','author-supplied','attributed-report']);
function sourceOK(s){
 return exact(s,['actor','mode','attestation','eventRef','segment','receivedAt','words'])&&roles.has(s.actor)&&modes.has(s.mode)&&attestations.has(s.attestation)&&id(s.eventRef)&&id(s.segment)&&Number.isSafeInteger(s.receivedAt)&&s.receivedAt>=0&&text(s.words);
}
function eventOK(e){
 return exact(e,['id','kind','scope','key','prior','source','interpretation','related'])&&id(e.id)&&kinds.has(e.kind)&&scopeOK(e.scope)&&id(e.key)&&(e.prior===null||digest(e.prior))&&sourceOK(e.source)&&text(e.interpretation)&&Array.isArray(e.related)&&e.related.length<=8&&e.related.every(x=>exact(x,['key','receiptHash'])&&id(x.key)&&digest(x.receiptHash))&&new Set(e.related.map(x=>x.key)).size===e.related.length;
}
function stateEmpty(){return {head:null,seq:0,directions:new Map(),questions:new Map(),conflicts:new Map(),suggestions:[],events:new Set(),sourceRefs:new Set()};}
function sourceRef(s){return JSON.stringify([s.actor,s.eventRef,s.segment]);}
function apply(state,event,receipt){
 if(!eventOK(event))return 'event-shape';
 if(state.events.has(event.id)||state.sourceRefs.has(sourceRef(event.source)))return 'event-replayed';
 const k=keyOf(event.scope,event.key),src=event.source,current=state.directions.get(k),q=state.questions.get(k),conflict=state.conflicts.get(k);
 if(event.kind!=='conflict-open'&&event.related.length)return 'related-references-out-of-scope';
 if(directionKinds.has(event.kind)){
  const wanted={'direction':'explicit-direction','correction':'explicit-correction','revocation':'explicit-revocation'}[event.kind];
  if(src.actor!=='owner'||src.attestation!=='owner-event-adapter-attested'||src.mode!==wanted)return 'owner-event-required';
  // Exact scoped revision only. A previously revoked key is terminal: a new owner direction must use a distinct key.
  if(event.kind==='direction'){if(event.prior!==null||current)return 'direction-key-already-used';}
  else {
   if(!current||current.status!=='active'||event.prior!==current.receiptHash)return 'stale-or-out-of-scope-prior';
  }
  state.directions.set(k,{scope:clone(event.scope),key:event.key,status:event.kind==='revocation'?'revoked':'active',receiptHash:receipt.hash,sequence:receipt.seq,source:clone(src),interpretation:event.interpretation,prior:event.prior});
 }else if(event.kind==='conflict-open'){
   if(conflict||event.prior!==null||src.mode!=='conflict-observed'||event.related.length<1||event.related.some(x=>{const d=state.directions.get(keyOf(event.scope,x.key));return !d||d.status!=='active'||x.receiptHash!==d.receiptHash;}))return 'conflict-references-invalid';
   state.conflicts.set(k,{scope:clone(event.scope),key:event.key,status:'unresolved',receiptHash:receipt.hash,related:clone(event.related),source:clone(src),interpretation:event.interpretation});
 }else if(event.kind==='conflict-resolve'){
   if(!conflict||conflict.status!=='unresolved'||event.prior!==conflict.receiptHash||src.actor!=='owner'||src.attestation!=='owner-event-adapter-attested'||src.mode!=='explicit-conflict-resolution')return 'owner-conflict-resolution-required';
   state.conflicts.set(k,{...conflict,status:'resolved',receiptHash:receipt.hash,resolution:{source:clone(src),interpretation:event.interpretation}});
 }else if(event.kind==='suggestion'){
  if(event.prior!==null||src.mode!=='suggestion'||src.attestation==='owner-event-adapter-attested')return 'suggestion-not-directive';
  state.suggestions.push({scope:clone(event.scope),key:event.key,receiptHash:receipt.hash,source:clone(src),interpretation:event.interpretation});
 }else if(questionKinds.has(event.kind)){
  if(src.attestation==='owner-event-adapter-attested')return 'question-is-not-directive';
  if(event.kind==='question-open'){
   if(q||event.prior!==null||src.mode!=='open-inquiry')return 'question-open-invalid';
   state.questions.set(k,{scope:clone(event.scope),key:event.key,status:'dormant',receiptHash:receipt.hash,question:event.interpretation,notes:[],sourceRefs:[src.eventRef]});
  }else{
   if(!q||q.status!=='dormant'||event.prior!==q.receiptHash||src.mode!=='observed-evidence'&&src.mode!=='reported-evidence')return 'stale-question-or-no-evidence';
   const note={kind:src.mode,source:clone(src),interpretation:event.interpretation,receiptHash:receipt.hash};
   state.questions.set(k,{...q,notes:[...q.notes,note],sourceRefs:[...q.sourceRefs,src.eventRef],receiptHash:receipt.hash,status:event.kind==='question-resolve'?'resolved':'dormant'});
  }
 }
 state.events.add(event.id);state.sourceRefs.add(sourceRef(src));state.head=receipt.hash;state.seq=receipt.seq;
 return null;
}
function verifyJournal(records){
 if(!Array.isArray(records)||records.length>1024)return fail('journal-shape');
 const state=stateEmpty();
 try{
  for(const r of records){
   if(!exact(r,['schema','seq','previous','event','hash'])||r.schema!==SCHEMA||r.seq!==state.seq+1||r.previous!==state.head||!digest(r.hash)||r.hash!==hash({schema:r.schema,seq:r.seq,previous:r.previous,event:r.event}))return fail('receipt-chain-invalid');
   if(Buffer.byteLength(JSON.stringify(r),'utf8')>16384)return fail('receipt-size');
   const rejected=apply(state,r.event,r);if(rejected)return fail(rejected);
  }
 }catch{return fail('receipt-chain-invalid');}
 return {ok:true,head:state.head,sequence:state.seq,state,sourceIdentityVerifiedHere:false,historyAuthenticatedExternally:false};
}
function appendReceipt(records,expectedHead,event){
 const v=verifyJournal(records);if(!v.ok)return v;
 if(expectedHead!==v.head)return fail('stale-journal-head');
 if(records.length>=1024)return fail('journal-capacity');
 if(!eventOK(event))return fail('event-shape');
 const base={schema:SCHEMA,seq:v.sequence+1,previous:v.head,event:clone(event)};
 const receipt={...base,hash:hash(base)};
 if(Buffer.byteLength(JSON.stringify(receipt),'utf8')>16384)return fail('receipt-size');
 const denied=apply(v.state,receipt.event,receipt);if(denied)return fail(denied);
 return {ok:true,receipt,head:receipt.hash,sequence:receipt.seq,actionAuthorityGranted:false,disclosureAuthorized:false,sourceIdentityVerifiedHere:false};
}
function scopeSnapshot(records,scope){
 if(!scopeOK(scope))return fail('scope-shape');const v=verifyJournal(records);if(!v.ok)return v;
 const scoped=[...v.state.directions.values()].filter(x=>sameScope(x.scope,scope)).sort((a,b)=>a.key.localeCompare(b.key));
 return {ok:true,sequence:v.sequence,head:v.head,scope:clone(scope),directions:scoped.map(clone),conflicts:[...v.state.conflicts.values()].filter(x=>sameScope(x.scope,scope)).sort((a,b)=>a.key.localeCompare(b.key)).map(clone),suggestionCount:v.state.suggestions.filter(x=>sameScope(x.scope,scope)).length,sourceIdentityVerifiedHere:false,actionAuthorityGranted:false};
}
const progressOK=p=>exact(p,['kind','claim','evidenceRef','attribution'])&&['observed','reported','inferred'].includes(p.kind)&&text(p.claim,1024)&&id(p.evidenceRef)&&(p.kind==='reported'?id(p.attribution):p.attribution===null);
const classes=new Set(['local-review','local-draft','local-edit','external-effect','disclosure','unknown']);
const actionOK=a=>exact(a,['scope','description','directiveKey','operationClass'])&&scopeOK(a.scope)&&text(a.description,1024)&&(a.directiveKey===null||id(a.directiveKey))&&classes.has(a.operationClass);
function refs(snapshot){return snapshot.directions.map(x=>({key:x.key,status:x.status,receiptHash:x.receiptHash}));}
function conflictRefs(snapshot){return snapshot.conflicts.map(x=>({key:x.key,status:x.status,receiptHash:x.receiptHash}));}
function makeHandoff(records,input){
 if(!exact(input,['handoffId','scope','progress','unknowns','nextAction'])||!id(input.handoffId)||!scopeOK(input.scope)||!Array.isArray(input.progress)||input.progress.length>32||!input.progress.every(progressOK)||!Array.isArray(input.unknowns)||input.unknowns.length>32||!input.unknowns.every(x=>text(x,1024))||!actionOK(input.nextAction)||!sameScope(input.scope,input.nextAction.scope))return fail('handoff-shape-or-scope');
 const snap=scopeSnapshot(records,input.scope);if(!snap.ok)return snap;
 const body={schema:HANDOFF,handoffId:input.handoffId,scope:clone(input.scope),journalHead:snap.head,journalSequence:snap.sequence,directionRefs:refs(snap),conflictRefs:conflictRefs(snap),progress:clone(input.progress),unknowns:clone(input.unknowns),nextAction:clone(input.nextAction),audience:'owner-private',evidenceVerifiedHere:false,sourceIdentityVerifiedHere:false,actionAuthorityGranted:false,disclosureAuthorized:false};
 return {ok:true,handoff:{...body,hash:hash(body)}};
}
function handoffValid(h){
 if(!exact(h,['schema','handoffId','scope','journalHead','journalSequence','directionRefs','conflictRefs','progress','unknowns','nextAction','audience','evidenceVerifiedHere','sourceIdentityVerifiedHere','actionAuthorityGranted','disclosureAuthorized','hash'])||h.schema!==HANDOFF||!id(h.handoffId)||!scopeOK(h.scope)||(h.journalHead!==null&&!digest(h.journalHead))||!Number.isSafeInteger(h.journalSequence)||h.journalSequence<0||h.audience!=='owner-private'||h.evidenceVerifiedHere!==false||h.sourceIdentityVerifiedHere!==false||h.actionAuthorityGranted!==false||h.disclosureAuthorized!==false||!Array.isArray(h.directionRefs)||h.directionRefs.length>1024||!h.directionRefs.every(x=>exact(x,['key','status','receiptHash'])&&id(x.key)&&['active','revoked'].includes(x.status)&&digest(x.receiptHash))||new Set(h.directionRefs.map(x=>x.key)).size!==h.directionRefs.length||!Array.isArray(h.conflictRefs)||h.conflictRefs.length>1024||!h.conflictRefs.every(x=>exact(x,['key','status','receiptHash'])&&id(x.key)&&['unresolved','resolved'].includes(x.status)&&digest(x.receiptHash))||new Set(h.conflictRefs.map(x=>x.key)).size!==h.conflictRefs.length||!Array.isArray(h.progress)||h.progress.length>32||!h.progress.every(progressOK)||!Array.isArray(h.unknowns)||h.unknowns.length>32||!h.unknowns.every(x=>text(x,1024))||!actionOK(h.nextAction)||!sameScope(h.scope,h.nextAction.scope)||!digest(h.hash))return false;
 const {hash:stored,...body}=h;return stored===hash(body);
}
function resumeGate(records,h){
 if(!handoffValid(h))return {...fail('handoff-invalid'),decision:'blocked'};
 const now=scopeSnapshot(records,h.scope);if(!now.ok)return {...now,decision:'blocked'};
 // Verify handoff snapshot against the exact historical prefix, not a caller-supplied reference list.
 if(h.journalSequence>records.length||((h.journalSequence===0?null:records[h.journalSequence-1].hash)!==h.journalHead))return {...fail('handoff-prefix-missing'),decision:'blocked'};
 const original=scopeSnapshot(records.slice(0,h.journalSequence),h.scope);if(!original.ok||canonical(refs(original))!==canonical(h.directionRefs)||canonical(conflictRefs(original))!==canonical(h.conflictRefs))return {...fail('handoff-snapshot-forged'),decision:'blocked'};
 const before=new Map(h.directionRefs.map(x=>[x.key,x])),after=new Map(refs(now).map(x=>[x.key,x])),retained=[],changed=[];
 for(const k of new Set([...before.keys(),...after.keys()])){
  const a=before.get(k),b=after.get(k);if(a&&b&&a.receiptHash===b.receiptHash)retained.push({key:k,status:b.status,receiptHash:b.receiptHash});
  else changed.push({key:k,previous:a?.receiptHash??null,current:b?.receiptHash??null,reason:b?.status==='revoked'?'revoked':!a?'new-direction':!b?'missing-direction':'corrected'});
 }
 const common={canExecute:false,actionAuthorityGranted:false,disclosureAuthorized:false,requiresCurrentAuthorization:true,sourceIdentityVerifiedHere:false,retained,changed};
 const unresolved=conflictRefs(now).filter(x=>x.status==='unresolved');
 if(unresolved.length)return {ok:false,decision:'blocked',code:'unresolved-scoped-conflict',conflicts:unresolved,...common};
 if(canonical(conflictRefs(now))!==canonical(h.conflictRefs))return {ok:false,decision:'review-required',code:'conflict-revision-changed',...common};
 if(changed.length)return {ok:false,decision:changed.some(x=>x.reason==='revoked')?'blocked':'review-required',code:'scoped-direction-changed',...common};
 const chosen=after.get(h.nextAction.directiveKey);
 if(!chosen||chosen.status!=='active')return {ok:false,decision:'review-required',code:'no-current-direction-for-next-action',...common};
 if(['external-effect','disclosure','unknown'].includes(h.nextAction.operationClass))return {ok:false,decision:'review-required',code:'fresh-external-authority-required',...common};
 return {ok:true,decision:'context-ready',code:'same-scope-direction-unmodified',...common};
}
function viewHandoff(h,context){
 if(!handoffValid(h))return fail('handoff-invalid');
 // Caller-provided same-owner attestation is not native identity proof. No external audience path.
 if(!exact(context,['audience','sameOwnerContextAttested','requestedEffect'])||context.audience!=='owner-private'||context.sameOwnerContextAttested!==true||context.requestedEffect!=='local-read-only')return {...fail('private-handoff-withheld'),decision:'withhold',redacted:true};
 return {ok:true,decision:'local-review-only',handoff:clone(h),sourceIdentityVerifiedHere:false,disclosureAuthorized:false,canExecute:false,actionAuthorityGranted:false};
}
function returnQuestions(records,encounter){
 const v=verifyJournal(records);if(!v.ok)return v;
 if(!exact(encounter,['scope','questionKeys','evidenceRef','kind'])||!scopeOK(encounter.scope)||!Array.isArray(encounter.questionKeys)||encounter.questionKeys.length>64||!encounter.questionKeys.every(id)||encounter.kind!=='observed-new-work'||!id(encounter.evidenceRef))return fail('encounter-shape-or-no-new-work');
 const candidates=[];for(const k of [...new Set(encounter.questionKeys)]){
  const q=v.state.questions.get(keyOf(encounter.scope,k));
  if(q?.status==='dormant'&&!q.sourceRefs.includes(encounter.evidenceRef))candidates.push({key:k,questionReceiptHash:q.receiptHash,question:q.question,disposition:'consider',evidenceRef:encounter.evidenceRef,taskCreated:false});
 }
 return {ok:true,candidates,taskCreated:false,actionAuthorityGranted:false,disclosureAuthorized:false,sourceIdentityVerifiedHere:false};
}
// Bounded explicit local store: one immutable chain, compare-and-append, short lock, fsync.
// A partial or modified journal is blocked; no automatic corruption repair or lock removal.
const JOURNAL='owner-directions.jsonl',LOCK='owner-directions.lock';
function storeRoot(dir){
 const p=path.resolve(dir),st=fs.lstatSync(p);if(!st.isDirectory()||st.isSymbolicLink()||path.normalize(fs.realpathSync(p)).toLowerCase()!==path.normalize(p).toLowerCase())throw Error('store-is-not-ordinary');return p;
}
function createStore(dir){
 try{if(!path.isAbsolute(dir))return fail('absolute-store-required');const parent=storeRoot(path.dirname(dir));const p=path.join(parent,path.basename(dir));fs.mkdirSync(p);const f=fs.openSync(path.join(p,JOURNAL),'wx',0o600);fs.fsyncSync(f);fs.closeSync(f);return {ok:true,created:true,head:null};}catch{return fail('store-create-refused');}
}
function readStore(dir,expectedHead=undefined){
 try{const p=storeRoot(dir),f=path.join(p,JOURNAL),s=fs.lstatSync(f);if(!s.isFile()||s.isSymbolicLink()||s.size>8*1024*1024)return fail('store-file-refused');
  const raw=new TextDecoder('utf-8',{fatal:true}).decode(fs.readFileSync(f));if(raw.length&&!raw.endsWith('\n'))return fail('partial-receipt');
  const records=raw.length?raw.slice(0,-1).split('\n').map(line=>{const parsed=JSON.parse(line);if(JSON.stringify(parsed)!==line)throw Error('noncanonical storage line');return parsed;}):[];const checked=verifyJournal(records);if(!checked.ok)return checked;if(expectedHead!==undefined&&expectedHead!==checked.head)return fail('persisted-head-mismatch');
  return {ok:true,records,head:checked.head,sequence:checked.sequence,sourceIdentityVerifiedHere:false};
 }catch{return fail('store-read-refused');}
}
function appendStore(dir,expectedHead,event){
 let lockPath,fd;
 try{
  const p=storeRoot(dir);lockPath=path.join(p,LOCK);fd=fs.openSync(lockPath,'wx',0o600);
  const base=readStore(p);if(!base.ok)return base;
  const r=appendReceipt(base.records,expectedHead,event);if(!r.ok)return r;
  const file=path.join(p,JOURNAL),st=fs.lstatSync(file);if(!st.isFile()||st.isSymbolicLink())return fail('store-file-refused');
  const line=Buffer.from(JSON.stringify(r.receipt)+'\n','utf8');if(st.size+line.length>8*1024*1024)return fail('store-size');
  const out=fs.openSync(file,'a');try{const written=fs.writeSync(out,line);if(written!==line.length)return fail('partial-receipt');fs.fsyncSync(out);}finally{fs.closeSync(out);}
  const verified=readStore(p);if(!verified.ok||verified.head!==r.head)return fail('post-append-verification-failed');
  return {...r,persisted:true};
 }catch(e){return fail(e?.code==='EEXIST'?'store-writer-busy':'store-append-refused');}
 finally{if(fd!==undefined){try{fs.closeSync(fd);}catch{}try{fs.unlinkSync(lockPath);}catch{}}}
}
module.exports={appendReceipt,verifyJournal,scopeSnapshot,makeHandoff,resumeGate,viewHandoff,returnQuestions,createStore,readStore,appendStore};
