'use strict';
// Metadata-only, fixed public projection. Never reads arbitrary artifact paths.
// Trust directory is selected by an operator separately from the journal.
const fs=require('node:fs'),path=require('node:path');
const QUERIES=new Set(['summary','decisions','artifacts','handoffs','provenance']);
const CEILING='Local signature/replay verification against separately supplied policy and checkpoint; actor assertions and declared artifact digests are not proof of their truth or native identity. Public shared metadata only. No external effects.';
function result(query,ok,fields={}){
 return {ok,query,readOnly:true,autoDeliver:false,liveIdentityVerified:false,privateContentIncluded:false,claimCeiling:CEILING,...fields};
}
function rootDir(dir){
 if(typeof dir!=='string'||!path.isAbsolute(dir))throw Error('Explicit absolute directory required');
 const stat=fs.lstatSync(dir);
 if(!stat.isDirectory()||stat.isSymbolicLink())throw Error('Ordinary directory required');
 const real=fs.realpathSync(dir);
 if(path.resolve(dir)!==real&&!(process.platform==='win32'&&path.resolve(dir).toLowerCase()===real.toLowerCase()))throw Error('Linked or indirect directory denied');
 return real;
}
function nonnested(a,b){
 const rel=path.relative(a,b),rev=path.relative(b,a);
 const child=x=>!path.isAbsolute(x)&&x!==''&&x!=='..'&&!x.startsWith('..'+path.sep);
 return rel!==''&&rev!==''&&!child(rel)&&!child(rev);
}
function readJson(root,name,max=65536){
 if(!['policy.json','checkpoint.json'].includes(name))throw Error('Unapproved trust filename');
 const p=path.join(root,name),st=fs.lstatSync(p);
 if(!st.isFile()||st.isSymbolicLink()||st.size<2||st.size>max)throw Error('Invalid trust file');
 const fd=fs.openSync(p,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));
 let raw;try{const opened=fs.fstatSync(fd);if(!opened.isFile()||opened.ino!==st.ino||opened.dev!==st.dev||opened.size!==st.size)throw Error('Trust file changed');const buf=Buffer.alloc(max+1);const n=fs.readSync(fd,buf,0,buf.length,0);if(n!==opened.size||n>max)throw Error('Trust size changed');raw=buf.subarray(0,n);}finally{fs.closeSync(fd);}
 const text=new TextDecoder('utf-8',{fatal:true}).decode(raw).replace(/\r\n/g,'\n').trim();
 const obj=JSON.parse(text);
 // Accept only normal compact or two-space JSON serialization. This rejects
 // duplicate keys, alternate lexical encodings of the same value, and trailing data.
 if(!obj||typeof obj!=='object'||Array.isArray(obj)||!(text===JSON.stringify(obj)||text===JSON.stringify(obj,null,2)))throw Error('Noncanonical or ambiguous trust JSON');
 return obj;
}
function checkedInputs(dir,trust){
 const root=rootDir(dir),policyDir=rootDir(trust);
 if(!nonnested(root,policyDir))throw Error('Workroom and retained trust must be distinct and non-nested');
 const config=readJson(policyDir,'policy.json');
 if(!Array.isArray(config.actors)||!config.actors.every(a=>typeof a.publicKey==='string'&&a.publicKey.startsWith('-----BEGIN PUBLIC KEY-----')&&!a.publicKey.includes('PRIVATE KEY')))throw Error('Expected public keys only');
 return {root,config,expectedCheckpoint:readJson(policyDir,'checkpoint.json',4096)};
}
// projectPublicView is filled with the durable core's exact public projection
// contract. This wrapper is only a reader and never opens a writer.

