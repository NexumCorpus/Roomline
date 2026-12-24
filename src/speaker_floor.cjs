'use strict';
// Offline policy primitive. No Discord, codec, device, network, timer, or filesystem.
// Trusted integration must derive account IDs and monotonic receive timestamps;
// a sender-supplied label or display name is not provenance.
const account=x=>typeof x==='string'&&/^\d{17,20}$/.test(x);
const equalSet=(a,b)=>a.size===b.size&&[...a].every(x=>b.has(x));
function uniqueIds(xs){if(!Array.isArray(xs)||xs.some(x=>!account(x))||new Set(xs).size!==xs.length)return null;return new Set(xs);}
class SpeakerFloor {
  constructor({guild,room,owner,bot,clock=()=>performance.now(),maxFrames=6,maxAgeMs=140,maxArmMs=120000,recoveryQuietMs=40}){
    if(![guild,room,owner,bot].every(account)||owner===bot||!Number.isInteger(maxFrames)||maxFrames<1||maxFrames>8||!Number.isFinite(maxAgeMs)||maxAgeMs<20||maxAgeMs>200||!Number.isFinite(maxArmMs)||maxArmMs<=0||maxArmMs>120000||!Number.isFinite(recoveryQuietMs)||recoveryQuietMs<0||recoveryQuietMs>200)throw Error('invalid floor configuration');
    Object.assign(this,{guild,room,owner,bot,clock,maxFrames,maxAgeMs,maxArmMs,recoveryQuietMs,epoch:0,turnCounter:0,active:false,expiresAt:0,approved:new Set(),roster:new Set(),speaking:new Set(),floor:null,queue:[],overlap:false,uncertain:false,quietUntil:0});
  }
  authority(x){return x?.controller===this.owner&&x?.source==='owner-local-control';}
  revoke(reason='revoked'){
    this.active=false;this.epoch++;this.expiresAt=0;this.approved.clear();this.roster.clear();this.speaking.clear();this.floor=null;this.queue.length=0;this.uncertain=false;this.overlap=false;this.quietUntil=0;
    return {type:'revoked',epoch:this.epoch,reason};
  }
  arm(x){
    if(!this.authority(x))return false;
    this.revoke('fresh arm');
    const now=this.clock(),roster=uniqueIds(x.roster),participants=uniqueIds(x.participants),consent=uniqueIds(x.explicitOptIns);
    if(x.guild!==this.guild||x.room!==this.room||x.privateRoomVerified!==true||x.nativeCallReady!==true||x.routesVerified!==true||!roster||!participants||!consent||!participants.has(this.owner)||participants.has(this.bot)||!equalSet(consent,participants)||!equalSet(roster,new Set([...participants,this.bot]))||!Number.isFinite(x.expiresAt)||x.expiresAt<=now||x.expiresAt>now+this.maxArmMs)return false;
    this.active=true;this.expiresAt=x.expiresAt;this.approved=participants;this.roster=roster;return true;
  }
  live(epoch=this.epoch){
    if(!this.active)return false;
    if(this.clock()>=this.expiresAt){this.revoke('expired');return false;}
    return epoch===this.epoch;
  }
  // Only the owner via trusted local control may stop intentionally or replace authorization.
  control(x){if(!this.authority(x))return false;this.revoke('owner stop');return true;}
  // An opt-in withdrawal from any authenticated participant invalidates whole exact-roster session.
  withdraw({speaker,epoch}){if(this.live(epoch)&&this.approved.has(speaker)){this.revoke('consent withdrawn');return true;}return false;}
  update({guild,room,roster,transportReady,nativeCallReady,routesVerified,privateRoomVerified,epoch}){
    if(!this.live(epoch))return false;
    const r=uniqueIds(roster);
    if(guild!==this.guild||room!==this.room||!r||!equalSet(r,this.roster)||transportReady!==true||nativeCallReady!==true||routesVerified!==true||privateRoomVerified!==true){this.revoke('environment changed');return false;}return true;
  }
  subscriptions(epoch=this.epoch){return this.live(epoch)?[...this.approved]:[];}
  clearFloor(){this.floor=null;this.queue.length=0;}
  begin({speaker,epoch}){
    if(!this.live(epoch))return null;
    if(!this.approved.has(speaker)){this.revoke('unexpected source');return null;}
    const now=this.clock();
    if(this.speaking.has(speaker))return this.floor?.speaker===speaker&&this.floor.phase==='speaking'?this.floor.turn:null;
    this.speaking.add(speaker);
    if(this.speaking.size!==1||this.uncertain||this.overlap||now<this.quietUntil){
      this.overlap=true;this.clearFloor();return null;
    }
    // New turn discards any prior tail, never mixes or retroactively re-labels it.
    this.clearFloor();
    const turn=++this.turnCounter;
    this.floor={speaker,turn,phase:'speaking',beganAt:now,lastSeq:-1,lastAt:now};
    return turn;
  }
  end({speaker,epoch}){
    if(!this.live(epoch))return false;
    if(!this.approved.has(speaker)){this.revoke('unexpected source');return false;}
    if(!this.speaking.delete(speaker)){this.markUncertain(epoch);return false;}
    if(this.overlap){
      if(this.speaking.size===0){this.overlap=false;this.quietUntil=this.clock()+this.recoveryQuietMs;}
      return true;
    }
    if(this.floor?.speaker===speaker&&this.floor.phase==='speaking')this.floor.phase='tail';
    else this.markUncertain(epoch);
    return true;
  }
  markUncertain(epoch=this.epoch){
    if(!this.live(epoch))return false;
    this.uncertain=true;this.clearFloor();return true;
  }
  // Use only an independently verified empty active-speaker snapshot; never infer
  // quiet merely from lack of decoded packets or unknown/dropout signals.
  settle({epoch,verifiedQuiet,activeSpeakers}){
    if(!this.live(epoch)||verifiedQuiet!==true||!Array.isArray(activeSpeakers)||activeSpeakers.length!==0||this.speaking.size!==0)return false;
    this.uncertain=false;this.overlap=false;this.quietUntil=this.clock()+this.recoveryQuietMs;return true;
  }
  offer({speaker,epoch,turn,seq,receivedAt,payload}){
    if(!this.live(epoch))return false;
    if(!this.approved.has(speaker)){this.revoke('unexpected frame source');return false;}
    const f=this.floor,now=this.clock();
    if(this.uncertain||this.overlap||this.speaking.size!==1||!this.speaking.has(speaker)||!f||f.phase!=='speaking'||f.speaker!==speaker||f.turn!==turn)return false;
    if(!Number.isSafeInteger(seq)||seq<0||seq<=f.lastSeq||!Number.isFinite(receivedAt)||receivedAt<f.beganAt||receivedAt<f.lastAt||receivedAt>now||now-receivedAt>this.maxAgeMs||!(Buffer.isBuffer(payload)&&payload.length===3840))return false;
    f.lastSeq=seq;f.lastAt=receivedAt;
    const record={sourceAccountId:speaker,epoch,turn,seq,receivedAt,payload:Buffer.from(payload)};
    if(this.queue.length>=this.maxFrames)this.queue.shift();
    this.queue.push(record);return true;
  }
  pull(epoch=this.epoch){
    const silence=reason=>({type:'silence',reason,epoch:this.epoch});
    if(!this.live(epoch))return silence('inactive or stale epoch');
    if(this.uncertain||this.overlap||this.speaking.size>1)return silence('uncertain or overlapping');
    const f=this.floor;if(!f)return silence('no turn');
    while(this.queue.length){
      const frame=this.queue.shift();
      if(frame.epoch!==this.epoch||frame.turn!==f.turn||frame.sourceAccountId!==f.speaker||this.clock()-frame.receivedAt>this.maxAgeMs)continue;
      return {type:'frame',...frame};
    }
    if(f.phase==='tail')this.clearFloor();
    return silence('no fresh frame');
  }
  snapshot(){return {active:this.live(),epoch:this.epoch,overlap:this.overlap,uncertain:this.uncertain,pendingFrames:this.queue.length,floor:this.floor?{speaker:this.floor.speaker,turn:this.floor.turn,phase:this.floor.phase}:null};}
}
module.exports={SpeakerFloor};
