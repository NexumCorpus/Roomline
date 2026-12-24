'use strict';
// Staged transport. Never import/run main from tests. Requires a local, short-lived arm.
const fs=require('node:fs'),path=require('node:path'),{spawn}=require('node:child_process'),{Readable}=require('node:stream');
const {Gate}=require('./gate.cjs');
const crypto=require('node:crypto');
const {TTL,validConfig,validArm,boundedRead,cutoff}=require('./policy.cjs');
const {inspectConfig}=require('./preflight.cjs');
const {readWithBudget}=require('./verification_budget.cjs');
const ROOT=__dirname,ARM=path.join(ROOT,'ARM-PCM.json'),CONFIG=path.join(ROOT,'config.json'),LOCK=path.join(ROOT,'.session-lock');
const FRAME_BYTES=3840,SILENCE=Buffer.alloc(FRAME_BYTES),MAX_FRAMES=8;
function readArm(config) {
 try{const x=boundedRead(ARM);return validArm(x.value,config)?{a:x.value,raw:x.raw}:null;}catch{return null;}
}
function exact(roster,owner,bot,joined) {
  const ids=Array.from(roster); const wanted=joined?[owner,bot]:[owner];
  return ids.length===wanted.length&&new Set(ids).size===wanted.length&&wanted.every(id=>ids.includes(id));
}
function privateRoom(meta,a,joined) {
  return !!meta&&meta.guild===a.guild&&meta.id===a.room&&meta.guildVoice===true&&typeof meta.name==='string'&&meta.name.trim()!==''&&!/\bgeneral\b/i.test(meta.name)&&meta.everyoneDenied===true&&meta.noOtherAllow===true&&exact(meta.roster,a.owner,a.bot,joined);
}
class FrameQueue {
  constructor(){this.q=[];this.drops=0;this.empty=0;this.stale=0;this.highWater=0;this.ageBins=[0,0,0,0,0];this.ageMax=0;}
  put(f){if(!Buffer.isBuffer(f.pcm)||f.pcm.length!==FRAME_BYTES)throw Error('frame shape');if(this.q.length>=MAX_FRAMES){this.q.shift();this.drops++;}this.q.push(f);this.highWater=Math.max(this.highWater,this.q.length);}
  take(){if(!this.q.length)this.empty++;return this.q.shift();}
  recordAge(age){if(!Number.isFinite(age)||age<0||age>160)return;const i=[20,40,80,120,160].findIndex(n=>age<=n);this.ageBins[i]++;this.ageMax=Math.max(this.ageMax,age);}
  ageSummary(){const n=this.ageBins.reduce((a,b)=>a+b,0),upper=[20,40,80,120,160];function bound(b,p){if(!n)return null;let s=0;for(let i=0;i<b.length;i++){s+=b[i];if(s>=Math.ceil(n*p))return upper[i];}return upper.at(-1);}
    return {accepted:n,p50UpperMs:bound(this.ageBins,.5),p95UpperMs:bound(this.ageBins,.95),maxMs:Math.ceil(this.ageMax),drops:this.drops,stale:this.stale,empty:this.empty,highWater:this.highWater};}
  clear(){this.q.length=0;}
}
class Relay {
  constructor(gate,check,clock=()=>performance.now()) {this.clock=clock;this.routes=gate.routes;this.gate=gate;this.check=check;this.inbound=new FrameQueue();this.outbound=new FrameQueue();this.closed=false;}
  ok(frame){return !this.closed&&this.check()&&this.gate.permit(frame);}
  enqueue(direction,source,endpoint,pcm){
    const frame={...this.gate.envelope(direction,source,endpoint),pcm,at:this.clock()};
    if(!this.ok(frame))return false;
    (direction==='discord-to-dot'?this.inbound:this.outbound).put(frame);return true;
  }
  next(direction){
    if(this.closed||!this.check())return null;
    const q=direction==='discord-to-dot'?this.inbound:this.outbound;
    while(q.q.length){const f=q.take();const age=this.clock()-f.at;if(age>160||age<0){q.stale++;continue;}if(this.ok(f)){q.recordAge(age);return f.pcm;}}
    q.empty++;const noAudio=this.gate.envelope(direction,direction==='discord-to-dot'?this.gate.owner:'native-dot-selected-output',direction==='discord-to-dot'?this.routes.botOut:this.routes.botIn);
    return this.ok(noAudio)?SILENCE:null;
  }
  stop(){if(!this.closed){this.closed=true;this.gate.revoke();this.inbound.clear();this.outbound.clear();}}
}
async function anonymousCredential(){
  if(process.stdin.isTTY||(!fs.fstatSync(0).isFIFO()&&!(process.stdin instanceof require('node:net').Socket)))throw Error('anonymous input pipe required');
  const pieces=[];let count=0;
  for await(const f of process.stdin){count+=f.length;if(count>512)throw Error('invalid credential input');pieces.push(f);}
  const buf=Buffer.concat(pieces);const token=buf.toString('utf8').trim();buf.fill(0);for(const p of pieces)p.fill(0);
  if(!/^[A-Za-z0-9_.-]{20,256}$/.test(token))throw Error('invalid credential input');return token;
}
function roomMeta(guild,room,a,discord) {
  if(!guild||!room)return null;
  const bits=discord.PermissionFlagsBits, mask=bits.ViewChannel|bits.Connect;
  const everyone=room.permissionOverwrites.cache.get(guild.id);
  const denied=!!everyone&&everyone.deny.has(bits.ViewChannel)&&everyone.deny.has(bits.Connect);
  const effective=room.permissionsFor(guild.roles.everyone);
  const noOtherAllow=room.permissionOverwrites.cache.every(o=>!(o.allow.bitfield&mask)||((o.id===a.owner||o.id===a.bot)&&o.type===discord.OverwriteType.Member));
  return {guild:guild.id,id:room.id,name:room.name,guildVoice:room.type===discord.ChannelType.GuildVoice,
    everyoneDenied:denied&&!!effective&&!effective.has(bits.ViewChannel)&&!effective.has(bits.Connect),noOtherAllow,
    roster:[...guild.voiceStates.cache.values()].filter(v=>v.channelId===a.room).map(v=>v.id)};
}
function participantIdentity(member,a){return !!member&&member.id===a.owner&&member.user?.id===a.owner&&member.user?.bot===false;}
async function main(){
  const cfg=boundedRead(CONFIG);if(!validConfig(cfg.value))throw Error('invalid config');
  const metadata=inspectConfig(CONFIG);if(!metadata.ok||!metadata.config.raw.equals(cfg.raw))throw Error('metadata preflight refused');
  const initial=readArm(cfg.value);if(!initial)throw Error('valid local arm required');
  const {a,raw}=initial,ROUTES=a.routes,lease=cutoff(a);
  const discord=require('discord.js'),voice=require('@discordjs/voice'),OpusScript=require('opusscript');
  let client,conn,relay,child,player,rx,codec,outCodec,timer,expiryTimer,watchdog,pipeOut,ready=false,done=false,guild,room,pcmReady=false;
  let ownerFrames=0,dotFrames=0,announced=false,outputPackets=0,timerTicks=0,timerMisses=0;
  const gate=new Gate({guild:a.guild,room:a.room,owner:a.owner,bot:a.bot,hardDeadline:lease.deadline});
  function stop(){
    const first=!done;done=true;ready=false;lease.revoke();
    if(first&&announced)process.stderr.write(JSON.stringify({event:'transport-stopped',ownerFrames,dotFrames,inDrops:relay?.inbound.drops,outDrops:relay?.outbound.drops,inStale:relay?.inbound.stale,outStale:relay?.outbound.stale,outputPackets,timerTicks,timerMisses,queueAge:{scope:'local-queue-only-not-end-to-end',inbound:relay?.inbound.ageSummary(),outbound:relay?.outbound.ageSummary()}})+'\n');clearInterval(timer);clearTimeout(expiryTimer);clearInterval(watchdog);try{process.stdin.destroy();}catch{}
    if(relay)relay.stop();else gate.revoke();
    const resources={rx,player,pipeOut,child,codec,outCodec,conn,client};rx=player=pipeOut=child=codec=outCodec=conn=client=null;
    try{resources.rx?.destroy();}catch{} try{resources.player?.stop(true);}catch{}
    try{resources.pipeOut?.destroy();}catch{} try{if(resources.child){resources.child.stdin.destroy();resources.child.stdout.destroy();resources.child.kill();}}catch{}
    try{resources.codec?.delete();}catch{} try{resources.outCodec?.delete();}catch{} try{resources.conn?.destroy();}catch{} try{resources.client?.destroy();}catch{}
  }
  function localOK(){try{if(done||!lease.valid())return false;const cur=readArm(cfg.value);return !!cur&&cur.raw.equals(raw)&&boundedRead(CONFIG).raw.equals(cfg.raw);}catch{return false;}}
  function check(){
    try{if(localOK()&&ready&&privateRoom(roomMeta(guild,room,a,discord),a,true)&&conn?.state.status===voice.VoiceConnectionStatus.Ready)return true;}catch{}stop();return false;
  }
  const lock=fs.openSync(LOCK,'wx',0o600);fs.closeSync(lock);
  expiryTimer=setTimeout(stop,Math.max(1,lease.deadline-performance.now()));watchdog=setInterval(()=>{if(!localOK())stop();},25);
  process.once('SIGINT',stop);process.once('SIGTERM',stop);
  try{
    const token=await anonymousCredential();if(!localOK())throw Error('arm changed');
    client=new discord.Client({intents:[discord.GatewayIntentBits.Guilds,discord.GatewayIntentBits.GuildVoiceStates]});
    client.on('error',stop);client.on('shardDisconnect',stop);client.on('shardReconnecting',stop);client.on('invalidated',stop);
    await client.login(token);for(let i=0;i<100&&!client.isReady()&&localOK();i++)await new Promise(r=>setTimeout(r,50));if(done||!localOK()||!client.isReady()||client.user?.id!==a.bot||client.user?.bot!==true)throw Error('identity or arm mismatch');
    // Observe target gateway changes before any potentially backlogged REST verification.
    client.on('voiceStateUpdate',(oldV,newV)=>{
      if(oldV.guild.id!==a.guild)return;
      if(!ready){if((oldV.channelId===a.room||newV.channelId===a.room)&&newV.id!==a.bot)stop();return;}
      if(oldV.channelId!==newV.channelId&&(oldV.channelId===a.room||newV.channelId===a.room))stop();
      else if(!privateRoom(roomMeta(guild,room,a,discord),a,true))stop();
    });
    client.on('channelUpdate',(oldC,newC)=>{if(newC.id===a.room)stop();});
    client.on('channelDelete',c=>{if(c.id===a.room)stop();});
    client.on('roleUpdate',(oldR,newR)=>{if(newR.guild.id===a.guild)stop();});
    client.on('roleDelete',r=>{if(r.guild.id===a.guild)stop();});
    client.on('guildDelete',g=>{if(g.id===a.guild)stop();});
    // All startup reads share one short verification budget within the
    // original immutable arm; never poll or automatically join on 429.
    const verificationDeadline=Math.min(lease.deadline,performance.now()+15000);
    const verifyRead=read=>readWithBudget(read,{deadline:verificationDeadline,stillAuthorized:localOK});
    guild=await verifyRead(()=>client.guilds.fetch(a.guild));
    room=await verifyRead(()=>guild.channels.fetch(a.room,{force:true}));
    const ownerMember=await verifyRead(()=>guild.members.fetch({user:a.owner,force:true}));
    if(!participantIdentity(ownerMember,a))throw Error('owner account not verified nonbot');
    if(done||!localOK()||performance.now()>=verificationDeadline||guild.voiceStates.cache.get(a.bot)?.channelId||!privateRoom(roomMeta(guild,room,a,discord),a,false))throw Error('room not private/owner-only');
    // Explicit channel only; no user-account automation or automatic rejoin.
    if(!localOK()||performance.now()>=verificationDeadline)throw Error('verification no longer current');
    conn=voice.joinVoiceChannel({guildId:a.guild,channelId:a.room,adapterCreator:guild.voiceAdapterCreator,selfDeaf:false,selfMute:false});
    conn.on('error',stop);
    conn.on('stateChange',(oldS,newS)=>{
      if(newS.status===voice.VoiceConnectionStatus.Disconnected||newS.status===voice.VoiceConnectionStatus.Destroyed||(ready&&newS.status!==voice.VoiceConnectionStatus.Ready))stop();
    });
    await voice.entersState(conn,voice.VoiceConnectionStatus.Ready,10000);
    // Wait only for Discord's own cache to show the joined bot alongside the existing owner.
    for(let i=0;i<20&&!privateRoom(roomMeta(guild,room,a,discord),a,true)&&localOK();i++)await new Promise(r=>setTimeout(r,50));
    if(!localOK()||!privateRoom(roomMeta(guild,room,a,discord),a,true))throw Error('roster after join');
    ready=true;
    if(!gate.arm({source:a.source,consent:a.consent,roster:[a.owner,a.bot],guild:a.guild,room:a.room,callReady:a.callReady,routes:a.routes}))throw Error('gate denied');
    relay=new Relay(gate,check);
    codec=new OpusScript(48000,2,OpusScript.Application.VOIP);outCodec=new OpusScript(48000,2,OpusScript.Application.VOIP);
    if(!check())throw Error('arm denied');
    const adapter=path.join(ROOT,'adapter','bin','Release','net10.0','Roomline.Pcm.exe');
    child=spawn(adapter,['--run','--arm',ARM,a.nonce,crypto.createHash('sha256').update(raw).digest('hex')],{stdio:['pipe','pipe','pipe'],windowsHide:true});
    child.on('error',stop);child.on('exit',stop);child.stdin.on('error',stop);child.stdout.on('error',stop);
    let statusText='';
    child.stderr.on('data',chunk=>{
      statusText+=chunk.toString('utf8');if(statusText.length>8192){stop();return;}
      let end;while((end=statusText.indexOf('\n'))>=0){const line=statusText.slice(0,end);statusText=statusText.slice(end+1);
        try{const x=JSON.parse(line);if(x.event==='pcm-running'&&x.frame_bytes===FRAME_BYTES&&x.rate===48000&&x.channels===2)pcmReady=true;else if(x.event==='pcm-error'||x.event==='pcm-stopped'){process.stderr.write('PCM adapter '+x.event+'; '+(x.kind==='PortAudioError'?'PortAudioError':x.kind==='RuntimeError'?'RuntimeError':'closed')+' stage='+(['capture-construct','render-construct','capture-start','render-start','running'].includes(x.stage)?x.stage:'unknown')+' code='+(Number.isInteger(x.code)?x.code:'unknown')+' host='+(Number.isInteger(x.host)?x.host:'unknown')+'\n');stop();}}catch{stop();}}
    });
    let carry=Buffer.alloc(0);
    child.stdout.on('data',chunk=>{
      if(!check()||!pcmReady)return;
      if(carry.length+chunk.length>FRAME_BYTES*32){stop();return;}
      carry=Buffer.concat([carry,chunk]);
      while(carry.length>=FRAME_BYTES){
        const frame=carry.subarray(0,FRAME_BYTES);carry=carry.subarray(FRAME_BYTES);
        dotFrames++;
        if(!relay.enqueue('dot-to-discord','native-dot-selected-output',ROUTES.botIn,Buffer.from(frame))){stop();return;}
      }
    });
    // Feed silence while waiting so the PCM adapter's bounded watchdog is not starved.
    // No actual receive subscription or output player until adapter confirms running.
    let nextTick=performance.now()+20;
    function tick(){
      if(!check())return;
      if(pcmReady){
        const f=relay.next('discord-to-dot');
        if(!f||child.stdin.writableLength>FRAME_BYTES*MAX_FRAMES||!child.stdin.write(f)){stop();return;}
        timerTicks++;
      }
      nextTick+=20;const now=performance.now();
      if(nextTick<=now){const skipped=Math.floor((now-nextTick)/20)+1;timerMisses+=skipped;nextTick+=skipped*20;}
      timer=setTimeout(tick,Math.max(1,nextTick-performance.now()));
    }
    timer=setTimeout(tick,20);
    for(let i=0;i<300&&!pcmReady&&localOK();i++)await new Promise(r=>setTimeout(r,50));
    if(!pcmReady||!check())throw Error('PCM not ready');
    rx=conn.receiver.subscribe(a.owner,{end:{behavior:voice.EndBehaviorType.Manual}});
    rx.on('error',stop);rx.on('close',stop);
    rx.on('data',opus=>{
      if(!check())return;
      try {
        const pcm=Buffer.from(codec.decode(opus));
        if(!pcm.length||pcm.length%FRAME_BYTES!==0||pcm.length>FRAME_BYTES*3){stop();return;}
        ownerFrames+=pcm.length/FRAME_BYTES;
        for(let i=0;i<pcm.length;i+=FRAME_BYTES)if(!relay.enqueue('discord-to-dot',a.owner,ROUTES.botOut,Buffer.from(pcm.subarray(i,i+FRAME_BYTES)))){stop();return;}
      }catch{stop();}
    });
    player=voice.createAudioPlayer({behaviors:{noSubscriber:voice.NoSubscriberBehavior.Stop}});
    player.on('error',stop);player.on(voice.AudioPlayerStatus.Idle,stop);
    // Pull-through gate: each requested frame is re-checked before player buffering.
    // Library/network/device buffers may contain ≤ already-accepted frames, so stop destroys all.
    // The Discord player owns its 20ms playback clock. One object contains one Opus packet.
    for(let i=0;i<8&&relay.outbound.q.length<3&&check();i++)await new Promise(r=>setTimeout(r,20));
    if(!check())throw Error('arm denied');
    class DemandOpus extends Readable {
      constructor(){super({objectMode:true,highWaterMark:1});}
      read(n){if(done||!check()||!gate.permit(gate.envelope('dot-to-discord','native-dot-selected-output',ROUTES.botIn)))return null;return super.read(n);}
      _read(){
      if(done||!check())return this.push(null);
      try {
        const output=relay.next('dot-to-discord');if(!output){stop();return this.push(null);}
        const packet=Buffer.from(outCodec.encode(output,960));
        if(!packet.length||packet.length>1275){stop();return this.push(null);}
        outputPackets++;this.push(packet);
      } catch{stop();this.push(null);}
    }}
    pipeOut=new DemandOpus();
    const resource=voice.createAudioResource(pipeOut,{inputType:voice.StreamType.Opus,silencePaddingFrames:0});
    conn.subscribe(player);player.play(resource);
    announced=true;process.stdout.write('armed native-call transport; stop with Ctrl-C or revoke arm\n');
    await new Promise(resolve=>{const w=setInterval(()=>{if(done){clearInterval(w);resolve();}},50);});
  }finally{stop();try{if(fs.readFileSync(ARM).equals(raw))fs.unlinkSync(ARM);}catch{}try{fs.unlinkSync(LOCK);}catch{}}
}
module.exports={participantIdentity,privateRoom,exact,FrameQueue,Relay,FRAME_BYTES,roomMeta};
if(require.main===module)main().catch(e=>{const safe=new Set(['metadata preflight refused','valid local arm required','anonymous input pipe required','invalid credential input','arm changed','identity or arm mismatch','owner account not verified nonbot','room not private/owner-only','roster after join','gate denied','arm denied','PCM not ready']);const detail=safe.has(e?.message)?e.message:'unspecified '+(e?.name==='TypeError'?'TypeError':e?.name==='AbortError'?'AbortError':'Error');process.stderr.write('transport closed: '+detail+'\n');process.exitCode=2;});




