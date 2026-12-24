'use strict';
const assert=require('node:assert/strict');
const {SpeakerFloor}=require('../src/speaker_floor.cjs');
const [guild,room,owner,bot,guest,outsider]=Array.from({length:6},(_,i)=>String(BigInt('1'.repeat(18))+BigInt(i)));
let now=1000;
const f=new SpeakerFloor({guild,room,owner,bot,clock:()=>now,maxFrames:3,maxAgeMs:100});
const arm={controller:owner,source:'owner-local-control',guild,room,roster:[owner,bot,guest],participants:[owner,guest],explicitOptIns:[owner,guest],privateRoomVerified:true,nativeCallReady:true,routesVerified:true,expiresAt:now+10000};
const pending=()=>f.snapshot().pendingFrames;
const start=speaker=>f.begin({speaker,epoch:f.epoch});
const end=speaker=>f.end({speaker,epoch:f.epoch});
const push=(speaker,turn,seq,mark,receivedAt=now,epoch=f.epoch)=>f.offer({speaker,turn,seq,receivedAt,epoch,payload:Buffer.alloc(3840,mark)});
const take=()=>f.pull(f.epoch);
const fresh=()=>{assert(f.arm({...arm,expiresAt:now+10000}));};
for(const patch of [{explicitOptIns:[owner]},{participants:[owner]},{roster:[owner,bot,guest,outsider]},{roster:[owner,guest,guest]},{room:outsider},{privateRoomVerified:false},{nativeCallReady:false},{routesVerified:false},{expiresAt:now+120001},{expiresAt:now}]){
 assert(!f.arm({...arm,...patch}));assert.deepEqual(f.subscriptions(),[]);
}
fresh();assert.deepEqual(new Set(f.subscriptions()),new Set([owner,guest]));assert(!f.subscriptions().includes(bot));assert(!f.subscriptions().includes(outsider));
let t=start(guest);assert(t);assert.equal(start(guest),t);
assert(push(guest,t,0,12));const x=take();assert.equal(x.type,'frame');assert.equal(x.sourceAccountId,guest);assert.equal(x.turn,t);assert.equal(x.seq,0);assert.equal(x.epoch,f.epoch);assert.equal(x.payload[0],12);
assert(!push(owner,t,1,99)); // the owner does not gain floor by rank
assert(push(guest,t,1,13));assert.equal(start(owner),null);assert.equal(pending(),0);assert.equal(take().type,'silence');assert(!push(guest,t,2,99));assert(end(owner));assert.equal(take().type,'silence');assert(!push(guest,t,3,99));assert(end(guest));
now+=40;const next=start(owner);assert(next>t);assert(!push(guest,t,4,99));assert(!push(owner,t,4,99));assert(push(owner,next,0,22));assert(end(owner));assert.equal(take().payload[0],22);assert.equal(take().type,'silence');
t=start(guest);assert(push(guest,t,0,31));assert(end(guest));const t2=start(owner);assert(t2>t);assert.equal(pending(),0);assert(!push(guest,t,1,99));assert(push(owner,t2,0,32));assert.equal(take().sourceAccountId,owner);
assert(push(owner,t2,1,33));assert(!push(owner,t2,1,34));f.markUncertain();assert.equal(take().type,'silence');assert.equal(pending(),0);assert(!f.settle({epoch:f.epoch,verifiedQuiet:true,activeSpeakers:[]}));assert(end(owner));assert(!f.settle({epoch:f.epoch,verifiedQuiet:false,activeSpeakers:[]}));assert(f.settle({epoch:f.epoch,verifiedQuiet:true,activeSpeakers:[]}));now+=40;
t=start(guest);for(let i=0;i<6;i++)assert(push(guest,t,i,40+i));assert.equal(pending(),3);assert.equal(take().payload[0],43);assert.equal(take().payload[0],44);now+=101;assert.equal(take().type,'silence');
assert(!push(guest,t,6,90,now-101));assert(!push(guest,t,6,90,now+1));assert(push(guest,t,6,46));
const old=f.epoch;assert(!f.control({controller:guest,source:'owner-local-control'}));assert(f.snapshot().active);
assert(f.control({controller:owner,source:'owner-local-control'}));assert.equal(pending(),0);assert.equal(f.pull(old).type,'silence');
fresh();assert(!push(owner,t,7,90,now,old));assert.equal(f.begin({speaker:guest,epoch:old}),null);t=start(guest);assert(push(guest,t,0,62));assert(f.withdraw({speaker:guest,epoch:f.epoch}));assert.equal(take().type,'silence');assert.deepEqual(f.subscriptions(),[]);
fresh();assert(!f.update({guild,room,roster:[owner,bot,guest,outsider],transportReady:true,nativeCallReady:true,routesVerified:true,privateRoomVerified:true,epoch:f.epoch}));assert.deepEqual(f.subscriptions(),[]);
fresh();assert.equal(start(outsider),null);assert(!f.snapshot().active);
fresh();assert(!push(outsider,1,0,9));assert(!f.snapshot().active);
fresh();const e=f.epoch;now+=10000;assert.equal(f.pull(e).type,'silence');assert.equal(f.subscriptions().length,0);
console.log('speaker_floor: offline account consent, owner controls, overlap, source/turn/epoch, uncertainty recovery, bounds, expiry, roster, withdrawal: PASS. Synthetic byte labels only; no audio or network actions.');