const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const token=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{8,128}$/.test(x);
const ref=x=>exact(x,['digest'])&&hex(x.digest);
const refs=x=>Array.isArray(x)&&x.length<=8&&x.every(ref);
const one=(x,items)=>typeof x==='string'&&items.includes(x);
const MAX_ROWS=32;
function safeHandoff(row){
 const d=row.data;
 if(row.kind==='handoff')return exact(d,['workId','targetActorRef','taskRef','artifactRef','purposeCode'])&&hex(d.targetActorRef)&&d.targetActorRef!==row.actorRef&&ref(d.taskRef)&&ref(d.artifactRef)&&one(d.purposeCode,['review','continue','coordination']);
 return exact(d,['workId','handoffRef','acceptanceCode'])&&ref(d.handoffRef)&&one(d.acceptanceCode,['accept','decline']);
}
function safeRecord(row){
 if(!exact(row,['recordDigest','actorRole','actorRef','kind','scope','issuedAt','data','superseded'])||!hex(row.recordDigest)||!hex(row.actorRef)||!one(row.actorRole,['owner','dot','reviewer'])||row.scope!=='public'||!Number.isSafeInteger(row.issuedAt)||row.issuedAt<=0||typeof row.superseded!=='boolean')throw Error('Invalid public record');
 const d=row.data,k=row.kind;
 if(!token(d?.workId))throw Error('Invalid public work identifier');
 let valid=false;
 if(k==='proposal')valid=exact(d,['workId','objectiveCode','evidenceRefs'])&&one(d.objectiveCode,['research','review','build','coordination'])&&refs(d.evidenceRefs);
 if(k==='artifact_ref')valid=exact(d,['workId','artifactDigest','artifactKind','evidenceStatus'])&&hex(d.artifactDigest)&&one(d.artifactKind,['document','code','test','media','other'])&&one(d.evidenceStatus,['observed','reported','unknown']);
 if(k==='result')valid=exact(d,['workId','proposalRef','outcomeCode','evidenceRefs'])&&ref(d.proposalRef)&&one(d.outcomeCode,['completed','blocked','partial'])&&refs(d.evidenceRefs);
 if(k==='decision')valid=row.actorRole==='owner'&&exact(d,['workId','resultRef','decisionCode','evidenceRefs'])&&ref(d.resultRef)&&one(d.decisionCode,['accept','reject','revise'])&&refs(d.evidenceRefs);
 for(const kind of ['correction','supersession']){
  if(k===kind){const property=kind==='correction'?'correctionCode':'reasonCode';valid=exact(d,['workId','targetRef','replacementRef',property,'evidenceRefs'])&&ref(d.targetRef)&&ref(d.replacementRef)&&refs(d.evidenceRefs)&&one(d[property],kind==='correction'?['scope','fact','status','attribution']:['new-evidence','revision','withdrawal']);}
 }
 // Handoff schema has a separate exact validation branch, defined with the core.
 if(k==='handoff'||k==='handoff_accept')valid=safeHandoff(row);
 if(!valid)throw Error('Public record schema mismatch');
 return row;
}
function bounded(rows){const records=[];let bytes=2;for(const row of rows){const n=Buffer.byteLength(JSON.stringify(row),'utf8')+1;if(records.length>=MAX_ROWS||bytes+n>32768)break;records.push(row);bytes+=n;}return {records,recordCount:rows.length,truncated:rows.length>records.length,limit:MAX_ROWS,byteBudget:32768};}
function decisionProjection(rows){
 const byDigest=new Map(rows.map(r=>[r.recordDigest,r]));
 const active=rows.filter(r=>!r.superseded),proposals=active.filter(r=>r.kind==='proposal'),results=active.filter(r=>r.kind==='result'),decisions=active.filter(r=>r.kind==='decision');
 const allResults=rows.filter(r=>r.kind==='result');
 const out=[];
 function references(value){
  if(ref(value))return [value.digest];
  if(Array.isArray(value))return value.flatMap(references);
  if(value&&typeof value==='object')return Object.values(value).flatMap(references);
  return [];
 }
 function supportChanged(records){
  const visited=new Set(),changed=new Set(),missing=new Set();
  function visit(d){
   if(visited.has(d))return;visited.add(d);
   const record=byDigest.get(d);if(!record){missing.add(d);return;}
   if(record.superseded)changed.add(d);
   for(const parent of references(record.data))visit(parent);
  }
  for(const row of records)for(const d of references(row.data))visit(d);
  return {changedSupportDigests:[...changed].sort().slice(0,8),changedSupportCount:changed.size,unresolvedReferenceCount:missing.size};
 }
 for(const p of proposals){
  if(!results.some(r=>r.data.proposalRef.digest===p.recordDigest))out.push({workId:p.data.workId,proposalDigest:p.recordDigest,proposalActorRef:p.actorRef,state:'awaiting_result',unresolved:true,...supportChanged([p])});
 }
 for(const row of allResults){
  const ds=decisions.filter(r=>r.data.resultRef.digest===row.recordDigest);
  const verdicts=[...new Set(ds.map(r=>r.data.decisionCode))];
  const prior=verdicts.length>1?'conflicting_decisions':verdicts.length===0?'awaiting_owner_decision':verdicts[0]==='revise'?'revision_requested':verdicts[0]==='accept'?'accepted':'rejected';
  const support=supportChanged([row,...ds]),changed=support.changedSupportCount>0||support.unresolvedReferenceCount>0;
  const state=row.superseded?'historical_result_superseded':changed?'evidence_changed_review_required':prior;
  out.push({workId:row.data.workId,proposalDigest:row.data.proposalRef.digest,resultDigest:row.recordDigest,resultActorRef:row.actorRef,resultOutcome:row.data.outcomeCode,state,priorDecisionState:prior,historical:row.superseded,unresolved:!row.superseded&&!['accepted','rejected'].includes(state),...support,decisionRecords:ds.slice(0,8).map(d=>({recordDigest:d.recordDigest,actorRef:d.actorRef,decisionCode:d.data.decisionCode})),decisionRecordCount:ds.length});
 }
 return out.sort((a,b)=>Number(b.unresolved)-Number(a.unresolved)||Number(!!a.historical)-Number(!!b.historical));
}
function projectPublicView(query,verified,recordDigest){
 if(!verified||verified.status!=='verified'||verified.pendingRecovery!==false||!Array.isArray(verified.publicView)||verified.publicView.length>512)return result(query,false,{status:'recovery_or_verification_required',action:'No data returned until the signed journal has been verified and any orphan/recovery issue resolved separately.'});
 const rows=verified.publicView.map(safeRecord);
 const decisions=decisionProjection(rows);
 const base={status:'verified_shared_metadata',pinnedCheckpointVerified:true,actorIdentityBinding:'public signing-key fingerprint; not native or human identity',artifactBytesVerified:false,globalCheckpointExposed:false,assertionsAreVerifiedTruth:false};
 if(query==='summary')return result(query,true,{...base,publicRecordCount:rows.length,publicActorCount:new Set(rows.map(r=>r.actorRef)).size,unresolvedDecisionCount:decisions.filter(d=>d.unresolved).length,activeArtifactCount:rows.filter(r=>r.kind==='artifact_ref'&&!r.superseded).length,handoffCount:rows.filter(r=>r.kind==='handoff').length,acceptedHandoffCount:rows.filter(r=>r.kind==='handoff_accept'&&r.data.acceptanceCode==='accept').length,supersededRecordCount:rows.filter(r=>r.superseded).length});
 if(query==='decisions')return result(query,true,{...base,...bounded(decisions)});
 if(query==='artifacts')return result(query,true,{...base,...bounded(rows.filter(r=>r.kind==='artifact_ref').sort((a,b)=>Number(a.superseded)-Number(b.superseded)||b.issuedAt-a.issuedAt).map(r=>({recordDigest:r.recordDigest,actorRef:r.actorRef,actorRole:r.actorRole,issuedAt:r.issuedAt,...r.data,actorAssertedEvidenceStatus:r.data.evidenceStatus,artifactBytesVerified:false,superseded:r.superseded})))});
 if(query==='handoffs')return result(query,true,{...base,...bounded(rows.filter(r=>r.kind==='handoff'||r.kind==='handoff_accept'))});
 if(query==='provenance'){const row=rows.find(r=>r.recordDigest===recordDigest);return row?result(query,true,{...base,record:row}):result(query,false,{status:'record_unavailable',action:'No matching public record is available.'});}
 return result(query,false,{status:'unknown_query'});
}

