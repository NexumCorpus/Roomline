'use strict';
// Fixed host-selected signed metadata bundle + independent pinned policy/checkpoint.
// No model-supplied paths, room identifiers, consent, or live actions.
const fs=require('node:fs'),path=require('node:path');
const {planTransition,replayPolicy}=require('../roaming/roaming_policy.cjs');
const flags={readOnly:true,privateContentIncluded:false,contextCarry:false,canExecute:false,autoTransmit:false,autoJoin:false,autoDeliver:false,mediaAuthorityGranted:false,liveIdentityVerified:false};
const fail=code=>({ok:false,code,...flags,claimCeiling:'Fixed supplied metadata only; no native call, membership, route, consent truth or speaker independently verified.'});
function rootDir(dir){
 if(typeof dir!=='string'||!path.isAbsolute(dir))throw Error('directory-required');
 const p=path.resolve(dir),st=fs.lstatSync(p),real=fs.realpathSync(p);if(!st.isDirectory()||st.isSymbolicLink()||(process.platform==='win32'?real.toLowerCase()!==p.toLowerCase():real!==p))throw Error('ordinary-directory-required');return real;
}
function separate(a,b){const rel=path.relative(a,b),rev=path.relative(b,a),child=x=>!path.isAbsolute(x)&&x!==''&&x!=='..'&&!x.startsWith('..'+path.sep);return rel!==''&&rev!==''&&!child(rel)&&!child(rev);}
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
function read(root,name,max){
 if(!['roaming-bundle.json','roaming-policy.json','roaming-checkpoint.json'].includes(name))throw Error('fixed-file');
 const p=path.join(root,name),a=fs.lstatSync(p);if(!a.isFile()||a.isSymbolicLink()||a.size<2||a.size>max)throw Error('file-type');const fd=fs.openSync(p,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));
 try{const b=fs.fstatSync(fd);if(!b.isFile()||b.ino!==a.ino||b.dev!==a.dev||b.size!==a.size)throw Error('file-changed');const buf=Buffer.alloc(max+1),n=fs.readSync(fd,buf,0,buf.length,0);if(n!==b.size||n>max)throw Error('file-size');const s=new TextDecoder('utf-8',{fatal:true}).decode(buf.subarray(0,n)).replace(/\r\n/g,'\n').trim(),o=JSON.parse(s);
  if(!o||typeof o!=='object'||Array.isArray(o)||!(s===JSON.stringify(o)||s===JSON.stringify(o,null,2)))throw Error('ambiguous-json');return o;
 }finally{fs.closeSync(fd);}
}
function queryRoaming(bundleDir,trustDir,now=Date.now()){
 try{
  const dir=rootDir(bundleDir),trust=rootDir(trustDir);if(!separate(dir,trust))return fail('distinct-bundle-and-trust-required');
  const config=read(trust,'roaming-policy.json',65536),checkpoint=read(trust,'roaming-checkpoint.json',4096),bundle=read(dir,'roaming-bundle.json',8*1024*1024);
  if(!exact(bundle,['events','sourceSnapshot','targetSnapshot']))return fail('bundle-shape');
  const verified=replayPolicy(config,bundle.events,checkpoint,now);
  if(!verified.ok||verified.checkpoint.seq!==checkpoint.seq||verified.checkpoint.digest!==checkpoint.digest)return fail('current-retained-checkpoint-required');
  const result=planTransition(config,bundle.events,checkpoint,bundle.sourceSnapshot,bundle.targetSnapshot,now);
  if(!result.ok)return fail(result.code||'policy-refused');
  if(Object.keys(flags).some(k=>k!=='readOnly'&&result[k]!==flags[k]))return fail('scope-mismatch');
  return {...result,...flags};
 }catch{return fail('host-input-invalid-or-unavailable');}
}
function main(args){
 const [a,dir,b,trust,...extra]=args;if(a!=='--bundle-dir'||b!=='--trust-dir'||extra.length)return 2;
 const out=queryRoaming(dir,trust);process.stdout.write(JSON.stringify(out)+'\n');return out.ok?0:1;
}
module.exports={queryRoaming};
if(require.main===module)process.exitCode=main(process.argv.slice(2));
