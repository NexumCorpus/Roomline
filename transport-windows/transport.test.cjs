'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {validConfig,validArm,makeArm,cutoff}=require('./policy.cjs');
const {Gate}=require('./gate.cjs');
const {privateRoom,exact,FrameQueue,Relay,FRAME_BYTES,roomMeta}=require('./transport.cjs');
const c={schema:'roomline.private.v1',guild:'1'.repeat(18),room:'2'.repeat(18),owner:'3'.repeat(18),bot:'4'.repeat(18),routes:{dotIn:'Synthetic Capture A',dotOut:'Synthetic Render B',botIn:'Synthetic Capture C',botOut:'Synthetic Render D'}};
const outsider='5'.repeat(18),now=1000000,a=makeArm(c,now);
const routes=a.routes,meta={guild:c.guild,id:c.room,guildVoice:true,name:'Private fixture',everyoneDenied:true,noOtherAllow:true,roster:[c.owner,c.bot]};
test('strict config rejects invalid identifiers, extras, reused routes, defaults',()=>{
 assert(validConfig(c));
 for(const patch of [{owner:c.bot},{guild:'fake'},{token:'fake'},{routes:{...c.routes,botIn:c.routes.dotIn.toUpperCase()}},{routes:{...c.routes,botOut:'Default'}},{routes:{...c.routes,botOut:'Loopback'}}])assert(!validConfig({...c,...patch}));
});
test('arm requires exact mode, bound config, fresh bounded clock and attestation',()=>{
 assert(validArm(a,c,now));
 for(const patch of [{owner:outsider},{mode:'other'},{consent:false},{callReady:false},{source:'remote'},{issued_at_unix:now/1000+1},{expires_at_unix:now/1000+116},{expires_at_unix:now/1000},{routes:{...routes,botOut:'Other'}},{nonce:'short'}])assert(!validArm({...a,...patch},c,now));
});
test('hard cutoff cannot rebase after delayed startup or revive after wall rewind',()=>{
 let w=now,m=100;const l=cutoff(a,()=>w,()=>m);
 m+=30000;w+=30000;assert(l.valid());
 const gate=new Gate({guild:c.guild,room:c.room,owner:c.owner,bot:c.bot,clock:()=>m,hardDeadline:l.deadline});
 assert(gate.arm({source:a.source,consent:true,roster:[c.owner,c.bot],guild:c.guild,room:c.room,callReady:true,routes}));
 assert.equal(gate.expiry,l.deadline);
 m+=85000;w-=60000;assert(!l.valid());
 assert(!gate.permit(gate.envelope('discord-to-dot',c.owner,routes.botOut)));
 m-=1000;assert(!l.valid());
});
test('exact private room and joined roster fail closed',()=>{
 assert(privateRoom(meta,a,true));assert(privateRoom({...meta,roster:[c.owner]},a,false));
 for(const patch of [{guild:'wrong'},{id:'wrong'},{guildVoice:false},{name:'General'},{everyoneDenied:false},{noOtherAllow:false},{roster:[c.owner,c.bot,outsider]},{roster:[c.bot]},{roster:[c.owner,c.owner]}])assert(!privateRoom({...meta,...patch},a,true));
 assert(!exact([c.owner,c.bot],c.owner,c.bot,false));
});
test('only explicit owner/bot member overwrites may allow view/connect',()=>{
 const flags={ViewChannel:1n,Connect:2n},bits=bitfield=>({bitfield,has:m=>!!(m&bitfield)});
 const over=new Map([[c.guild,{id:c.guild,allow:bits(0n),deny:bits(3n),type:0}],[c.owner,{id:c.owner,allow:bits(3n),deny:bits(0n),type:1}],[c.bot,{id:c.bot,allow:bits(3n),deny:bits(0n),type:1}]]);
 over.every=fn=>[...over.values()].every(fn);
 const g={id:c.guild,roles:{everyone:{}},voiceStates:{cache:new Map([[c.owner,{id:c.owner,channelId:c.room}],[c.bot,{id:c.bot,channelId:c.room}]])}};
 const r={id:c.room,name:'Private',type:2,permissionOverwrites:{cache:over},permissionsFor:()=>bits(0n)};
 const d={PermissionFlagsBits:flags,OverwriteType:{Member:1},ChannelType:{GuildVoice:2}};
 assert(privateRoom(roomMeta(g,r,a,d),a,true));
 over.set(outsider,{id:outsider,allow:bits(1n),deny:bits(0n),type:0});
 assert(!privateRoom(roomMeta(g,r,a,d),a,true));
 over.delete(outsider);g.voiceStates.cache.set(outsider,{id:outsider,channelId:c.room});assert(!privateRoom(roomMeta(g,r,a,d),a,true));
});
test('frame label route, epoch, supersession and withdrawal',()=>{
 let m=0,valid=true;const gate=new Gate({guild:c.guild,room:c.room,owner:c.owner,bot:c.bot,clock:()=>m,hardDeadline:115000});
 const ar=()=>gate.arm({source:a.source,consent:true,roster:[c.owner,c.bot],guild:c.guild,room:c.room,callReady:true,routes});
 assert(ar());const relay=new Relay(gate,()=>valid),label=Buffer.alloc(FRAME_BYTES,11);
 assert(!relay.enqueue('discord-to-dot',outsider,routes.botOut,label));assert(!relay.enqueue('dot-to-discord',c.owner,routes.botIn,label));assert(!relay.enqueue('discord-to-dot',c.owner,routes.botIn,label));
 assert(relay.enqueue('discord-to-dot',c.owner,routes.botOut,label));assert.deepEqual(relay.next('discord-to-dot'),label);
 assert(relay.enqueue('dot-to-discord','native-dot-selected-output',routes.botIn,label));assert.deepEqual(relay.next('dot-to-discord'),label);
 assert(relay.enqueue('discord-to-dot',c.owner,routes.botOut,label));assert(ar());assert.deepEqual(relay.next('discord-to-dot'),Buffer.alloc(FRAME_BYTES));
 valid=false;assert.equal(relay.next('discord-to-dot'),null);relay.stop();assert.equal(relay.outbound.q.length,0);assert.equal(relay.inbound.q.length,0);
});
test('bounded queue drops oldest and clears',()=>{const q=new FrameQueue();for(let i=0;i<10;i++)q.put({pcm:Buffer.alloc(FRAME_BYTES,i)});assert.equal(q.q.length,8);assert.equal(q.drops,2);assert.equal(q.take().pcm[0],2);q.clear();assert.equal(q.take(),undefined);});

test('owner account must be exact verified human member, not bot or missing identity',()=>{
 const {participantIdentity}=require('./transport.cjs');
 assert(participantIdentity({id:c.owner,user:{id:c.owner,bot:false}},a));
 assert(!participantIdentity({id:c.owner,user:{id:c.owner,bot:true}},a));
 assert(!participantIdentity({id:c.owner,user:{id:outsider,bot:false}},a));
 assert(!participantIdentity({id:outsider,user:{id:c.owner,bot:false}},a));
 assert(!participantIdentity(null,a));
});