function queryWorkroom(dir,trust,query,recordDigest=null,now=Date.now()){
 if(!QUERIES.has(query)||((query==='provenance')?!hex(recordDigest):recordDigest!==null))return result(query,false,{status:'unknown_query_or_invalid_record_digest'});
 try{
  const {root,config,expectedCheckpoint}=checkedInputs(dir,trust);
  const {verifyWorkroom}=require('../workroom/workroom_ledger.cjs');
  const verified=verifyWorkroom(root,config,{expectedCheckpoint,now});
  return projectPublicView(query,verified,recordDigest);
 }catch{
  return result(query,false,{status:'verification_failed',action:'Review the journal and separately retained trust files offline; no data was returned.'});
 }
}
function main(argv){
 const [flag,dir,flag2,trust,query,...extra]=argv;
 const digest=query==='provenance'&&extra.length===1?extra[0]:null;
 if(flag!=='--workroom-dir'||flag2!=='--workroom-trust'||((query==='provenance')?!hex(digest):extra.length!==0)||!QUERIES.has(query)){
  process.stderr.write('Usage: node tools/workroom-read.cjs --workroom-dir <absolute> --workroom-trust <absolute> <summary|decisions|artifacts|handoffs|provenance> [record_digest]\n');
  return 2;
 }
 const out=queryWorkroom(dir,trust,query,digest);process.stdout.write(JSON.stringify(out)+'\n');return out.ok?0:1;
}
module.exports={queryWorkroom,checkedInputs,main};
if(require.main===module)process.exitCode=main(process.argv.slice(2));
