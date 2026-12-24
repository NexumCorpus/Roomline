'use strict';
// Read-only host-configured contract for a future MCP consumer.
// Host chooses allowed roots/scopes and optional external head anchor; request cannot open paths.
const path=require('node:path'),fs=require('node:fs');
const {readStore,scopeSnapshot,resumeGate,returnQuestions}=require('./owner-continuity.cjs');
const id=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,95}$/.test(x);
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const exact=(x,k)=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(y=>Object.hasOwn(x,y));
const scopeOK=s=>exact(s,['workroom','task'])&&id(s.workroom)&&id(s.task);
const same=(a,b)=>scopeOK(a)&&scopeOK(b)&&a.workroom===b.workroom&&a.task===b.task;
const safety={readOnly:true,privateContentReturned:false,nativeMemoryAccessed:false,sourceIdentityVerifiedHere:false,actionAuthorityGranted:false,disclosureAuthorized:false,canExecute:false};
const denied=code=>({schema:'roomline.owner-continuity-query.v1',ok:false,code,...safety});
function createQueryAdapter(hostRoots){
 if(!Array.isArray(hostRoots)||hostRoots.length>8)throw Error('host-root-config');
 const roots=new Map();
 for(const r of hostRoots){
  if(!exact(r,['alias','directory','scopes','expectedHead'])||!id(r.alias)||roots.has(r.alias)||typeof r.directory!=='string'||!path.isAbsolute(r.directory)||!Array.isArray(r.scopes)||r.scopes.length<1||r.scopes.length>32||!r.scopes.every(scopeOK)||new Set(r.scopes.map(s=>JSON.stringify([s.workroom,s.task]))).size!==r.scopes.length||r.expectedHead!==undefined&&r.expectedHead!==null&&!hash(r.expectedHead))throw Error('host-root-config');
  const directory=path.resolve(r.directory),st=fs.lstatSync(directory);
  if(!st.isDirectory()||st.isSymbolicLink()||fs.realpathSync(directory).toLowerCase()!==directory.toLowerCase())throw Error('host-root-not-ordinary');
  roots.set(r.alias,{directory,scopes:r.scopes.map(s=>({...s})),expectedHead:r.expectedHead});
 }
 return function query(request){
  try{
   if(Buffer.byteLength(JSON.stringify(request),'utf8')>65536||!request||!id(request.storeAlias)||!scopeOK(request.scope))return denied('request-shape');
   const wanted=request.op==='scope-status'?['op','storeAlias','scope']:request.op==='resume-status'?['op','storeAlias','scope','handoff']:request.op==='question-status'?['op','storeAlias','scope','encounter']:null;
   if(!wanted||!exact(request,wanted))return denied('request-shape');
   const root=roots.get(request.storeAlias);if(!root||!root.scopes.some(s=>same(s,request.scope)))return denied('root-or-scope-not-allowed');
   const store=readStore(root.directory,root.expectedHead);if(!store.ok)return denied(store.code==='persisted-head-mismatch'?'host-head-anchor-mismatch':'store-unavailable-or-invalid');
   const anchor=root.expectedHead===undefined?'not-provided':'matched';
   if(request.op==='scope-status'){
    const s=scopeSnapshot(store.records,request.scope);if(!s.ok)return denied('scope-unavailable');
    return {schema:'roomline.owner-continuity-query.v1',ok:true,anchor,result:{activeDirections:s.directions.filter(d=>d.status==='active').length,revokedDirections:s.directions.filter(d=>d.status==='revoked').length,openConflicts:s.conflicts.filter(d=>d.status==='unresolved').length,resolvedConflicts:s.conflicts.filter(d=>d.status==='resolved').length,suggestionCount:s.suggestionCount},...safety};
   }
   if(request.op==='resume-status'){
    if(!same(request.handoff?.scope,request.scope))return denied('scope-mismatch');
    const r=resumeGate(store.records,request.handoff);
    return {schema:'roomline.owner-continuity-query.v1',ok:true,anchor,result:{decision:r.decision,code:r.code,retainedCount:r.retained?.length??0,changedCount:r.changed?.length??0,conflictCount:r.conflicts?.length??0,requiresCurrentAuthorization:true},...safety};
   }
   if(!same(request.encounter?.scope,request.scope))return denied('scope-mismatch');
   const q=returnQuestions(store.records,request.encounter);if(!q.ok)return denied('encounter-invalid');
   return {schema:'roomline.owner-continuity-query.v1',ok:true,anchor,result:{candidateCount:q.candidates.length,taskCreated:false},...safety};
  }catch{return denied('request-refused');}
 };
}
module.exports={createQueryAdapter};
