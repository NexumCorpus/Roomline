'use strict';
// Startup read verification only. Never grants an arm, opens a call, or retries
// a media operation. SDK-internal backoff may continue after we stop awaiting;
// a late result is discarded and the caller must destroy the transport.
class VerificationError extends Error{constructor(code){super(code);this.code=code;}}
const fail=code=>new VerificationError(code);
const finite=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0;
function retryDelay(error){
 if(!error||!(error.status===429||error.statusCode===429||error.name==='RateLimitError'))return {limited:false,delayMs:null};
 const candidates=[];
 // Discord structured retry_after is seconds; the SDK RateLimitError
 // retryAfter field is explicitly milliseconds. Never guess ambiguous units.
 for(const value of [error.rawError?.retry_after,error.data?.retry_after,error.retry_after])if(finite(value))candidates.push(Math.ceil(value*1000));
 if(error.name==='RateLimitError'&&finite(error.retryAfter))candidates.push(Math.ceil(error.retryAfter));
 return {limited:true,delayMs:candidates.length?Math.max(250,...candidates):null};
}
function current(clock,deadline,stillAuthorized,tracker){
 function sample(){const now=clock();if(!Number.isFinite(now)||now>=deadline)throw fail('verification-deadline');if(tracker){if(now<tracker.last)throw fail('verification-clock-regressed');tracker.last=now;}return now;}
 try{sample();if(!stillAuthorized())throw fail('verification-revoked');return sample();}catch(e){throw e instanceof VerificationError?e:fail('verification-revoked');}
}
function bounded(operation,{clock,deadline,stillAuthorized,tracker,pollMs=25}){
 return new Promise((resolve,reject)=>{
  let timer,settled=false;
  function finish(error,value){if(settled)return;settled=true;clearTimeout(timer);if(error)reject(error);else resolve(value);}
  function check(){
   try{const now=current(clock,deadline,stillAuthorized,tracker);timer=setTimeout(check,Math.max(1,Math.min(pollMs,deadline-now)));}
   catch(e){finish(e);}
  }
  // Check before the operation begins and keep checking while the one pending
  // promise settles. A stopped/expired attempt never provides an accepted value.
  try{current(clock,deadline,stillAuthorized,tracker);}catch(e){finish(e);return;}
  check();
  Promise.resolve().then(()=>{
   if(settled)throw fail('verification-revoked');
   current(clock,deadline,stillAuthorized,tracker);return operation();
  }).then(value=>{try{current(clock,deadline,stillAuthorized,tracker);finish(null,value);}catch(e){finish(e);}},error=>{try{current(clock,deadline,stillAuthorized,tracker);finish(error);}catch(e){finish(e);}});
 });
}
function waitUntil(at,options){
 return new Promise((resolve,reject)=>{
  function tick(){
   try{const now=current(options.clock,options.deadline,options.stillAuthorized,options.tracker);if(now>=at){resolve();return;}setTimeout(tick,Math.max(1,Math.min(25,at-now,options.deadline-now)));}
   catch(e){reject(e);}
  }
  tick();
 });
}
async function readWithBudget(read,{clock=()=>performance.now(),deadline,stillAuthorized,pause=null,maxAttempts=2}={}){
 if(typeof read!=='function'||typeof clock!=='function'||typeof stillAuthorized!=='function'||(pause!==null&&typeof pause!=='function')||!Number.isFinite(deadline)||!Number.isInteger(maxAttempts)||maxAttempts<1||maxAttempts>2)throw fail('verification-config');
 const tracker={last:Number.NEGATIVE_INFINITY},options={clock,deadline,stillAuthorized,tracker};
 for(let attempt=1;attempt<=maxAttempts;attempt++){
  current(clock,deadline,stillAuthorized,tracker);
  try{
   const value=await bounded(read,options);
   current(clock,deadline,stillAuthorized,tracker);
   return value;
  }catch(error){
   if(error instanceof VerificationError)throw error;
   // Never retry arbitrary failures or missing/ambiguous retry instructions.
   const limited=retryDelay(error);if(!limited.limited)throw fail('verification-read-failed');
   if(attempt>=maxAttempts)throw fail('verification-rate-limit-exhausted');
   if(limited.delayMs===null)throw fail('verification-rate-limit-delay-unknown');
   const before=current(clock,deadline,stillAuthorized,tracker);
   if(!Number.isSafeInteger(limited.delayMs)||limited.delayMs>=deadline-before)throw fail('verification-rate-limit-outside-budget');
   const retryAt=before+limited.delayMs;
   if(pause===null)await waitUntil(retryAt,options);else await bounded(()=>pause(limited.delayMs),options);
   // Never retry early even if an injected/buggy wait returned prematurely.
   if(current(clock,deadline,stillAuthorized,tracker)<retryAt)throw fail('verification-retry-too-early');
  }
 }
 throw fail('verification-rate-limit-exhausted');
}
module.exports={readWithBudget,retryDelay,VerificationError};
