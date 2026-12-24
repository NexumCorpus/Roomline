'use strict';
// Fixed owner-selected store and independent checkpoint. This is metadata only,
// not native memory, identity, authorization, completion or execution.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {createQueryAdapter}=require('../owner-continuity/continuity-query.cjs');
const schema='roomline.owner-continuity-query.v1';
const flags={readOnly:true,privateContentReturned:false,nativeMemoryAccessed:false,sourceIdentityVerifiedHere:false,actionAuthorityGranted:false,disclosureAuthorized:false,canExecute:false};
const ceiling='Unkeyed local hash-chain verification against an independently retained host-supplied head; owner attribution and progress remain supplied assertions. No native identity, native memory, disclosure, completion or action authority.';
const failed=code=>({schema,ok:false,code,...flags,claimCeiling:ceiling});
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const label=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,95}$/.test(x);
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
function rootDir(dir){
 if(typeof dir!=='string'||!path.isAbsolute(dir))throw Error('directory-required');
 const p=path.resolve(dir),st=fs.lstatSync(p),real=fs.realpathSync(p);
 if(!st.isDirectory()||st.isSymbolicLink()||(process.platform==='win32'?real.toLowerCase()!==p.toLowerCase():real!==p))throw Error('ordinary-directory-required');
 return real;
}
function distinct(a,b){
 const rel=path.relative(a,b),rev=path.relative(b,a);
 const child=x=>!path.isAbsolute(x)&&x!==''&&x!=='..'&&!x.startsWith('..'+path.sep);
 return rel!==''&&rev!==''&&!child(rel)&&!child(rev);
}
function read(root,name,max){
 if(!['owner-checkpoint.json','handoff.json'].includes(name))throw Error('fixed-file');
 const p=path.join(root,name),a=fs.lstatSync(p);
 if(!a.isFile()||a.isSymbolicLink()||a.size<2||a.size>max)throw Error('file-type');
 const fd=fs.openSync(p,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));
 try{
  const b=fs.fstatSync(fd);
  if(!b.isFile()||b.ino!==a.ino||b.dev!==a.dev||b.size!==a.size)throw Error('file-changed');
  const buf=Buffer.alloc(max+1),n=fs.readSync(fd,buf,0,buf.length,0);if(n!==b.size||n>max)throw Error('file-size');
  const bytes=buf.subarray(0,n),s=new TextDecoder('utf-8',{fatal:true}).decode(bytes).replace(/\r\n/g,'\n').trim(),value=JSON.parse(s);
  if(!value||typeof value!=='object'||Array.isArray(value)||!(s===JSON.stringify(value)||s===JSON.stringify(value,null,2)))throw Error('ambiguous-json');
  return {bytes,value};
 }finally{fs.closeSync(fd);}
}
function queryOwnerContinuity(storeDir,trustDir,op){
 if(!['scope-status','resume-status'].includes(op))return failed('unknown-query');
 try{
  const store=rootDir(storeDir),trust=rootDir(trustDir);if(!distinct(store,trust))return failed('distinct-store-and-trust-required');
  const c=read(trust,'owner-checkpoint.json',4096).value;
  if(!exact(c,['schema','scope','expectedHead','handoffSha256'])||c.schema!=='roomline.owner-checkpoint.v1'||!exact(c.scope,['workroom','task'])||!label(c.scope.workroom)||!label(c.scope.task)||!digest(c.expectedHead)||!(c.handoffSha256===null||digest(c.handoffSha256)))return failed('host-checkpoint-invalid');
  const run=createQueryAdapter([{alias:'owner-pinned',directory:store,scopes:[c.scope],expectedHead:c.expectedHead}]);
  const request={op,storeAlias:'owner-pinned',scope:c.scope};
  if(op==='resume-status'){
   if(c.handoffSha256===null)return failed('host-handoff-not-provided');
   const h=read(trust,'handoff.json',65536);
   if(sha(h.bytes)!==c.handoffSha256)return failed('host-handoff-anchor-mismatch');
   request.handoff=h.value;
  }
  const out=run(request);if(!out||out.schema!==schema||Object.keys(flags).some(k=>out[k]!==flags[k]))return failed('adapter-scope-mismatch');
  if(!out.ok)return failed(out.code==='host-head-anchor-mismatch'?'host-head-anchor-mismatch':'query-refused');
  if(out.anchor!=='matched')return failed('host-head-anchor-required');
  const result=out.result;
  const nums=op==='scope-status'?['activeDirections','revokedDirections','openConflicts','resolvedConflicts','suggestionCount']:['retainedCount','changedCount','conflictCount'];
  const keys=op==='scope-status'?nums:['decision','code',...nums,'requiresCurrentAuthorization'];
  if(!exact(result,keys)||!nums.every(k=>Number.isSafeInteger(result[k])&&result[k]>=0&&result[k]<=1024))return failed('adapter-result-shape');
  if(op==='resume-status'&&(!['context-ready','review-required','blocked'].includes(result.decision)||typeof result.code!=='string'||!/^[a-z][a-z0-9-]{0,95}$/.test(result.code)||result.requiresCurrentAuthorization!==true))return failed('adapter-result-shape');
  return {schema,ok:true,anchor:'matched',result:{...result},...flags,claimCeiling:ceiling};
 }catch{return failed('host-input-invalid-or-unavailable');}
}
function main(args){
 const [a,store,b,trust,op,...extra]=args;
 if(a!=='--store-dir'||b!=='--trust-dir'||extra.length||!['scope-status','resume-status'].includes(op))return 2;
 const out=queryOwnerContinuity(store,trust,op);process.stdout.write(JSON.stringify(out)+'\n');return out.ok?0:1;
}
module.exports={queryOwnerContinuity};
if(require.main===module)process.exitCode=main(process.argv.slice(2));
