'use strict';
// Same-directory, bounded atomic replace for an already-fsynced staged file.
// Windows sharing violations may be transient. Never unlink the current target.
const fs=require('node:fs'),path=require('node:path');
const RETRIES=[15,35,75],TRANSIENT=new Set(['EPERM','EACCES','EBUSY']),MAX=1024*1024;
class ReplaceError extends Error{constructor(code){super(code);this.code=code;}}
function ensure(condition,code){if(!condition)throw new ReplaceError(code);}
const equalPath=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
function regularBytes(file,max=MAX){
 const a=fs.lstatSync(file);ensure(a.isFile()&&!a.isSymbolicLink()&&a.size<=max,'unsafe-replace-file');
 const fd=fs.openSync(file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));
 try{
  const b=fs.fstatSync(fd);ensure(b.isFile()&&a.ino===b.ino&&a.dev===b.dev&&a.size===b.size&&b.size<=max,'replace-file-changed');
  const out=Buffer.alloc(b.size+1);let off=0;
  while(off<out.length){const n=fs.readSync(fd,out,off,out.length-off,off);if(!n)break;off+=n;}
  ensure(off===b.size,'replace-file-changed');return out.subarray(0,off);
 }finally{fs.closeSync(fd);}
}
const defaultWait=ms=>Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,ms);
function replaceFileBounded(temp,target,expectedCurrent,{rename=fs.renameSync,wait=defaultWait}={}){
 ensure(typeof temp==='string'&&typeof target==='string'&&path.isAbsolute(temp)&&path.isAbsolute(target)&&Buffer.isBuffer(expectedCurrent)&&expectedCurrent.length<=MAX&&typeof rename==='function'&&typeof wait==='function','invalid-replace-input');
 const a=path.resolve(temp),b=path.resolve(target),dir=path.dirname(a);
 ensure(!equalPath(a,b)&&equalPath(dir,path.dirname(b))&&equalPath(fs.realpathSync(dir),dir)&&fs.lstatSync(dir).isDirectory(),'same-ordinary-directory-required');
 const staged=regularBytes(a);
 for(let attempt=0;attempt<=RETRIES.length;attempt++){
  // A trusted local writer lock is required by the caller. Compare exact bytes
  // before every attempted replacement; never overwrite an unexpectedly new head.
  ensure(regularBytes(b).equals(expectedCurrent),'prior-head-changed');
  ensure(regularBytes(a).equals(staged),'staged-replacement-changed');
  try{rename(a,b);}
  catch(error){
   if(!TRANSIENT.has(error?.code))throw new ReplaceError('replace-refused');
   if(attempt>=RETRIES.length)throw new ReplaceError('replace-transient-exhausted');
   wait(RETRIES[attempt]);continue;
  }
  ensure(regularBytes(b).equals(staged),'replacement-readback-mismatch');
  ensure(!fs.existsSync(a),'staged-replacement-not-consumed');
  return {ok:true,attempts:attempt+1};
 }
 throw new ReplaceError('replace-refused');
}
module.exports={replaceFileBounded,ReplaceError};
